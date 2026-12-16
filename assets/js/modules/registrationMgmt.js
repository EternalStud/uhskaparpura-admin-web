"use strict";

import { renderNavbar } from "../../../components/navbar.js?t=202612161450";
import { showToast } from "../../../components/toast.js";
import { hideLoader, showLoader } from "../../../components/loader.js?t=202612161450";
import { apiRequest } from "../../../services/api.js";
import { getSession } from "../../../services/session.js";
import { populateSessionSelect, toRegistrationSession } from "../../../services/academicYear.js?t=202612161450";
import {
    Verhoeff,
    escapeHtml,
    isValidMediaUrl,
    normalizeDateForInput,
    renderDriveImgHtml,
    openImageLightbox,
    openCropStudio,
    wireLiveAadhaarBadge,
    wireLiveIfscAutoFill,
    exportStyledRegisterXlsx
} from "./adminMediaStudio.js?t=202612161450";

let allRegistrations = [];
let currentFilteredRegistrations = [];
const selectedRegIds = new Set();
let coverageData = null;
let currentFilteredNotFilled = [];
let regViewMode = "submitted"; // "submitted" | "not_filled"
let currentModalIndex = -1;
let currentItem = null;
let pendingPhotoB64 = "";
let pendingPhotoDataUrl = "";
let pendingSignB64 = "";
let pendingSignDataUrl = "";
let refreshRegAadhaarBadge = () => {};
let refreshRegIfscBadge = () => {};

function isCurrentUserAdmin() {
    const session = getSession();
    const role = (session?.user?.role || "").toUpperCase();
    return role === "ADMIN" || role === "HM";
}

function getPublicSiteBaseUrl() {
    const hostname = window.location.hostname;
    if (hostname === "localhost" || hostname === "127.0.0.1") {
        return "http://localhost:8080";
    }
    return "https://uhskaparpurakanti.in";
}

function driveThumbnailUrl(url) {
    if (!url) return '';
    if (url.startsWith('data:') || url.startsWith('blob:')) return url;
    const match = url.match(/id=([a-zA-Z0-9_-]+)/) || url.match(/\/d\/([a-zA-Z0-9_-]+)/);
    if (match) return `https://lh3.googleusercontent.com/d/${match[1]}`;
    return url;
}

export async function initRegistrationMgmtView() {
    renderNavbar(document.querySelector("#navbar-registration-mgmt"));

    // Event listeners for filters - attach immediately so controls are responsive
    const filterSession = document.getElementById("filterRegSession");
    const filterClass = document.getElementById("filterRegClass");
    const filterStream = document.getElementById("filterRegStream");
    const filterStatus = document.getElementById("filterRegStatus");
    const searchInput = document.getElementById("searchRegInput");
    const btnRefresh = document.getElementById("btnRefreshRegList");
    const btnExportExcel = document.getElementById("btnExportRegExcel");
    const btnExportNotFilled = document.getElementById("btnExportNotFilledExcel");
    const btnModeSubmitted = document.getElementById("btnRegModeSubmitted");
    const btnModeNotFilled = document.getElementById("btnRegModeNotFilled");
    const btnCleanup = document.getElementById("btnCleanupDuplicates");
    const btnRepairMedia = document.getElementById("btnRepairRegMedia");
    const btnPrintAll = document.getElementById("btnPrintAllReg");
    const isAdmin = isCurrentUserAdmin();

    let sessionSyncPromise = Promise.resolve(null);
    let initialSession = "";
    if (filterSession) {
        sessionSyncPromise = populateSessionSelect(filterSession, { registrationFormat: true });
        initialSession = filterSession.value || "";
        filterSession.addEventListener("change", () => {
            selectedRegIds.clear();
            loadRegistrations(false);
        });
    }
    if (filterClass) filterClass.addEventListener("change", () => { renderClassStreamSummary(); applyFilters(); });
    if (filterStream) filterStream.addEventListener("change", () => { renderClassStreamSummary(); applyFilters(); });
    if (filterStatus) filterStatus.addEventListener("change", applyFilters);
    if (searchInput) searchInput.addEventListener("input", applyFilters);
    if (btnRefresh) btnRefresh.addEventListener("click", () => loadRegistrations(true));
    if (btnExportExcel) btnExportExcel.addEventListener("click", handleExportRegistrationsExcel);
    if (btnExportNotFilled) btnExportNotFilled.addEventListener("click", handleExportNotFilledExcel);
    if (btnModeSubmitted) btnModeSubmitted.addEventListener("click", () => setRegViewMode("submitted"));
    if (btnModeNotFilled) btnModeNotFilled.addEventListener("click", () => setRegViewMode("not_filled"));
    if (btnCleanup) {
        if (!isAdmin) {
            btnCleanup.style.display = "none";
        } else {
            btnCleanup.style.display = "inline-flex";
            btnCleanup.addEventListener("click", handleCleanupDuplicates);
        }
    }
    if (btnRepairMedia) {
        if (!isAdmin) {
            btnRepairMedia.style.display = "none";
        } else {
            btnRepairMedia.style.display = "inline-flex";
            btnRepairMedia.addEventListener("click", handleRepairBrokenMedia);
        }
    }
    if (btnPrintAll) {
        btnPrintAll.addEventListener("click", () => {
            handlePrintAllRegistrations(getSelectedOrFilteredRegistrations());
        });
    }

    document.getElementById("chkRegSelectAll")?.addEventListener("change", (e) => toggleAllVisibleRegSelection(e.target.checked));
    document.getElementById("chkRegSelectAllMobile")?.addEventListener("change", (e) => toggleAllVisibleRegSelection(e.target.checked));
    document.getElementById("btnRegClearSelection")?.addEventListener("click", () => toggleAllVisibleRegSelection(false));

    // Modal listeners
    const btnCloseModal = document.getElementById("btnCloseRegModal");
    const btnCancelModal = document.getElementById("btnCancelModal");
    if (btnCloseModal) btnCloseModal.addEventListener("click", closeModal);
    if (btnCancelModal) btnCancelModal.addEventListener("click", closeModal);
    document.getElementById("btnRegPrevRecord")?.addEventListener("click", () => navigateModalRecord(-1));
    document.getElementById("btnRegNextRecord")?.addEventListener("click", () => navigateModalRecord(1));

    // Live Stream change in modal updates Class & Stream display and re-renders subject dropdowns
    document.getElementById("modalRegStream")?.addEventListener("change", (e) => {
        if (!currentItem) return;
        const newStream = e.target.value;
        const cls = currentItem.className || "";
        const csEl = document.getElementById("modalClassStream");
        if (csEl) csEl.value = `Class ${cls}${newStream ? " (" + newStream + ")" : ""}`;
        renderModalSubjectDropdowns(cls, newStream, document.getElementById("modalSubjects")?.value || "");
    });

    // Live Aadhaar & IFSC validation helpers
    refreshRegAadhaarBadge = wireLiveAadhaarBadge(
        document.getElementById("modalAadhaar"),
        document.getElementById("badgeRegAadhaar")
    );
    refreshRegIfscBadge = wireLiveIfscAutoFill(
        document.getElementById("modalBankIFSC"),
        document.getElementById("modalBankName"),
        document.getElementById("badgeRegIFSC")
    );

    wireMediaControls();

    const btnPrintModal = document.getElementById("btnModalPrintReceipt");
    if (btnPrintModal) {
        btnPrintModal.addEventListener("click", () => {
            const regId = document.getElementById("modalRegId")?.value;
            if (regId) {
                const matched = allRegistrations.find((r) => String(r.regId || "").trim() === String(regId).trim());
                const rtParam = matched?.receiptToken ? `&rt=${encodeURIComponent(matched.receiptToken)}` : "";
                window.open(`${getPublicSiteBaseUrl()}/registration-receipt.html?id=${encodeURIComponent(regId)}${rtParam}`, '_blank');
            } else {
                showToast("à¤°à¤œà¤¿à¤¸à¥à¤Ÿà¥à¤°à¥‡à¤¶à¤¨ à¤†à¤ˆà¤¡à¥€ à¤¨à¤¹à¥€à¤‚ à¤®à¤¿à¤²à¥€à¥¤", "error");
            }
        });
    }

    const btnModalDelete = document.getElementById("btnModalDeleteReg");
    if (btnModalDelete) {
        if (!isAdmin) {
            btnModalDelete.style.display = "none";
        } else {
            btnModalDelete.style.display = "inline-flex";
            btnModalDelete.addEventListener("click", () => {
                const regId = document.getElementById("modalRegId")?.value;
                const studentName = document.getElementById("modalStudentName")?.value || regId;
                if (regId) {
                    handleDeleteRegistration(regId, studentName, true);
                }
            });
        }
    }

    const verifyForm = document.getElementById("verifyRegForm");
    if (verifyForm) {
        verifyForm.addEventListener("submit", (e) => {
            e.preventDefault();
            void saveModalChanges({ advanceNext: false });
        });
    }
    document.getElementById("btnRegSaveAndNext")?.addEventListener("click", () => {
        if (verifyForm && !verifyForm.reportValidity()) return;
        void saveModalChanges({ advanceNext: true });
    });

    await loadRegistrations(false);
    sessionSyncPromise.then(() => {
        if (filterSession && filterSession.value && filterSession.value !== initialSession) {
            void loadRegistrations(false);
        }
    }).catch(() => {});
}

function wireMediaControls() {
    const photoFile = document.getElementById("regPhotoFileInput");
    const photoCam = document.getElementById("regPhotoCamInput");
    const signFile = document.getElementById("regSignFileInput");
    const signCam = document.getElementById("regSignCamInput");

    document.getElementById("btnRegChangePhoto")?.addEventListener("click", () => photoFile?.click());
    document.getElementById("btnRegCameraPhoto")?.addEventListener("click", () => photoCam?.click());
    document.getElementById("btnRegChangeSign")?.addEventListener("click", () => signFile?.click());
    document.getElementById("btnRegCameraSign")?.addEventListener("click", () => signCam?.click());

    document.getElementById("btnRegUndoPhoto")?.addEventListener("click", () => {
        pendingPhotoB64 = "";
        pendingPhotoDataUrl = "";
        renderModalMediaPreviews(currentItem);
    });
    document.getElementById("btnRegUndoSign")?.addEventListener("click", () => {
        pendingSignB64 = "";
        pendingSignDataUrl = "";
        renderModalMediaPreviews(currentItem);
    });

    document.getElementById("modalPhotoPreview")?.addEventListener("click", () => {
        const src = pendingPhotoDataUrl || currentItem?.photoUrl;
        if (isValidMediaUrl(src)) {
            openImageLightbox(src, `${currentItem?.studentName || "Student"} â€” Photo`);
        }
    });
    document.getElementById("modalSignaturePreview")?.addEventListener("click", () => {
        const src = pendingSignDataUrl || currentItem?.signatureUrl;
        if (isValidMediaUrl(src)) {
            openImageLightbox(src, `${currentItem?.studentName || "Student"} â€” Signature`);
        }
    });

    const handlePickedFile = (kind, inputEl) => {
        const file = inputEl?.files?.[0];
        if (!file) return;
        openCropStudio({
            kind,
            file,
            onError: (msg) => showToast(msg, "error"),
            onComplete: (out) => {
                if (kind === "photo") {
                    pendingPhotoB64 = out.pureBase64;
                    pendingPhotoDataUrl = out.dataUrl;
                    renderModalMediaPreviews(currentItem, { photoKB: out.sizeKB });
                } else {
                    pendingSignB64 = out.pureBase64;
                    pendingSignDataUrl = out.dataUrl;
                    renderModalMediaPreviews(currentItem, { signKB: out.sizeKB });
                }
            }
        });
        inputEl.value = "";
    };

    photoFile?.addEventListener("change", () => handlePickedFile("photo", photoFile));
    photoCam?.addEventListener("change", () => handlePickedFile("photo", photoCam));
    signFile?.addEventListener("change", () => handlePickedFile("signature", signFile));
    signCam?.addEventListener("change", () => handlePickedFile("signature", signCam));
}

function renderModalMediaPreviews(item, meta = {}) {
    const photoBox = document.getElementById("modalPhotoPreview");
    const sigBox = document.getElementById("modalSignaturePreview");
    const photoLink = document.getElementById("modalPhotoLink");
    const signLink = document.getElementById("modalSignLink");
    const undoPhotoBtn = document.getElementById("btnRegUndoPhoto");
    const undoSignBtn = document.getElementById("btnRegUndoSign");
    const photoStatus = document.getElementById("modalRegPhotoStatus");
    const signStatus = document.getElementById("modalRegSignStatus");

    if (photoBox) {
        if (pendingPhotoDataUrl) {
            photoBox.innerHTML = `<img src="${pendingPhotoDataUrl}" alt="New Photo" style="width:100%;height:100%;object-fit:cover;">`;
            if (undoPhotoBtn) undoPhotoBtn.style.display = "inline-flex";
            if (photoLink) photoLink.style.display = "none";
            if (photoStatus) {
                photoStatus.className = "modal-media-status changed";
                photoStatus.textContent = meta.photoKB ? `âœ“ Ready to upload (${meta.photoKB.toFixed(1)} KB)` : "âœ“ New photo staged";
            }
        } else {
            photoBox.innerHTML = renderDriveImgHtml(item?.photoUrl, "Photo", "width:100%;height:100%;object-fit:cover;", "No Photo");
            if (undoPhotoBtn) undoPhotoBtn.style.display = "none";
            if (photoLink) {
                if (isValidMediaUrl(item?.photoUrl)) {
                    photoLink.href = item.photoUrl;
                    photoLink.style.display = "inline-block";
                } else {
                    photoLink.style.display = "none";
                }
            }
            if (photoStatus) {
                photoStatus.className = "modal-media-status";
                photoStatus.textContent = "";
            }
        }
    }

    if (sigBox) {
        if (pendingSignDataUrl) {
            sigBox.innerHTML = `<img src="${pendingSignDataUrl}" alt="New Signature" style="max-width:100%;max-height:100%;object-fit:contain;">`;
            if (undoSignBtn) undoSignBtn.style.display = "inline-flex";
            if (signLink) signLink.style.display = "none";
            if (signStatus) {
                signStatus.className = "modal-media-status changed";
                signStatus.textContent = meta.signKB ? `âœ“ Ready to upload (${meta.signKB.toFixed(1)} KB)` : "âœ“ New signature staged";
            }
        } else {
            sigBox.innerHTML = renderDriveImgHtml(item?.signatureUrl, "Signature", "max-width:100%;max-height:100%;object-fit:contain;", "No Sig");
            if (undoSignBtn) undoSignBtn.style.display = "none";
            if (signLink) {
                if (isValidMediaUrl(item?.signatureUrl)) {
                    signLink.href = item.signatureUrl;
                    signLink.style.display = "inline-block";
                } else {
                    signLink.style.display = "none";
                }
            }
            if (signStatus) {
                signStatus.className = "modal-media-status";
                signStatus.textContent = "";
            }
        }
    }
}

function recomputeTopStats() {
    const total = allRegistrations.length;
    let verified = 0;
    allRegistrations.forEach((r) => {
        if ((r.status || "").toLowerCase() === "verified") verified++;
    });
    const pending = total - verified;
    const tEl = document.getElementById("stat-total-count");
    const vEl = document.getElementById("stat-verified-count");
    const pEl = document.getElementById("stat-pending-count");
    if (tEl) tEl.textContent = total;
    if (vEl) vEl.textContent = verified;
    if (pEl) pEl.textContent = pending;
}

function renderClassStreamSummary() {
    const container = document.getElementById("regClassStreamSummary");
    if (!container) return;

    const groups = new Map();

    // Seed from SchoolDB enrollment coverage (Class 9 + Class 11 stream-wise) first
    if (coverageData && Array.isArray(coverageData.groups)) {
        coverageData.groups.forEach((cg) => {
            const cls = String(cg.classNum || "").trim();
            const stream = cls === "11" ? String(cg.stream || "General").trim() : "";
            const key = `${cls}|${stream.toLowerCase()}`;
            groups.set(key, {
                cls,
                stream,
                label: stream ? `Class ${cls} (${stream})` : `Class ${cls}`,
                enrolled: cg.enrolled || 0,
                total: cg.filled || 0,
                verified: cg.verified || 0,
                pending: cg.pendingVerification || 0,
                notFilled: cg.notFilled || 0
            });
        });
    }

    // Merge / supplement from submitted registrations list
    allRegistrations.forEach((r) => {
        const cls = String(r.className || "").trim();
        const stream = parseInt(cls, 10) >= 11 ? String(r.stream || "General").trim() : "";
        const key = `${cls}|${stream.toLowerCase()}`;
        if (!groups.has(key)) {
            groups.set(key, {
                cls,
                stream,
                label: stream ? `Class ${cls} (${stream})` : `Class ${cls}`,
                enrolled: 0,
                total: 0,
                verified: 0,
                pending: 0,
                notFilled: 0
            });
        }
        if (!coverageData) {
            const g = groups.get(key);
            g.total++;
            if ((r.status || "").toLowerCase() === "verified") g.verified++;
            else g.pending++;
        }
    });

    if (groups.size === 0) {
        container.innerHTML = `<span style="color: #94a3b8; font-size: 0.9rem;">No registrations or enrollment records found for this session.</span>`;
        return;
    }

    const activeClass = document.getElementById("filterRegClass")?.value || "";
    const activeStream = (document.getElementById("filterRegStream")?.value || "").toLowerCase();

    const sorted = Array.from(groups.values()).sort((a, b) => {
        const ca = parseInt(a.cls, 10) || 0;
        const cb = parseInt(b.cls, 10) || 0;
        if (ca !== cb) return ca - cb;
        return a.stream.localeCompare(b.stream);
    });

    const totalNotFilled = coverageData?.totals?.notFilled ?? 0;
    const totalEnrolled = coverageData?.totals?.enrolled ?? 0;

    let html = `
        <button type="button" class="summary-chip ${activeClass === "" && activeStream === "" ? "active" : ""}" data-cls="" data-strm="">
            <strong>All</strong> <span>(${allRegistrations.length}${totalEnrolled ? ` / ${totalEnrolled}` : ""})</span>
            ${totalNotFilled > 0 ? `<span style="color: #dc2626; font-weight: 700;">â€¢ ${totalNotFilled} Not Filled</span>` : ""}
        </button>
    `;
    sorted.forEach((g) => {
        const isActive = activeClass === g.cls && activeStream === g.stream.toLowerCase();
        html += `
            <button type="button" class="summary-chip ${isActive ? "active" : ""}" data-cls="${escapeHtml(g.cls)}" data-strm="${escapeHtml(g.stream)}">
                <strong>${escapeHtml(g.label)}:</strong>
                <span>${g.enrolled ? `${g.total}/${g.enrolled} Filled` : `Filled: <strong>${g.total}</strong>`}</span>
                <span style="color: #059669; font-weight: 700;">âœ“ ${g.verified}</span>
                ${g.notFilled > 0 ? `<span style="color: #dc2626; font-weight: 700;">âš ï¸ ${g.notFilled} Left</span>` : ""}
            </button>
        `;
    });

    container.innerHTML = html;
    container.querySelectorAll("[data-cls]").forEach((btn) => {
        btn.addEventListener("click", () => {
            const cls = btn.getAttribute("data-cls") || "";
            const strm = btn.getAttribute("data-strm") || "";
            const cSel = document.getElementById("filterRegClass");
            const sSel = document.getElementById("filterRegStream");
            if (cSel) cSel.value = cls;
            if (sSel) sSel.value = strm;
            renderClassStreamSummary();
            applyFilters();
        });
    });
}

function setRegViewMode(mode) {
    regViewMode = mode === "not_filled" ? "not_filled" : "submitted";
    const btnSub = document.getElementById("btnRegModeSubmitted");
    const btnNF = document.getElementById("btnRegModeNotFilled");
    const subDesk = document.getElementById("regDesktopTableWrapper");
    const subMob = document.getElementById("regMobileCardList");
    const nfDesk = document.getElementById("regNotFilledDesktopWrapper");
    const nfMob = document.getElementById("regNotFilledMobileList");
    const exportNfBtn = document.getElementById("btnExportNotFilledExcel");

    if (regViewMode === "submitted") {
        if (btnSub) { btnSub.className = "btn btn-primary"; }
        if (btnNF) { btnNF.className = "btn btn-ghost"; }
        if (subDesk) subDesk.style.display = "block";
        if (subMob) subMob.style.display = "flex";
        if (nfDesk) nfDesk.style.display = "none";
        if (nfMob) nfMob.style.display = "none";
        if (exportNfBtn) exportNfBtn.style.display = "none";
    } else {
        if (btnSub) { btnSub.className = "btn btn-ghost"; }
        if (btnNF) { btnNF.className = "btn btn-primary"; }
        if (subDesk) subDesk.style.display = "none";
        if (subMob) subMob.style.display = "none";
        if (nfDesk) nfDesk.style.display = "block";
        if (nfMob) nfMob.style.display = "flex";
        if (exportNfBtn) exportNfBtn.style.display = "inline-flex";
    }
    updateRegSelectionUi();
}

function getSelectedOrFilteredRegistrations() {
    if (selectedRegIds.size > 0) {
        const picked = currentFilteredRegistrations.filter(r => selectedRegIds.has(r.regId));
        if (picked.length > 0) return picked;
    }
    return currentFilteredRegistrations;
}

function updateRegSelectionUi() {
    const visibleSelected = currentFilteredRegistrations.filter(r => selectedRegIds.has(r.regId)).length;
    const totalVisible = currentFilteredRegistrations.length;
    const allChecked = totalVisible > 0 && visibleSelected === totalVisible;
    const someChecked = visibleSelected > 0 && visibleSelected < totalVisible;

    const chkDesk = document.getElementById("chkRegSelectAll");
    const chkMob = document.getElementById("chkRegSelectAllMobile");
    if (chkDesk) {
        chkDesk.checked = allChecked;
        chkDesk.indeterminate = someChecked;
    }
    if (chkMob) {
        chkMob.checked = allChecked;
        chkMob.indeterminate = someChecked;
    }

    const selBar = document.getElementById("regSelectionBar");
    const selText = document.getElementById("regSelectionCountText");
    const clearBtn = document.getElementById("btnRegClearSelection");
    if (selBar) {
        selBar.style.display = (regViewMode === "submitted" && (totalVisible > 0 || visibleSelected > 0)) ? "flex" : "none";
    }
    if (selText) {
        selText.textContent = visibleSelected > 0 ? `${visibleSelected} of ${totalVisible} selected` : `Select students to print`;
    }
    if (clearBtn) {
        clearBtn.style.display = visibleSelected > 0 ? "inline-flex" : "none";
    }

    const printBtnText = document.getElementById("printAllBtnText");
    if (printBtnText) {
        printBtnText.textContent = visibleSelected > 0
            ? `Print Selected (${visibleSelected})`
            : `Print All (${totalVisible})`;
    }
}

function toggleAllVisibleRegSelection(checked) {
    if (checked) {
        currentFilteredRegistrations.forEach(r => { if (r.regId) selectedRegIds.add(r.regId); });
    } else {
        currentFilteredRegistrations.forEach(r => { selectedRegIds.delete(r.regId); });
    }
    document.querySelectorAll(".reg-row-chk").forEach(cb => {
        cb.checked = !!checked;
    });
    updateRegSelectionUi();
}

function renderRegistrationsSkeleton() {
    ["stat-total-count", "stat-verified-count", "stat-pending-count"].forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.textContent = "â€”";
    });
    const summaryBar = document.getElementById("regClassStreamSummary");
    if (summaryBar) {
        summaryBar.innerHTML = Array.from({ length: 4 }, () => `<div class="skeleton-chip"></div>`).join("");
    }
    const tbody = document.getElementById("regListTableBody");
    const mobile = document.getElementById("regMobileCardList");
    if (tbody) {
        tbody.innerHTML = Array.from({ length: 6 }, () => `
            <tr>
                <td colspan="9" style="padding: 8px 12px;">
                    <div class="skeleton-row" style="height: 36px;"></div>
                </td>
            </tr>
        `).join("");
    }
    if (mobile) {
        mobile.innerHTML = Array.from({ length: 4 }, () => `
            <div class="reg-mobile-card"><div class="skeleton-row" style="height: 84px;"></div></div>
        `).join("");
    }
}

async function loadRegistrations(forceRefresh = false) {
    if (forceRefresh) selectedRegIds.clear();
    renderRegistrationsSkeleton();
    const selectedSession = document.getElementById("filterRegSession")?.value || "";
    const sessParam = selectedSession ? `?session=${encodeURIComponent(selectedSession)}` : "";

    // Decoupled parallel fetch: render submitted list immediately without waiting for heavy coverage scan
    const covPromise = apiRequest(`registration.coverage${sessParam}`, { bypassCache: !!forceRefresh })
        .then((covRes) => {
            coverageData = (covRes && covRes.success) ? covRes : null;
            if (allRegistrations.length || coverageData) {
                renderClassStreamSummary();
                applyNotFilledFilterOnly();
            }
        })
        .catch(() => { coverageData = null; });

    try {
        const response = await apiRequest(`registration.getAll${sessParam}`, { bypassCache: !!forceRefresh });
        if (response && response.success) {
            allRegistrations = response.list || [];
            // Prune stale IDs no longer in dataset
            const validIds = new Set(allRegistrations.map(r => r.regId));
            Array.from(selectedRegIds).forEach(id => { if (!validIds.has(id)) selectedRegIds.delete(id); });
            recomputeTopStats();
            renderClassStreamSummary();
            applyFilters();
        } else {
            showToast(response?.error || "à¤ªà¤‚à¤œà¥€à¤¯à¤¨ à¤¸à¥‚à¤šà¥€ à¤²à¥‹à¤¡ à¤•à¤°à¤¨à¥‡ à¤®à¥‡à¤‚ à¤µà¤¿à¤«à¤²à¤¤à¤¾à¥¤", "error");
        }
    } catch(err) {
        console.error(err);
        showToast("à¤¸à¤°à¥à¤µà¤° à¤¤à¥à¤°à¥à¤Ÿà¤¿à¥¤", "error");
    }
    await covPromise;
}

function applyNotFilledFilterOnly() {
    const classVal = document.getElementById("filterRegClass")?.value || "";
    const streamVal = (document.getElementById("filterRegStream")?.value || "").toLowerCase();
    const query = (document.getElementById("searchRegInput")?.value || "").toLowerCase().trim();
    const nfRaw = coverageData?.notFilledStudents || [];
    const filteredNotFilled = nfRaw.filter(item => {
        if (classVal && String(item.className) !== String(classVal)) return false;
        if (streamVal && String(item.stream || "").toLowerCase() !== streamVal) return false;
        if (query) {
            const searchStr = `${item.studentName} ${item.fatherName} ${item.rollNo} ${item.studentCode} ${item.mobile || ""}`.toLowerCase();
            if (!searchStr.includes(query)) return false;
        }
        return true;
    });
    currentFilteredNotFilled = filteredNotFilled;
    const tabNfEl = document.getElementById("tabNotFilledCount");
    if (tabNfEl) tabNfEl.textContent = filteredNotFilled.length;
    renderNotFilledTable(filteredNotFilled);
}

function applyFilters() {
    const classVal = document.getElementById("filterRegClass")?.value || "";
    const streamVal = (document.getElementById("filterRegStream")?.value || "").toLowerCase();
    const statusVal = document.getElementById("filterRegStatus")?.value || "";
    const query = (document.getElementById("searchRegInput")?.value || "").toLowerCase().trim();

    const filtered = allRegistrations.filter(item => {
        if (classVal && String(item.className) !== String(classVal)) return false;
        if (streamVal && String(item.stream || "").toLowerCase() !== streamVal) return false;
        if (statusVal && String(item.status || "").toLowerCase() !== statusVal.toLowerCase()) return false;
        if (query) {
            const searchStr = `${item.regId} ${item.studentName} ${item.fatherName} ${item.rollNo} ${item.studentCode} ${item.aadhaar} ${item.mobile || ""}`.toLowerCase();
            if (!searchStr.includes(query)) return false;
        }
        return true;
    });

    currentFilteredRegistrations = filtered;

    const nfRaw = coverageData?.notFilledStudents || [];
    const filteredNotFilled = nfRaw.filter(item => {
        if (classVal && String(item.className) !== String(classVal)) return false;
        if (streamVal && String(item.stream || "").toLowerCase() !== streamVal) return false;
        if (query) {
            const searchStr = `${item.studentName} ${item.fatherName} ${item.rollNo} ${item.studentCode} ${item.mobile || ""}`.toLowerCase();
            if (!searchStr.includes(query)) return false;
        }
        return true;
    });
    currentFilteredNotFilled = filteredNotFilled;

    const tabSubEl = document.getElementById("tabSubmittedCount");
    const tabNfEl = document.getElementById("tabNotFilledCount");
    if (tabSubEl) tabSubEl.textContent = filtered.length;
    if (tabNfEl) tabNfEl.textContent = filteredNotFilled.length;

    renderTable(filtered);
    renderNotFilledTable(filteredNotFilled);
    setRegViewMode(regViewMode);
    updateRegSelectionUi();
}

function renderNotFilledTable(list) {
    const tbody = document.getElementById("regNotFilledTableBody");
    const mobile = document.getElementById("regNotFilledMobileList");
    if (!tbody) return;

    if (!list.length) {
        tbody.innerHTML = `<tr><td colspan="7" style="text-align: center; padding: 30px; color: #059669; font-weight: 700;">ðŸŽ‰ All enrolled students in this filter have submitted their registration form!</td></tr>`;
        if (mobile) {
            mobile.innerHTML = `<div class="reg-mobile-card" style="text-align: center; padding: 24px; color: #059669; font-weight: 700;">ðŸŽ‰ All enrolled students in this filter have submitted their registration form!</div>`;
        }
        return;
    }

    tbody.innerHTML = list.map(item => `
        <tr style="border-bottom: 1px solid #f1f5f9;">
            <td style="padding: 12px 15px; font-weight: 700;">${escapeHtml(item.rollNo || "-")}</td>
            <td style="padding: 12px 15px; font-family: monospace;">${escapeHtml(item.studentCode || "-")}</td>
            <td style="padding: 12px 15px; font-weight: 600;">${escapeHtml(item.studentName || "-")}</td>
            <td style="padding: 12px 15px;">${escapeHtml(item.fatherName || "-")}</td>
            <td style="padding: 12px 15px;">Class ${escapeHtml(item.className)}${item.stream ? " (" + escapeHtml(item.stream) + ")" : ""}</td>
            <td style="padding: 12px 15px;">${escapeHtml(item.section || "A")}</td>
            <td style="padding: 12px 15px;">${item.mobile ? `<a href="tel:${escapeHtml(item.mobile)}" style="color: #2563eb; font-weight: 700; text-decoration: none;">ðŸ“ž ${escapeHtml(item.mobile)}</a>` : "-"}</td>
        </tr>
    `).join("");

    if (mobile) {
        mobile.innerHTML = list.map(item => `
            <div class="reg-mobile-card">
                <div class="reg-mobile-card-header">
                    <div>
                        <div class="reg-mobile-title">${escapeHtml(item.studentName || "-")}</div>
                        <div class="reg-mobile-sub">Father: ${escapeHtml(item.fatherName || "-")} | Roll: <strong>${escapeHtml(item.rollNo || "-")}</strong></div>
                    </div>
                    <span style="background: #fee2e2; color: #dc2626; padding: 4px 10px; border-radius: 20px; font-weight: 700; font-size: 0.76rem;">Not Filled</span>
                </div>
                <div class="reg-mobile-grid">
                    <div>
                        <div class="reg-mobile-label">Student Code</div>
                        <div class="reg-mobile-val" style="font-family: monospace;">${escapeHtml(item.studentCode || "-")}</div>
                    </div>
                    <div>
                        <div class="reg-mobile-label">Class / Sec</div>
                        <div class="reg-mobile-val">Class ${escapeHtml(item.className)}-${escapeHtml(item.section || "A")} ${item.stream ? "(" + escapeHtml(item.stream) + ")" : ""}</div>
                    </div>
                </div>
                ${item.mobile ? `
                <div class="reg-mobile-actions">
                    <a href="tel:${escapeHtml(item.mobile)}" class="btn btn-primary" style="width: 100%; justify-content: center; text-decoration: none;">
                        ðŸ“ž Call ${escapeHtml(item.mobile)}
                    </a>
                </div>` : ""}
            </div>
        `).join("");
    }
}

async function handleExportNotFilledExcel() {
    const list = currentFilteredNotFilled;
    if (!list.length) {
        showToast("No pending (not-filled) students to export.", "info");
        return;
    }
    showLoader("Generating Not-Filled Registration Follow-up Excel...");
    try {
        const sess = document.getElementById("filterRegSession")?.value || "";
        const regSessLabel = toRegistrationSession(sess) || sess || "Active";
        const classVal = document.getElementById("filterRegClass")?.value || "All";
        const streamVal = document.getElementById("filterRegStream")?.value || "All";
        const columns = [
            { header: "Session", key: "academicYear", text: true, width: 11, align: "center" },
            { header: "Class", key: "className", text: true, width: 8, align: "center" },
            { header: "Stream", key: "stream", width: 12, align: "center" },
            { header: "Section", key: "section", width: 9, align: "center" },
            { header: "Roll No", key: "rollNo", text: true, width: 10, align: "center" },
            { header: "Student Code", key: "studentCode", text: true, width: 16, align: "center" },
            { header: "Student Name", key: "studentName", width: 24 },
            { header: "Father Name", key: "fatherName", width: 22 },
            { header: "Mother Name", key: "motherName", width: 22 },
            { header: "Mobile No", key: "mobile", text: true, width: 14, align: "center" }
        ];
        await exportStyledRegisterXlsx({
            title: `U.H.S. KAPARPURA â€” REGISTRATION NOT FILLED REPORT (${regSessLabel})`,
            subtitle: `Class: ${classVal} | Stream: ${streamVal} | Pending Students: ${list.length}`,
            sheetName: "Not Filled Students",
            fileName: `Registration_Not_Filled_${regSessLabel}_Class_${classVal}_${new Date().toISOString().slice(0, 10)}.xlsx`,
            columns,
            rows: list
        });
        showToast(`Exported ${list.length} pending students to Excel.`, "success");
    } catch (err) {
        console.error(err);
        showToast("Failed to export pending list: " + (err.message || err), "error");
    } finally {
        hideLoader();
    }
}

function renderTable(list) {
    const tbody = document.getElementById("regListTableBody");
    const mobileContainer = document.getElementById("regMobileCardList");
    if (!tbody) return;

    const isAdmin = isCurrentUserAdmin();

    if (list.length === 0) {
        tbody.innerHTML = `<tr><td colspan="9" style="text-align: center; padding: 30px; color: #94a3b8;">à¤•à¥‹à¤ˆ à¤ªà¤‚à¤œà¥€à¤¯à¤¨ à¤°à¤¿à¤•à¥‰à¤°à¥à¤¡ à¤¨à¤¹à¥€à¤‚ à¤®à¤¿à¤²à¤¾à¥¤ (No registrations found.)</td></tr>`;
        if (mobileContainer) {
            mobileContainer.innerHTML = `<div class="reg-mobile-card" style="text-align: center; padding: 30px; color: #94a3b8;">à¤•à¥‹à¤ˆ à¤ªà¤‚à¤œà¥€à¤¯à¤¨ à¤°à¤¿à¤•à¥‰à¤°à¥à¤¡ à¤¨à¤¹à¥€à¤‚ à¤®à¤¿à¤²à¤¾à¥¤ (No registrations found.)</div>`;
        }
        updateRegSelectionUi();
        return;
    }

    let desktopHtml = "";
    let mobileHtml = "";

    list.forEach(item => {
        const isChecked = selectedRegIds.has(item.regId);
        const isVerified = (item.status || "").toLowerCase() === "verified";
        const statusBadge = isVerified 
            ? `<span style="background: #d1fae5; color: #047857; padding: 4px 10px; border-radius: 20px; font-weight: 600; font-size: 0.8rem;">âœ“ Verified</span>`
            : `<span style="background: #fef3c7; color: #b45309; padding: 4px 10px; border-radius: 20px; font-weight: 600; font-size: 0.8rem;">â³ Pending</span>`;

        let formattedDate = item.timestamp ? new Date(item.timestamp).toLocaleDateString("en-IN") : "-";

        // Desktop Row HTML
        desktopHtml += `
            <tr style="border-bottom: 1px solid #f1f5f9;">
                <td style="padding: 12px 10px; text-align: center;">
                    <input type="checkbox" class="batch-chk reg-row-chk" data-regid="${escapeHtml(item.regId || '')}" ${isChecked ? "checked" : ""}>
                </td>
                <td style="padding: 12px 15px; font-weight: 700; color: #d97706;">${escapeHtml(item.regId || '-')}</td>
                <td style="padding: 12px 15px; font-weight: 600;">${escapeHtml(item.rollNo || '-')}</td>
                <td style="padding: 12px 15px; font-weight: 600;">
                    ${escapeHtml(item.studentName)}
                    <div style="font-size: 0.8rem; color: #64748b; font-weight: 400;">F: ${escapeHtml(item.fatherName)}</div>
                </td>
                <td style="padding: 12px 15px;">Class ${escapeHtml(item.className)} ${item.stream ? '(' + escapeHtml(item.stream) + ')' : ''}</td>
                <td style="padding: 12px 15px;">${item.mobile ? `<a href="tel:${escapeHtml(item.mobile)}" style="color: #2563eb; text-decoration: none;">${escapeHtml(item.mobile)}</a>` : '-'}</td>
                <td style="padding: 12px 15px; font-size: 0.85rem; color: #64748b;">${escapeHtml(formattedDate)}</td>
                <td style="padding: 12px 15px;">${statusBadge}</td>
                <td style="padding: 12px 15px; text-align: center; white-space: nowrap;">
                    <button type="button" class="btn btn-sm btn-open-detail" data-regid="${escapeHtml(item.regId)}" style="background: #e0f2fe; color: #0369a1; border: none; padding: 6px 12px; border-radius: 6px; font-weight: 600; cursor: pointer; margin-right: 4px;">ðŸ‘ï¸ Verify / Edit</button>
                    <button type="button" class="btn btn-sm btn-print-reg-direct" data-regid="${escapeHtml(item.regId)}" style="background: #e2e8f0; color: #1e293b; border: 1px solid #cbd5e1; padding: 6px 10px; border-radius: 6px; font-weight: 600; cursor: pointer; margin-right: 4px;" title="Print Form">ðŸ–¨ï¸</button>
                    ${isAdmin ? `<button type="button" class="btn btn-sm btn-delete-reg" data-regid="${escapeHtml(item.regId)}" data-name="${encodeURIComponent(item.studentName)}" style="background: #fee2e2; color: #dc2626; border: 1px solid #fca5a5; padding: 6px 10px; border-radius: 6px; font-weight: 600; cursor: pointer; margin-right: 4px;" title="Delete Registration & Drive Files (Admin Only)">ðŸ—‘ï¸</button>` : ''}
                    ${!isVerified ? `<button type="button" class="btn btn-sm btn-quick-verify" data-regid="${escapeHtml(item.regId)}" style="background: #10b981; color: white; border: none; padding: 6px 10px; border-radius: 6px; font-weight: 600; cursor: pointer;">âœ… Verify</button>` : ''}
                </td>
            </tr>
        `;

        // Mobile Card HTML
        mobileHtml += `
            <div class="reg-mobile-card">
                <div class="reg-mobile-card-header">
                    <div style="display: flex; align-items: flex-start; gap: 10px;">
                        <input type="checkbox" class="batch-chk reg-row-chk" data-regid="${escapeHtml(item.regId || '')}" ${isChecked ? "checked" : ""} style="margin-top: 3px;">
                        <div>
                            <div class="reg-mobile-title">${escapeHtml(item.studentName)}</div>
                            <div class="reg-mobile-sub">Father: ${escapeHtml(item.fatherName)} | Roll: <strong>${escapeHtml(item.rollNo || '-')}</strong></div>
                        </div>
                    </div>
                    <div>${statusBadge}</div>
                </div>

                <div class="reg-mobile-grid">
                    <div>
                        <div class="reg-mobile-label">Reg ID</div>
                        <div class="reg-mobile-val" style="color: #d97706;">${escapeHtml(item.regId || '-')}</div>
                    </div>
                    <div>
                        <div class="reg-mobile-label">Class & Stream</div>
                        <div class="reg-mobile-val">Class ${escapeHtml(item.className)} ${item.stream ? '(' + escapeHtml(item.stream) + ')' : ''}</div>
                    </div>
                    <div>
                        <div class="reg-mobile-label">Mobile</div>
                        <div class="reg-mobile-val">${item.mobile ? `<a href="tel:${escapeHtml(item.mobile)}" style="color: #2563eb; text-decoration: none;">ðŸ“ž ${escapeHtml(item.mobile)}</a>` : '-'}</div>
                    </div>
                    <div>
                        <div class="reg-mobile-label">Date</div>
                        <div class="reg-mobile-val">${escapeHtml(formattedDate)}</div>
                    </div>
                </div>

                <div class="reg-mobile-actions">
                    <button type="button" class="btn-open-detail" data-regid="${escapeHtml(item.regId)}" style="background: #e0f2fe; color: #0369a1;">
                        ðŸ‘ï¸ Verify / Edit
                    </button>
                    <button type="button" class="btn-print-reg-direct" data-regid="${escapeHtml(item.regId)}" style="background: #e2e8f0; color: #1e293b; max-width: 48px;" title="Print">
                        ðŸ–¨ï¸
                    </button>
                    ${isAdmin ? `
                    <button type="button" class="btn-delete-reg" data-regid="${escapeHtml(item.regId)}" data-name="${encodeURIComponent(item.studentName)}" style="background: #fee2e2; color: #dc2626; max-width: 48px;" title="Delete">
                        ðŸ—‘ï¸
                    </button>` : ''}
                    ${!isVerified ? `
                    <button type="button" class="btn-quick-verify" data-regid="${escapeHtml(item.regId)}" style="background: #10b981; color: white;">
                        âœ… Verify
                    </button>` : ''}
                </div>
            </div>
        `;
    });

    tbody.innerHTML = desktopHtml;
    if (mobileContainer) mobileContainer.innerHTML = mobileHtml;

    // Attach listeners to both desktop table and mobile cards
    document.querySelectorAll(".btn-open-detail").forEach(btn => {
        btn.addEventListener("click", () => openModal(btn.dataset.regid));
    });

    document.querySelectorAll(".btn-print-reg-direct").forEach(btn => {
        btn.addEventListener("click", () => {
            const regId = btn.dataset.regid;
            if (regId) {
                const matched = allRegistrations.find((r) => String(r.regId || "").trim() === String(regId).trim());
                const rtParam = matched?.receiptToken ? `&rt=${encodeURIComponent(matched.receiptToken)}` : "";
                window.open(`${getPublicSiteBaseUrl()}/registration-receipt.html?id=${encodeURIComponent(regId)}${rtParam}`, '_blank');
            }
        });
    });

    document.querySelectorAll(".btn-delete-reg").forEach(btn => {
        btn.addEventListener("click", () => handleDeleteRegistration(btn.dataset.regid, decodeURIComponent(btn.dataset.name || '')));
    });

    document.querySelectorAll(".reg-row-chk").forEach(cb => {
        cb.addEventListener("click", (e) => e.stopPropagation());
        cb.addEventListener("change", (e) => {
            const rid = e.target.dataset.regid;
            if (!rid) return;
            if (e.target.checked) selectedRegIds.add(rid);
            else selectedRegIds.delete(rid);
            // Sync duplicate checkbox (desktop <-> mobile)
            document.querySelectorAll(`.reg-row-chk[data-regid="${CSS.escape(rid)}"]`).forEach(other => {
                other.checked = e.target.checked;
            });
            updateRegSelectionUi();
        });
    });

    document.querySelectorAll(".btn-quick-verify").forEach(btn => {
        btn.addEventListener("click", () => quickVerify(btn.dataset.regid));
    });
    updateRegSelectionUi();
}

function updateModalNavControls() {
    const counter = document.getElementById("modalRegNavCounter");
    const prevBtn = document.getElementById("btnRegPrevRecord");
    const nextBtn = document.getElementById("btnRegNextRecord");
    const total = currentFilteredRegistrations.length;
    if (counter) {
        counter.textContent = total > 0 && currentModalIndex >= 0 ? `${currentModalIndex + 1} / ${total}` : "0 / 0";
    }
    if (prevBtn) prevBtn.disabled = currentModalIndex <= 0;
    if (nextBtn) nextBtn.disabled = currentModalIndex < 0 || currentModalIndex >= total - 1;
}

function navigateModalRecord(delta) {
    if (!currentFilteredRegistrations.length) return;
    const nextIdx = currentModalIndex + delta;
    if (nextIdx >= 0 && nextIdx < currentFilteredRegistrations.length) {
        openModal(currentFilteredRegistrations[nextIdx].regId);
    }
}

function openModal(regId) {
    const idxInFiltered = currentFilteredRegistrations.findIndex(r => r.regId === regId);
    currentModalIndex = idxInFiltered;
    const item = (idxInFiltered >= 0 ? currentFilteredRegistrations[idxInFiltered] : null) ||
        allRegistrations.find(r => r.regId === regId);
    if (!item) return;

    currentItem = item;
    pendingPhotoB64 = "";
    pendingPhotoDataUrl = "";
    pendingSignB64 = "";
    pendingSignDataUrl = "";

    const isVerified = (item.status || "").toLowerCase() === "verified";

    // Header Badges
    document.getElementById("modalStudentTitle").textContent = `${item.studentName} - à¤ªà¤‚à¤œà¥€à¤¯à¤¨ à¤¸à¤¤à¥à¤¯à¤¾à¤ªà¤¨`;
    const fallbackRegSess = toRegistrationSession(document.getElementById("filterRegSession")?.value || "") || "-";
    document.getElementById("modalRegIdBadge").textContent = item.regId || "-";
    document.getElementById("modalSessionBadge").textContent = item.academicSession || fallbackRegSess;
    
    const statusBadge = document.getElementById("modalStatusBadge");
    if (statusBadge) {
        statusBadge.textContent = isVerified ? "Verified (à¤¸à¤¤à¥à¤¯à¤¾à¤ªà¤¿à¤¤)" : "Pending (à¤²à¤‚à¤¬à¤¿à¤¤)";
        statusBadge.style.background = isVerified ? "#d1fae5" : "#fef3c7";
        statusBadge.style.color = isVerified ? "#047857" : "#92400e";
    }

    // Identifiers
    document.getElementById("modalRegId").value = item.regId || "";
    document.getElementById("modalRegIdDisplay").value = item.regId || "";
    document.getElementById("modalRollNo").value = item.rollNo || "";
    document.getElementById("modalClassStream").value = `Class ${item.className} ${item.stream ? '(' + item.stream + ')' : ''}`;
    document.getElementById("modalStudentCode").value = item.studentCode || "";

    const isSenior = parseInt(item.className, 10) >= 11;
    const streamWrap = document.getElementById("modalRegStreamWrap");
    const streamSel = document.getElementById("modalRegStream");
    if (streamWrap && streamSel) {
        streamWrap.style.display = isSenior ? "block" : "none";
        streamSel.value = item.stream || (isSenior ? "Science" : "");
    }
    const statusSel = document.getElementById("modalRegStatus");
    if (statusSel) {
        statusSel.value = isVerified ? "Verified" : "Pending";
    }

    // Section 1: Basic Details
    document.getElementById("modalStudentName").value = item.studentName || "";
    document.getElementById("modalFatherName").value = item.fatherName || "";
    document.getElementById("modalMotherName").value = item.motherName || "";

    let formattedDob = "";
    if (item.dob) {
        let raw = String(item.dob).trim();
        if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
            formattedDob = raw;
        } else if (raw.includes("/")) {
            const parts = raw.split("/");
            if (parts.length === 3) {
                if (parts[2].length === 4) formattedDob = `${parts[2]}-${parts[1].padStart(2, '0')}-${parts[0].padStart(2, '0')}`;
                else formattedDob = `${parts[0]}-${parts[1].padStart(2, '0')}-${parts[2].padStart(2, '0')}`;
            }
        } else if (raw.includes("T")) {
            try {
                const d = new Date(raw);
                if (!isNaN(d.getTime())) {
                    const ist = new Date(d.getTime() + (5.5 * 3600 * 1000));
                    const year = ist.getUTCFullYear();
                    const month = String(ist.getUTCMonth() + 1).padStart(2, '0');
                    const day = String(ist.getUTCDate()).padStart(2, '0');
                    formattedDob = `${year}-${month}-${day}`;
                }
            } catch(e) {}
        } else {
            try {
                const d = new Date(raw);
                if (!isNaN(d.getTime())) {
                    const year = d.getFullYear();
                    const month = String(d.getMonth() + 1).padStart(2, '0');
                    const day = String(d.getDate()).padStart(2, '0');
                    formattedDob = `${year}-${month}-${day}`;
                }
            } catch(e) {}
        }
    }
    document.getElementById("modalDob").value = formattedDob || item.dob || "";

    let g = String(item.gender || "").trim().toLowerCase();
    let gVal = "";
    if (g === "m" || g === "male" || g === "à¤ªà¥à¤°à¥à¤·" || g === "à¤ªà¥.") gVal = "Male";
    else if (g === "f" || g === "female" || g === "à¤®à¤¹à¤¿à¤²à¤¾" || g === "à¤®.") gVal = "Female";
    else if (g === "transgender" || g === "other" || g === "à¤¤à¥ƒà¤¤à¥€à¤¯ à¤²à¤¿à¤‚à¤—") gVal = "Transgender";
    else gVal = item.gender || "";
    if (document.getElementById("modalGender")) {
        document.getElementById("modalGender").value = gVal;
    }

    document.getElementById("modalAadhaar").value = item.aadhaar || "";
    document.getElementById("modalMobile").value = item.mobile || "";
    document.getElementById("modalEmail").value = item.email || "";

    // Section 2: Bank Details
    document.getElementById("modalBankName").value = item.bankName || "";
    document.getElementById("modalBankAccount").value = item.bankAccount || "";
    document.getElementById("modalBankIFSC").value = item.bankIFSC || "";

    // Section 3: Additional Details
    document.getElementById("modalApaarId").value = item.apaarId || "";
    document.getElementById("modalCaste").value = item.caste || "GEN";
    if (document.getElementById("modalReligion")) {
        document.getElementById("modalReligion").value = item.religion || "";
    }
    document.getElementById("modalMaritalStatus").value = item.maritalStatus || "Unmarried";
    if (document.getElementById("modalMedium")) {
        document.getElementById("modalMedium").value = item.medium || "Hindi";
    }
    document.getElementById("modalDifferentlyAbled").value = item.differentlyAbled || "No";
    document.getElementById("modalMark1").value = item.mark1 || "";
    document.getElementById("modalMark2").value = item.mark2 || "";

    // Section 4: Address Details
    document.getElementById("modalAddress").value = item.address || "";
    document.getElementById("modalTownCity").value = item.townCity || "";
    document.getElementById("modalDistrict").value = item.district || "Muzaffarpur";
    document.getElementById("modalPinCode").value = item.pinCode || "";

    // Section 5: Interactive Subject Dropdowns
    renderModalSubjectDropdowns(item.className, item.stream, item.subjects);

    // Section 6: Photo & Signature Previews + Teacher Replacement Studio
    renderModalMediaPreviews(item);

    refreshRegAadhaarBadge();
    refreshRegIfscBadge();
    updateModalNavControls();

    const modal = document.getElementById("regDetailModal");
    if (modal) {
        modal.style.display = "flex";
    }
}

function renderModalSubjectDropdowns(className, stream, currentSubjectsStr) {
    const grid = document.getElementById("modalSubjectGrid");
    const summaryText = document.getElementById("modalSubjectsSummaryText");
    const hiddenInput = document.getElementById("modalSubjects");
    if (!grid) return;

    const classNum = parseInt(className, 10);
    const existingSubs = String(currentSubjectsStr || "").split(",").map(s => s.trim()).filter(Boolean);
    const isSenior = (classNum >= 11);

    let html = "";

    if (!isSenior) {
        // Class 9 / 10
        const l1Options = ["Hindi", "Urdu", "Maithili", "Bengali"];
        const l2Options = ["Sanskrit", "Non-Hindi (NLH)", "Persian", "Arabic"];
        const optOptions = ["None", "Advance Mathematics", "Economics", "Commerce", "Music", "Home Science"];

        const curL1 = existingSubs.find(s => l1Options.includes(s)) || "Hindi";
        const curL2 = existingSubs.find(s => l2Options.includes(s)) || "Sanskrit";
        const curOpt = existingSubs.find(s => optOptions.includes(s) && s !== "None") || "None";

        html = `
            <div class="modal-compulsory-banner" style="grid-column: 1 / -1; background: #e0f2fe; border: 1px solid #bae6fd; padding: 10px 14px; border-radius: 8px; font-size: 0.82rem; color: #0369a1;">
                <strong>à¤…à¤¨à¤¿à¤µà¤¾à¤°à¥à¤¯ à¤µà¤¿à¤·à¤¯ (Compulsory Subjects):</strong> Mathematics, Science, Social Science, English (Fixed)
            </div>
            <div>
                <label style="font-size: 0.8rem; font-weight: 700; color: #334155; display: block; margin-bottom: 5px;">Language 1 (MIL) <span style="color:red">*</span></label>
                <select class="modal-sub-select" id="modalSubL1" style="width: 100%; padding: 8px 12px; border: 1px solid #cbd5e1; border-radius: 6px; font-weight: 600;">
                    ${l1Options.map(opt => `<option value="${opt}" ${opt === curL1 ? 'selected' : ''}>${opt}</option>`).join('')}
                </select>
            </div>
            <div>
                <label style="font-size: 0.8rem; font-weight: 700; color: #334155; display: block; margin-bottom: 5px;">Language 2 (SIL) <span style="color:red">*</span></label>
                <select class="modal-sub-select" id="modalSubL2" style="width: 100%; padding: 8px 12px; border: 1px solid #cbd5e1; border-radius: 6px; font-weight: 600;">
                    ${l2Options.map(opt => `<option value="${opt}" ${opt === curL2 ? 'selected' : ''}>${opt}</option>`).join('')}
                </select>
            </div>
            <div>
                <label style="font-size: 0.8rem; font-weight: 700; color: #334155; display: block; margin-bottom: 5px;">à¤à¤šà¥à¤›à¤¿à¤• à¤µà¤¿à¤·à¤¯ (Optional Subject)</label>
                <select class="modal-sub-select" id="modalSubOpt" style="width: 100%; padding: 8px 12px; border: 1px solid #cbd5e1; border-radius: 6px; font-weight: 600;">
                    ${optOptions.map(opt => `<option value="${opt}" ${opt === curOpt ? 'selected' : ''}>${opt}</option>`).join('')}
                </select>
            </div>
        `;
    } else {
        // Senior Secondary (Class 11 / 12)
        const l1Options = ["Hindi", "Urdu", "Maithili", "English"];
        const l2Options = ["English", "Hindi", "Urdu", "Sanskrit", "Maithili"];
        
        let e1Options = ["Physics", "Chemistry", "Mathematics", "Biology"];
        let e2Options = ["Chemistry", "Physics", "Mathematics", "Biology"];
        let e3Options = ["Mathematics", "Biology", "Physics", "Chemistry", "Agriculture", "Computer Science"];
        const streamClean = (stream || "Science").toLowerCase();

        if (streamClean.includes("art")) {
            const artsList = ["History", "Political Science", "Geography", "Economics", "Psychology", "Sociology", "Philosophy", "Home Science", "Music"];
            e1Options = artsList;
            e2Options = artsList;
            e3Options = artsList;
        } else if (streamClean.includes("comm")) {
            const commList = ["Business Studies", "Accountancy", "Entrepreneurship", "Economics", "Computer Science"];
            e1Options = commList;
            e2Options = commList;
            e3Options = commList;
        }

        const addOptions = ["None", "Mathematics", "Biology", "Computer Science", "Economics", "Home Science", "Music", "History", "Political Science", "Geography", "Psychology", "Sociology", "Physics", "Chemistry"];

        const curL1 = existingSubs[0] || "Hindi";
        const curL2 = existingSubs[1] || "English";
        const curE1 = existingSubs[2] || e1Options[0];
        const curE2 = existingSubs[3] || e2Options[1] || e2Options[0];
        const curE3 = existingSubs[4] || e3Options[2] || e3Options[0];
        const curAdd = existingSubs[5] || "None";

        html = `
            <div>
                <label style="font-size: 0.8rem; font-weight: 700; color: #334155; display: block; margin-bottom: 5px;">Compulsory Language 1 <span style="color:red">*</span></label>
                <select class="modal-sub-select" id="modalSubL1" style="width: 100%; padding: 8px 12px; border: 1px solid #cbd5e1; border-radius: 6px; font-weight: 600;">
                    ${l1Options.map(opt => `<option value="${opt}" ${opt === curL1 ? 'selected' : ''}>${opt}</option>`).join('')}
                </select>
            </div>
            <div>
                <label style="font-size: 0.8rem; font-weight: 700; color: #334155; display: block; margin-bottom: 5px;">Compulsory Language 2 <span style="color:red">*</span></label>
                <select class="modal-sub-select" id="modalSubL2" style="width: 100%; padding: 8px 12px; border: 1px solid #cbd5e1; border-radius: 6px; font-weight: 600;">
                    ${l2Options.map(opt => `<option value="${opt}" ${opt === curL2 ? 'selected' : ''}>${opt}</option>`).join('')}
                </select>
            </div>
            <div>
                <label style="font-size: 0.8rem; font-weight: 700; color: #334155; display: block; margin-bottom: 5px;">Elective Subject 1 <span style="color:red">*</span></label>
                <select class="modal-sub-select" id="modalSubE1" style="width: 100%; padding: 8px 12px; border: 1px solid #cbd5e1; border-radius: 6px; font-weight: 600;">
                    ${e1Options.map(opt => `<option value="${opt}" ${opt === curE1 ? 'selected' : ''}>${opt}</option>`).join('')}
                </select>
            </div>
            <div>
                <label style="font-size: 0.8rem; font-weight: 700; color: #334155; display: block; margin-bottom: 5px;">Elective Subject 2 <span style="color:red">*</span></label>
                <select class="modal-sub-select" id="modalSubE2" style="width: 100%; padding: 8px 12px; border: 1px solid #cbd5e1; border-radius: 6px; font-weight: 600;">
                    ${e2Options.map(opt => `<option value="${opt}" ${opt === curE2 ? 'selected' : ''}>${opt}</option>`).join('')}
                </select>
            </div>
            <div>
                <label style="font-size: 0.8rem; font-weight: 700; color: #334155; display: block; margin-bottom: 5px;">Elective Subject 3 <span style="color:red">*</span></label>
                <select class="modal-sub-select" id="modalSubE3" style="width: 100%; padding: 8px 12px; border: 1px solid #cbd5e1; border-radius: 6px; font-weight: 600;">
                    ${e3Options.map(opt => `<option value="${opt}" ${opt === curE3 ? 'selected' : ''}>${opt}</option>`).join('')}
                </select>
            </div>
            <div>
                <label style="font-size: 0.8rem; font-weight: 700; color: #334155; display: block; margin-bottom: 5px;">à¤…à¤¤à¤¿à¤°à¤¿à¤•à¥à¤¤ à¤µà¤¿à¤·à¤¯ (Additional Subject)</label>
                <select class="modal-sub-select" id="modalSubAdd" style="width: 100%; padding: 8px 12px; border: 1px solid #cbd5e1; border-radius: 6px; font-weight: 600;">
                    ${addOptions.map(opt => `<option value="${opt}" ${opt === curAdd ? 'selected' : ''}>${opt}</option>`).join('')}
                </select>
            </div>
        `;
    }

    grid.innerHTML = html;

    const syncSubjects = () => {
        let selected = [];
        if (!isSenior) {
            selected.push("Mathematics", "Science", "Social Science", "English");
            const l1 = document.getElementById("modalSubL1")?.value;
            const l2 = document.getElementById("modalSubL2")?.value;
            const opt = document.getElementById("modalSubOpt")?.value;
            if (l1) selected.push(l1);
            if (l2) selected.push(l2);
            if (opt && opt !== "None") selected.push(opt);
        } else {
            const l1 = document.getElementById("modalSubL1")?.value;
            const l2 = document.getElementById("modalSubL2")?.value;
            const e1 = document.getElementById("modalSubE1")?.value;
            const e2 = document.getElementById("modalSubE2")?.value;
            const e3 = document.getElementById("modalSubE3")?.value;
            const add = document.getElementById("modalSubAdd")?.value;
            [l1, l2, e1, e2, e3].forEach(s => { if (s && s !== "None") selected.push(s); });
            if (add && add !== "None") selected.push(add);
        }

        const joined = selected.join(", ");
        if (hiddenInput) hiddenInput.value = joined;
        if (summaryText) summaryText.textContent = joined || "-";
    };

    grid.querySelectorAll(".modal-sub-select").forEach(sel => {
        sel.addEventListener("change", syncSubjects);
    });

    syncSubjects();
}

function closeModal() {
    const modal = document.getElementById("regDetailModal");
    if (modal) {
        modal.style.display = "none";
    }
    currentItem = null;
    pendingPhotoB64 = "";
    pendingPhotoDataUrl = "";
    pendingSignB64 = "";
    pendingSignDataUrl = "";
}

async function quickVerify(regId) {
    if (!confirm(`à¤•à¥à¤¯à¤¾ à¤†à¤ª à¤°à¤œà¤¿à¤¸à¥à¤Ÿà¥à¤°à¥‡à¤¶à¤¨ à¤†à¤ˆà¤¡à¥€ ${regId} à¤•à¥‹ à¤¸à¤¤à¥à¤¯à¤¾à¤ªà¤¿à¤¤ (Verify) à¤•à¤°à¤¨à¤¾ à¤šà¤¾à¤¹à¤¤à¥‡ à¤¹à¥ˆà¤‚?`)) return;

    showLoader("à¤¸à¤¤à¥à¤¯à¤¾à¤ªà¤¿à¤¤ à¤•à¤¿à¤¯à¤¾ à¤œà¤¾ à¤°à¤¹à¤¾ à¤¹à¥ˆ...");
    try {
        const response = await apiRequest("registration.verify", {
            body: { regId: regId, status: "Verified" }
        });
        if (response && response.success) {
            showToast("à¤°à¤œà¤¿à¤¸à¥à¤Ÿà¥à¤°à¥‡à¤¶à¤¨ à¤¸à¤«à¤²à¤¤à¤¾à¤ªà¥‚à¤°à¥à¤µà¤• à¤¸à¤¤à¥à¤¯à¤¾à¤ªà¤¿à¤¤ à¤¹à¥à¤†!", "success");
            await loadRegistrations();
        } else {
            showToast(response?.error || "à¤¸à¤¤à¥à¤¯à¤¾à¤ªà¤¨ à¤®à¥‡à¤‚ à¤µà¤¿à¤«à¤²à¤¤à¤¾à¥¤", "error");
        }
    } catch(err) {
        showToast("à¤¸à¤°à¥à¤µà¤° à¤¤à¥à¤°à¥à¤Ÿà¤¿à¥¤", "error");
    } finally {
        hideLoader();
    }
}

async function handleDeleteRegistration(regId, studentName, isFromModal = false) {
    if (!isCurrentUserAdmin()) {
        showToast("à¤°à¤œà¤¿à¤¸à¥à¤Ÿà¥à¤°à¥‡à¤¶à¤¨ à¤¹à¤Ÿà¤¾à¤¨à¥‡ à¤•à¥€ à¤…à¤¨à¥à¤®à¤¤à¤¿ à¤•à¥‡à¤µà¤² à¤à¤¡à¤®à¤¿à¤¨ (Admin) à¤•à¥‹ à¤¹à¥ˆà¥¤", "error");
        return;
    }
    if (!regId) return;
    const displayName = studentName || regId;
    const confirmMsg = `à¤•à¥à¤¯à¤¾ à¤†à¤ª à¤µà¤¾à¤•à¤ˆ à¤›à¤¾à¤¤à¥à¤° "${displayName}" (ID: ${regId}) à¤•à¤¾ à¤°à¤œà¤¿à¤¸à¥à¤Ÿà¥à¤°à¥‡à¤¶à¤¨ à¤¹à¤Ÿà¤¾à¤¨à¤¾ à¤šà¤¾à¤¹à¤¤à¥‡ à¤¹à¥ˆà¤‚?\n\nâš ï¸ à¤‡à¤¸ à¤•à¥à¤°à¤¿à¤¯à¤¾ à¤¸à¥‡:\n1. à¤›à¤¾à¤¤à¥à¤° à¤•à¤¾ à¤°à¤œà¤¿à¤¸à¥à¤Ÿà¥à¤°à¥‡à¤¶à¤¨ à¤°à¤¿à¤•à¥‰à¤°à¥à¤¡ à¤¹à¤Ÿ à¤œà¤¾à¤à¤—à¤¾à¥¤\n2. Google Drive à¤¸à¥‡ à¤›à¤¾à¤¤à¥à¤° à¤•à¤¾ à¤«à¥‹à¤Ÿà¥‹ à¤à¤µà¤‚ à¤¹à¤¸à¥à¤¤à¤¾à¤•à¥à¤·à¤° Trashed/à¤¹à¤Ÿà¤¾ à¤¦à¤¿à¤¯à¤¾ à¤œà¤¾à¤à¤—à¤¾à¥¤\n3. à¤›à¤¾à¤¤à¥à¤° à¤¨à¤ à¤¸à¤¿à¤°à¥‡ à¤¸à¥‡ à¤¬à¤¿à¤¨à¤¾ à¤•à¤¿à¤¸à¥€ à¤¡à¥à¤ªà¥à¤²à¤¿à¤•à¥‡à¤Ÿ à¤¸à¤®à¤¸à¥à¤¯à¤¾ à¤•à¥‡ à¤«à¥‰à¤°à¥à¤® à¤ªà¥à¤¨à¤ƒ à¤­à¤° à¤¸à¤•à¥‡à¤—à¤¾à¥¤`;
    if (!confirm(confirmMsg)) return;

    showLoader("à¤°à¤œà¤¿à¤¸à¥à¤Ÿà¥à¤°à¥‡à¤¶à¤¨ à¤à¤µà¤‚ à¤¸à¤‚à¤¬à¤‚à¤§à¤¿à¤¤ à¤¡à¥à¤°à¤¾à¤‡à¤µ à¤«à¤¾à¤‡à¤²à¥‡à¤‚ à¤¹à¤Ÿà¤¾à¤ˆ à¤œà¤¾ à¤°à¤¹à¥€ à¤¹à¥ˆà¤‚...");
    try {
        const response = await apiRequest("registration.delete", {
            body: { regId: regId }
        });
        if (response && response.success) {
            showToast(response.message || "à¤°à¤œà¤¿à¤¸à¥à¤Ÿà¥à¤°à¥‡à¤¶à¤¨ à¤¸à¤«à¤²à¤¤à¤¾à¤ªà¥‚à¤°à¥à¤µà¤• à¤¹à¤Ÿà¤¾à¤¯à¤¾ à¤—à¤¯à¤¾!", "success");
            if (isFromModal) closeModal();
            await loadRegistrations();
        } else {
            showToast(response?.error || "à¤¹à¤Ÿà¤¾à¤¨à¥‡ à¤®à¥‡à¤‚ à¤µà¤¿à¤«à¤²à¤¤à¤¾à¥¤", "error");
        }
    } catch(err) {
        console.error(err);
        showToast("à¤¸à¤°à¥à¤µà¤° à¤¤à¥à¤°à¥à¤Ÿà¤¿: " + (err.message || "à¤¹à¤Ÿà¤¾à¤¨à¥‡ à¤®à¥‡à¤‚ à¤¤à¥à¤°à¥à¤Ÿà¤¿à¥¤"), "error");
    } finally {
        hideLoader();
    }
}

async function handleCleanupDuplicates() {
    if (!isCurrentUserAdmin()) {
        showToast("à¤¡à¥à¤ªà¥à¤²à¤¿à¤•à¥‡à¤Ÿ à¤«à¤¾à¤‡à¤²à¥‹à¤‚ à¤•à¥€ à¤¸à¤«à¤¾à¤ˆ à¤•à¥€ à¤…à¤¨à¥à¤®à¤¤à¤¿ à¤•à¥‡à¤µà¤² à¤à¤¡à¤®à¤¿à¤¨ (Admin) à¤•à¥‹ à¤¹à¥ˆà¥¤", "error");
        return;
    }
    const confirmMsg = `à¤•à¥à¤¯à¤¾ à¤†à¤ª Google Drive à¤•à¥‡ Registration à¤«à¥‹à¤²à¥à¤¡à¤° à¤®à¥‡à¤‚ à¤®à¥Œà¤œà¥‚à¤¦ à¤¸à¤­à¥€ à¤›à¤¾à¤¤à¥à¤°à¥‹à¤‚ à¤•à¥‡ à¤ªà¥à¤°à¤¾à¤¨à¥‡/à¤¡à¥à¤ªà¥à¤²à¤¿à¤•à¥‡à¤Ÿ à¤«à¥‹à¤Ÿà¥‹ à¤à¤µà¤‚ à¤¹à¤¸à¥à¤¤à¤¾à¤•à¥à¤·à¤° à¤•à¥‹ à¤¸à¤¾à¤«à¤¼ (Clean) à¤•à¤°à¤¨à¤¾ à¤šà¤¾à¤¹à¤¤à¥‡ à¤¹à¥ˆà¤‚?\n\nâœ“ à¤ªà¥à¤°à¤¤à¥à¤¯à¥‡à¤• à¤›à¤¾à¤¤à¥à¤° à¤•à¤¾ à¤•à¥‡à¤µà¤² à¤¨à¤µà¥€à¤¨à¤¤à¤® (latest) à¤«à¥‹à¤Ÿà¥‹ à¤à¤µà¤‚ à¤¹à¤¸à¥à¤¤à¤¾à¤•à¥à¤·à¤° à¤¸à¥à¤°à¤•à¥à¤·à¤¿à¤¤ à¤°à¤¹à¥‡à¤—à¤¾à¥¤\nâœ“ à¤ªà¥à¤°à¤¾à¤¨à¥‡ à¤¡à¥à¤ªà¥à¤²à¤¿à¤•à¥‡à¤Ÿ à¤«à¤¾à¤‡à¤²à¥‹à¤‚ à¤•à¥‹ à¤¸à¥à¤µà¤¤à¤ƒ Trash à¤•à¤° à¤¦à¤¿à¤¯à¤¾ à¤œà¤¾à¤à¤—à¤¾à¥¤`;
    if (!confirm(confirmMsg)) return;

    const cleanupBtn = document.getElementById("btnCleanupDuplicates");
    const cleanupBtnText = document.getElementById("cleanupBtnText");
    if (cleanupBtnText) cleanupBtnText.textContent = "à¤¸à¤«à¤¼à¤¾à¤ˆ à¤œà¤¾à¤°à¥€ à¤¹à¥ˆ...";
    if (cleanupBtn) cleanupBtn.disabled = true;

    showLoader("Google Drive à¤®à¥‡à¤‚ à¤¡à¥à¤ªà¥à¤²à¤¿à¤•à¥‡à¤Ÿ à¤«à¥‹à¤Ÿà¥‹/à¤¹à¤¸à¥à¤¤à¤¾à¤•à¥à¤·à¤° à¤•à¥€ à¤œà¤¾à¤‚à¤š à¤à¤µà¤‚ à¤¸à¤«à¤¼à¤¾à¤ˆ à¤•à¥€ à¤œà¤¾ à¤°à¤¹à¥€ à¤¹à¥ˆ...");
    try {
        const response = await apiRequest("registration.cleanupDriveDuplicates", {
            body: {}
        });
        if (response && response.success) {
            const count = response.trashedCount || 0;
            if (count > 0) {
                showToast(`à¤¸à¤«à¤¼à¤¾à¤ˆ à¤ªà¥‚à¤°à¥à¤£: ${count} à¤¡à¥à¤ªà¥à¤²à¤¿à¤•à¥‡à¤Ÿ à¤«à¤¾à¤‡à¤²à¥‡à¤‚ Trash à¤®à¥‡à¤‚ à¤¸à¥à¤¥à¤¾à¤¨à¤¾à¤‚à¤¤à¤°à¤¿à¤¤ à¤•à¤° à¤¦à¥€ à¤—à¤ˆà¤‚à¥¤`, "success");
            } else {
                showToast("à¤¸à¤­à¥€ à¤›à¤¾à¤¤à¥à¤°à¥‹à¤‚ à¤•à¥‡ à¤«à¥‹à¤Ÿà¥‹ à¤à¤µà¤‚ à¤¹à¤¸à¥à¤¤à¤¾à¤•à¥à¤·à¤° à¤ªà¤¹à¤²à¥‡ à¤¸à¥‡ à¤¹à¥€ à¤…à¤¦à¥à¤µà¤¿à¤¤à¥€à¤¯ (Unique) à¤¹à¥ˆà¤‚à¥¤ à¤•à¥‹à¤ˆ à¤¡à¥à¤ªà¥à¤²à¤¿à¤•à¥‡à¤Ÿ à¤¨à¤¹à¥€à¤‚ à¤®à¤¿à¤²à¤¾à¥¤", "info");
            }
        } else {
            showToast(response?.error || response?.message || "à¤¡à¥à¤ªà¥à¤²à¤¿à¤•à¥‡à¤Ÿ à¤¸à¤«à¤¼à¤¾à¤ˆ à¤®à¥‡à¤‚ à¤¤à¥à¤°à¥à¤Ÿà¤¿ à¤†à¤ˆà¥¤", "error");
        }
    } catch(err) {
        console.error(err);
        showToast("à¤¸à¤°à¥à¤µà¤° à¤¤à¥à¤°à¥à¤Ÿà¤¿: " + (err.message || "à¤¡à¥à¤ªà¥à¤²à¤¿à¤•à¥‡à¤Ÿ à¤¸à¤«à¤¼à¤¾à¤ˆ à¤µà¤¿à¤«à¤²à¥¤"), "error");
    } finally {
        if (cleanupBtnText) cleanupBtnText.textContent = "Clean Duplicates";
        if (cleanupBtn) cleanupBtn.disabled = false;
        hideLoader();
    }
}

async function handleRepairBrokenMedia() {
    if (!isCurrentUserAdmin()) {
        showToast("Only Admin / HM can repair registration media links.", "error");
        return;
    }
    const ok = confirm("Scan all registration records and Google Drive files to:\n\n1. Restore accidentally trashed photos/signatures\n2. Relink moved or newer Drive files automatically\n3. Fix 'Anyone with link can view' sharing permissions?\n\nContinue?");
    if (!ok) return;

    const btn = document.getElementById("btnRepairRegMedia");
    const btnText = document.getElementById("repairMediaBtnText");
    if (btn) btn.disabled = true;
    if (btnText) btnText.textContent = "Repairing...";

    showLoader("Scanning Google Drive & repairing broken photo/signature links...");
    try {
        const res = await apiRequest("registration.repairMedia", { body: {} });
        if (res && res.success) {
            const missingList = Array.isArray(res.stillMissing) ? res.stillMissing : [];
            const summary = `Checked ${res.checkedRows} records:\nâ€¢ Restored from Trash: ${res.restoredCount}\nâ€¢ Relinked: ${res.relinkedCount}\nâ€¢ Permissions Fixed: ${res.permissionsFixed}\nâ€¢ Still Permanently Missing: ${missingList.length}`;
            showToast(res.message || "Media repair complete.", missingList.length ? "warning" : "success");
            if (missingList.length > 0) {
                const sample = missingList.slice(0, 12).map(m => `${m.regId} (${m.studentName} - ${m.missing})`).join("\n");
                alert(`${summary}\n\nPlease re-upload via "Change Photo / Change Sign" for:\n${sample}${missingList.length > 12 ? `\n...and ${missingList.length - 12} more` : ""}`);
            } else {
                alert(summary);
            }
            await loadRegistrations();
        } else {
            showToast(res?.error || res?.message || "Media repair failed.", "error");
        }
    } catch (err) {
        console.error(err);
        showToast("Server error during media repair.", "error");
    } finally {
        if (btn) btn.disabled = false;
        if (btnText) btnText.textContent = "Repair Photos";
        hideLoader();
    }
}

async function saveModalChanges({ advanceNext = false } = {}) {
    const regId = document.getElementById("modalRegId").value;
    if (!regId) return;

    const aadhaarVal = document.getElementById("modalAadhaar").value.trim();
    if (aadhaarVal && !Verhoeff.validate(aadhaarVal)) {
        showToast("Invalid Aadhaar number (checksum failed)!", "error");
        return;
    }

    const nextIdxAfterSave = currentModalIndex + 1;
    const nextItem = advanceNext && nextIdxAfterSave < currentFilteredRegistrations.length
        ? currentFilteredRegistrations[nextIdxAfterSave]
        : null;

    showLoader(pendingPhotoB64 || pendingSignB64 ? "Uploading updated media & saving..." : "Saving registration verification...");

    const isSenior = parseInt(currentItem?.className || "", 10) >= 11;
    const streamSelVal = document.getElementById("modalRegStream")?.value || "";
    const selectedStatus = document.getElementById("modalRegStatus")?.value || "Verified";

    const payload = {
        regId: regId,
        status: selectedStatus,
        stream: isSenior ? streamSelVal : (currentItem?.stream || ""),
        studentName: document.getElementById("modalStudentName").value.trim().toUpperCase(),
        fatherName: document.getElementById("modalFatherName").value.trim().toUpperCase(),
        motherName: document.getElementById("modalMotherName").value.trim().toUpperCase(),
        dob: document.getElementById("modalDob").value,
        gender: document.getElementById("modalGender") ? document.getElementById("modalGender").value : "",
        aadhaar: aadhaarVal,
        mobile: document.getElementById("modalMobile").value.trim(),
        email: document.getElementById("modalEmail").value.trim(),
        bankName: document.getElementById("modalBankName").value.trim(),
        bankAccount: document.getElementById("modalBankAccount").value.trim(),
        bankIFSC: document.getElementById("modalBankIFSC").value.trim().toUpperCase(),
        apaarId: document.getElementById("modalApaarId").value.trim(),
        caste: document.getElementById("modalCaste").value,
        religion: document.getElementById("modalReligion") ? document.getElementById("modalReligion").value : "",
        medium: document.getElementById("modalMedium") ? document.getElementById("modalMedium").value : "Hindi",
        maritalStatus: document.getElementById("modalMaritalStatus").value,
        differentlyAbled: document.getElementById("modalDifferentlyAbled").value,
        mark1: document.getElementById("modalMark1").value.trim(),
        mark2: document.getElementById("modalMark2").value.trim(),
        address: document.getElementById("modalAddress").value.trim(),
        townCity: document.getElementById("modalTownCity").value.trim(),
        district: document.getElementById("modalDistrict").value.trim(),
        pinCode: document.getElementById("modalPinCode").value.trim(),
        subjects: document.getElementById("modalSubjects").value.trim()
    };

    if (pendingPhotoB64) payload.photoBase64 = pendingPhotoB64;
    if (pendingSignB64) payload.signatureBase64 = pendingSignB64;

    try {
        const response = await apiRequest("registration.verify", {
            body: payload
        });
        if (response && response.success) {
            const idx = allRegistrations.findIndex(r => r.regId === regId);
            if (idx !== -1) {
                Object.assign(allRegistrations[idx], payload, {
                    photoUrl: response.photoUrl || allRegistrations[idx].photoUrl,
                    signatureUrl: response.signatureUrl || allRegistrations[idx].signatureUrl
                });
            }
            recomputeTopStats();
            renderClassStreamSummary();
            applyFilters();

            showToast("Saved & updated successfully!", "success");
            if (nextItem) {
                openModal(nextItem.regId);
            } else {
                closeModal();
                if (advanceNext) {
                    showToast("Reached the end of the filtered list.", "info");
                }
            }
        } else {
            showToast(response?.error || "Save failed.", "error");
        }
    } catch (err) {
        console.error(err);
        showToast("Server error while saving.", "error");
    } finally {
        hideLoader();
    }
}

async function handleExportRegistrationsExcel() {
    const list = currentFilteredRegistrations.length > 0 ? currentFilteredRegistrations : allRegistrations;
    if (!list.length) {
        showToast("No registration records available to export.", "warning");
        return;
    }

    showLoader("Generating styled Excel (.xlsx) register...");
    try {
        const classVal = document.getElementById("filterRegClass")?.value || "All";
        const streamVal = document.getElementById("filterRegStream")?.value || "All";
        const statusVal = document.getElementById("filterRegStatus")?.value || "All";
        const dateStr = new Date().toLocaleDateString("en-IN");

        const columns = [
            { header: "Reg ID", key: "regId", text: true, width: 18, align: "center" },
            { header: "Session", key: "academicSession", text: true, width: 11, align: "center" },
            { header: "Class", key: "className", text: true, width: 8, align: "center" },
            { header: "Stream", key: "stream", width: 11, align: "center" },
            { header: "Roll No", key: "rollNo", text: true, width: 10, align: "center" },
            { header: "Student Code", key: "studentCode", text: true, width: 15, align: "center" },
            { header: "Student Name", key: "studentName", width: 22 },
            { header: "Father Name", key: "fatherName", width: 22 },
            { header: "Mother Name", key: "motherName", width: 20 },
            { header: "DOB", key: "dob", text: true, width: 12, align: "center" },
            { header: "Gender", key: "gender", width: 10, align: "center" },
            { header: "Aadhaar No", key: "aadhaar", text: true, width: 15, align: "center" },
            { header: "Mobile No", key: "mobile", text: true, width: 13, align: "center" },
            { header: "Email", key: "email", width: 24 },
            { header: "Caste", key: "caste", width: 9, align: "center" },
            { header: "Religion", key: "religion", width: 10, align: "center" },
            { header: "Medium", key: "medium", width: 10, align: "center" },
            { header: "APAAR ID", key: "apaarId", text: true, width: 15, align: "center" },
            { header: "Bank Name", key: "bankName", width: 22 },
            { header: "Bank Account", key: "bankAccount", text: true, width: 20 },
            { header: "Bank IFSC", key: "bankIFSC", text: true, width: 14, align: "center" },
            { header: "Address", key: "address", width: 26, wrap: true },
            { header: "Town/City", key: "townCity", width: 15 },
            { header: "District", key: "district", width: 14 },
            { header: "Pin Code", key: "pinCode", text: true, width: 10, align: "center" },
            { header: "Subjects Offered", key: "subjectsText", width: 32, wrap: true },
            { header: "Status", key: "status", width: 11, align: "center" },
            { header: "Submitted On", key: "submittedOn", text: true, width: 13, align: "center" }
        ];

        const rows = list.map((item) => ({
            ...item,
            dob: normalizeDateForInput(item.dob) || item.dob || "",
            subjectsText: Array.isArray(item.subjects) ? item.subjects.join(", ") : String(item.subjects || ""),
            submittedOn: item.timestamp ? new Date(item.timestamp).toLocaleDateString("en-IN") : ""
        }));

        await exportStyledRegisterXlsx({
            title: "U.H.S. KAPARPURA, KANTI, MUZAFFARPUR â€” BSEB REGISTRATION REGISTER",
            subtitle: `Class: ${classVal} | Stream: ${streamVal} | Status: ${statusVal} | Total Records: ${rows.length} | Exported on ${dateStr}`,
            sheetName: "Registrations",
            fileName: `Registration_Register_Class_${classVal}_${new Date().toISOString().slice(0, 10)}.xlsx`,
            columns,
            rows
        });
        showToast(`Exported ${rows.length} registration records to Excel (.xlsx).`, "success");
    } catch (err) {
        console.error(err);
        showToast("Failed to export Excel: " + (err.message || err), "error");
    } finally {
        hideLoader();
    }
}

// â”€â”€ Batch Print Engine â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

function resolveDirectCdnUrl(url) {
    if (!url) return '';
    if (url.startsWith('data:') || url.startsWith('blob:')) return url;
    const match = url.match(/id=([a-zA-Z0-9_-]+)/) || url.match(/\/d\/([a-zA-Z0-9_-]+)/);
    if (match) return `https://lh3.googleusercontent.com/d/${match[1]}`;
    return url;
}

function formatReceiptDate(dobStr) {
    if (!dobStr) return '-';
    let raw = String(dobStr).trim();
    if (/^\d{2}\/\d{2}\/\d{4}$/.test(raw)) return raw;
    if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
        const parts = raw.split('-');
        return `${parts[2]}/${parts[1]}/${parts[0]}`;
    }
    if (raw.includes('T')) {
        const dt = new Date(raw);
        if (!isNaN(dt.getTime())) {
            const ist = new Date(dt.getTime() + (5.5 * 3600 * 1000));
            const day = String(ist.getUTCDate()).padStart(2, '0');
            const month = String(ist.getUTCMonth() + 1).padStart(2, '0');
            const year = ist.getUTCFullYear();
            return `${day}/${month}/${year}`;
        }
    }
    const dateRegex = /([a-zA-Z]{3}) (\d{1,2}) (\d{4})/;
    const match = raw.match(dateRegex);
    if (match) {
        const months = {Jan:'01',Feb:'02',Mar:'03',Apr:'04',May:'05',Jun:'06',Jul:'07',Aug:'08',Sep:'09',Oct:'10',Nov:'11',Dec:'12'};
        return `${match[2].padStart(2, '0')}/${months[match[1]] || '01'}/${match[3]}`;
    }
    return raw;
}

function formatReceiptGender(g) {
    let raw = String(g || '').trim();
    let lower = raw.toLowerCase();
    if (lower === 'm' || lower.startsWith('male') || lower.startsWith('boy') || raw === 'à¤ªà¥à¤°à¥à¤·' || raw === 'à¤ªà¥.') return 'Male (à¤ªà¥à¤°à¥à¤·)';
    if (lower === 'f' || lower.startsWith('female') || lower.startsWith('girl') || raw === 'à¤®à¤¹à¤¿à¤²à¤¾' || raw === 'à¤®.') return 'Female (à¤®à¤¹à¤¿à¤²à¤¾)';
    if (lower === 'transgender' || lower === 'other' || raw === 'à¤¤à¥ƒà¤¤à¥€à¤¯ à¤²à¤¿à¤‚à¤—') return 'Transgender (à¤¤à¥ƒà¤¤à¥€à¤¯ à¤²à¤¿à¤‚à¤—)';
    return raw || 'Not Specified';
}

function renderReceiptSubjectsHtml(subjects, className) {
    const classNum = parseInt(className, 10);
    const subjectsList = Array.isArray(subjects)
        ? subjects
        : String(subjects || "").split(",").map(s => s.trim()).filter(Boolean);

    let html = '';
    if (classNum === 9 || classNum === 10) {
        const compulsory = ["Mathematics", "Science", "Social Science", "English"];
        compulsory.forEach(sub => {
            html += `<tr><td>à¤…à¤¨à¤¿à¤µà¤¾à¤°à¥à¤¯ (Compulsory)</td><td style="text-align:left; padding-left:12px;">${escapeHtml(sub)}</td><td>100</td></tr>`;
        });

        subjectsList.forEach(sub => {
            if (!compulsory.includes(sub)) {
                html += `<tr><td>à¤­à¤¾à¤·à¤¾ / à¤à¤šà¥à¤›à¤¿à¤• (Language/Opt)</td><td style="text-align:left; padding-left:12px;">${escapeHtml(sub)}</td><td>100</td></tr>`;
            }
        });
    } else {
        subjectsList.forEach((sub, idx) => {
            let grp = 'à¤à¤šà¥à¤›à¤¿à¤• (Elective)';
            if (idx === 0) grp = 'à¤…à¤¨à¤¿à¤µà¤¾à¤°à¥à¤¯ à¤­à¤¾à¤·à¤¾ 1 (MIL)';
            else if (idx === 1) grp = 'à¤…à¤¨à¤¿à¤µà¤¾à¤°à¥à¤¯ à¤­à¤¾à¤·à¤¾ 2 (SIL)';
            else if (idx >= 5) grp = 'à¤…à¤¤à¤¿à¤°à¤¿à¤•à¥à¤¤ à¤µà¤¿à¤·à¤¯ (Additional)';
            html += `<tr><td>${grp}</td><td style="text-align:left; padding-left:12px;">${escapeHtml(sub)}</td><td>100</td></tr>`;
        });
    }

    if (!html) {
        html = `<tr><td colspan="3" style="color:#64748b; padding:10px;">à¤•à¥‹à¤ˆ à¤µà¤¿à¤·à¤¯ à¤¦à¤°à¥à¤œ à¤¨à¤¹à¥€à¤‚ à¤¹à¥ˆà¥¤</td></tr>`;
    }
    return html;
}

function generateRegistrationReceiptPageHtml(data) {
    const isSenior = parseInt(data.className, 10) >= 11;
    const bsebCode = isSenior ? '31445' : '51375';
    const streamDisplay = data.stream || (isSenior ? 'General' : 'Matric General');
    const classDisplay = data.className ? `Class ${data.className}` : '-';
    const formattedDob = formatReceiptDate(data.dob);
    const genderDisplay = formatReceiptGender(data.gender);
    const fullAddress = [data.address, data.townCity, data.district, data.pinCode ? `PIN: ${data.pinCode}` : ''].filter(Boolean).join(', ') || '-';
    const subjectsTableRows = renderReceiptSubjectsHtml(data.subjects, data.className);

    const photoSrc = resolveDirectCdnUrl(data.photoUrl);
    const signSrc = resolveDirectCdnUrl(data.signatureUrl);

    return `
    <div class="page-wrap">
        <div class="receipt-body">
            <!-- Board Header -->
            <div class="rc-header">
                <div class="rc-board-hi">à¤¬à¤¿à¤¹à¤¾à¤° à¤µà¤¿à¤¦à¥à¤¯à¤¾à¤²à¤¯ à¤ªà¤°à¥€à¤•à¥à¤·à¤¾ à¤¸à¤®à¤¿à¤¤à¤¿, à¤ªà¤Ÿà¤¨à¤¾</div>
                <div class="rc-board-en">BIHAR SCHOOL EXAMINATION BOARD, PATNA</div>
                <div class="rc-school-name">à¤‰à¤šà¥à¤š à¤®à¤¾à¤§à¥à¤¯à¤®à¤¿à¤• à¤µà¤¿à¤¦à¥à¤¯à¤¾à¤²à¤¯ à¤•à¤ªà¤°à¤ªà¥à¤°à¤¾, à¤•à¤¾à¤à¤Ÿà¥€, à¤®à¥à¤œà¤«à¥à¤«à¤°à¤ªà¥à¤°</div>
                <div class="rc-doc-title">à¤ªà¤‚à¤œà¥€à¤¯à¤¨ à¤…à¤¨à¥à¤®à¤¤à¤¿-à¤¸à¤¹-à¤†à¤µà¥‡à¤¦à¤¨ à¤ªà¥à¤°à¤ªà¤¤à¥à¤° à¤°à¤¸à¥€à¤¦ (Registration Application Receipt)</div>
            </div>

            <!-- Meta Strip -->
            <div class="rc-meta-strip">
                <div class="rc-meta-item">
                    UDISE: <strong>10140616812</strong> | BSEB Code: <strong>${bsebCode}</strong>
                </div>
                <div class="rc-meta-item">
                    à¤¸à¤¤à¥à¤° (Session): <strong>${escapeHtml(data.academicSession || toRegistrationSession(document.getElementById("filterRegSession")?.value || "") || "-")}</strong>
                </div>
                <div class="rc-meta-item">
                    à¤ªà¤‚à¤œà¥€à¤¯à¤¨ à¤†à¤ˆà¤¡à¥€: <span class="reg-id-badge">${escapeHtml(data.regId || '-')}</span>
                </div>
            </div>

            <!-- Top Profile Grid (Info + Photo Corner) -->
            <div style="display: flex; gap: 10px; align-items: stretch; margin-bottom: 4px;">
                <div style="flex: 1;">
                    <div class="sec-title">1. à¤µà¤¿à¤¦à¥à¤¯à¤¾à¤°à¥à¤¥à¥€ à¤•à¤¾ à¤µà¥à¤¯à¤•à¥à¤¤à¤¿à¤—à¤¤ à¤µà¤¿à¤µà¤°à¤£ (Personal Details)</div>
                    <table class="data-table">
                        <tr>
                            <td class="lbl">à¤›à¤¾à¤¤à¥à¤° à¤•à¥‹à¤¡ (Student Code)</td>
                            <td class="val-bold">${escapeHtml(data.studentCode || '-')}</td>
                            <td class="lbl">à¤•à¥à¤°à¤®à¤¾à¤‚à¤• (Roll No.)</td>
                            <td class="val-bold">${escapeHtml(data.rollNo || '-')}</td>
                        </tr>
                        <tr>
                            <td class="lbl">à¤•à¤•à¥à¤·à¤¾ (Class)</td>
                            <td class="val-bold">${escapeHtml(classDisplay)}</td>
                            <td class="lbl">à¤¸à¤‚à¤•à¤¾à¤¯ (Stream/Faculty)</td>
                            <td class="val-bold">${escapeHtml(streamDisplay)}</td>
                        </tr>
                        <tr>
                            <td class="lbl">à¤µà¤¿à¤¦à¥à¤¯à¤¾à¤°à¥à¤¥à¥€ à¤•à¤¾ à¤¨à¤¾à¤® (Name)</td>
                            <td class="val-bold" colspan="3" style="text-transform: uppercase;">${escapeHtml(data.studentName || '-')}</td>
                        </tr>
                        <tr>
                            <td class="lbl">à¤ªà¤¿à¤¤à¤¾ à¤•à¤¾ à¤¨à¤¾à¤® (Father's Name)</td>
                            <td class="val" colspan="3" style="text-transform: uppercase;">${escapeHtml(data.fatherName || '-')}</td>
                        </tr>
                        <tr>
                            <td class="lbl">à¤®à¤¾à¤¤à¤¾ à¤•à¤¾ à¤¨à¤¾à¤® (Mother's Name)</td>
                            <td class="val" colspan="3" style="text-transform: uppercase;">${escapeHtml(data.motherName || '-')}</td>
                        </tr>
                        <tr>
                            <td class="lbl">à¤œà¤¨à¥à¤® à¤¤à¤¿à¤¥à¤¿ (DOB)</td>
                            <td class="val-bold">${escapeHtml(formattedDob)}</td>
                            <td class="lbl">à¤²à¤¿à¤‚à¤— (Gender)</td>
                            <td class="val">${escapeHtml(genderDisplay)}</td>
                        </tr>
                        <tr>
                            <td class="lbl">à¤†à¤§à¤¾à¤° à¤¸à¤‚à¤–à¥à¤¯à¤¾ (Aadhaar No.)</td>
                            <td class="val-bold">${escapeHtml(data.aadhaar || '-')}</td>
                            <td class="lbl">à¤®à¥‹à¤¬à¤¾à¤‡à¤² (Mobile No.)</td>
                            <td class="val-bold">${escapeHtml(data.mobile || '-')}</td>
                        </tr>
                    </table>
                </div>

                <!-- Photo & Signature Box -->
                <div class="photo-sign-block" style="width: 38mm; flex-shrink: 0; justify-content: flex-start; padding-top: 18px;">
                    <div class="photo-frame">
                        ${photoSrc ? `<img src="${photoSrc}" referrerpolicy="no-referrer" alt="Photo" onerror="this.style.display='none'">` : `<div style="color: #94a3b8; font-size: 6pt;">No Photo</div>`}
                    </div>
                    <div style="font-size: 6.5pt; color: #64748b; font-weight: 700; text-align: center;">PHOTO (3cm Ã— 3.5cm)</div>
                    
                    <div class="sign-frame" style="margin-top: 4px;">
                        ${signSrc ? `<img src="${signSrc}" referrerpolicy="no-referrer" alt="Signature" onerror="this.style.display='none'">` : `<div style="color: #94a3b8; font-size: 6pt;">No Sign</div>`}
                    </div>
                    <div style="font-size: 6.5pt; color: #64748b; font-weight: 700; text-align: center;">SIGNATURE (3.5cm Ã— 1cm)</div>
                </div>
            </div>

            <!-- Contact & Additional Details -->
            <div class="cols-2">
                <div>
                    <div class="sec-title">2. à¤¬à¥ˆà¤‚à¤• à¤à¤µà¤‚ à¤…à¤¤à¤¿à¤°à¤¿à¤•à¥à¤¤ à¤µà¤¿à¤µà¤°à¤£ (Bank & Identifiers)</div>
                    <table class="data-table">
                        <tr>
                            <td class="lbl">à¤¬à¥ˆà¤‚à¤• à¤•à¤¾ à¤¨à¤¾à¤® (Bank)</td>
                            <td class="val">${escapeHtml(data.bankName || '-')}</td>
                        </tr>
                        <tr>
                            <td class="lbl">à¤–à¤¾à¤¤à¤¾ à¤¸à¤‚à¤–à¥à¤¯à¤¾ (A/C No.)</td>
                            <td class="val-bold">${escapeHtml(data.bankAccount || '-')}</td>
                        </tr>
                        <tr>
                            <td class="lbl">IFSC à¤•à¥‹à¤¡</td>
                            <td class="val-bold">${escapeHtml(data.bankIFSC || '-')}</td>
                        </tr>
                        <tr>
                            <td class="lbl">APAAR ID</td>
                            <td class="val">${escapeHtml(data.apaarId || '-')}</td>
                        </tr>
                        <tr>
                            <td class="lbl">à¤ˆà¤®à¥‡à¤² (Email)</td>
                            <td class="val">${escapeHtml(data.email || '-')}</td>
                        </tr>
                    </table>
                </div>

                <div>
                    <div class="sec-title">3. à¤¸à¤¾à¤®à¤¾à¤œà¤¿à¤• à¤à¤µà¤‚ à¤…à¤¨à¥à¤¯ à¤µà¤¿à¤µà¤°à¤£ (Social & Address)</div>
                    <table class="data-table">
                        <tr>
                            <td class="lbl">à¤•à¥‹à¤Ÿà¤¿ / à¤§à¤°à¥à¤® (Category/Rel.)</td>
                            <td class="val">${escapeHtml(data.caste || '-')} / ${escapeHtml(data.religion || '-')}</td>
                        </tr>
                        <tr>
                            <td class="lbl">à¤®à¤¾à¤§à¥à¤¯à¤® / à¤µà¥ˆà¤µà¤¾à¤¹à¤¿à¤• à¤¸à¥à¤¥à¤¿à¤¤à¤¿</td>
                            <td class="val">${escapeHtml(data.medium || 'Hindi')} / ${escapeHtml(data.maritalStatus || '-')}</td>
                        </tr>
                        <tr>
                            <td class="lbl">à¤ªà¤¹à¤šà¤¾à¤¨ à¤šà¤¿à¤¹à¥à¤¨ 1 (Mark 1)</td>
                            <td class="val">${escapeHtml(data.mark1 || '-')}</td>
                        </tr>
                        <tr>
                            <td class="lbl">à¤ªà¤¹à¤šà¤¾à¤¨ à¤šà¤¿à¤¹à¥à¤¨ 2 (Mark 2)</td>
                            <td class="val">${escapeHtml(data.mark2 || '-')}</td>
                        </tr>
                        <tr>
                            <td class="lbl">à¤¸à¥à¤¥à¤¾à¤¯à¥€ à¤ªà¤¤à¤¾ (Address)</td>
                            <td class="val">${escapeHtml(fullAddress)}</td>
                        </tr>
                    </table>
                </div>
            </div>

            <!-- Subjects Offered Section -->
            <div class="sec-title">4. à¤šà¤¯à¤¨à¤¿à¤¤ à¤µà¤¿à¤·à¤¯ à¤¸à¤®à¥‚à¤¹ (Subjects Offered for Board Examination)</div>
            <table class="sub-table">
                <thead>
                    <tr>
                        <th style="width: 25%;">à¤µà¤¿à¤·à¤¯ à¤µà¤°à¥à¤— (Subject Group)</th>
                        <th style="width: 50%; text-align: left; padding-left: 12px;">à¤µà¤¿à¤·à¤¯ à¤•à¤¾ à¤¨à¤¾à¤® (Subject Name)</th>
                        <th style="width: 25%;">à¤ªà¥‚à¤°à¥à¤£à¤¾à¤‚à¤• (Total Marks)</th>
                    </tr>
                </thead>
                <tbody>
                    ${subjectsTableRows}
                </tbody>
            </table>

            <!-- Notice & Instructions -->
            <div class="decl-box">
                <strong>ðŸ“¢ à¤˜à¥‹à¤·à¤£à¤¾ à¤à¤µà¤‚ à¤®à¤¹à¤¤à¥à¤µà¤ªà¥‚à¤°à¥à¤£ à¤¨à¤¿à¤°à¥à¤¦à¥‡à¤¶:</strong><br>
                1. à¤ªà¥à¤°à¤®à¤¾à¤£à¤¿à¤¤ à¤•à¤¿à¤¯à¤¾ à¤œà¤¾à¤¤à¤¾ à¤¹à¥ˆ à¤•à¤¿ à¤‰à¤ªà¤°à¥à¤¯à¥à¤•à¥à¤¤ à¤¸à¤­à¥€ à¤µà¤¿à¤µà¤°à¤£ à¤®à¥‡à¤°à¥‡ à¤¦à¥à¤µà¤¾à¤°à¤¾ à¤¦à¤¿à¤ à¤—à¤ à¤®à¥‚à¤² à¤…à¤­à¤¿à¤²à¥‡à¤–à¥‹à¤‚ à¤•à¥‡ à¤…à¤¨à¥à¤¸à¤¾à¤° à¤¸à¤¤à¥à¤¯ à¤à¤µà¤‚ à¤¸à¤¹à¥€ à¤¹à¥ˆà¤‚à¥¤<br>
                2. à¤µà¤¿à¤¦à¥à¤¯à¤¾à¤°à¥à¤¥à¥€ à¤‡à¤¸ à¤°à¤¸à¥€à¤¦ à¤•à¥€ <strong>à¤¹à¤¸à¥à¤¤à¤¾à¤•à¥à¤·à¤°à¤¿à¤¤ à¤ªà¥à¤°à¤¤à¤¿</strong> à¤†à¤§à¤¾à¤° à¤•à¤¾à¤°à¥à¤¡ à¤à¤µà¤‚ à¤¬à¥ˆà¤‚à¤• à¤ªà¤¾à¤¸à¤¬à¥à¤• à¤•à¥€ à¤›à¤¾à¤¯à¤¾à¤ªà¥à¤°à¤¤à¤¿ à¤•à¥‡ à¤¸à¤¾à¤¥ <strong>à¤ªà¤‚à¤œà¥€à¤¯à¤¨ à¤ªà¥à¤°à¤­à¤¾à¤°à¥€ à¤¶à¤¿à¤•à¥à¤·à¤•</strong> à¤•à¥‡ à¤ªà¤¾à¤¸ à¤œà¤®à¤¾ à¤•à¤°à¥‡à¤‚à¥¤
            </div>

            <!-- Signature Row with Handsome 52px clearance -->
            <div class="sig-row">
                <div class="sig-item">
                    <div class="sig-space"></div>
                    <div class="sig-line">à¤›à¤¾à¤¤à¥à¤° / à¤›à¤¾à¤¤à¥à¤°à¤¾ à¤•à¤¾ à¤¹à¤¸à¥à¤¤à¤¾à¤•à¥à¤·à¤°<br>(Student Signature)</div>
                </div>
                <div class="sig-item">
                    <div class="sig-space"></div>
                    <div class="sig-line">à¤®à¤¾à¤¤à¤¾ / à¤ªà¤¿à¤¤à¤¾ à¤•à¤¾ à¤¹à¤¸à¥à¤¤à¤¾à¤•à¥à¤·à¤°<br>(Parent Signature)</div>
                </div>
                <div class="sig-item">
                    <div class="sig-space"></div>
                    <div class="sig-line">à¤ªà¤‚à¤œà¥€à¤¯à¤¨ à¤ªà¥à¤°à¤­à¤¾à¤°à¥€ à¤•à¥‡ à¤¹à¤¸à¥à¤¤à¤¾à¤•à¥à¤·à¤°<br>(Registration In-Charge)</div>
                </div>
                <div class="sig-item">
                    <div class="sig-space"></div>
                    <div class="sig-line">à¤ªà¥à¤°à¤§à¤¾à¤¨à¤¾à¤§à¥à¤¯à¤¾à¤ªà¤• à¤•à¥‡ à¤¹à¤¸à¥à¤¤à¤¾à¤•à¥à¤·à¤° à¤à¤µà¤‚ à¤®à¥à¤¹à¤°<br>(Principal Seal & Signature)</div>
                </div>
            </div>
        </div>
    </div>
    `;
}

function handlePrintAllRegistrations(list) {
    const targets = (list && list.length > 0) ? list : allRegistrations;
    if (!targets || targets.length === 0) {
        showToast("à¤ªà¥à¤°à¤¿à¤‚à¤Ÿ à¤•à¤°à¤¨à¥‡ à¤•à¥‡ à¤²à¤¿à¤ à¤•à¥‹à¤ˆ à¤ªà¤‚à¤œà¥€à¤¯à¤¨ à¤°à¤¿à¤•à¥‰à¤°à¥à¤¡ à¤¨à¤¹à¥€à¤‚ à¤®à¤¿à¤²à¤¾à¥¤ (No registrations available to print.)", "warning");
        return;
    }

    // Sort students: Class -> Stream -> Roll No
    const sorted = [...targets].sort((a, b) => {
        const classA = parseInt(a.className, 10) || 0;
        const classB = parseInt(b.className, 10) || 0;
        if (classA !== classB) return classA - classB;

        const streamOrder = { "science": 1, "arts": 2, "commerce": 3 };
        const stA = streamOrder[String(a.stream || "").toLowerCase()] || 99;
        const stB = streamOrder[String(b.stream || "").toLowerCase()] || 99;
        if (stA !== stB) return stA - stB;

        const rollA = parseInt(String(a.rollNo || "").replace(/\D/g, ""), 10) || 0;
        const rollB = parseInt(String(b.rollNo || "").replace(/\D/g, ""), 10) || 0;
        return rollA - rollB;
    });

    const printWindow = window.open('', '_blank');
    if (!printWindow) {
        showToast("à¤ªà¥‰à¤ª-à¤…à¤ª à¤¬à¥à¤²à¥‰à¤• à¤¹à¥‹ à¤—à¤¯à¤¾ à¤¹à¥ˆà¥¤ à¤•à¥ƒà¤ªà¤¯à¤¾ à¤¬à¥à¤°à¤¾à¤‰à¤œà¤¼à¤° à¤®à¥‡à¤‚ à¤ªà¥‰à¤ª-à¤…à¤ª à¤•à¥€ à¤…à¤¨à¥à¤®à¤¤à¤¿ à¤¦à¥‡à¤‚à¥¤ (Pop-up blocked.)", "error");
        return;
    }

    let pagesHtml = "";
    sorted.forEach(student => {
        pagesHtml += generateRegistrationReceiptPageHtml(student);
    });

    const docTitle = `Registration_Receipts_Batch_${sorted.length}_Students`;

    printWindow.document.write(`
        <!DOCTYPE html>
        <html lang="hi">
        <head>
            <meta charset="UTF-8">
            <meta name="viewport" content="width=device-width, initial-scale=1.0">
            <title>${docTitle}</title>
            <style>
                * { box-sizing: border-box; margin: 0; padding: 0; }
                @page {
                    size: A4 portrait;
                    margin: 4mm 6mm 4mm 6mm;
                }
                body {
                    background: #334155;
                    font-family: 'Segoe UI', -apple-system, BlinkMacSystemFont, Roboto, Arial, sans-serif;
                    padding: 16px 8px;
                    color: #0f172a;
                    -webkit-print-color-adjust: exact !important;
                    print-color-adjust: exact !important;
                    font-size: 8pt;
                    line-height: 1.2;
                }
                .action-bar {
                    background: #0f172a;
                    color: #fff;
                    display: flex;
                    gap: 12px;
                    justify-content: space-between;
                    align-items: center;
                    padding: 12px 24px;
                    position: sticky;
                    top: 0;
                    z-index: 9999;
                    box-shadow: 0 4px 12px rgba(0,0,0,0.3);
                    border-radius: 8px;
                    max-width: 210mm;
                    margin: 0 auto 20px auto;
                }
                .action-bar-title {
                    font-size: 0.95rem;
                    font-weight: 700;
                    display: flex;
                    align-items: center;
                    gap: 8px;
                }
                .action-bar button {
                    border: none;
                    cursor: pointer;
                    border-radius: 6px;
                    padding: 8px 18px;
                    font-size: 0.85rem;
                    font-weight: 700;
                    display: inline-flex;
                    align-items: center;
                    gap: 6px;
                    transition: all 0.2s;
                }
                .btn-print { background: #d97706; color: #fff; }
                .btn-print:hover { background: #b45309; }
                .btn-close { background: #475569; color: #f8fafc; }
                .btn-close:hover { background: #64748b; }

                .page-wrap {
                    width: 210mm;
                    max-width: 100%;
                    margin: 0 auto 24px auto;
                    background: #fff;
                    box-shadow: 0 10px 30px rgba(0,0,0,0.25);
                    border-radius: 6px;
                    overflow: hidden;
                    position: relative;
                    page-break-inside: avoid;
                    break-inside: avoid;
                }

                .receipt-body {
                    padding: 5mm 8mm 3mm 8mm;
                    position: relative;
                    background-color: #fff;
                    background-image: url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='280' height='130' viewBox='0 0 280 130'><text x='50%' y='50%' fill='rgba(0,0,0,0.026)' font-size='12' font-family='sans-serif' font-weight='bold' text-anchor='middle' transform='rotate(-22 140 65)'>à¤‰.à¤®à¤¾.à¤µà¤¿. à¤•à¤ªà¤°à¤ªà¥à¤°à¤¾, à¤•à¤¾à¤à¤Ÿà¥€, à¤®à¥à¤œà¤«à¥à¤«à¤°à¤ªà¥à¤°</text></svg>");
                    background-repeat: repeat;
                }

                .rc-header {
                    text-align: center;
                    border-bottom: 2px solid #0f172a;
                    padding-bottom: 4px;
                    margin-bottom: 5px;
                }
                .rc-board-hi {
                    font-size: 13.5pt;
                    color: #1e3a8a;
                    font-weight: 800;
                    line-height: 1.15;
                }
                .rc-board-en {
                    font-size: 9pt;
                    color: #b45309;
                    font-weight: 700;
                    margin-top: 1px;
                }
                .rc-school-name {
                    font-size: 10.5pt;
                    color: #0f172a;
                    font-weight: 800;
                    margin-top: 2px;
                }
                .rc-doc-title {
                    display: inline-block;
                    background: #f1f5f9;
                    border: 1px solid #cbd5e1;
                    border-radius: 14px;
                    padding: 2px 14px;
                    font-size: 8pt;
                    font-weight: 800;
                    color: #0f172a;
                    margin-top: 3px;
                    text-transform: uppercase;
                    letter-spacing: 0.4px;
                }
                .rc-meta-strip {
                    display: flex;
                    justify-content: space-between;
                    align-items: center;
                    background: #f8fafc;
                    border: 1px solid #cbd5e1;
                    border-radius: 4px;
                    padding: 3px 8px;
                    margin-bottom: 4px;
                    font-size: 7.5pt;
                }
                .rc-meta-item strong { color: #0f172a; }
                .reg-id-badge {
                    background: #fef3c7;
                    border: 1px dashed #d97706;
                    color: #92400e;
                    font-weight: 800;
                    font-size: 9.5pt;
                    padding: 1px 8px;
                    border-radius: 4px;
                    letter-spacing: 0.8px;
                }
                .sec-title {
                    background: #f1f5f9;
                    color: #1e3a8a;
                    font-weight: 800;
                    font-size: 7.5pt;
                    padding: 2px 6px;
                    border-left: 3px solid #d97706;
                    margin-top: 4px;
                    margin-bottom: 2px;
                    text-transform: uppercase;
                    letter-spacing: 0.3px;
                }
                table.data-table {
                    width: 100%;
                    border-collapse: collapse;
                    margin-bottom: 2px;
                    font-size: 7.2pt;
                }
                table.data-table td {
                    border: 1px solid #cbd5e1;
                    padding: 2px 4px;
                    vertical-align: middle;
                }
                table.data-table td.lbl {
                    font-weight: 700;
                    background: #f8fafc;
                    color: #334155;
                    width: 22%;
                    white-space: nowrap;
                }
                table.data-table td.val {
                    color: #0f172a;
                    font-weight: 600;
                }
                table.data-table td.val-bold {
                    color: #0f172a;
                    font-weight: 800;
                }
                table.sub-table {
                    width: 100%;
                    border-collapse: collapse;
                    margin-bottom: 3px;
                    font-size: 7.2pt;
                    text-align: center;
                }
                table.sub-table th {
                    background: #1e3a8a;
                    color: #fff;
                    padding: 2.5px 4px;
                    font-weight: 700;
                    border: 1px solid #1e3a8a;
                    font-size: 7.2pt;
                }
                table.sub-table td {
                    border: 1px solid #cbd5e1;
                    padding: 2.2px 4px;
                    font-weight: 600;
                }
                .cols-2 {
                    display: grid;
                    grid-template-columns: 1fr 1fr;
                    gap: 6px;
                }
                .photo-sign-block {
                    display: flex;
                    flex-direction: column;
                    align-items: center;
                    justify-content: flex-start;
                    gap: 3px;
                }
                .photo-frame {
                    width: 27mm;
                    height: 32mm;
                    border: 1.2px solid #0f172a;
                    border-radius: 3px;
                    overflow: hidden;
                    background: #f8fafc;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                }
                .photo-frame img {
                    width: 100%;
                    height: 100%;
                    object-fit: cover;
                    display: block;
                }
                .sign-frame {
                    width: 32mm;
                    height: 9mm;
                    border: 1px solid #0f172a;
                    border-radius: 2px;
                    overflow: hidden;
                    background: #fff;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                }
                .sign-frame img {
                    max-width: 100%;
                    max-height: 100%;
                    object-fit: contain;
                    display: block;
                }
                .decl-box {
                    border: 1px solid #cbd5e1;
                    background: #fffbeb;
                    border-radius: 4px;
                    padding: 3px 8px;
                    font-size: 6.8pt;
                    line-height: 1.25;
                    color: #92400e;
                    margin-top: 3px;
                    margin-bottom: 4px;
                }
                .sig-row {
                    display: flex;
                    justify-content: space-between;
                    align-items: flex-end;
                    margin-top: 12px;
                    margin-bottom: 2px;
                    font-size: 7pt;
                    font-weight: 700;
                    text-align: center;
                }
                .sig-item {
                    width: 23%;
                    display: flex;
                    flex-direction: column;
                    justify-content: flex-end;
                }
                .sig-space {
                    height: 52px;
                }
                .sig-line {
                    border-top: 1.2px solid #0f172a;
                    padding-top: 3px;
                    font-size: 6.8pt;
                    line-height: 1.25;
                }

                @media print {
                    html, body {
                        background: #fff !important;
                        padding: 0 !important;
                        margin: 0 !important;
                        width: 210mm !important;
                        height: auto !important;
                        min-height: 100% !important;
                        overflow: visible !important;
                    }
                    .action-bar { display: none !important; }
                    .page-wrap {
                        box-shadow: none !important;
                        border-radius: 0 !important;
                        width: 100% !important;
                        max-width: 100% !important;
                        margin: 0 !important;
                        padding: 0 !important;
                        page-break-inside: avoid !important;
                        break-inside: avoid !important;
                        page-break-after: always !important;
                        break-after: page !important;
                        height: 295mm !important;
                        max-height: 295mm !important;
                        overflow: hidden !important;
                    }
                    .page-wrap:last-child {
                        page-break-after: auto !important;
                        break-after: auto !important;
                    }
                    .receipt-body {
                        padding: 4mm 6mm 2mm 6mm !important;
                    }
                    .data-table, .sub-table, .sig-row, .decl-box, .photo-sign-block {
                        page-break-inside: avoid !important;
                    }
                }
            </style>
        </head>
        <body>
            <div class="action-bar">
                <div class="action-bar-title">
                    <span>ðŸ“„</span>
                    <span>à¤›à¤¾à¤¤à¥à¤° à¤ªà¤‚à¤œà¥€à¤¯à¤¨ à¤ªà¥à¤°à¤ªà¤¤à¥à¤° à¤¬à¥ˆà¤š à¤ªà¥à¤°à¤¿à¤‚à¤Ÿ (Batch Registration Print) &bull; <strong>${sorted.length} à¤µà¤¿à¤¦à¥à¤¯à¤¾à¤°à¥à¤¥à¥€</strong></span>
                </div>
                <div style="display: flex; gap: 10px;">
                    <button class="btn-print" onclick="window.print()">ðŸ–¨ï¸ à¤¸à¤­à¥€ à¤ªà¥à¤°à¤¿à¤‚à¤Ÿ à¤•à¤°à¥‡à¤‚ (Print All ${sorted.length})</button>
                    <button class="btn-close" onclick="window.close()">âœ• à¤¬à¤‚à¤¦ à¤•à¤°à¥‡à¤‚ (Close)</button>
                </div>
            </div>
            ${pagesHtml}
        </body>
        </html>
    `);

    printWindow.document.close();
    printWindow.focus();
}

window.handlePrintAllRegistrationsDirect = () => handlePrintAllRegistrations(getSelectedOrFilteredRegistrations());

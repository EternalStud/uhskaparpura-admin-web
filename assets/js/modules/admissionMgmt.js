"use strict";

import { renderNavbar } from "../../../components/navbar.js?t=202612191430";
import { showToast } from "../../../components/toast.js";
import { hideLoader, showLoader } from "../../../components/loader.js?t=202612191430";
import { apiRequest } from "../../../services/api.js?t=202612191430";
import { getSession } from "../../../services/session.js";
import { populateSessionSelect } from "../../../services/academicYear.js?t=202612191430";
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
} from "./adminMediaStudio.js?t=202612191430";

let allAdmissions = [];
let currentFilteredAdmissions = [];
const selectedAdmIds = new Set();
let classWiseStats = {};
let currentModalIndex = -1;
let currentItem = null;
let currentQuickVerifyAppId = "";
let pendingPhotoB64 = "";
let pendingPhotoDataUrl = "";
let pendingSignB64 = "";
let pendingSignDataUrl = "";

let refreshStudentAadhaarBadge = () => {};
let refreshParentAadhaarBadge = () => {};
let refreshIfscBadge = () => {};

function getTodayLocalIsoDate() {
    const now = new Date();
    const yyyy = now.getFullYear();
    const mm = String(now.getMonth() + 1).padStart(2, "0");
    const dd = String(now.getDate()).padStart(2, "0");
    return `${yyyy}-${mm}-${dd}`;
}

function formatDisplayDate(isoVal) {
    const norm = normalizeDateForInput(isoVal);
    if (!norm) return "";
    const m = norm.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return norm;
    return `${m[3]}/${m[2]}/${m[1]}`;
}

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

export async function initAdmissionMgmtView() {
    renderNavbar(document.querySelector("#navbar-admission-mgmt"));

    const filterSession = document.getElementById("filterAdmSession");
    const filterClass = document.getElementById("filterAdmClass");
    const filterStream = document.getElementById("filterAdmStream");
    const filterStatus = document.getElementById("filterAdmStatus");
    const searchInput = document.getElementById("searchAdmInput");
    const btnRefresh = document.getElementById("btnRefreshAdmList");
    const btnExportExcel = document.getElementById("btnExportAdmExcel");
    const btnPrintAll = document.getElementById("btnPrintAllAdm");

    let sessionSyncPromise = Promise.resolve(null);
    let initialSession = "";
    if (filterSession) {
        sessionSyncPromise = populateSessionSelect(filterSession);
        initialSession = filterSession.value || "";
        filterSession.addEventListener("change", () => {
            selectedAdmIds.clear();
            loadAdmissions(false);
        });
    }
    if (filterClass) filterClass.addEventListener("change", () => { renderClassWiseStats(classWiseStats); applyFilters(); });
    if (filterStream) filterStream.addEventListener("change", applyFilters);
    if (filterStatus) filterStatus.addEventListener("change", applyFilters);
    if (searchInput) searchInput.addEventListener("input", applyFilters);
    if (btnRefresh) btnRefresh.addEventListener("click", () => loadAdmissions(true));
    if (btnExportExcel) btnExportExcel.addEventListener("click", handleExportAdmissionsExcel);
    if (btnPrintAll) btnPrintAll.addEventListener("click", () => handlePrintAllAdmissions(getSelectedOrFilteredAdmissions()));

    document.getElementById("chkAdmSelectAll")?.addEventListener("change", (e) => toggleAllVisibleAdmSelection(e.target.checked));
    document.getElementById("chkAdmSelectAllMobile")?.addEventListener("change", (e) => toggleAllVisibleAdmSelection(e.target.checked));
    document.getElementById("btnAdmClearSelection")?.addEventListener("click", () => toggleAllVisibleAdmSelection(false));

    // Modal header & navigation listeners
    document.getElementById("btnCloseAdmModal")?.addEventListener("click", closeModal);
    document.getElementById("btnCancelAdmModal")?.addEventListener("click", closeModal);
    document.getElementById("btnAdmPrevRecord")?.addEventListener("click", () => navigateModalRecord(-1));
    document.getElementById("btnAdmNextRecord")?.addEventListener("click", () => navigateModalRecord(1));

    // Quick Verify modal listeners
    document.getElementById("btnCloseQvModal")?.addEventListener("click", closeQuickVerifyModal);
    document.getElementById("btnCancelQvModal")?.addEventListener("click", closeQuickVerifyModal);
    document.getElementById("btnQvOpenFullModal")?.addEventListener("click", () => {
        const appId = currentQuickVerifyAppId || document.getElementById("qvAdmAppId")?.value || "";
        closeQuickVerifyModal();
        if (appId) openModal(appId);
    });
    document.getElementById("quickVerifyAdmForm")?.addEventListener("submit", submitQuickVerify);

    // Auto-switch Pending -> Verified when teacher enters an Admission No. in full modal
    document.getElementById("modalAdmNumber")?.addEventListener("input", (e) => {
        const val = String(e.target.value || "").trim();
        const statusSel = document.getElementById("modalAdmStatus");
        const dateInp = document.getElementById("modalAdmDate");
        const wasPending = !currentItem || String(currentItem.status || "").toLowerCase() !== "verified";
        if (val && wasPending && statusSel && statusSel.value === "Pending") {
            statusSel.value = "Verified";
            if (dateInp && !dateInp.value) dateInp.value = getTodayLocalIsoDate();
        }
    });
    document.getElementById("modalAdmStatus")?.addEventListener("change", (e) => {
        const dateInp = document.getElementById("modalAdmDate");
        if (e.target.value === "Verified" && dateInp && !dateInp.value) {
            dateInp.value = getTodayLocalIsoDate();
        }
    });

    document.getElementById("btnAdmModalPrintReceipt")?.addEventListener("click", () => {
        const appId = document.getElementById("modalAdmAppId")?.value;
        if (appId) {
            const matched = allAdmissions.find((a) => String(a.applicationId || "").trim() === String(appId).trim());
            const rtParam = matched?.receiptToken ? `&rt=${encodeURIComponent(matched.receiptToken)}` : "";
            window.open(`${getPublicSiteBaseUrl()}/admission-receipt.html?id=${encodeURIComponent(appId)}${rtParam}`, "_blank");
        } else {
            showToast("Application ID not found.", "error");
        }
    });

    const btnModalDelete = document.getElementById("btnAdmModalDelete");
    if (btnModalDelete) {
        if (!isCurrentUserAdmin()) {
            btnModalDelete.style.display = "none";
        } else {
            btnModalDelete.style.display = "inline-flex";
            btnModalDelete.addEventListener("click", () => {
                const appId = document.getElementById("modalAdmAppId")?.value;
                const studentName = document.getElementById("modalAdmStudentName")?.value || appId;
                if (appId) handleDeleteAdmission(appId, studentName, true);
            });
        }
    }

    // Live Aadhaar & IFSC validation helpers inside modal
    refreshStudentAadhaarBadge = wireLiveAadhaarBadge(
        document.getElementById("modalAdmAadhaar"),
        document.getElementById("badgeAdmAadhaar")
    );
    refreshParentAadhaarBadge = wireLiveAadhaarBadge(
        document.getElementById("modalAdmParentAadhaar"),
        document.getElementById("badgeAdmParentAadhaar")
    );
    refreshIfscBadge = wireLiveIfscAutoFill(
        document.getElementById("modalAdmBankIFSC"),
        document.getElementById("modalAdmBankName"),
        document.getElementById("badgeAdmIFSC")
    );

    // Media upload + Crop Studio + Lightbox wiring (NO Draw Signature Pad)
    wireMediaControls();

    // Form submit & Save & Next
    const verifyForm = document.getElementById("verifyAdmForm");
    if (verifyForm) {
        verifyForm.addEventListener("submit", (e) => {
            e.preventDefault();
            void saveModalChanges({ advanceNext: false });
        });
    }
    document.getElementById("btnAdmSaveAndNext")?.addEventListener("click", () => {
        if (verifyForm && !verifyForm.reportValidity()) return;
        void saveModalChanges({ advanceNext: true });
    });

    await loadAdmissions(false);
    sessionSyncPromise.then(() => {
        if (filterSession && filterSession.value && filterSession.value !== initialSession) {
            void loadAdmissions(false);
        }
    }).catch(() => {});
}

function wireMediaControls() {
    const photoFile = document.getElementById("admPhotoFileInput");
    const photoCam = document.getElementById("admPhotoCamInput");
    const signFile = document.getElementById("admSignFileInput");
    const signCam = document.getElementById("admSignCamInput");

    document.getElementById("btnAdmChangePhoto")?.addEventListener("click", () => photoFile?.click());
    document.getElementById("btnAdmCameraPhoto")?.addEventListener("click", () => photoCam?.click());
    document.getElementById("btnAdmChangeSign")?.addEventListener("click", () => signFile?.click());
    document.getElementById("btnAdmCameraSign")?.addEventListener("click", () => signCam?.click());

    document.getElementById("btnAdmUndoPhoto")?.addEventListener("click", () => {
        pendingPhotoB64 = "";
        pendingPhotoDataUrl = "";
        renderModalMediaPreviews(currentItem);
    });
    document.getElementById("btnAdmUndoSign")?.addEventListener("click", () => {
        pendingSignB64 = "";
        pendingSignDataUrl = "";
        renderModalMediaPreviews(currentItem);
    });

    document.getElementById("modalAdmPhotoPreview")?.addEventListener("click", () => {
        const src = pendingPhotoDataUrl || currentItem?.photoUrl;
        if (isValidMediaUrl(src)) {
            openImageLightbox(src, `${currentItem?.studentNameEnglish || "Student"} — Photo`);
        }
    });
    document.getElementById("modalAdmSignaturePreview")?.addEventListener("click", () => {
        const src = pendingSignDataUrl || currentItem?.signatureUrl;
        if (isValidMediaUrl(src)) {
            openImageLightbox(src, `${currentItem?.studentNameEnglish || "Student"} — Signature`);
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
    const photoBox = document.getElementById("modalAdmPhotoPreview");
    const sigBox = document.getElementById("modalAdmSignaturePreview");
    const photoLink = document.getElementById("modalAdmPhotoLink");
    const signLink = document.getElementById("modalAdmSignLink");
    const undoPhotoBtn = document.getElementById("btnAdmUndoPhoto");
    const undoSignBtn = document.getElementById("btnAdmUndoSign");
    const photoStatus = document.getElementById("modalAdmPhotoStatus");
    const signStatus = document.getElementById("modalAdmSignStatus");

    if (photoBox) {
        if (pendingPhotoDataUrl) {
            photoBox.innerHTML = `<img src="${pendingPhotoDataUrl}" alt="New Photo" style="width:100%;height:100%;object-fit:cover;">`;
            if (undoPhotoBtn) undoPhotoBtn.style.display = "inline-flex";
            if (photoLink) photoLink.style.display = "none";
            if (photoStatus) {
                photoStatus.className = "modal-media-status changed";
                photoStatus.textContent = meta.photoKB ? `✓ Ready to upload (${meta.photoKB.toFixed(1)} KB)` : "✓ New photo staged";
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
                signStatus.textContent = meta.signKB ? `✓ Ready to upload (${meta.signKB.toFixed(1)} KB)` : "✓ New signature staged";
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

function renderAdmissionsSkeleton() {
    ["adm-total-count", "adm-verified-count", "adm-pending-count"].forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.textContent = "—";
    });
    const summaryBar = document.getElementById("classWiseStatsContainer");
    if (summaryBar) {
        summaryBar.innerHTML = Array.from({ length: 4 }, () => `<div class="skeleton-chip"></div>`).join("");
    }
    const bannerHtml = `
        <div class="verif-loading-banner" role="status" aria-live="polite">
            <span class="verif-inline-spinner" aria-hidden="true"></span>
            <span>सर्वर से नामांकन डेटा लोड हो रहा है... (Fetching admissions from server...)</span>
        </div>`;
    const tbody = document.getElementById("admListTableBody");
    const mobile = document.getElementById("admMobileCardList");
    if (tbody) {
        tbody.innerHTML = `
            <tr>
                <td colspan="9" style="padding: 12px 12px 4px;">${bannerHtml}</td>
            </tr>
        ` + Array.from({ length: 5 }, () => `
            <tr>
                <td colspan="9" style="padding: 8px 12px;">
                    <div class="skeleton-row" style="height: 36px;"></div>
                </td>
            </tr>
        `).join("");
    }
    if (mobile) {
        mobile.innerHTML = bannerHtml + Array.from({ length: 4 }, () => `
            <div class="adm-mobile-card"><div class="skeleton-row" style="height: 84px;"></div></div>
        `).join("");
    }
}

function getSelectedOrFilteredAdmissions() {
    if (selectedAdmIds.size > 0) {
        const picked = currentFilteredAdmissions.filter(a => selectedAdmIds.has(a.applicationId));
        if (picked.length > 0) return picked;
    }
    return currentFilteredAdmissions;
}

function updateAdmSelectionUi() {
    const visibleSelected = currentFilteredAdmissions.filter(a => selectedAdmIds.has(a.applicationId)).length;
    const totalVisible = currentFilteredAdmissions.length;
    const allChecked = totalVisible > 0 && visibleSelected === totalVisible;
    const someChecked = visibleSelected > 0 && visibleSelected < totalVisible;

    const chkDesk = document.getElementById("chkAdmSelectAll");
    const chkMob = document.getElementById("chkAdmSelectAllMobile");
    if (chkDesk) {
        chkDesk.checked = allChecked;
        chkDesk.indeterminate = someChecked;
    }
    if (chkMob) {
        chkMob.checked = allChecked;
        chkMob.indeterminate = someChecked;
    }

    const selBar = document.getElementById("admSelectionBar");
    const selText = document.getElementById("admSelectionCountText");
    const clearBtn = document.getElementById("btnAdmClearSelection");
    if (selBar) {
        selBar.style.display = (totalVisible > 0 || visibleSelected > 0) ? "flex" : "none";
        selBar.classList.toggle("has-selection", visibleSelected > 0);
    }
    if (selText) {
        selText.textContent = visibleSelected > 0 ? `${visibleSelected} of ${totalVisible} selected` : `Select students to print`;
    }
    if (clearBtn) {
        clearBtn.style.display = visibleSelected > 0 ? "inline-flex" : "none";
    }

    const printBtnText = document.getElementById("printAllAdmBtnText");
    if (printBtnText) {
        printBtnText.textContent = visibleSelected > 0
            ? `Print Selected (${visibleSelected})`
            : `Print All (${totalVisible})`;
    }
}

function toggleAllVisibleAdmSelection(checked) {
    if (checked) {
        currentFilteredAdmissions.forEach(a => { if (a.applicationId) selectedAdmIds.add(a.applicationId); });
    } else {
        currentFilteredAdmissions.forEach(a => { selectedAdmIds.delete(a.applicationId); });
    }
    document.querySelectorAll(".adm-row-chk").forEach(cb => {
        cb.checked = !!checked;
    });
    updateAdmSelectionUi();
}

async function loadAdmissions(forceRefresh = false) {
    if (forceRefresh) selectedAdmIds.clear();
    renderAdmissionsSkeleton();
    const selectedSession = document.getElementById("filterAdmSession")?.value || "";
    const sessParam = selectedSession ? `?session=${encodeURIComponent(selectedSession)}` : "";
    try {
        const response = await apiRequest(`admission.getAll${sessParam}`, { bypassCache: !!forceRefresh });
        if (response && response.success) {
            allAdmissions = response.list || [];
            const validIds = new Set(allAdmissions.map(a => a.applicationId));
            Array.from(selectedAdmIds).forEach(id => { if (!validIds.has(id)) selectedAdmIds.delete(id); });
            classWiseStats = response.byClass || {};
            recomputeTopStats();
            syncClassFilterOptions();
            renderClassWiseStats(classWiseStats);
            applyFilters();
        } else {
            showToast(response?.error || "Failed to load admissions.", "error");
        }
    } catch (err) {
        console.error(err);
        showToast("Server error while loading admissions.", "error");
    }
}

function recomputeTopStats() {
    const total = allAdmissions.length;
    let verified = 0;
    const byClass = {};
    allAdmissions.forEach((item) => {
        const isV = (item.status || "").toLowerCase() === "verified";
        if (isV) verified++;
        const cls = String(item.admissionClass || "").trim();
        if (cls) {
            if (!byClass[cls]) byClass[cls] = { total: 0, verified: 0, pending: 0 };
            byClass[cls].total++;
            if (isV) byClass[cls].verified++;
            else byClass[cls].pending++;
        }
    });
    classWiseStats = byClass;
    const pending = total - verified;
    const tEl = document.getElementById("adm-total-count");
    const vEl = document.getElementById("adm-verified-count");
    const pEl = document.getElementById("adm-pending-count");
    if (tEl) tEl.textContent = total;
    if (vEl) vEl.textContent = verified;
    if (pEl) pEl.textContent = pending;
}

function syncClassFilterOptions() {
    const select = document.getElementById("filterAdmClass");
    if (!select) return;
    const current = select.value;
    const classSet = new Set(["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12", ...Object.keys(classWiseStats || {})]);
    const sorted = Array.from(classSet).filter(Boolean).sort((a, b) => parseInt(a, 10) - parseInt(b, 10));
    select.innerHTML = `<option value="">सभी कक्षाएं (All Classes)</option>` +
        sorted.map((c) => `<option value="${escapeHtml(c)}">Class ${escapeHtml(c)}</option>`).join("");
    if (current && sorted.includes(current)) {
        select.value = current;
    }
}

function renderClassWiseStats(byClass) {
    const container = document.getElementById("classWiseStatsContainer");
    if (!container) return;

    const activeClass = document.getElementById("filterAdmClass")?.value || "";
    const classes = Object.keys(byClass || {}).sort((a, b) => parseInt(a, 10) - parseInt(b, 10));
    if (classes.length === 0) {
        container.innerHTML = `<span style="color: #94a3b8; font-size: 0.9rem;">No admission records available.</span>`;
        return;
    }

    let html = `
        <button type="button" class="summary-chip ${activeClass === "" ? "active" : ""}" data-filter-class="">
            <strong>All Classes</strong>
            <span>(${allAdmissions.length})</span>
        </button>
    `;
    classes.forEach((cls) => {
        const stat = byClass[cls];
        html += `
            <button type="button" class="summary-chip ${activeClass === String(cls) ? "active" : ""}" data-filter-class="${escapeHtml(cls)}">
                <strong>Class ${escapeHtml(cls)}:</strong>
                <span>Total: <strong>${stat.total}</strong></span>
                <span style="color: #059669; font-weight: 700;">✓ ${stat.verified}</span>
                <span style="color: #d97706; font-weight: 700;">⏳ ${stat.pending}</span>
            </button>
        `;
    });

    container.innerHTML = html;
    container.querySelectorAll("[data-filter-class]").forEach((chip) => {
        chip.addEventListener("click", () => {
            const cls = chip.getAttribute("data-filter-class") || "";
            const select = document.getElementById("filterAdmClass");
            if (select) {
                select.value = select.value === cls ? "" : cls;
            }
            renderClassWiseStats(classWiseStats);
            applyFilters();
        });
    });
}

function applyFilters() {
    const classVal = document.getElementById("filterAdmClass")?.value || "";
    const streamVal = (document.getElementById("filterAdmStream")?.value || "").toLowerCase();
    const statusVal = document.getElementById("filterAdmStatus")?.value || "";
    const query = (document.getElementById("searchAdmInput")?.value || "").toLowerCase().trim();

    const filtered = allAdmissions.filter((item) => {
        if (classVal && String(item.admissionClass) !== String(classVal)) return false;
        if (streamVal && String(item.stream || "").toLowerCase() !== streamVal) return false;
        if (statusVal && String(item.status || "").toLowerCase() !== statusVal.toLowerCase()) return false;
        if (query) {
            const searchStr = `${item.applicationId} ${item.admissionNumber || ""} ${item.studentNameEnglish} ${item.fatherName} ${item.mobile} ${item.studentAadhaar || ""} ${item.penNumber || ""} ${item.apaarId || ""}`.toLowerCase();
            if (!searchStr.includes(query)) return false;
        }
        return true;
    });

    currentFilteredAdmissions = filtered;
    renderTable(filtered);
    updateAdmSelectionUi();
}

function renderTable(list) {
    const tbody = document.getElementById("admListTableBody");
    const mobileContainer = document.getElementById("admMobileCardList");
    if (!tbody) return;

    const isAdmin = isCurrentUserAdmin();

    if (list.length === 0) {
        tbody.innerHTML = `<tr><td colspan="9" style="text-align: center; padding: 30px; color: #94a3b8;">No admission records match your filter.</td></tr>`;
        if (mobileContainer) {
            mobileContainer.innerHTML = `<div class="adm-mobile-card" style="text-align: center; padding: 30px; color: #94a3b8;">No admission records match your filter.</div>`;
        }
        updateAdmSelectionUi();
        return;
    }

    let desktopHtml = "";
    let mobileHtml = "";

    list.forEach((item) => {
        const isChecked = selectedAdmIds.has(item.applicationId);
        const isVerified = (item.status || "").toLowerCase() === "verified";
        const statusBadge = isVerified
            ? `<span class="verif-status-badge verif-status-verified" style="background: #d1fae5; color: #047857; padding: 4px 10px; border-radius: 20px; font-weight: 600; font-size: 0.8rem; white-space: nowrap; display: inline-flex; align-items: center; gap: 4px;">✓ Verified</span>`
            : `<span class="verif-status-badge verif-status-pending" style="background: #fef3c7; color: #b45309; padding: 4px 10px; border-radius: 20px; font-weight: 600; font-size: 0.8rem; white-space: nowrap; display: inline-flex; align-items: center; gap: 4px;">⏳ Pending</span>`;

        const formattedDate = item.timestamp ? new Date(item.timestamp).toLocaleDateString("en-IN") : "-";
        const admNoClean = String(item.admissionNumber || "").trim();
        const admDateDisplay = formatDisplayDate(item.admissionDate);
        const deskAdmMeta = (admNoClean || admDateDisplay)
            ? `<div class="adm-verif-meta">${admNoClean ? `Adm No: <strong>${escapeHtml(admNoClean)}</strong>` : ""}${admNoClean && admDateDisplay ? " &bull; " : ""}${admDateDisplay ? escapeHtml(admDateDisplay) : ""}</div>`
            : "";
        const mobileAdmMeta = (admNoClean || admDateDisplay)
            ? `
                    <div>
                        <div class="adm-mobile-label">Admission No</div>
                        <div class="adm-mobile-val" style="color: #059669;">${escapeHtml(admNoClean || "-")}</div>
                    </div>
                    <div>
                        <div class="adm-mobile-label">Admission Date</div>
                        <div class="adm-mobile-val">${escapeHtml(admDateDisplay || "-")}</div>
                    </div>`
            : "";

        desktopHtml += `
            <tr style="border-bottom: 1px solid #f1f5f9;">
                <td style="padding: 12px 10px; text-align: center;">
                    <input type="checkbox" class="batch-chk adm-row-chk" data-appid="${escapeHtml(item.applicationId || "")}" ${isChecked ? "checked" : ""}>
                </td>
                <td style="padding: 12px 15px; font-weight: 700; color: #0284c7;">${escapeHtml(item.applicationId || "-")}</td>
                <td style="padding: 12px 15px; font-weight: 600;">
                    ${escapeHtml(item.studentNameEnglish)}
                    <div style="font-size: 0.8rem; color: #64748b; font-weight: 400;">M: ${escapeHtml(item.motherName || "-")}</div>
                </td>
                <td style="padding: 12px 15px; font-weight: 600;">${escapeHtml(item.fatherName || "-")}</td>
                <td style="padding: 12px 15px;">Class ${escapeHtml(item.admissionClass)} ${item.stream ? "(" + escapeHtml(item.stream) + ")" : ""}</td>
                <td style="padding: 12px 15px;">${item.mobile ? `<a href="tel:${escapeHtml(item.mobile)}" style="color: #2563eb; text-decoration: none;">📞 ${escapeHtml(item.mobile)}</a>` : "-"}</td>
                <td style="padding: 12px 15px; font-size: 0.85rem; color: #64748b;">${escapeHtml(formattedDate)}</td>
                <td style="padding: 12px 15px;">${statusBadge}${deskAdmMeta}</td>
                <td style="padding: 12px 15px; text-align: center; white-space: nowrap;">
                    <button type="button" class="btn btn-sm btn-open-adm-detail" data-appid="${escapeHtml(item.applicationId)}" style="background: #e0f2fe; color: #0369a1; border: none; padding: 6px 12px; border-radius: 6px; font-weight: 600; cursor: pointer; margin-right: 4px;">👁️ Verify / Edit</button>
                    <button type="button" class="btn btn-sm btn-print-adm-direct" data-appid="${escapeHtml(item.applicationId)}" style="background: #e2e8f0; color: #1e293b; border: 1px solid #cbd5e1; padding: 6px 10px; border-radius: 6px; font-weight: 600; cursor: pointer; margin-right: 4px;" title="Print Form">🖨️</button>
                    ${isAdmin ? `<button type="button" class="btn btn-sm btn-delete-adm" data-appid="${escapeHtml(item.applicationId)}" data-name="${encodeURIComponent(item.studentNameEnglish || "")}" style="background: #fee2e2; color: #dc2626; border: 1px solid #fca5a5; padding: 6px 10px; border-radius: 6px; font-weight: 600; cursor: pointer; margin-right: 4px;" title="Delete Application (Admin Only)">🗑️</button>` : ""}
                    ${!isVerified ? `<button type="button" class="btn btn-sm btn-quick-verify-adm" data-appid="${escapeHtml(item.applicationId)}" style="background: #10b981; color: white; border: none; padding: 6px 10px; border-radius: 6px; font-weight: 600; cursor: pointer;">✅ Verify</button>` : ""}
                </td>
            </tr>
        `;

        mobileHtml += `
            <div class="adm-mobile-card">
                <div class="adm-mobile-card-header">
                    <div style="display: flex; align-items: flex-start; gap: 10px;">
                        <input type="checkbox" class="batch-chk adm-row-chk" data-appid="${escapeHtml(item.applicationId || "")}" ${isChecked ? "checked" : ""} style="margin-top: 3px;">
                        <div>
                            <div class="adm-mobile-title">${escapeHtml(item.studentNameEnglish)}</div>
                            <div class="adm-mobile-sub">Father: ${escapeHtml(item.fatherName || "-")} | Mother: ${escapeHtml(item.motherName || "-")}</div>
                        </div>
                    </div>
                    <div style="flex-shrink: 0;">${statusBadge}</div>
                </div>
                <div class="adm-mobile-grid">
                    <div>
                        <div class="adm-mobile-label">App ID</div>
                        <div class="adm-mobile-val" style="color: #0284c7;">${escapeHtml(item.applicationId || "-")}</div>
                    </div>
                    <div>
                        <div class="adm-mobile-label">Class & Stream</div>
                        <div class="adm-mobile-val">Class ${escapeHtml(item.admissionClass)} ${item.stream ? "(" + escapeHtml(item.stream) + ")" : ""}</div>
                    </div>
                    <div>
                        <div class="adm-mobile-label">Mobile</div>
                        <div class="adm-mobile-val">${item.mobile ? `<a href="tel:${escapeHtml(item.mobile)}" style="color: #2563eb; text-decoration: none;">📞 ${escapeHtml(item.mobile)}</a>` : "-"}</div>
                    </div>
                    <div>
                        <div class="adm-mobile-label">Submitted</div>
                        <div class="adm-mobile-val">${escapeHtml(formattedDate)}</div>
                    </div>${mobileAdmMeta}
                </div>
                <div class="adm-mobile-actions">
                    <button type="button" class="btn-open-adm-detail" data-appid="${escapeHtml(item.applicationId)}" style="background: #e0f2fe; color: #0369a1;">👁️ Verify / Edit</button>
                    <button type="button" class="btn-print-adm-direct" data-appid="${escapeHtml(item.applicationId)}" style="background: #e2e8f0; color: #1e293b; max-width: 48px;" title="Print">🖨️</button>
                    ${isAdmin ? `<button type="button" class="btn-delete-adm" data-appid="${escapeHtml(item.applicationId)}" data-name="${encodeURIComponent(item.studentNameEnglish || "")}" style="background: #fee2e2; color: #dc2626; max-width: 48px;" title="Delete">🗑️</button>` : ""}
                    ${!isVerified ? `<button type="button" class="btn-quick-verify-adm" data-appid="${escapeHtml(item.applicationId)}" style="background: #10b981; color: white;">✅ Verify</button>` : ""}
                </div>
            </div>
        `;
    });

    tbody.innerHTML = desktopHtml;
    if (mobileContainer) mobileContainer.innerHTML = mobileHtml;

    document.querySelectorAll(".btn-open-adm-detail").forEach((btn) => {
        btn.addEventListener("click", () => openModal(btn.dataset.appid));
    });
    document.querySelectorAll(".btn-print-adm-direct").forEach((btn) => {
        btn.addEventListener("click", () => {
            const appId = btn.dataset.appid;
            if (appId) {
                const matched = allAdmissions.find((a) => String(a.applicationId || "").trim() === String(appId).trim());
                const rtParam = matched?.receiptToken ? `&rt=${encodeURIComponent(matched.receiptToken)}` : "";
                window.open(`${getPublicSiteBaseUrl()}/admission-receipt.html?id=${encodeURIComponent(appId)}${rtParam}`, "_blank");
            }
        });
    });
    document.querySelectorAll(".btn-delete-adm").forEach((btn) => {
        btn.addEventListener("click", () => handleDeleteAdmission(btn.dataset.appid, decodeURIComponent(btn.dataset.name || "")));
    });
    document.querySelectorAll(".adm-row-chk").forEach((cb) => {
        cb.addEventListener("click", (e) => e.stopPropagation());
        cb.addEventListener("change", (e) => {
            const appId = e.target.dataset.appid;
            if (!appId) return;
            if (e.target.checked) selectedAdmIds.add(appId);
            else selectedAdmIds.delete(appId);
            document.querySelectorAll(`.adm-row-chk[data-appid="${CSS.escape(appId)}"]`).forEach((other) => {
                other.checked = e.target.checked;
            });
            updateAdmSelectionUi();
        });
    });

    document.querySelectorAll(".btn-quick-verify-adm").forEach((btn) => {
        btn.addEventListener("click", () => openQuickVerifyModal(btn.dataset.appid));
    });
    updateAdmSelectionUi();
}

function updateModalNavControls() {
    const counter = document.getElementById("modalAdmNavCounter");
    const prevBtn = document.getElementById("btnAdmPrevRecord");
    const nextBtn = document.getElementById("btnAdmNextRecord");
    const total = currentFilteredAdmissions.length;
    if (counter) {
        counter.textContent = total > 0 && currentModalIndex >= 0 ? `${currentModalIndex + 1} / ${total}` : "0 / 0";
    }
    if (prevBtn) prevBtn.disabled = currentModalIndex <= 0;
    if (nextBtn) nextBtn.disabled = currentModalIndex < 0 || currentModalIndex >= total - 1;
}

function navigateModalRecord(delta) {
    if (!currentFilteredAdmissions.length) return;
    const nextIdx = currentModalIndex + delta;
    if (nextIdx >= 0 && nextIdx < currentFilteredAdmissions.length) {
        openModal(currentFilteredAdmissions[nextIdx].applicationId);
    }
}

function openModal(appId) {
    const idxInFiltered = currentFilteredAdmissions.findIndex((r) => r.applicationId === appId);
    currentModalIndex = idxInFiltered;
    const item = (idxInFiltered >= 0 ? currentFilteredAdmissions[idxInFiltered] : null) ||
        allAdmissions.find((r) => r.applicationId === appId);
    if (!item) return;

    currentItem = item;
    pendingPhotoB64 = "";
    pendingPhotoDataUrl = "";
    pendingSignB64 = "";
    pendingSignDataUrl = "";

    const isVerified = (item.status || "").toLowerCase() === "verified";

    document.getElementById("modalAdmStudentTitle").textContent = `${item.studentNameEnglish} - नामांकन सत्यापन`;
    document.getElementById("modalAdmAppIdBadge").textContent = item.applicationId || "-";
    document.getElementById("modalAdmClassBadge").textContent = `Class ${item.admissionClass}${item.stream ? " (" + item.stream + ")" : ""}`;

    const statusBadge = document.getElementById("modalAdmStatusBadge");
    if (statusBadge) {
        statusBadge.textContent = isVerified ? "Verified (सत्यापित)" : "Pending (लंबित)";
        statusBadge.style.background = isVerified ? "#d1fae5" : "#fef3c7";
        statusBadge.style.color = isVerified ? "#047857" : "#92400e";
    }

    // Section 0: Identifiers
    document.getElementById("modalAdmAppId").value = item.applicationId || "";
    document.getElementById("modalAdmAppIdDisplay").value = item.applicationId || "";
    document.getElementById("modalAdmClassDisplay").value = `Class ${item.admissionClass || "-"}`;
    document.getElementById("modalAdmStream").value = item.stream || "";
    document.getElementById("modalAdmStatus").value = isVerified ? "Verified" : "Pending";
    document.getElementById("modalAdmPen").value = item.penNumber || "";
    document.getElementById("modalAdmApaar").value = item.apaarId || "";
    document.getElementById("modalAdmEshikshakosh").value = item.eshikshakoshId || "";
    document.getElementById("modalAdmNumber").value = item.admissionNumber || "";
    document.getElementById("modalAdmDate").value = normalizeDateForInput(item.admissionDate) || getTodayLocalIsoDate();

    // Section 1: Basic Details
    document.getElementById("modalAdmStudentName").value = item.studentNameEnglish || "";
    document.getElementById("modalAdmDob").value = normalizeDateForInput(item.dob);
    document.getElementById("modalAdmGender").value = item.gender || "Male";
    document.getElementById("modalAdmAadhaar").value = item.studentAadhaar || "";
    document.getElementById("modalAdmMobile").value = item.mobile || "";
    document.getElementById("modalAdmCategory").value = item.category || "GEN";
    document.getElementById("modalAdmReligion").value = item.religion || "Hindu";
    document.getElementById("modalAdmBloodGroup").value = item.bloodGroup || "";

    // Photo & Signature
    renderModalMediaPreviews(item);

    // Section 2: Parent Details
    document.getElementById("modalAdmFatherName").value = item.fatherName || "";
    document.getElementById("modalAdmMotherName").value = item.motherName || "";
    document.getElementById("modalAdmParentAadhaarType").value = item.parentAadhaarType || "Father";
    document.getElementById("modalAdmParentAadhaar").value = item.parentAadhaar || "";

    // Section 3: Address & Distance
    document.getElementById("modalAdmAddress").value = item.address || "";
    document.getElementById("modalAdmPinCode").value = item.pinCode || "";
    document.getElementById("modalAdmDistance").value = item.distance || "";
    document.getElementById("modalAdmPreviousUdise").value = item.previousUdise || "";

    // Section 4: Bank Details
    document.getElementById("modalAdmBankName").value = item.bankName || "";
    document.getElementById("modalAdmBankAccount").value = item.accountNumber || item.bankAccount || "";
    document.getElementById("modalAdmBankIFSC").value = item.ifscCode || item.bankIFSC || "";
    document.getElementById("modalAdmAccountHolder").value = item.accountHolder || "";

    // Section 5: Health & CWSN
    document.getElementById("modalAdmCwsn").value = item.cwsn || "No";
    document.getElementById("modalAdmIncome").value = item.income || "";
    document.getElementById("modalAdmHeight").value = item.height || "";
    document.getElementById("modalAdmWeight").value = item.weight || "";

    refreshStudentAadhaarBadge();
    refreshParentAadhaarBadge();
    refreshIfscBadge();
    updateModalNavControls();

    const modal = document.getElementById("admDetailModal");
    if (modal) modal.style.display = "flex";
}

function closeModal() {
    const modal = document.getElementById("admDetailModal");
    if (modal) modal.style.display = "none";
    currentItem = null;
    pendingPhotoB64 = "";
    pendingPhotoDataUrl = "";
    pendingSignB64 = "";
    pendingSignDataUrl = "";
}

function openQuickVerifyModal(appId) {
    const item = allAdmissions.find((r) => String(r.applicationId || "").trim() === String(appId || "").trim());
    if (!item) return;
    currentQuickVerifyAppId = item.applicationId;

    const idInp = document.getElementById("qvAdmAppId");
    const badge = document.getElementById("qvAdmAppIdBadge");
    const nameEl = document.getElementById("qvAdmStudentName");
    const fatherEl = document.getElementById("qvAdmFatherName");
    const clsEl = document.getElementById("qvAdmClassStream");
    const numInp = document.getElementById("qvAdmNumber");
    const dateInp = document.getElementById("qvAdmDate");

    if (idInp) idInp.value = item.applicationId || "";
    if (badge) badge.textContent = item.applicationId || "-";
    if (nameEl) nameEl.textContent = item.studentNameEnglish || "-";
    if (fatherEl) fatherEl.textContent = `Father: ${item.fatherName || "-"}`;
    if (clsEl) clsEl.textContent = `Class ${item.admissionClass || "-"}${item.stream ? " (" + item.stream + ")" : ""}`;
    if (numInp) numInp.value = item.admissionNumber || "";
    if (dateInp) dateInp.value = normalizeDateForInput(item.admissionDate) || getTodayLocalIsoDate();

    const modal = document.getElementById("admQuickVerifyModal");
    if (modal) modal.style.display = "flex";
    window.setTimeout(() => numInp?.focus(), 60);
}

function closeQuickVerifyModal() {
    const modal = document.getElementById("admQuickVerifyModal");
    if (modal) modal.style.display = "none";
    currentQuickVerifyAppId = "";
}

async function submitQuickVerify(e) {
    e.preventDefault();
    const appId = document.getElementById("qvAdmAppId")?.value.trim();
    const admNoInput = document.getElementById("qvAdmNumber");
    const admDateInput = document.getElementById("qvAdmDate");
    const admissionNumber = String(admNoInput?.value || "").trim();
    const admissionDate = String(admDateInput?.value || "").trim();

    if (!appId) return;
    if (!admissionNumber) {
        showToast("कृपया नामांकन संख्या (Admission No.) दर्ज करें।", "error");
        admNoInput?.focus();
        return;
    }
    if (!admissionDate) {
        showToast("कृपया नामांकन तिथि (Admission Date) चुनें।", "error");
        admDateInput?.focus();
        return;
    }

    showLoader("Verifying admission...");
    try {
        const response = await apiRequest("admission.verify", {
            body: {
                applicationId: appId,
                status: "Verified",
                admissionNumber,
                admissionDate
            }
        });
        if (response && response.success) {
            const idx = allAdmissions.findIndex((r) => r.applicationId === appId);
            if (idx !== -1) {
                allAdmissions[idx].status = "Verified";
                allAdmissions[idx].admissionNumber = response.admissionNumber ?? admissionNumber;
                allAdmissions[idx].admissionDate = response.admissionDate || admissionDate;
            }
            recomputeTopStats();
            renderClassWiseStats(classWiseStats);
            applyFilters();
            closeQuickVerifyModal();
            showToast("Admission verified successfully!", "success");
        } else {
            showToast(response?.error || "Verification failed.", "error");
        }
    } catch (err) {
        console.error(err);
        showToast(err?.message || "Server error.", "error");
    } finally {
        hideLoader();
    }
}

async function handleDeleteAdmission(appId, studentName, isFromModal = false) {
    if (!isCurrentUserAdmin()) {
        showToast("Only Admin / HM can delete admission records.", "error");
        return;
    }
    const msg = `Delete admission application for "${studentName || appId}" (ID: ${appId})?\n\nThis removes the record and trashes the uploaded Photo & Signature from Google Drive.`;
    if (!confirm(msg)) return;

    showLoader("Deleting admission & Drive media...");
    try {
        const res = await apiRequest("admission.delete", { body: { applicationId: appId } });
        if (res && res.success) {
            showToast(res.message || "Admission deleted.", "success");
            if (isFromModal) closeModal();
            await loadAdmissions();
        } else {
            showToast(res?.error || "Delete failed.", "error");
        }
    } catch (err) {
        console.error(err);
        showToast("Server error while deleting.", "error");
    } finally {
        hideLoader();
    }
}

async function saveModalChanges({ advanceNext = false } = {}) {
    const appId = document.getElementById("modalAdmAppId")?.value;
    if (!appId) return;

    const aadhaarVal = document.getElementById("modalAdmAadhaar").value.trim();
    if (aadhaarVal && !Verhoeff.validate(aadhaarVal)) {
        showToast("Invalid Student Aadhaar number (checksum failed).", "error");
        return;
    }
    const parentAadhaarVal = document.getElementById("modalAdmParentAadhaar").value.trim();
    if (parentAadhaarVal && !Verhoeff.validate(parentAadhaarVal)) {
        showToast("Invalid Parent Aadhaar number (checksum failed).", "error");
        return;
    }

    const statusVal = document.getElementById("modalAdmStatus").value || "Verified";
    const admNoInput = document.getElementById("modalAdmNumber");
    const admDateInput = document.getElementById("modalAdmDate");
    const admissionNumber = String(admNoInput?.value || "").trim();
    const admissionDate = String(admDateInput?.value || "").trim();

    if (statusVal === "Verified") {
        if (!admissionNumber) {
            showToast("कृपया सत्यापन से पहले नामांकन संख्या (Admission No.) दर्ज करें।", "error");
            admNoInput?.focus();
            return;
        }
        if (!admissionDate) {
            showToast("कृपया नामांकन तिथि (Admission Date) चुनें।", "error");
            admDateInput?.focus();
            return;
        }
    }

    const nextIdxAfterSave = currentModalIndex + 1;
    const nextItem = advanceNext && nextIdxAfterSave < currentFilteredAdmissions.length
        ? currentFilteredAdmissions[nextIdxAfterSave]
        : null;

    showLoader(pendingPhotoB64 || pendingSignB64 ? "Uploading updated media & saving record..." : "Saving admission verification...");

    const payload = {
        applicationId: appId,
        status: statusVal,
        admissionNumber,
        admissionDate,
        stream: document.getElementById("modalAdmStream").value.trim(),
        studentNameEnglish: document.getElementById("modalAdmStudentName").value.trim().toUpperCase(),
        dob: document.getElementById("modalAdmDob").value,
        gender: document.getElementById("modalAdmGender").value,
        studentAadhaar: aadhaarVal,
        mobile: document.getElementById("modalAdmMobile").value.trim(),
        category: document.getElementById("modalAdmCategory").value,
        religion: document.getElementById("modalAdmReligion").value,
        bloodGroup: document.getElementById("modalAdmBloodGroup").value,
        fatherName: document.getElementById("modalAdmFatherName").value.trim().toUpperCase(),
        motherName: document.getElementById("modalAdmMotherName").value.trim().toUpperCase(),
        parentAadhaarType: document.getElementById("modalAdmParentAadhaarType").value,
        parentAadhaar: parentAadhaarVal,
        address: document.getElementById("modalAdmAddress").value.trim(),
        pinCode: document.getElementById("modalAdmPinCode").value.trim(),
        distance: document.getElementById("modalAdmDistance").value.trim(),
        previousUdise: document.getElementById("modalAdmPreviousUdise").value.trim(),
        bankName: document.getElementById("modalAdmBankName").value.trim(),
        accountNumber: document.getElementById("modalAdmBankAccount").value.trim(),
        ifscCode: document.getElementById("modalAdmBankIFSC").value.trim().toUpperCase(),
        accountHolder: document.getElementById("modalAdmAccountHolder").value.trim(),
        cwsn: document.getElementById("modalAdmCwsn").value,
        income: document.getElementById("modalAdmIncome").value.trim(),
        height: document.getElementById("modalAdmHeight").value.trim(),
        weight: document.getElementById("modalAdmWeight").value.trim(),
        penNumber: document.getElementById("modalAdmPen").value.trim(),
        apaarId: document.getElementById("modalAdmApaar").value.trim(),
        eshikshakoshId: document.getElementById("modalAdmEshikshakosh").value.trim()
    };

    if (pendingPhotoB64) payload.photoBase64 = pendingPhotoB64;
    if (pendingSignB64) payload.signatureBase64 = pendingSignB64;

    try {
        const response = await apiRequest("admission.verify", { body: payload });
        if (response && response.success) {
            const idx = allAdmissions.findIndex((r) => r.applicationId === appId);
            if (idx !== -1) {
                Object.assign(allAdmissions[idx], payload, {
                    admissionNumber: response.admissionNumber ?? payload.admissionNumber,
                    admissionDate: response.admissionDate || payload.admissionDate,
                    bankAccount: payload.accountNumber,
                    bankIFSC: payload.ifscCode,
                    photoUrl: response.photoUrl || allAdmissions[idx].photoUrl,
                    signatureUrl: response.signatureUrl || allAdmissions[idx].signatureUrl
                });
            }
            recomputeTopStats();
            renderClassWiseStats(classWiseStats);
            applyFilters();

            showToast("Saved & updated successfully!", "success");
            if (nextItem) {
                openModal(nextItem.applicationId);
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

async function handleExportAdmissionsExcel() {
    const list = currentFilteredAdmissions.length > 0 ? currentFilteredAdmissions : allAdmissions;
    if (!list.length) {
        showToast("No admission records available to export.", "warning");
        return;
    }

    showLoader("Generating styled Excel (.xlsx) register...");
    try {
        const sessVal = document.getElementById("filterAdmSession")?.value || "All";
        const classVal = document.getElementById("filterAdmClass")?.value || "All";
        const streamVal = document.getElementById("filterAdmStream")?.value || "All";
        const statusVal = document.getElementById("filterAdmStatus")?.value || "All";
        const dateStr = new Date().toLocaleDateString("en-IN");

        const columns = [
            { header: "App ID", key: "applicationId", text: true, width: 17, align: "center" },
            { header: "Session", key: "academicSession", text: true, width: 10, align: "center" },
            { header: "Class", key: "admissionClass", text: true, width: 8, align: "center" },
            { header: "Stream", key: "stream", width: 11, align: "center" },
            { header: "Student Name", key: "studentNameEnglish", width: 22 },
            { header: "Father Name", key: "fatherName", width: 22 },
            { header: "Mother Name", key: "motherName", width: 20 },
            { header: "DOB", key: "dob", text: true, width: 12, align: "center" },
            { header: "Gender", key: "gender", width: 10, align: "center" },
            { header: "Category", key: "category", width: 10, align: "center" },
            { header: "Religion", key: "religion", width: 10, align: "center" },
            { header: "Student Aadhaar", key: "studentAadhaar", text: true, width: 15, align: "center" },
            { header: "Parent Aadhaar", key: "parentAadhaar", text: true, width: 15, align: "center" },
            { header: "Mobile", key: "mobile", text: true, width: 13, align: "center" },
            { header: "PEN", key: "penNumber", text: true, width: 14 },
            { header: "APAAR ID", key: "apaarId", text: true, width: 15 },
            { header: "e-Shikshakosh ID", key: "eshikshakoshId", text: true, width: 17 },
            { header: "Address", key: "address", width: 28, wrap: true },
            { header: "Pin Code", key: "pinCode", text: true, width: 10, align: "center" },
            { header: "Bank Name", key: "bankName", width: 22 },
            { header: "Account No", key: "accountNumber", text: true, width: 20 },
            { header: "IFSC Code", key: "ifscCode", text: true, width: 14, align: "center" },
            { header: "Account Holder", key: "accountHolder", width: 18 },
            { header: "CWSN", key: "cwsn", width: 8, align: "center" },
            { header: "Income", key: "income", text: true, width: 11, align: "right" },
            { header: "Status", key: "status", width: 11, align: "center" },
            { header: "Admission No", key: "admissionNumber", text: true, width: 15, align: "center" },
            { header: "Admission Date", key: "admissionDateFormatted", text: true, width: 14, align: "center" },
            { header: "Submitted On", key: "submittedOn", text: true, width: 13, align: "center" }
        ];

        const rows = list.map((item) => ({
            ...item,
            admissionDateFormatted: formatDisplayDate(item.admissionDate),
            accountNumber: item.accountNumber || item.bankAccount || "",
            ifscCode: item.ifscCode || item.bankIFSC || "",
            submittedOn: item.timestamp ? new Date(item.timestamp).toLocaleDateString("en-IN") : ""
        }));

        await exportStyledRegisterXlsx({
            title: `U.H.S. KAPARPURA, KANTI, MUZAFFARPUR — ADMISSION REGISTER (${sessVal})`,
            subtitle: `Session: ${sessVal} | Class: ${classVal} | Stream: ${streamVal} | Status: ${statusVal} | Total Records: ${rows.length} | Exported on ${dateStr}`,
            sheetName: "Admissions",
            fileName: `Admission_Register_${sessVal}_Class_${classVal}_${new Date().toISOString().slice(0, 10)}.xlsx`,
            columns,
            rows
        });
        showToast(`Exported ${rows.length} admission records to Excel (.xlsx).`, "success");
    } catch (err) {
        console.error(err);
        showToast("Failed to export Excel: " + (err.message || err), "error");
    } finally {
        hideLoader();
    }
}

function handlePrintAllAdmissions(list) {
    const targets = list && list.length > 0 ? list : allAdmissions;
    if (!targets.length) {
        showToast("No admission records available to print.", "warning");
        return;
    }
    const sorted = [...targets].sort((a, b) => {
        const ca = parseInt(a.admissionClass, 10) || 0;
        const cb = parseInt(b.admissionClass, 10) || 0;
        if (ca !== cb) return ca - cb;
        return String(a.studentNameEnglish || "").localeCompare(String(b.studentNameEnglish || ""));
    });

    const w = window.open("", "_blank");
    if (!w) {
        showToast("Pop-up blocked. Please allow pop-ups in your browser.", "error");
        return;
    }

    const pagesHtml = sorted.map((d) => {
        const photoHtml = isValidMediaUrl(d.photoUrl)
            ? renderDriveImgHtml(d.photoUrl, "Photo", "width:100%;height:100%;object-fit:cover;", "No Photo")
            : `<span style="color:#94a3b8;font-size:7pt;">No Photo</span>`;
        const signHtml = isValidMediaUrl(d.signatureUrl)
            ? renderDriveImgHtml(d.signatureUrl, "Sign", "max-width:100%;max-height:100%;object-fit:contain;", "No Sign")
            : `<span style="color:#94a3b8;font-size:7pt;">No Sign</span>`;
        return `
        <div class="page-wrap">
            <div class="rc-head">
                <div class="rc-school">उच्च माध्यमिक विद्यालय कपरपुरा, काँटी, मुजफ्फरपुर</div>
                <div class="rc-sub">ONLINE ADMISSION VERIFICATION FORM &bull; UDISE: 10140616812</div>
            </div>
            <div class="rc-strip">
                <span>App ID: <strong>${escapeHtml(d.applicationId || "-")}</strong></span>
                <span>Session: <strong>${escapeHtml(d.academicSession || document.getElementById("filterAdmSession")?.value || "-")}</strong></span>
                <span>Class: <strong>Class ${escapeHtml(d.admissionClass || "-")} ${d.stream ? "(" + escapeHtml(d.stream) + ")" : ""}</strong></span>
                <span>Status: <strong>${escapeHtml(d.status || "Pending")}</strong></span>
            </div>
            ${(d.admissionNumber || d.admissionDate) ? `
            <div class="rc-strip" style="background:#ecfdf5;border-color:#6ee7b7;color:#065f46;">
                <span>Admission No.: <strong>${escapeHtml(d.admissionNumber || "-")}</strong></span>
                <span>Admission Date: <strong>${escapeHtml(formatDisplayDate(d.admissionDate) || "-")}</strong></span>
            </div>` : ""}
            <div style="display:flex;gap:10px;align-items:flex-start;">
                <table class="tbl" style="flex:1;">
                    <tr><th>Student Name</th><td colspan="3"><strong>${escapeHtml(d.studentNameEnglish || "-")}</strong></td></tr>
                    <tr><th>Father Name</th><td>${escapeHtml(d.fatherName || "-")}</td><th>Mother Name</th><td>${escapeHtml(d.motherName || "-")}</td></tr>
                    <tr><th>DOB</th><td>${escapeHtml(normalizeDateForInput(d.dob) || d.dob || "-")}</td><th>Gender / Cat</th><td>${escapeHtml(d.gender || "-")} / ${escapeHtml(d.category || "-")}</td></tr>
                    <tr><th>Student Aadhaar</th><td>${escapeHtml(d.studentAadhaar || "-")}</td><th>Mobile</th><td>${escapeHtml(d.mobile || "-")}</td></tr>
                    <tr><th>PEN / APAAR</th><td>${escapeHtml(d.penNumber || "-")} / ${escapeHtml(d.apaarId || "-")}</td><th>e-Shikshakosh</th><td>${escapeHtml(d.eshikshakoshId || "-")}</td></tr>
                    <tr><th>Parent Aadhaar</th><td>${escapeHtml(d.parentAadhaarType || "")} ${escapeHtml(d.parentAadhaar || "-")}</td><th>Previous UDISE</th><td>${escapeHtml(d.previousUdise || "-")}</td></tr>
                    <tr><th>Bank / Branch</th><td>${escapeHtml(d.bankName || "-")}</td><th>IFSC</th><td>${escapeHtml(d.ifscCode || d.bankIFSC || "-")}</td></tr>
                    <tr><th>Account No</th><td>${escapeHtml(d.accountNumber || d.bankAccount || "-")}</td><th>A/C Holder</th><td>${escapeHtml(d.accountHolder || "-")}</td></tr>
                    <tr><th>Address</th><td colspan="3">${escapeHtml(d.address || "-")} ${d.pinCode ? "(PIN: " + escapeHtml(d.pinCode) + ")" : ""}</td></tr>
                    <tr><th>CWSN / Income</th><td>${escapeHtml(d.cwsn || "No")} / ${escapeHtml(d.income || "-")}</td><th>Ht / Wt</th><td>${escapeHtml(d.height || "-")} cm / ${escapeHtml(d.weight || "-")} kg</td></tr>
                </table>
                <div style="width:36mm;flex-shrink:0;text-align:center;">
                    <div style="width:30mm;height:36mm;border:1px solid #0f172a;margin:0 auto 4px;overflow:hidden;display:flex;align-items:center;justify-content:center;">${photoHtml}</div>
                    <div style="width:34mm;height:11mm;border:1px solid #0f172a;margin:0 auto;overflow:hidden;display:flex;align-items:center;justify-content:center;background:#fff;">${signHtml}</div>
                </div>
            </div>
            <div class="sig-row">
                <div>Student Signature</div>
                <div>Parent Signature</div>
                <div>Admission In-Charge</div>
                <div>Principal Seal &amp; Sign</div>
            </div>
        </div>`;
    }).join("");

    w.document.write(`<!DOCTYPE html><html lang="hi"><head><meta charset="UTF-8"><meta name="referrer" content="no-referrer"><title>Admission Batch Print (${sorted.length})</title><style>
        *{box-sizing:border-box;margin:0;padding:0;}
        @page{size:A4 portrait;margin:8mm;}
        body{font-family:Segoe UI,Arial,sans-serif;background:#334155;padding:12px;color:#0f172a;font-size:8.5pt;}
        .bar{max-width:210mm;margin:0 auto 14px;background:#0f172a;color:#fff;padding:10px 18px;border-radius:8px;display:flex;justify-content:space-between;align-items:center;}
        .bar button{border:none;border-radius:6px;padding:8px 16px;font-weight:700;cursor:pointer;background:#d97706;color:#fff;}
        .page-wrap{width:210mm;max-width:100%;margin:0 auto 16px;background:#fff;padding:10mm;border-radius:6px;page-break-after:always;break-after:page;}
        .rc-head{text-align:center;border-bottom:2px solid #0f172a;padding-bottom:6px;margin-bottom:8px;}
        .rc-school{font-size:13pt;font-weight:800;color:#1e3a8a;}
        .rc-sub{font-size:8.5pt;font-weight:700;color:#475569;margin-top:2px;}
        .rc-strip{display:flex;justify-content:space-between;background:#f8fafc;border:1px solid #cbd5e1;padding:5px 10px;border-radius:4px;margin-bottom:8px;font-size:8.5pt;}
        .tbl{width:100%;border-collapse:collapse;}
        .tbl th,.tbl td{border:1px solid #cbd5e1;padding:4px 6px;text-align:left;vertical-align:middle;}
        .tbl th{background:#f1f5f9;font-weight:700;width:20%;color:#334155;}
        .sig-row{display:flex;justify-content:space-between;margin-top:34px;padding-top:6px;font-size:8pt;font-weight:700;text-align:center;}
        .sig-row div{width:22%;border-top:1px solid #0f172a;padding-top:4px;}
        @media print{body{background:#fff;padding:0;}.bar{display:none;}.page-wrap{margin:0;box-shadow:none;width:100%;}}
    </style></head><body>
        <div class="bar"><span>Admission Forms Batch Print (${sorted.length})</span><button onclick="window.print()">🖨️ Print All</button></div>
        ${pagesHtml}
    </body></html>`);
    w.document.close();
    w.focus();
}

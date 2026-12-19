"use strict";

import { showToast } from "../../../components/toast.js";
import { showLoader, hideLoader } from "../../../components/loader.js?t=202612191400";
import { apiRequest } from "../../../services/api.js?t=202612191400";
import { renderNavbar } from "../../../components/navbar.js?t=202612191400";
import { getSession } from "../../../services/session.js";
import { populateSessionSelect, clearCachedSessionState } from "../../../services/academicYear.js?t=202612191400";
import { initWebsiteCms } from "./websiteCms.js?t=202612191400";

const safeLocalSet = (key, val) => {
    try {
        localStorage.setItem(key, val);
    } catch (_) {
        // Ignore storage quota errors on large base64 strings
    }
};

export const initPortalControlView = async () => {
    const navbarContainer = document.querySelector("#navbar-portal-control");
    if (navbarContainer) {
        renderNavbar(navbarContainer);
    }

    const sessionUser = getSession();
    const userRole = String(sessionUser?.user?.role || "").trim().toUpperCase();
    const userName = String(sessionUser?.user?.name || "").trim();
    const userEmail = String(sessionUser?.user?.email || "").trim();

    if (userRole === "TEACHER") {
        const tabsBar = document.querySelector(".portal-main-tabs");
        const settingsTab = document.querySelector("#portal-tab-settings");
        const cmsTab = document.querySelector("#portal-tab-cms");
        const archiveTab = document.querySelector("#portal-tab-archive");
        if (tabsBar) tabsBar.style.display = "none";
        if (settingsTab) {
            settingsTab.classList.remove("active");
            settingsTab.style.display = "none";
        }
        if (archiveTab) {
            archiveTab.classList.remove("active");
            archiveTab.style.display = "none";
        }
        if (cmsTab) cmsTab.classList.add("active");

        const crumb = document.querySelector(".breadcrumb-item.active");
        const h1 = document.querySelector(".subject-tag-title-area h1");
        const sub = document.querySelector(".subject-tag-title-area .subtitle");
        if (crumb) crumb.textContent = "Notice Board";
        if (h1) h1.textContent = "सूचना पट्ट प्रबंधन (School Notice Board)";
        if (sub) sub.textContent = "विद्यालय की सार्वजनिक वेबसाइट पर महत्वपूर्ण सूचनाएँ प्रकाशित एवं प्रबंधित करें।";

        await initWebsiteCms({ userRole, userName, userEmail, portalLinks: {} });
        return;
    }

    const toggleAdmission = document.querySelector("#toggle-admission-open");
    const toggleResult = document.querySelector("#toggle-result-published");
    const toggleRegistration = document.querySelector("#toggle-registration-open");
    const admissionText = document.querySelector("#admission-status-text");
    const resultText = document.querySelector("#result-status-text");
    const registrationText = document.querySelector("#registration-status-text");

    if (!toggleAdmission || !toggleResult) return;

    // Populate Academic Session dropdown (2 active sessions, Current selected by default)
    const assetYearSelect = document.querySelector("#asset-academic-year");
    const assetExamSelect = document.querySelector("#asset-exam-name");

    // Load sessions, exams, and settings concurrently (eliminates serial waterfall)
    const sessionPromise = assetYearSelect ? populateSessionSelect(assetYearSelect) : Promise.resolve(null);
    const examPromise = assetExamSelect
        ? apiRequest("exam.list").catch(err => {
            console.error("Failed to load exams for asset control:", err);
            return null;
        })
        : Promise.resolve(null);

    let portalLinks = {};
    try {
        const [, response] = await Promise.all([
            sessionPromise.catch(() => null),
            apiRequest("settings.load")
        ]);
        if (response.success && response.settings) {
            portalLinks = response.portalLinks || {};
            const settings = response.settings;

            // Admission Open setting
            const isAdmissionOpen = settings["admission_open"] === "ON" || settings["admission_open"] === "true";
            toggleAdmission.checked = isAdmissionOpen;
            updateStatusText(admissionText, isAdmissionOpen);

            // Result Published setting
            const isResultPublished = settings["result_published"] === "ON" || settings["result_published"] === "true";
            toggleResult.checked = isResultPublished;
            updateStatusText(resultText, isResultPublished);

            // Registration Open setting
            if (toggleRegistration && registrationText) {
                const isRegistrationOpen = settings["registration_open"] === "ON" || settings["registration_open"] === "true";
                toggleRegistration.checked = isRegistrationOpen;
                updateStatusText(registrationText, isRegistrationOpen);
            }

            // Sync backend settings to localStorage for issue date & assets
            if (settings["report_card_issue_date"]) {
                safeLocalSet("report_card_issue_date", settings["report_card_issue_date"]);
            }
            Object.keys(settings).forEach(key => {
                if (key.startsWith("report_card_")) {
                    safeLocalSet(key, settings[key]);
                }
            });
        } else {
            showToast("Failed to load settings.", "error");
        }
    } catch (err) {
        console.error("Failed to load portal settings:", err);
        showToast("Error loading portal settings.", "error");
    }

    // Set change listeners
    toggleAdmission.addEventListener("change", async () => {
        const checked = toggleAdmission.checked;
        const value = checked ? "ON" : "OFF";
        
        showLoader();
        try {
            const res = await apiRequest("settings.save", {
                method: "POST",
                body: JSON.stringify({ "admission_open": value })
            });
            if (res.success) {
                updateStatusText(admissionText, checked);
                showToast(`Admission status set to ${value}.`, "success");
            } else {
                toggleAdmission.checked = !checked;
                showToast("Failed to save settings.", "error");
            }
        } catch (err) {
            toggleAdmission.checked = !checked;
            showToast("Error updating settings.", "error");
        } finally {
            hideLoader();
        }
    });

    toggleResult.addEventListener("change", async () => {
        const checked = toggleResult.checked;
        const value = checked ? "ON" : "OFF";
        
        showLoader();
        try {
            const res = await apiRequest("settings.save", {
                method: "POST",
                body: JSON.stringify({ "result_published": value })
            });
            if (res.success) {
                updateStatusText(resultText, checked);
                showToast(`Result publication set to ${value}.`, "success");
            } else {
                toggleResult.checked = !checked;
                showToast("Failed to save settings.", "error");
            }
        } catch (err) {
            toggleResult.checked = !checked;
            showToast("Error updating settings.", "error");
        } finally {
            hideLoader();
        }
    });

    if (toggleRegistration) {
        toggleRegistration.addEventListener("change", async () => {
            const checked = toggleRegistration.checked;
            const value = checked ? "ON" : "OFF";
            
            showLoader();
            try {
                const res = await apiRequest("settings.save", {
                    method: "POST",
                    body: JSON.stringify({ "registration_open": value })
                });
                if (res.success) {
                    updateStatusText(registrationText, checked);
                    showToast(`Registration status set to ${value}.`, "success");
                } else {
                    toggleRegistration.checked = !checked;
                    showToast("Failed to save settings.", "error");
                }
            } catch (err) {
                toggleRegistration.checked = !checked;
                showToast("Error updating settings.", "error");
            } finally {
                hideLoader();
            }
        });
    }

    if (assetExamSelect && examPromise) {
        const res = await examPromise;
        if (res && res.success && res.exams && res.exams.length) {
            assetExamSelect.innerHTML = res.exams.map(e => `<option value="${e.name}">${e.name}</option>`).join("");
        } else {
            assetExamSelect.innerHTML = `
                <option value="Quarterly">Quarterly</option>
                <option value="Half Yearly">Half Yearly</option>
                <option value="Annual">Annual</option>
            `;
        }
    }

    const refreshAssetControls = [];

    // Issue Date & Place Controls + class/stream/section (shared with teacher sig keys)
    const inputIssueDate = document.querySelector("#input-issue-date");
    const inputIssuePlace = document.querySelector("#input-issue-place");
    const assetClassSelect = document.querySelector("#asset-class");
    const assetStreamSelect = document.querySelector("#asset-stream");
    const assetSectionSelect = document.querySelector("#asset-section");

    // Toggle stream visibility based on class selection
    const syncStreamVisibility = () => {
        if (!assetStreamSelect) return;
        const streamWrap = assetStreamSelect.closest("div");
        if (parseInt(assetClassSelect && assetClassSelect.value, 10) >= 11) {
            assetStreamSelect.style.display = "block";
            if (streamWrap) streamWrap.style.display = "flex";
        } else {
            assetStreamSelect.style.display = "none";
            assetStreamSelect.value = "";
            if (streamWrap) streamWrap.style.display = "none";
        }
    };

    // Dynamically populate Section dropdown from SchoolDB / SubjectTags (falls back to A-E)
    const updateAssetSections = async () => {
        if (!assetSectionSelect) return;
        const year = assetYearSelect ? String(assetYearSelect.value || "").trim() : "";
        const cls = assetClassSelect ? String(assetClassSelect.value || "").trim() : "";
        const prevVal = assetSectionSelect.value;

        let sections = ["A", "B", "C", "D", "E"];
        if (year && cls) {
            try {
                const secRes = await apiRequest(`subject.tag.getSections?academicYear=${encodeURIComponent(year)}&classNum=${encodeURIComponent(cls)}`);
                if (secRes && secRes.success && Array.isArray(secRes.sections) && secRes.sections.length > 0) {
                    sections = secRes.sections.map(s => String(s).trim()).filter(Boolean);
                }
            } catch (err) {
                console.warn("Could not load dynamic sections for report card assets, using defaults:", err);
            }
        }

        assetSectionSelect.innerHTML = sections
            .map(sec => `<option value="${sec}">Sec ${sec}</option>`)
            .join("");

        if (prevVal && sections.includes(prevVal)) {
            assetSectionSelect.value = prevVal;
        } else if (sections.length > 0) {
            assetSectionSelect.value = sections[0];
        }
    };

    syncStreamVisibility();
    await updateAssetSections();

    function getEffectiveKey(baseKey) {
        const year = assetYearSelect ? assetYearSelect.value : "";
        const exam = assetExamSelect ? assetExamSelect.value : "";
        
        let key = baseKey;
        if (year && exam) {
            const cleanExam = exam.trim().replace(/\s+/g, '_');
            key = `${baseKey}_${year}_${cleanExam}`;
        }

        // Apply class/section/stream to teacher sig; class only to issue date/place
        if (baseKey === "report_card_teacher_sig") {
            const cls = assetClassSelect ? assetClassSelect.value : "9";
            const stream = assetStreamSelect && assetStreamSelect.value ? assetStreamSelect.value : "ALL";
            const sec = assetSectionSelect ? assetSectionSelect.value : "A";
            key = `${key}_${cls}_${stream}_${sec}`;
        } else if (baseKey === "report_card_issue_date" || baseKey === "report_card_issue_place") {
            const cls = assetClassSelect ? assetClassSelect.value : "9";
            key = `${key}_${cls}`;
        }
        
        return key;
    }

    const refreshIssuePlaceAndDate = () => {
        const year = assetYearSelect ? assetYearSelect.value : "";
        const exam = assetExamSelect ? assetExamSelect.value : "";
        const cleanExam = exam ? exam.trim().replace(/\s+/g, '_') : "";
        const yearExamPlace = (year && cleanExam) ? `report_card_issue_place_${year}_${cleanExam}` : "";
        const yearExamDate = (year && cleanExam) ? `report_card_issue_date_${year}_${cleanExam}` : "";

        if (inputIssuePlace) {
            const currentPlaceKey = getEffectiveKey("report_card_issue_place");
            let placeVal = localStorage.getItem(currentPlaceKey);
            if (!placeVal && yearExamPlace) placeVal = localStorage.getItem(yearExamPlace);
            if (!placeVal) placeVal = localStorage.getItem("report_card_issue_place") || "MUZAFFARPUR";
            inputIssuePlace.value = placeVal;
        }
        if (inputIssueDate) {
            const currentDateKey = getEffectiveKey("report_card_issue_date");
            let dateVal = localStorage.getItem(currentDateKey);
            // Do not inherit stale bare/global dates — blank means "today on print"
            if (dateVal === null || dateVal === undefined) dateVal = "";
            inputIssueDate.value = dateVal;
        }
    };

    refreshIssuePlaceAndDate();
    refreshAssetControls.push(refreshIssuePlaceAndDate);

    // Unified Save Handler for Signatures, Rubber Stamp, Place & Issue Date
    const btnSaveAllAssets = document.querySelector("#btn-save-all-assets");
    if (btnSaveAllAssets) {
        btnSaveAllAssets.addEventListener("click", async () => {
            showLoader();
            const year = assetYearSelect ? assetYearSelect.value : "";
            const exam = assetExamSelect ? assetExamSelect.value : "";
            const payload = {};

            // 1. Signatures & Stamp — only send newly staged uploads/removals (avoid re-POSTing huge base64 every save)
            for (const ctrl of assetControls) {
                if (!ctrl) continue;
                const data = ctrl.getPendingChange();
                if (data !== null) {
                    const currentKey = ctrl.getEffectiveKey();
                    safeLocalSet(currentKey, data);
                    payload[currentKey] = data;
                    // HM sig & stamp are session/exam scoped (not class); keep bare key too
                    if (ctrl.storageKey === "report_card_hm_sig" || ctrl.storageKey === "report_card_school_stamp") {
                        safeLocalSet(ctrl.storageKey, data);
                        payload[ctrl.storageKey] = data;
                    }
                }
            }

            // 2. Issue Place & Date per session, exam & class (optional — blank date = use today on print)
            if (inputIssuePlace) {
                const placeVal = (inputIssuePlace.value || "MUZAFFARPUR").trim().toUpperCase();
                const placeKey = getEffectiveKey("report_card_issue_place");
                safeLocalSet(placeKey, placeVal);
                payload[placeKey] = placeVal;
            }

            if (inputIssueDate) {
                const dateVal = (inputIssueDate.value || "").trim();
                const dateKey = getEffectiveKey("report_card_issue_date");
                // Empty means "use today's date when printing" — clear any previous class-scoped date
                safeLocalSet(dateKey, dateVal);
                payload[dateKey] = dateVal;
            }

            if (Object.keys(payload).length > 0) {
                try {
                    const saveRes = await apiRequest("settings.save", {
                        method: "POST",
                        body: JSON.stringify(payload)
                    });
                    if (!saveRes || !saveRes.success) {
                        throw new Error((saveRes && saveRes.error) || "Server rejected settings save.");
                    }
                    try { sessionStorage.removeItem("uhs_report_card_settings_v2"); } catch (_) {}

                    // Reload fresh settings so compact Drive URLs replace raw base64 in localStorage
                    try {
                        const freshRes = await apiRequest("settings.load?prefix=report_card_", { bypassCache: true });
                        if (freshRes && freshRes.success && freshRes.settings) {
                            Object.keys(freshRes.settings).forEach(k => {
                                if (k.startsWith("report_card_")) safeLocalSet(k, freshRes.settings[k]);
                            });
                        }
                    } catch (_) {}

                    const clsLabel = assetClassSelect && assetClassSelect.value ? ` · Class ${assetClassSelect.value}` : "";
                    const sessionExamLabel = (year && exam) ? ` for ${year} (${exam})${clsLabel}` : clsLabel;
                    showToast(`Report Card details saved & synced successfully${sessionExamLabel}!`, "success");
                } catch (err) {
                    console.error("Failed to sync report card details to backend settings:", err);
                    showToast(`Failed to sync Report Card details: ${err.message || "Network/Server error"}`, "error");
                } finally {
                    hideLoader();
                    assetControls.forEach(ctrl => ctrl && ctrl.refreshPreview());
                    refreshIssuePlaceAndDate();
                }
            } else {
                hideLoader();
                showToast("All report card details are up to date.", "info");
            }
        });
    }

    const onFilterChange = () => {
        syncStreamVisibility();
        refreshAssetControls.forEach(fn => fn());
    };

    const onYearOrClassChange = async () => {
        syncStreamVisibility();
        await updateAssetSections();
        refreshAssetControls.forEach(fn => fn());
    };

    if (assetYearSelect) assetYearSelect.addEventListener("change", onYearOrClassChange);
    if (assetExamSelect) assetExamSelect.addEventListener("change", onFilterChange);
    if (assetClassSelect) assetClassSelect.addEventListener("change", onYearOrClassChange);
    if (assetStreamSelect) assetStreamSelect.addEventListener("change", onFilterChange);
    if (assetSectionSelect) assetSectionSelect.addEventListener("change", onFilterChange);

    function setupAssetControl(type, storageKey, label) {
        const btnUpload = document.querySelector(`#btn-upload-${type}`);
        const fileInput = document.querySelector(`#file-${type}`);
        const previewEl = document.querySelector(`#preview-${type}`);
        const btnRemove = document.querySelector(`#btn-remove-${type}`);

        if (!btnUpload || !fileInput || !previewEl || !btnRemove) return null;

        let pendingBase64 = null;

        const refreshPreview = () => {
            pendingBase64 = null;
            const currentKey = getEffectiveKey(storageKey);
            let savedData = localStorage.getItem(currentKey);

            // Explicit removal at this scope must not fall back to an older bare key
            if (savedData === "REMOVED") {
                previewEl.classList.remove("has-asset");
                previewEl.innerHTML = `<span style="font-size: 0.8rem;">No ${label}</span>`;
                btnRemove.style.display = "none";
                return;
            }

            if (!savedData) {
                savedData = localStorage.getItem(storageKey);
                if (savedData === "REMOVED") savedData = "";
            }

            if (savedData) {
                previewEl.classList.add("has-asset");
                previewEl.innerHTML = `<img src="${savedData}" referrerpolicy="no-referrer" style="max-height: 60px; max-width: 100%; object-fit: contain;">`;
                btnRemove.style.display = "inline-flex";
            } else {
                previewEl.classList.remove("has-asset");
                previewEl.innerHTML = `<span style="font-size: 0.8rem;">No ${label}</span>`;
                btnRemove.style.display = "none";
            }
        };

        refreshPreview();
        refreshAssetControls.push(refreshPreview);

        btnUpload.addEventListener("click", () => fileInput.click());

const optimizeImageForPrint = (base64Str, maxDim = 800) => {
    return new Promise((resolve) => {
        if (!base64Str || !base64Str.startsWith("data:image")) {
            resolve(base64Str);
            return;
        }
        const img = new Image();
        img.onload = () => {
            let width = img.width;
            let height = img.height;
            if (width <= maxDim && height <= maxDim && base64Str.length < 200000) {
                resolve(base64Str);
                return;
            }
            if (width > maxDim || height > maxDim) {
                if (width > height) {
                    height = Math.round((height * maxDim) / width);
                    width = maxDim;
                } else {
                    width = Math.round((width * maxDim) / height);
                    height = maxDim;
                }
            }
            const canvas = document.createElement("canvas");
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext("2d");
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = "high";
            ctx.drawImage(img, 0, 0, width, height);
            resolve(canvas.toDataURL("image/png"));
        };
        img.onerror = () => resolve(base64Str);
        img.src = base64Str;
    });
};

        fileInput.addEventListener("change", (e) => {
            const file = e.target.files[0];
            if (!file) return;
            if (file.size > 5 * 1024 * 1024) {
                showToast("File size must be under 5MB.", "error");
                return;
            }
            const reader = new FileReader();
            reader.onload = async (evt) => {
                showLoader();
                let b64 = evt.target.result;
                pendingBase64 = await optimizeImageForPrint(b64, 800);
                hideLoader();

                previewEl.classList.add("has-asset");
                previewEl.innerHTML = `<img src="${pendingBase64}" style="max-height: 60px; max-width: 100%; object-fit: contain; border: 2px solid var(--color-primary); border-radius: 4px;">`;
                showToast(`${label} selected. Click 'Save All Details' below to apply changes!`, "info");
            };
            reader.readAsDataURL(file);
        });

        btnRemove.addEventListener("click", () => {
            pendingBase64 = "REMOVED";
            fileInput.value = "";
            previewEl.classList.remove("has-asset");
            previewEl.innerHTML = `<span style="font-size: 0.8rem; color: var(--color-danger); font-weight: 600;">[Marked for Removal]</span>`;
            showToast(`${label} marked for removal. Click 'Save All Details' below to confirm!`, "info");
        });

        return {
            storageKey,
            getEffectiveKey: () => getEffectiveKey(storageKey),
            /** Returns pending upload/removal only; null means unchanged this session */
            getPendingChange: () => pendingBase64,
            getStagedData: () => {
                if (pendingBase64 !== null) return pendingBase64;
                const currentKey = getEffectiveKey(storageKey);
                return localStorage.getItem(currentKey) || localStorage.getItem(storageKey) || "";
            },
            refreshPreview
        };
    }

    function updateStatusText(el, checked) {
        if (!el) return;
        if (checked) {
            el.textContent = "ON";
            el.className = "status-indicator-text status-open";
        } else {
            el.textContent = "OFF";
            el.className = "status-indicator-text status-closed";
        }
    }

    const assetControls = [
        setupAssetControl("teacher-sig", "report_card_teacher_sig", "Teacher Signature"),
        setupAssetControl("school-stamp", "report_card_school_stamp", "School Stamp"),
        setupAssetControl("hm-sig", "report_card_hm_sig", "HM Signature")
    ];

    const archiveTabBtn = document.querySelector("#portal-main-tab-archive");
    const archiveCard = document.querySelector("#session-archive-manager-card");
    if (userRole === "ADMIN") {
        if (archiveTabBtn) archiveTabBtn.style.display = "inline-flex";
        if (archiveCard) archiveCard.style.display = "block";
    }

    let cmsInitialized = false;
    let archiveInitialized = false;

    const switchMainPortalTab = (tabName) => {
        if (tabName === "archive" && userRole !== "ADMIN") return;
        document.querySelectorAll(".portal-main-tab-btn").forEach((btn) => {
            const isActive = btn.dataset.portalTab === tabName;
            btn.classList.toggle("active", isActive);
            btn.setAttribute("aria-selected", isActive ? "true" : "false");
        });
        document.querySelectorAll(".portal-tab-panel").forEach((panel) => {
            panel.classList.toggle("active", panel.id === `portal-tab-${tabName}`);
        });

        if (tabName === "cms" && !cmsInitialized) {
            cmsInitialized = true;
            void initWebsiteCms({ userRole, userName, userEmail, portalLinks });
        } else if (tabName === "archive" && userRole === "ADMIN" && !archiveInitialized) {
            archiveInitialized = true;
            void initSessionArchiveManager();
        }
    };

    document.querySelectorAll(".portal-main-tab-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
            switchMainPortalTab(btn.dataset.portalTab || "settings");
        });
    });

    switchMainPortalTab("settings");
};

async function initSessionArchiveManager() {
    const healthBadge = document.querySelector("#archive-health-badge");
    const activeSel = document.querySelector("#admin-active-session-select");
    const btnSetActive = document.querySelector("#btn-set-active-session");
    const tbody = document.querySelector("#archive-sessions-tbody");
    const mobileCards = document.querySelector("#archive-sessions-mobile");
    const vaultList = document.querySelector("#archived-vault-list");

    const wireArchiveButtons = (rootEl) => {
        if (!rootEl) return;
        rootEl.querySelectorAll(".btn-archive-sess").forEach((btn) => {
            btn.addEventListener("click", async () => {
                const targetSess = btn.getAttribute("data-sess");
                if (!targetSess) return;
                const typed = prompt(`This will copy ALL ${targetSess} records into Drive/UHS_Session_Archives/UHS_Archive_${targetSess}, verify row counts 1:1, and then prune ${targetSess} from live sheets.\n\nType "ARCHIVE ${targetSess}" to confirm:`);
                if (typed !== `ARCHIVE ${targetSess}`) {
                    showToast("Archive cancelled (confirmation text did not match).", "warning");
                    return;
                }
                showLoader();
                try {
                    const res = await apiRequest("session.archive", {
                        method: "POST",
                        body: JSON.stringify({ academicSession: targetSess })
                    });
                    if (!res.success) throw new Error(res.error || "Archive failed.");
                    clearCachedSessionState();
                    showToast(res.message || `Session ${targetSess} archived!`, "success");
                    await loadStats();
                } catch (err) {
                    showToast(err.message || "Archive failed.", "error");
                } finally {
                    hideLoader();
                }
            });
        });
    };

    const renderStats = (data) => {
        if (healthBadge) {
            const pct = data.cellUsagePercent ?? 0;
            const cellsFmt = Number(data.totalCells || 0).toLocaleString("en-IN");
            healthBadge.textContent = `Cells: ${cellsFmt} (${pct}% of 10M free quota) • Logs: ${data.logsCount || 0}`;
        }

        if (activeSel) {
            const cur = data.activeSession || "";
            const nextYr = (() => {
                const m = String(cur).match(/^(\d{4})/);
                if (!m) return "";
                const y = parseInt(m[1], 10) + 1;
                return `${y}-${String(y + 1).slice(-2)}`;
            })();
            const prevYr = data.previousSession || "";
            const opts = Array.from(new Set([cur, nextYr, prevYr, ...(data.detectedSessions || [])].filter(Boolean)))
                .sort((a, b) => b.localeCompare(a));
            activeSel.innerHTML = opts.map(s => `<option value="${s}">${s}${s === cur ? " (Active)" : ""}</option>`).join("");
            if (cur) activeSel.value = cur;
        }

        const rows = data.sessionsBreakdown || [];
        const getStatusBadge = (status) => {
            if (status === "ACTIVE") return `<span class="badge badge-green">Active (Current)</span>`;
            if (status === "PREVIOUS") return `<span class="badge badge-green">Previous (Live)</span>`;
            return `<span class="badge badge-red">Older (Archivable)</span>`;
        };

        if (tbody) {
            if (!rows.length) {
                tbody.innerHTML = `<tr><td colspan="8" style="padding: 16px; text-align: center; color: var(--color-muted);">No session records found.</td></tr>`;
            } else {
                tbody.innerHTML = rows.map((r) => {
                    const badgeHtml = getStatusBadge(r.status);
                    const actionHtml = r.status === "ARCHIVABLE"
                        ? `<button type="button" class="btn btn-secondary btn-archive-sess" data-sess="${r.session}" style="min-height: 32px; padding: 4px 10px; font-size: 0.78rem; font-weight: 700; background: #d97706; border-color: #d97706; color: #fff;">📦 Archive Session</button>`
                        : `<span style="font-size: 0.78rem; color: var(--color-muted);">Kept Live</span>`;

                    return `
                        <tr style="border-bottom: 1px solid var(--color-border);">
                            <td style="padding: 10px 12px; font-weight: 700;">${r.session}</td>
                            <td style="padding: 10px 12px; text-align: right;">${r.schoolDB}</td>
                            <td style="padding: 10px 12px; text-align: right;">${r.subjectTags}</td>
                            <td style="padding: 10px 12px; text-align: right;">${r.examMarks}</td>
                            <td style="padding: 10px 12px; text-align: right;">${r.registrations}</td>
                            <td style="padding: 10px 12px; text-align: right;">${r.admissions}</td>
                            <td style="padding: 10px 12px; text-align: center;">${badgeHtml}</td>
                            <td style="padding: 10px 12px; text-align: right;">${actionHtml}</td>
                        </tr>`;
                }).join("");
                wireArchiveButtons(tbody);
            }
        }

        if (mobileCards) {
            if (!rows.length) {
                mobileCards.innerHTML = `<div style="padding: 16px; text-align: center; color: var(--color-muted); font-size: 0.85rem;">No session records found.</div>`;
            } else {
                mobileCards.innerHTML = rows.map((r) => {
                    const badgeHtml = getStatusBadge(r.status);
                    const actionHtml = r.status === "ARCHIVABLE"
                        ? `<button type="button" class="btn btn-secondary btn-archive-sess" data-sess="${r.session}" style="width: 100%; min-height: 40px; font-size: 0.84rem; font-weight: 700; background: #d97706; border-color: #d97706; color: #fff;">📦 Archive ${r.session} to Drive</button>`
                        : `<span style="font-size: 0.78rem; color: var(--color-muted); font-weight: 600;">Kept Live in Active Sheets</span>`;

                    return `
                        <article class="cms-item-card" style="gap: 10px;">
                            <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px;">
                                <strong style="font-size: 1rem; color: var(--color-text);">${r.session}</strong>
                                ${badgeHtml}
                            </div>
                            <div class="session-stat-grid">
                                <div class="session-stat-cell"><span>SchoolDB</span><strong>${r.schoolDB}</strong></div>
                                <div class="session-stat-cell"><span>Subjects</span><strong>${r.subjectTags}</strong></div>
                                <div class="session-stat-cell"><span>Marks</span><strong>${r.examMarks}</strong></div>
                                <div class="session-stat-cell"><span>Reg</span><strong>${r.registrations}</strong></div>
                                <div class="session-stat-cell"><span>Adm</span><strong>${r.admissions}</strong></div>
                            </div>
                            <div style="padding-top: 6px; border-top: 1px dashed var(--color-border); text-align: right;">
                                ${actionHtml}
                            </div>
                        </article>`;
                }).join("");
                wireArchiveButtons(mobileCards);
            }
        }

        if (vaultList) {
            const archs = data.archives || [];
            if (!archs.length) {
                vaultList.innerHTML = `<span style="font-size: 0.85rem; color: var(--color-muted);">No archived sessions yet.</span>`;
            } else {
                vaultList.innerHTML = archs.map((a) => `
                    <div style="display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; padding: 12px 14px; border: 1px solid var(--color-border); border-radius: var(--radius-md); background: var(--color-surface);">
                        <div>
                            <strong style="color: var(--color-text);">UHS_Archive_${a.session}</strong>
                            <div style="font-size: 0.78rem; color: var(--color-muted); margin-top: 2px;">
                                Archived on ${a.archivedAt ? new Date(a.archivedAt).toLocaleDateString("en-IN") : "-"} by ${a.archivedBy || "-"}
                            </div>
                        </div>
                        <a href="${a.url}" target="_blank" rel="noopener" class="btn btn-primary" style="min-height: 36px; padding: 6px 14px; font-size: 0.82rem; text-decoration: none;">
                            <span class="material-symbols-rounded" style="font-size: 1.05rem;">open_in_new</span>
                            Open Archive Sheet
                        </a>
                    </div>
                `).join("");
            }
        }
    };

    const loadStats = async () => {
        try {
            const res = await apiRequest("session.stats");
            if (res && res.success) {
                renderStats(res);
            } else {
                throw new Error(res?.error || "Could not load database stats.");
            }
        } catch (err) {
            if (healthBadge) healthBadge.textContent = "Stats unavailable";
            console.error("session.stats error:", err);
        }
    };

    if (btnSetActive && activeSel) {
        btnSetActive.addEventListener("click", async () => {
            const newSess = activeSel.value;
            if (!newSess) return;
            if (!confirm(`Set "${newSess}" as the Current Active Academic Session? Promoted Class 9→10 and Class 11→12 subject tags will also be carried forward automatically.`)) return;
            showLoader();
            try {
                const res = await apiRequest("session.setActive", {
                    method: "POST",
                    body: JSON.stringify({ academicSession: newSess, carryForwardTags: true })
                });
                if (!res.success) throw new Error(res.error || "Failed to update active session.");
                clearCachedSessionState();
                const cf = res.promotedTags;
                const cfMsg = cf && cf.totalCarried > 0
                    ? ` Auto-carried subjects for ${cf.carriedClass10Count || 0} Class 10 & ${cf.carriedClass12Count || 0} Class 12 students.`
                    : "";
                showToast(`Active session updated to ${newSess}.${cfMsg}`, "success");
                const assetYearSelect = document.querySelector("#asset-academic-year");
                if (assetYearSelect) await populateSessionSelect(assetYearSelect, { forceRefresh: true });
                await loadStats();
            } catch (err) {
                showToast(err.message || "Failed to switch active session.", "error");
            } finally {
                hideLoader();
            }
        });
    }

    await loadStats();
}

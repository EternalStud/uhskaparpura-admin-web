"use strict";

import { apiRequest } from "../../../services/api.js?t=202612191430";
import { showToast } from "../../../components/toast.js";
import { showLoader, hideLoader } from "../../../components/loader.js?t=202612191430";

const DEFAULT_GALLERY_URL = "https://drive.google.com/drive/folders/1fYqzZA8aM9VlTtkM7Z92DWV1Ck6M9eXn?usp=sharing";

const escHtml = (val) => String(val == null ? "" : val)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const safeHttpUrl = (val) => {
    const s = String(val || "").trim();
    return /^https?:\/\//i.test(s) ? s : "";
};

const readFileAsDataUrl = (file) => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Could not read file."));
    reader.readAsDataURL(file);
});

/**
 * Compresses images client-side (preserving fast uploads & GAS 1.5 MB limit).
 */
const compressImageForWeb = (file, maxDim = 1280, quality = 0.85) => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (ev) => {
        const raw = String(ev.target.result || "");
        const img = new Image();
        img.onload = () => {
            let { width, height } = img;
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
            resolve(canvas.toDataURL("image/jpeg", quality));
        };
        img.onerror = () => reject(new Error("Selected image file could not be decoded."));
        img.src = raw;
    };
    reader.onerror = () => reject(new Error("Failed to read selected image."));
    reader.readAsDataURL(file);
});

/**
 * Opens an in-page full-screen photo preview modal (supports both https and data URLs).
 */
const openPhotoPreviewModal = (src, caption = "Photo Preview") => {
    const cleanSrc = String(src || "").trim();
    if (!cleanSrc) return;

    const existing = document.getElementById("cms-photo-modal");
    if (existing) existing.remove();

    const overlay = document.createElement("div");
    overlay.id = "cms-photo-modal";
    overlay.style.cssText = [
        "position:fixed",
        "inset:0",
        "z-index:9999",
        "background:rgba(15,23,42,0.88)",
        "backdrop-filter:blur(4px)",
        "display:flex",
        "flex-direction:column",
        "align-items:center",
        "justify-content:center",
        "padding:20px",
        "gap:12px"
    ].join(";");

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.setAttribute("aria-label", "Close photo preview");
    closeBtn.textContent = "✕ Close";
    closeBtn.style.cssText = [
        "align-self:flex-end",
        "padding:8px 14px",
        "border-radius:999px",
        "border:1px solid rgba(255,255,255,0.28)",
        "background:rgba(30,41,59,0.9)",
        "color:#fff",
        "font-size:0.85rem",
        "font-weight:700",
        "cursor:pointer"
    ].join(";");

    const img = document.createElement("img");
    img.src = cleanSrc;
    img.referrerPolicy = "no-referrer";
    img.alt = caption;
    img.style.cssText = [
        "max-width:min(94vw,1080px)",
        "max-height:78vh",
        "border-radius:12px",
        "object-fit:contain",
        "box-shadow:0 20px 50px rgba(0,0,0,0.45)",
        "background:#0f172a"
    ].join(";");

    const capEl = document.createElement("div");
    capEl.textContent = caption;
    capEl.style.cssText = "color:#e2e8f0;font-size:0.9rem;font-weight:600;text-align:center;";

    const cleanup = () => {
        document.removeEventListener("keydown", onKey);
        overlay.remove();
    };
    const onKey = (ev) => {
        if (ev.key === "Escape") cleanup();
    };

    closeBtn.addEventListener("click", cleanup);
    overlay.addEventListener("click", (ev) => {
        if (ev.target === overlay) cleanup();
    });
    document.addEventListener("keydown", onKey);

    overlay.appendChild(closeBtn);
    overlay.appendChild(img);
    overlay.appendChild(capEl);
    document.body.appendChild(overlay);
};

export async function initWebsiteCms({ userRole = "", userName = "", userEmail = "", portalLinks = {} } = {}) {
    const card = document.querySelector("#website-cms-card");
    if (!card) return;
    if (card.dataset.cmsInitialized === "1") return;
    card.dataset.cmsInitialized = "1";

    const q = (sel) => card.querySelector(sel);
    const isAdminOrHm = userRole === "ADMIN" || userRole === "HM";
    const isTeacher = userRole === "TEACHER";
    const canWriteNotices = isAdminOrHm || isTeacher;

    const canManageNotice = (n) => {
        if (isAdminOrHm) return true;
        if (!isTeacher) return false;
        const authorNorm = String(n?.teacher || "").trim().toLowerCase();
        if (!authorNorm) return false;
        const nameNorm = String(userName || "").trim().toLowerCase();
        const emailNorm = String(userEmail || "").trim().toLowerCase();
        return Boolean((nameNorm && authorNorm === nameNorm) || (emailNorm && authorNorm === emailNorm));
    };

    const state = {
        activeTab: "notices",
        notices: [],
        noticesLoaded: false,
        noticeFilter: "all",
        pendingNoticeFileB64: "",
        pendingNoticeFileName: "",
        principalData: null,
        principalLoaded: false,
        pendingHmPhotoB64: "",
        pendingStaffPhotoB64: "",
        statsData: null,
        statsLoaded: false
    };

    if (isTeacher) {
        const innerTabBar = q(".cms-tab-bar");
        const pPanel = q("#cms-panel-principal");
        const sPanel = q("#cms-panel-shortcuts");
        const cmsTitle = q(".cms-title");
        const cmsSubtitle = q(".cms-subtitle");
        if (innerTabBar) innerTabBar.style.display = "none";
        if (pPanel) pPanel.style.display = "none";
        if (sPanel) sPanel.style.display = "none";
        if (cmsTitle) {
            cmsTitle.innerHTML = `<span class="material-symbols-rounded" style="color: var(--color-primary);">campaign</span> सूचना पट्ट (Notice Board)`;
        }
        if (cmsSubtitle) {
            cmsSubtitle.textContent = "Publish notices with optional PDF/image attachments straight to the public school website.";
        }
    }

    const setWriteDisabledState = () => {
        const roBanner = q("#cms-readonly-banner");
        if (roBanner) roBanner.style.display = canWriteNotices ? "none" : "flex";
        card.querySelectorAll(".cms-write-control").forEach((el) => {
            const allowEl = el.closest("#cms-panel-notices") ? canWriteNotices : isAdminOrHm;
            if (allowEl) {
                el.removeAttribute("disabled");
                if (el.dataset.prevDisplay) {
                    el.style.display = el.dataset.prevDisplay;
                }
            } else {
                if (el.tagName === "BUTTON" || el.tagName === "INPUT" || el.tagName === "SELECT" || el.tagName === "TEXTAREA") {
                    el.setAttribute("disabled", "disabled");
                }
                if (el.tagName === "BUTTON" && el.id !== "btn-cms-refresh") {
                    el.style.display = "none";
                }
            }
        });
    };
    setWriteDisabledState();

    // =====================================================================
    // DIRECT EXTERNAL SHORTCUTS (Google Drive Gallery & Master Google Sheet)
    // =====================================================================
    const applyShortcutLink = (anchorEl, urlValue, label) => {
        if (!anchorEl) return;
        const cleanUrl = safeHttpUrl(urlValue);
        if (cleanUrl) {
            anchorEl.href = cleanUrl;
            anchorEl.dataset.missingUrl = "0";
        } else {
            anchorEl.href = "#";
            anchorEl.dataset.missingUrl = "1";
        }
        anchorEl.addEventListener("click", (ev) => {
            if (anchorEl.dataset.missingUrl === "1") {
                ev.preventDefault();
                showToast(`${label} link is not configured yet in Portal Settings.`, "warning");
            }
        });
    };

    applyShortcutLink(q("#cms-link-gallery-drive"), portalLinks?.galleryFolderUrl || DEFAULT_GALLERY_URL, "Gallery Google Drive Folder");
    applyShortcutLink(q("#cms-link-master-sheet"), portalLinks?.spreadsheetUrl, "Master Google Sheet");

    // =====================================================================
    // TAB 1: NOTICES
    // =====================================================================
    const noticesListEl = q("#cms-notices-list");
    const noticeEditor = q("#cms-notice-editor");
    const noticeFileInput = q("#cms-notice-file");
    const noticeFileStatus = q("#cms-notice-file-status");

    const resetNoticeEditor = (notice = null) => {
        q("#cms-notice-id").value = notice?.id || "";
        q("#cms-notice-title").value = notice?.title || "";
        q("#cms-notice-category").value = notice?.category || "🔵 General";
        q("#cms-notice-priority").value = notice?.priority || "Normal";
        q("#cms-notice-details").value = notice?.details || "";
        q("#cms-notice-docs").value = notice?.documents || "";
        q("#cms-notice-lastdate").value = notice?.lastDate || "";
        q("#cms-notice-expiry").value = notice?.expiryDate || "";
        q("#cms-notice-pdf-url").value = notice?.pdf || "";
        q("#cms-notice-active").checked = notice ? Boolean(notice.active) : true;
        q("#cms-notice-form-heading").textContent = notice ? "Edit Notice" : "Publish New Notice";
        state.pendingNoticeFileB64 = "";
        state.pendingNoticeFileName = "";
        if (noticeFileInput) noticeFileInput.value = "";
        if (noticeFileStatus) {
            noticeFileStatus.textContent = notice?.pdf ? "Existing attachment URL linked." : "No file staged";
        }
    };

    const renderNotices = () => {
        const badge = q("#cms-badge-notices");
        if (badge) badge.textContent = String(state.notices.length);
        if (!noticesListEl) return;

        const filtered = state.notices.filter((n) => {
            if (state.noticeFilter === "active") return n.active && !n.expired;
            if (state.noticeFilter === "expired") return !n.active || n.expired;
            return true;
        });

        if (!filtered.length) {
            noticesListEl.innerHTML = `<div class="cms-empty-state">No notices match this filter. Click <strong>+ New Notice</strong> to publish one.</div>`;
            return;
        }

        noticesListEl.innerHTML = filtered.map((n) => {
            const isHigh = n.priority === "High";
            const statusPill = !n.active
                ? `<span class="cms-pill grey">Hidden</span>`
                : (n.expired ? `<span class="cms-pill amber">Expired</span>` : `<span class="cms-pill green">Live</span>`);
            const priPill = isHigh ? `<span class="cms-pill red">High Priority</span>` : "";
            const pdfHref = safeHttpUrl(n.pdf);
            const dateParts = [];
            if (n.lastDate) dateParts.push(`📅 Last: ${escHtml(n.lastDate)}`);
            if (n.expiryDate) dateParts.push(`⏳ Hide after: ${escHtml(n.expiryDate)}`);

            return `
                <article class="cms-item-card ${isHigh ? "is-high" : ""} ${(!n.active || n.expired) ? "is-inactive" : ""}">
                    <div>
                        <div class="cms-badges-row" style="margin-bottom: 8px;">
                            <span class="cms-pill">${escHtml(n.category || "🔵 General")}</span>
                            ${priPill}
                            ${statusPill}
                        </div>
                        <h4 class="cms-item-title">${escHtml(n.title)}</h4>
                        ${n.details ? `<p class="cms-item-desc" style="margin-top: 6px;">${escHtml(n.details)}</p>` : ""}
                        ${dateParts.length ? `<div class="cms-meta-row" style="margin-top: 8px;"><span>${dateParts.join(" &bull; ")}</span></div>` : ""}
                    </div>
                    <div class="cms-card-footer">
                        ${pdfHref ? `<a href="${escHtml(pdfHref)}" target="_blank" rel="noopener noreferrer" class="cms-pill" style="text-decoration: none;">📎 Attachment</a>` : `<span style="font-size: 0.75rem; color: var(--color-text-muted);">${escHtml(n.teacher || "")}</span>`}
                        ${canManageNotice(n) ? `
                        <div class="cms-card-actions cms-write-control">
                            <button type="button" class="btn btn-ghost cms-btn-sm btn-edit-notice" data-id="${escHtml(n.id)}">Edit</button>
                            <button type="button" class="btn cms-btn-sm cms-btn-danger-soft btn-del-notice" data-id="${escHtml(n.id)}">Delete</button>
                        </div>
                        ` : (n.teacher ? `<span style="font-size: 0.72rem; color: var(--color-text-muted);">Posted by ${escHtml(n.teacher)}</span>` : "")}
                    </div>
                </article>
            `;
        }).join("");

        setWriteDisabledState();

        noticesListEl.querySelectorAll(".btn-edit-notice").forEach((btn) => {
            btn.addEventListener("click", () => {
                const target = state.notices.find((item) => item.id === btn.dataset.id);
                if (!target) return;
                resetNoticeEditor(target);
                if (noticeEditor) {
                    noticeEditor.style.display = "block";
                    noticeEditor.scrollIntoView({ behavior: "smooth", block: "nearest" });
                }
            });
        });

        noticesListEl.querySelectorAll(".btn-del-notice").forEach((btn) => {
            btn.addEventListener("click", async () => {
                const target = state.notices.find((item) => item.id === btn.dataset.id);
                if (!target || !confirm(`Delete notice "${target.title}"?`)) return;
                showLoader();
                try {
                    const res = await apiRequest("portal.notice.delete", {
                        method: "POST",
                        body: JSON.stringify({ id: target.id })
                    });
                    if (!res.success) throw new Error(res.error || "Failed to delete notice.");
                    state.notices = state.notices.filter((item) => item.id !== target.id);
                    renderNotices();
                    showToast("Notice deleted from website.", "success");
                } catch (err) {
                    showToast(err.message || "Delete failed.", "error");
                } finally {
                    hideLoader();
                }
            });
        });
    };

    const loadNotices = async (force = false) => {
        if (state.noticesLoaded && !force) return;
        if (noticesListEl) noticesListEl.innerHTML = `<div class="cms-empty-state">Loading notices...</div>`;
        try {
            const res = await apiRequest("portal.notices.list", { bypassCache: force });
            if (!res.success) throw new Error(res.error || "Could not load notices.");
            state.notices = Array.isArray(res.notices) ? res.notices : [];
            state.noticesLoaded = true;
            renderNotices();
        } catch (err) {
            if (noticesListEl) {
                noticesListEl.innerHTML = `<div class="cms-empty-state">${escHtml(err.message || "Failed to load notices.")}</div>`;
            }
        }
    };

    q("#btn-new-notice")?.addEventListener("click", () => {
        resetNoticeEditor(null);
        if (noticeEditor) noticeEditor.style.display = "block";
        q("#cms-notice-title")?.focus();
    });

    q("#btn-close-notice-editor")?.addEventListener("click", () => {
        if (noticeEditor) noticeEditor.style.display = "none";
    });
    q("#btn-cancel-notice")?.addEventListener("click", () => {
        if (noticeEditor) noticeEditor.style.display = "none";
    });

    q("#btn-cms-notice-file")?.addEventListener("click", () => {
        noticeFileInput?.click();
    });

    noticeFileInput?.addEventListener("change", async (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        if (file.type === "application/pdf" && file.size > 4 * 1024 * 1024) {
            showToast("PDF attachment must be under 4 MB.", "error");
            noticeFileInput.value = "";
            return;
        }
        showLoader();
        try {
            if (file.type.startsWith("image/")) {
                state.pendingNoticeFileB64 = await compressImageForWeb(file, 1400, 0.85);
            } else {
                state.pendingNoticeFileB64 = await readFileAsDataUrl(file);
            }
            state.pendingNoticeFileName = file.name || "attachment";
            if (noticeFileStatus) {
                noticeFileStatus.textContent = `Ready to upload: ${file.name}`;
            }
        } catch (err) {
            showToast(err.message || "Could not prepare file.", "error");
        } finally {
            hideLoader();
        }
    });

    q("#btn-save-notice")?.addEventListener("click", async () => {
        const title = String(q("#cms-notice-title").value || "").trim();
        if (!title) {
            showToast("Please enter a notice title.", "warning");
            return;
        }
        const payload = {
            id: q("#cms-notice-id").value || undefined,
            title,
            category: q("#cms-notice-category").value,
            priority: q("#cms-notice-priority").value,
            details: q("#cms-notice-details").value,
            documents: q("#cms-notice-docs").value,
            lastDate: q("#cms-notice-lastdate").value,
            expiryDate: q("#cms-notice-expiry").value,
            pdf: q("#cms-notice-pdf-url").value,
            active: q("#cms-notice-active").checked
        };
        if (state.pendingNoticeFileB64) {
            payload.attachmentBase64 = state.pendingNoticeFileB64;
            payload.attachmentName = state.pendingNoticeFileName;
        }

        showLoader();
        try {
            const res = await apiRequest("portal.notice.save", {
                method: "POST",
                body: JSON.stringify(payload)
            });
            if (!res.success) throw new Error(res.error || "Failed to save notice.");
            if (noticeEditor) noticeEditor.style.display = "none";
            resetNoticeEditor(null);
            await loadNotices(true);
            showToast("Notice saved & live on website!", "success");
        } catch (err) {
            showToast(err.message || "Failed to save notice.", "error");
        } finally {
            hideLoader();
        }
    });

    card.querySelectorAll("[data-notice-filter]").forEach((chip) => {
        chip.addEventListener("click", () => {
            card.querySelectorAll("[data-notice-filter]").forEach((c) => c.classList.remove("active"));
            chip.classList.add("active");
            state.noticeFilter = chip.dataset.noticeFilter || "all";
            renderNotices();
        });
    });

    // =====================================================================
    // TAB 2: PRINCIPAL & STAFF GROUP PHOTO (Clickable Previews)
    // =====================================================================
    const wirePreviewImageClick = (containerEl, caption) => {
        const img = containerEl?.querySelector("img");
        if (!img) return;
        img.title = "Click to zoom photo";
        img.addEventListener("click", () => openPhotoPreviewModal(img.src, caption));
    };

    const renderPrincipal = () => {
        const d = state.principalData || {};
        const p = d.principal || {};
        q("#cms-hm-title").value = p.title || "प्रधानाध्यापक का संदेश";
        q("#cms-hm-name").value = p.name || "";
        q("#cms-hm-designation").value = p.designation || "प्रधानाध्यापक";
        q("#cms-hm-subtitle").value = p.subtitle || "";
        q("#cms-hm-mobile").value = p.mobile || "";
        q("#cms-hm-message").value = p.message || "";

        const hmPrev = q("#cms-hm-photo-preview");
        const staffPrev = q("#cms-staff-photo-preview");
        if (hmPrev) {
            hmPrev.innerHTML = d.principalPhoto
                ? `<img src="${escHtml(d.principalPhoto)}" referrerpolicy="no-referrer" alt="HM Photo">`
                : `<span style="font-size: 0.8rem; color: var(--color-text-muted);">No photo uploaded</span>`;
            wirePreviewImageClick(hmPrev, p.name ? `${p.name} — Headmaster` : "Headmaster Photo");
        }
        if (staffPrev) {
            staffPrev.innerHTML = d.staffPhoto
                ? `<img src="${escHtml(d.staffPhoto)}" referrerpolicy="no-referrer" alt="Staff Group Photo">`
                : `<span style="font-size: 0.8rem; color: var(--color-text-muted);">No photo uploaded</span>`;
            wirePreviewImageClick(staffPrev, "School Staff Group Photo");
        }
    };

    const loadPrincipal = async (force = false) => {
        if (state.principalLoaded && !force) return;
        const hmPrev = q("#cms-hm-photo-preview");
        const staffPrev = q("#cms-staff-photo-preview");
        if (!state.principalLoaded) {
            if (hmPrev) hmPrev.innerHTML = `<span style="font-size: 0.8rem; color: var(--color-text-muted);">Loading photo...</span>`;
            if (staffPrev) staffPrev.innerHTML = `<span style="font-size: 0.8rem; color: var(--color-text-muted);">Loading photo...</span>`;
        }
        try {
            const res = await apiRequest("portal.principal.get", { bypassCache: force });
            if (!res.success) throw new Error(res.error || "Could not load principal info.");
            state.principalData = res;
            state.principalLoaded = true;
            state.pendingHmPhotoB64 = "";
            state.pendingStaffPhotoB64 = "";
            renderPrincipal();
        } catch (err) {
            if (hmPrev && !state.principalLoaded) hmPrev.innerHTML = `<span style="font-size: 0.8rem; color: var(--color-text-muted);">Failed to load photo</span>`;
            if (staffPrev && !state.principalLoaded) staffPrev.innerHTML = `<span style="font-size: 0.8rem; color: var(--color-text-muted);">Failed to load photo</span>`;
            showToast(err.message || "Failed to load principal info.", "error");
        }
    };

    q("#btn-cms-hm-photo")?.addEventListener("click", () => q("#cms-hm-photo-input")?.click());
    q("#btn-cms-staff-photo")?.addEventListener("click", () => q("#cms-staff-photo-input")?.click());

    q("#cms-hm-photo-input")?.addEventListener("change", async (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        showLoader();
        try {
            const b64 = await compressImageForWeb(file, 1000, 0.85);
            state.pendingHmPhotoB64 = b64;
            const hmPrev = q("#cms-hm-photo-preview");
            if (hmPrev) {
                hmPrev.innerHTML = `<img src="${b64}" alt="New HM Photo">`;
                wirePreviewImageClick(hmPrev, "Staged Headmaster Photo");
            }
            showToast("HM photo staged. Click Save Principal & Staff Details.", "info");
        } catch (err) {
            showToast(err.message || "Invalid image.", "error");
        } finally {
            hideLoader();
        }
    });

    q("#cms-staff-photo-input")?.addEventListener("change", async (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        showLoader();
        try {
            const b64 = await compressImageForWeb(file, 1400, 0.85);
            state.pendingStaffPhotoB64 = b64;
            const staffPrev = q("#cms-staff-photo-preview");
            if (staffPrev) {
                staffPrev.innerHTML = `<img src="${b64}" alt="New Staff Photo">`;
                wirePreviewImageClick(staffPrev, "Staged Staff Group Photo");
            }
            showToast("Staff group photo staged. Click Save Principal & Staff Details.", "info");
        } catch (err) {
            showToast(err.message || "Invalid image.", "error");
        } finally {
            hideLoader();
        }
    });

    q("#btn-save-principal")?.addEventListener("click", async () => {
        const payload = {
            principal: {
                title: q("#cms-hm-title").value,
                name: q("#cms-hm-name").value,
                designation: q("#cms-hm-designation").value,
                subtitle: q("#cms-hm-subtitle").value,
                mobile: q("#cms-hm-mobile").value,
                message: q("#cms-hm-message").value
            }
        };
        if (state.pendingHmPhotoB64) payload.principalPhotoBase64 = state.pendingHmPhotoB64;
        if (state.pendingStaffPhotoB64) payload.staffPhotoBase64 = state.pendingStaffPhotoB64;

        showLoader();
        try {
            const res = await apiRequest("portal.principal.save", {
                method: "POST",
                body: JSON.stringify(payload)
            });
            if (!res.success) throw new Error(res.error || "Failed to save principal details.");
            state.principalData = res;
            state.pendingHmPhotoB64 = "";
            state.pendingStaffPhotoB64 = "";
            renderPrincipal();
            showToast("Principal message & photos updated on website!", "success");
        } catch (err) {
            showToast(err.message || "Save failed.", "error");
        } finally {
            hideLoader();
        }
    });

    // =====================================================================
    // TAB 3: GALLERY & SHEET SHORTCUTS + READ-ONLY LIVE STUDENT SUMMARY
    // =====================================================================
    const renderStatsSummary = () => {
        const d = state.statsData || { stats: {}, studentDetails: [] };
        const stuKpi = q("#cms-kpi-students");
        const tchKpi = q("#cms-kpi-teachers");
        const clkKpi = q("#cms-kpi-clerks");
        if (stuKpi) stuKpi.textContent = String(d.stats?.students ?? 0);
        if (tchKpi) tchKpi.textContent = String(d.stats?.teachers ?? 0);
        if (clkKpi) clkKpi.textContent = String(d.stats?.clerks ?? 0);

        const sourceBadge = q("#cms-stu-source-badge");
        if (sourceBadge) {
            if (d.studentStatsSource === "MANUAL") {
                sourceBadge.className = "cms-pill amber";
                sourceBadge.textContent = `✏️ Manual Mode (Session ${d.activeSession || ""})`;
            } else {
                sourceBadge.className = "cms-pill green";
                sourceBadge.textContent = `⚡ Auto-Synced from SchoolDB (${d.activeSession || ""})`;
            }
        }

        const grid = q("#cms-stu-summary-grid");
        const rows = Array.isArray(d.studentDetails) ? d.studentDetails : [];
        if (grid) {
            if (!rows.length) {
                grid.innerHTML = `<div class="cms-empty-state" style="grid-column: 1 / -1;">No class strength records found for session ${escHtml(d.activeSession || "")}.</div>`;
            } else {
                grid.innerHTML = rows.map((r) => {
                    const boys = Number(r.boys || 0);
                    const girls = Number(r.girls || 0);
                    const total = Number(r.total || (boys + girls));
                    const secLabel = r.section ? ` &bull; ${escHtml(r.section)}` : "";
                    return `
                        <div class="cms-stu-chip">
                            <div class="cms-stu-chip-head">
                                <span>Class ${escHtml(r.class)}${secLabel}</span>
                                <span class="cms-pill green">${total}</span>
                            </div>
                            <div class="cms-stu-chip-sub">
                                <span>👦 Boys: <strong>${boys}</strong></span>
                                <span>👧 Girls: <strong>${girls}</strong></span>
                            </div>
                        </div>
                    `;
                }).join("");
            }
        }
    };

    const loadStatsSummary = async (force = false) => {
        if (state.statsLoaded && !force) return;
        const grid = q("#cms-stu-summary-grid");
        if (grid) grid.innerHTML = `<div class="cms-empty-state" style="grid-column: 1 / -1;">Loading live SchoolDB student counts...</div>`;
        try {
            const res = await apiRequest("portal.stats.get", { bypassCache: force });
            if (!res.success) throw new Error(res.error || "Could not load student statistics.");
            state.statsData = res;
            state.statsLoaded = true;
            renderStatsSummary();
        } catch (err) {
            if (grid) {
                grid.innerHTML = `<div class="cms-empty-state" style="grid-column: 1 / -1;">${escHtml(err.message || "Failed to load student summary.")}</div>`;
            }
        }
    };

    q("#btn-cms-clear-cache")?.addEventListener("click", async () => {
        showLoader();
        try {
            const res = await apiRequest("portal.cache.clear", {
                method: "POST",
                body: JSON.stringify({})
            });
            if (!res.success) throw new Error(res.error || "Failed to clear website cache.");
            state.noticesLoaded = false;
            state.principalLoaded = false;
            state.statsLoaded = false;
            await loadStatsSummary(true);
            showToast("Website & gallery cache cleared! Public changes are now live.", "success");
        } catch (err) {
            showToast(err.message || "Failed to clear cache.", "error");
        } finally {
            hideLoader();
        }
    });

    // =====================================================================
    // CMS INNER TAB SWITCHING & REFRESH
    // =====================================================================
    const switchTab = (tabName) => {
        const targetTab = (isTeacher && tabName !== "notices") ? "notices" : tabName;
        state.activeTab = targetTab;
        card.querySelectorAll("[data-cms-tab]").forEach((btn) => {
            const isActive = btn.dataset.cmsTab === targetTab;
            btn.classList.toggle("active", isActive);
            btn.setAttribute("aria-selected", isActive ? "true" : "false");
        });
        card.querySelectorAll(".cms-panel").forEach((panel) => {
            panel.classList.toggle("active", panel.id === `cms-panel-${targetTab}`);
        });

        if (targetTab === "notices") void loadNotices(false);
        else if (targetTab === "principal") void loadPrincipal(false);
        else if (targetTab === "shortcuts") void loadStatsSummary(false);
    };

    card.querySelectorAll("[data-cms-tab]").forEach((btn) => {
        btn.addEventListener("click", () => {
            switchTab(btn.dataset.cmsTab || "notices");
        });
    });

    q("#btn-cms-refresh")?.addEventListener("click", async () => {
        showLoader();
        try {
            if (state.activeTab === "notices") await loadNotices(true);
            else if (state.activeTab === "principal") await loadPrincipal(true);
            else if (state.activeTab === "shortcuts") await loadStatsSummary(true);
            showToast("Refreshed latest live website data.", "success");
        } finally {
            hideLoader();
        }
    });

    switchTab("notices");
}

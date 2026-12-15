"use strict";

import { apiRequest } from "../../../services/api.js";
import { showToast } from "../../../components/toast.js";
import { showLoader, hideLoader } from "../../../components/loader.js?t=202612151330";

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

export async function initWebsiteCms({ userRole } = {}) {
    const card = document.querySelector("#website-cms-card");
    if (!card) return;

    const canWrite = userRole === "ADMIN" || userRole === "HM";
    const readonlyBanner = document.querySelector("#cms-readonly-banner");
    if (!canWrite) {
        if (readonlyBanner) readonlyBanner.style.display = "flex";
        card.querySelectorAll(".cms-write-control").forEach(el => {
            el.style.display = "none";
        });
    }

    const state = {
        activeTab: "notices",
        noticeFilter: "all",
        notices: [],
        noticesLoaded: false,
        pendingNoticeFileB64: "",
        pendingNoticeFileName: "",
        principalData: null,
        principalLoaded: false,
        pendingHmPhotoB64: "",
        pendingStaffPhotoB64: "",
        statsData: null,
        statsLoaded: false,
        isEditingManualStudents: false,
        galleryCategories: [],
        galleryLoaded: false,
        selectedAlbum: ""
    };

    const q = (sel) => card.querySelector(sel);

    const setWriteDisabledState = () => {
        if (!canWrite) {
            card.querySelectorAll(".cms-write-control").forEach(el => {
                el.style.display = "none";
            });
        }
    };

    // =====================================================================
    // TAB 1: NOTICES
    // =====================================================================

    const noticesListEl = q("#cms-notices-list");
    const noticeBadgeEl = q("#cms-badge-notices");
    const noticeEditor = q("#cms-notice-editor");
    const noticeFileInput = q("#cms-notice-file");
    const noticeFileStatus = q("#cms-notice-file-status");

    const resetNoticeEditor = (notice = null) => {
        state.pendingNoticeFileB64 = "";
        state.pendingNoticeFileName = "";
        if (noticeFileInput) noticeFileInput.value = "";
        if (noticeFileStatus) noticeFileStatus.textContent = "No file selected";

        q("#cms-notice-form-heading").textContent = notice ? "Edit Notice" : "Publish New Notice";
        q("#cms-notice-id").value = notice ? notice.id : "";
        q("#cms-notice-title").value = notice ? (notice.title || "") : "";
        q("#cms-notice-category").value = notice ? (notice.category || "🔵 General") : "🟡 Examination";
        q("#cms-notice-priority").value = notice ? (notice.priority || "Normal") : "Normal";
        q("#cms-notice-details").value = notice ? (notice.details || "") : "";
        q("#cms-notice-docs").value = notice ? (notice.documents || "") : "";
        q("#cms-notice-lastdate").value = notice ? (notice.lastDate || "") : "";
        q("#cms-notice-expiry").value = notice ? (notice.expiryDate || "") : "";
        q("#cms-notice-pdf-url").value = notice ? (notice.pdf || "") : "";
        q("#cms-notice-active").checked = notice ? Boolean(notice.active !== false) : true;
    };

    const renderNotices = () => {
        if (!noticesListEl) return;
        const activeCount = state.notices.filter(n => n.active && !n.expired).length;
        if (noticeBadgeEl) noticeBadgeEl.textContent = String(activeCount);

        const filtered = state.notices.filter(n => {
            if (state.noticeFilter === "active") return n.active && !n.expired;
            if (state.noticeFilter === "expired") return !n.active || n.expired;
            return true;
        });

        if (!filtered.length) {
            noticesListEl.innerHTML = `<div class="cms-empty-state">No notices match this filter. Click <strong>+ New Notice</strong> to publish one.</div>`;
            return;
        }

        noticesListEl.innerHTML = filtered.map(n => {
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
                        ${pdfHref ? `<a href="${escHtml(pdfHref)}" target="_blank" rel="noopener" class="cms-pill" style="text-decoration: none;">📎 Attachment</a>` : `<span style="font-size: 0.75rem; color: var(--color-text-muted);">${escHtml(n.teacher || "")}</span>`}
                        <div class="cms-card-actions cms-write-control">
                            <button type="button" class="btn btn-ghost cms-btn-sm btn-edit-notice" data-id="${escHtml(n.id)}">Edit</button>
                            <button type="button" class="btn cms-btn-sm cms-btn-danger-soft btn-del-notice" data-id="${escHtml(n.id)}">Delete</button>
                        </div>
                    </div>
                </article>
            `;
        }).join("");

        setWriteDisabledState();

        noticesListEl.querySelectorAll(".btn-edit-notice").forEach(btn => {
            btn.addEventListener("click", () => {
                const target = state.notices.find(item => item.id === btn.dataset.id);
                if (!target) return;
                resetNoticeEditor(target);
                noticeEditor.style.display = "block";
                noticeEditor.scrollIntoView({ behavior: "smooth", block: "nearest" });
            });
        });

        noticesListEl.querySelectorAll(".btn-del-notice").forEach(btn => {
            btn.addEventListener("click", async () => {
                const target = state.notices.find(item => item.id === btn.dataset.id);
                if (!target) return;
                if (!confirm(`Delete notice "${target.title}"?`)) return;
                showLoader();
                try {
                    const res = await apiRequest("portal.notice.delete", {
                        method: "POST",
                        body: JSON.stringify({ id: target.id })
                    });
                    if (!res.success) throw new Error(res.error || "Failed to delete notice.");
                    state.notices = state.notices.filter(item => item.id !== target.id);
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
            if (noticesListEl) noticesListEl.innerHTML = `<div class="cms-empty-state">${escHtml(err.message || "Failed to load notices.")}</div>`;
        }
    };

    q("#btn-new-notice")?.addEventListener("click", () => {
        resetNoticeEditor(null);
        noticeEditor.style.display = "block";
        q("#cms-notice-title")?.focus();
    });

    q("#btn-close-notice-editor")?.addEventListener("click", () => {
        noticeEditor.style.display = "none";
    });
    q("#btn-cancel-notice")?.addEventListener("click", () => {
        noticeEditor.style.display = "none";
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
            noticeEditor.style.display = "none";
            resetNoticeEditor(null);
            await loadNotices(true);
            showToast("Notice saved & live on website!", "success");
        } catch (err) {
            showToast(err.message || "Failed to save notice.", "error");
        } finally {
            hideLoader();
        }
    });

    card.querySelectorAll("[data-notice-filter]").forEach(chip => {
        chip.addEventListener("click", () => {
            card.querySelectorAll("[data-notice-filter]").forEach(c => c.classList.remove("active"));
            chip.classList.add("active");
            state.noticeFilter = chip.dataset.noticeFilter || "all";
            renderNotices();
        });
    });

    // =====================================================================
    // TAB 2: PRINCIPAL & STAFF GROUP PHOTO
    // =====================================================================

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
        }
        if (staffPrev) {
            staffPrev.innerHTML = d.staffPhoto
                ? `<img src="${escHtml(d.staffPhoto)}" referrerpolicy="no-referrer" alt="Staff Group Photo">`
                : `<span style="font-size: 0.8rem; color: var(--color-text-muted);">No photo uploaded</span>`;
        }
    };

    const loadPrincipal = async (force = false) => {
        if (state.principalLoaded && !force) return;
        try {
            const res = await apiRequest("portal.principal.get", { bypassCache: force });
            if (!res.success) throw new Error(res.error || "Could not load principal info.");
            state.principalData = res;
            state.principalLoaded = true;
            state.pendingHmPhotoB64 = "";
            state.pendingStaffPhotoB64 = "";
            renderPrincipal();
        } catch (err) {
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
            q("#cms-hm-photo-preview").innerHTML = `<img src="${b64}" alt="New HM Photo">`;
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
            q("#cms-staff-photo-preview").innerHTML = `<img src="${b64}" alt="New Staff Photo">`;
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
    // TAB 3: STATS, FACULTY & ACHIEVEMENTS
    // =====================================================================

    const renderStatsPanel = () => {
        const d = state.statsData || { stats: {}, studentDetails: [], teacherDetails: [], clerkDetails: [], achievements: [] };
        q("#cms-kpi-students").textContent = String(d.stats?.students ?? 0);
        q("#cms-kpi-teachers").textContent = String(d.stats?.teachers ?? 0);
        q("#cms-kpi-clerks").textContent = String(d.stats?.clerks ?? 0);

        // 1. Class Strength Cards (AUTO live from SchoolDB or MANUAL override)
        const sourceBadge = q("#cms-stu-source-badge");
        const btnSyncLive = q("#btn-sync-stats-db");
        const btnToggleManual = q("#btn-toggle-manual-stats");
        const btnAddRow = q("#btn-add-stu-stat-row");
        const btnSaveManual = q("#btn-save-stu-stats");
        const isManualMode = d.studentStatsSource === "MANUAL";
        const showEditor = canWrite && state.isEditingManualStudents;

        if (sourceBadge) {
            if (isManualMode) {
                sourceBadge.className = "cms-pill amber";
                sourceBadge.textContent = `✏️ Manual Custom Mode (Session ${d.activeSession || ""})`;
            } else {
                sourceBadge.className = "cms-pill green";
                sourceBadge.textContent = `⚡ Live from SchoolDB (${d.activeSession || ""}) — updates automatically on sync`;
            }
        }
        if (canWrite) {
            if (btnSyncLive) {
                btnSyncLive.innerHTML = isManualMode
                    ? `<span class="material-symbols-rounded" style="font-size: 1.05rem;">bolt</span> Use Live SchoolDB (Auto)`
                    : `<span class="material-symbols-rounded" style="font-size: 1.05rem;">sync</span> Refresh Live`;
            }
            if (btnToggleManual) {
                btnToggleManual.style.display = showEditor ? "none" : "inline-flex";
            }
            if (btnAddRow) btnAddRow.style.display = showEditor ? "inline-flex" : "none";
            if (btnSaveManual) btnSaveManual.style.display = showEditor ? "inline-flex" : "none";
        }

        const stuContainer = q("#cms-stu-stats-list");
        const stuRows = d.studentDetails || [];
        if (stuContainer) {
            if (!stuRows.length) {
                stuContainer.innerHTML = `<div class="cms-empty-state">No students found in SchoolDB for active session ${escHtml(d.activeSession || "")}.</div>`;
            } else if (!showEditor) {
                stuContainer.innerHTML = stuRows.map((r) => {
                    const boys = Number(r.boys || 0);
                    const girls = Number(r.girls || 0);
                    const total = Number(r.total || (boys + girls));
                    return `
                        <div class="cms-item-card" style="padding: 13px 15px; gap: 8px;">
                            <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px;">
                                <strong style="font-size: 0.95rem; color: var(--color-text);">Class ${escHtml(r.class)} &bull; Sec ${escHtml(r.section || "A")}</strong>
                                <span class="cms-pill green">${total} Total</span>
                            </div>
                            <div class="cms-meta-row" style="font-size: 0.82rem;">
                                <span>👦 Boys: <strong>${boys}</strong></span>
                                <span>👧 Girls: <strong>${girls}</strong></span>
                            </div>
                        </div>
                    `;
                }).join("");
            } else {
                stuContainer.innerHTML = stuRows.map((r, idx) => {
                    const boys = Number(r.boys || 0);
                    const girls = Number(r.girls || 0);
                    const total = Number(r.total || (boys + girls));
                    return `
                        <div class="cms-stu-row-card" data-idx="${idx}">
                            <div class="cms-stu-fields">
                                <div class="cms-field">
                                    <label>Class</label>
                                    <input type="text" class="form-control stu-class-in" value="${escHtml(r.class)}">
                                </div>
                                <div class="cms-field">
                                    <label>Section</label>
                                    <input type="text" class="form-control stu-sec-in" value="${escHtml(r.section || "A")}">
                                </div>
                                <div class="cms-field">
                                    <label>Boys</label>
                                    <input type="number" min="0" class="form-control stu-boys-in" value="${boys}">
                                </div>
                                <div class="cms-field">
                                    <label>Girls</label>
                                    <input type="number" min="0" class="form-control stu-girls-in" value="${girls}">
                                </div>
                            </div>
                            <div class="cms-stu-footer">
                                <span>Total: <strong class="stu-row-total">${total}</strong></span>
                                <button type="button" class="btn cms-btn-sm cms-btn-danger-soft cms-write-control btn-rm-stu-row" data-idx="${idx}">Remove</button>
                            </div>
                        </div>
                    `;
                }).join("");

                stuContainer.querySelectorAll(".stu-boys-in, .stu-girls-in").forEach(inp => {
                    inp.addEventListener("input", () => {
                        const rowCard = inp.closest(".cms-stu-row-card");
                        const b = parseInt(rowCard.querySelector(".stu-boys-in").value, 10) || 0;
                        const g = parseInt(rowCard.querySelector(".stu-girls-in").value, 10) || 0;
                        rowCard.querySelector(".stu-row-total").textContent = String(b + g);
                    });
                });

                stuContainer.querySelectorAll(".btn-rm-stu-row").forEach(btn => {
                    btn.addEventListener("click", () => {
                        const idx = parseInt(btn.dataset.idx, 10);
                        state.statsData.studentDetails.splice(idx, 1);
                        renderStatsPanel();
                    });
                });
            }
        }

        // 2. Teachers Cards
        const tchContainer = q("#cms-teachers-list");
        const teachers = d.teacherDetails || [];
        if (tchContainer) {
            tchContainer.innerHTML = !teachers.length
                ? `<div class="cms-empty-state">No teachers listed yet.</div>`
                : teachers.map(t => `
                    <article class="cms-item-card">
                        <div>
                            <div class="cms-badges-row" style="margin-bottom: 6px;">
                                <span class="cms-pill">${escHtml(t.category || "TEACHER")}</span>
                            </div>
                            <h4 class="cms-item-title">${escHtml(t.name)}</h4>
                            <p class="cms-item-desc" style="margin-top: 4px;">${escHtml(t.subject || "")}</p>
                        </div>
                        <div class="cms-card-footer cms-write-control">
                            <div class="cms-card-actions">
                                <button type="button" class="btn btn-ghost cms-btn-sm btn-edit-tch" data-id="${escHtml(t.id)}">Edit</button>
                                <button type="button" class="btn cms-btn-sm cms-btn-danger-soft btn-del-tch" data-id="${escHtml(t.id)}">Delete</button>
                            </div>
                        </div>
                    </article>
                `).join("");

            tchContainer.querySelectorAll(".btn-edit-tch").forEach(btn => {
                btn.addEventListener("click", () => {
                    const t = teachers.find(x => x.id === btn.dataset.id);
                    if (!t) return;
                    q("#cms-teacher-id").value = t.id;
                    q("#cms-teacher-name").value = t.name;
                    q("#cms-teacher-category").value = t.category || "";
                    q("#cms-teacher-subject").value = t.subject || "";
                    q("#cms-teacher-editor").style.display = "block";
                });
            });

            tchContainer.querySelectorAll(".btn-del-tch").forEach(btn => {
                btn.addEventListener("click", async () => {
                    const t = teachers.find(x => x.id === btn.dataset.id);
                    if (!t || !confirm(`Remove teacher "${t.name}"?`)) return;
                    showLoader();
                    try {
                        const res = await apiRequest("portal.staff.delete", {
                            method: "POST",
                            body: JSON.stringify({ id: t.id })
                        });
                        if (!res.success) throw new Error(res.error || "Delete failed.");
                        state.statsData = res;
                        renderStatsPanel();
                        showToast("Teacher removed.", "success");
                    } catch (err) {
                        showToast(err.message || "Delete failed.", "error");
                    } finally {
                        hideLoader();
                    }
                });
            });
        }

        // 3. Clerks Cards
        const clkContainer = q("#cms-clerks-list");
        const clerks = d.clerkDetails || [];
        if (clkContainer) {
            clkContainer.innerHTML = !clerks.length
                ? `<div class="cms-empty-state">No office staff listed yet.</div>`
                : clerks.map(c => `
                    <article class="cms-item-card">
                        <div>
                            <div class="cms-badges-row" style="margin-bottom: 6px;">
                                <span class="cms-pill green">Office Staff</span>
                            </div>
                            <h4 class="cms-item-title">${escHtml(c.name)}</h4>
                            <p class="cms-item-desc" style="margin-top: 4px;">${escHtml(c.designation || "")}</p>
                        </div>
                        <div class="cms-card-footer cms-write-control">
                            <div class="cms-card-actions">
                                <button type="button" class="btn btn-ghost cms-btn-sm btn-edit-clk" data-id="${escHtml(c.id)}">Edit</button>
                                <button type="button" class="btn cms-btn-sm cms-btn-danger-soft btn-del-clk" data-id="${escHtml(c.id)}">Delete</button>
                            </div>
                        </div>
                    </article>
                `).join("");

            clkContainer.querySelectorAll(".btn-edit-clk").forEach(btn => {
                btn.addEventListener("click", () => {
                    const c = clerks.find(x => x.id === btn.dataset.id);
                    if (!c) return;
                    q("#cms-clerk-id").value = c.id;
                    q("#cms-clerk-name").value = c.name;
                    q("#cms-clerk-designation").value = c.designation || "";
                    q("#cms-clerk-editor").style.display = "block";
                });
            });

            clkContainer.querySelectorAll(".btn-del-clk").forEach(btn => {
                btn.addEventListener("click", async () => {
                    const c = clerks.find(x => x.id === btn.dataset.id);
                    if (!c || !confirm(`Remove staff "${c.name}"?`)) return;
                    showLoader();
                    try {
                        const res = await apiRequest("portal.staff.delete", {
                            method: "POST",
                            body: JSON.stringify({ id: c.id })
                        });
                        if (!res.success) throw new Error(res.error || "Delete failed.");
                        state.statsData = res;
                        renderStatsPanel();
                        showToast("Office staff removed.", "success");
                    } catch (err) {
                        showToast(err.message || "Delete failed.", "error");
                    } finally {
                        hideLoader();
                    }
                });
            });
        }

        // 4. Achievements Cards
        const achContainer = q("#cms-achievements-list");
        const achs = d.achievements || [];
        if (achContainer) {
            achContainer.innerHTML = !achs.length
                ? `<div class="cms-empty-state">No achievements yet. Click <strong>+ Add Achievement</strong> to highlight school success.</div>`
                : achs.map(a => `
                    <article class="cms-item-card ${a.isActive === false ? "is-inactive" : ""}">
                        <div>
                            <div class="cms-badges-row" style="margin-bottom: 6px;">
                                <span class="cms-pill">${escHtml(a.icon || "🏆")} #${escHtml(a.priority || 1)}</span>
                                <span class="cms-pill ${a.isActive === false ? "grey" : "green"}">${a.isActive === false ? "Hidden" : "Visible"}</span>
                            </div>
                            <h4 class="cms-item-title">${escHtml(a.title)}</h4>
                            <p class="cms-item-desc" style="margin-top: 6px;">${escHtml(a.description || "")}</p>
                        </div>
                        <div class="cms-card-footer cms-write-control">
                            <div class="cms-card-actions">
                                <button type="button" class="btn btn-ghost cms-btn-sm btn-edit-ach" data-id="${escHtml(a.id)}">Edit</button>
                                <button type="button" class="btn cms-btn-sm cms-btn-danger-soft btn-del-ach" data-id="${escHtml(a.id)}">Delete</button>
                            </div>
                        </div>
                    </article>
                `).join("");

            achContainer.querySelectorAll(".btn-edit-ach").forEach(btn => {
                btn.addEventListener("click", () => {
                    const a = achs.find(x => x.id === btn.dataset.id);
                    if (!a) return;
                    q("#cms-ach-id").value = a.id;
                    q("#cms-ach-title").value = a.title;
                    q("#cms-ach-icon").value = a.icon || "🏆";
                    q("#cms-ach-color").value = a.color || "gold";
                    q("#cms-ach-priority").value = a.priority || 1;
                    q("#cms-ach-desc").value = a.description || "";
                    q("#cms-ach-active").checked = a.isActive !== false;
                    q("#cms-ach-editor").style.display = "block";
                });
            });

            achContainer.querySelectorAll(".btn-del-ach").forEach(btn => {
                btn.addEventListener("click", async () => {
                    const a = achs.find(x => x.id === btn.dataset.id);
                    if (!a || !confirm(`Delete achievement "${a.title}"?`)) return;
                    showLoader();
                    try {
                        const res = await apiRequest("portal.achievement.delete", {
                            method: "POST",
                            body: JSON.stringify({ id: a.id })
                        });
                        if (!res.success) throw new Error(res.error || "Delete failed.");
                        state.statsData = res;
                        renderStatsPanel();
                        showToast("Achievement deleted.", "success");
                    } catch (err) {
                        showToast(err.message || "Delete failed.", "error");
                    } finally {
                        hideLoader();
                    }
                });
            });
        }

        setWriteDisabledState();
    };

    const loadStats = async (force = false) => {
        if (state.statsLoaded && !force) return;
        try {
            const res = await apiRequest("portal.stats.get", { bypassCache: force });
            if (!res.success) throw new Error(res.error || "Could not load stats.");
            state.statsData = res;
            state.statsLoaded = true;
            state.isEditingManualStudents = res.studentStatsSource === "MANUAL";
            renderStatsPanel();
        } catch (err) {
            showToast(err.message || "Failed to load stats.", "error");
        }
    };

    card.querySelectorAll("[data-cms-subtab]").forEach(btn => {
        btn.addEventListener("click", () => {
            const target = btn.dataset.cmsSubtab;
            card.querySelectorAll("[data-cms-subtab]").forEach(b => b.classList.remove("active"));
            card.querySelectorAll(".cms-subpanel").forEach(p => p.classList.remove("active"));
            btn.classList.add("active");
            q(`#cms-subpanel-${target}`)?.classList.add("active");
        });
    });

    const collectStudentRowsFromDom = () => {
        const cards = q("#cms-stu-stats-list")?.querySelectorAll(".cms-stu-row-card") || [];
        return Array.from(cards).map(c => {
            const cls = c.querySelector(".stu-class-in").value.trim();
            const sec = c.querySelector(".stu-sec-in").value.trim() || "A";
            const boys = Math.max(0, parseInt(c.querySelector(".stu-boys-in").value, 10) || 0);
            const girls = Math.max(0, parseInt(c.querySelector(".stu-girls-in").value, 10) || 0);
            return { class: cls, section: sec, boys, girls, total: boys + girls };
        }).filter(r => r.class);
    };

    q("#btn-toggle-manual-stats")?.addEventListener("click", () => {
        state.isEditingManualStudents = true;
        renderStatsPanel();
    });

    q("#btn-add-stu-stat-row")?.addEventListener("click", () => {
        if (!state.statsData) state.statsData = { stats: {}, studentDetails: [] };
        state.isEditingManualStudents = true;
        state.statsData.studentDetails = [...collectStudentRowsFromDom(), { class: "", section: "A", boys: 0, girls: 0, total: 0 }];
        renderStatsPanel();
    });

    q("#btn-save-stu-stats")?.addEventListener("click", async () => {
        const rows = collectStudentRowsFromDom();
        showLoader();
        try {
            const res = await apiRequest("portal.stats.saveStudents", {
                method: "POST",
                body: JSON.stringify({ studentDetails: rows })
            });
            if (!res.success) throw new Error(res.error || "Save failed.");
            state.statsData = res;
            state.isEditingManualStudents = true;
            renderStatsPanel();
            showToast("Manual student counts saved!", "success");
        } catch (err) {
            showToast(err.message || "Failed to save counts.", "error");
        } finally {
            hideLoader();
        }
    });

    q("#btn-sync-stats-db")?.addEventListener("click", async () => {
        const currentlyManual = state.statsData?.studentStatsSource === "MANUAL";
        if (currentlyManual && !confirm("Switch back to Live SchoolDB Auto-Sync for student counts?")) return;
        showLoader();
        try {
            const res = await apiRequest("portal.stats.syncFromDB", {
                method: "POST",
                body: JSON.stringify({})
            });
            if (!res.success) throw new Error(res.error || "Sync failed.");
            state.statsData = res.data || res;
            state.isEditingManualStudents = false;
            renderStatsPanel();
            showToast(`Live SchoolDB count active: ${res.studentCount || 0} students (${res.session || ""})!`, "success");
        } catch (err) {
            showToast(err.message || "Auto-sync failed.", "error");
        } finally {
            hideLoader();
        }
    });

    q("#btn-new-teacher")?.addEventListener("click", () => {
        q("#cms-teacher-id").value = "";
        q("#cms-teacher-name").value = "";
        q("#cms-teacher-category").value = "GT (9-10)";
        q("#cms-teacher-subject").value = "";
        q("#cms-teacher-editor").style.display = "block";
    });
    q("#btn-cancel-teacher")?.addEventListener("click", () => {
        q("#cms-teacher-editor").style.display = "none";
    });
    q("#btn-save-teacher")?.addEventListener("click", async () => {
        const name = String(q("#cms-teacher-name").value || "").trim();
        if (!name) return showToast("Teacher name is required.", "warning");
        showLoader();
        try {
            const res = await apiRequest("portal.staff.save", {
                method: "POST",
                body: JSON.stringify({
                    id: q("#cms-teacher-id").value || undefined,
                    type: "TEACHER",
                    name,
                    category: q("#cms-teacher-category").value,
                    subject: q("#cms-teacher-subject").value
                })
            });
            if (!res.success) throw new Error(res.error || "Failed to save teacher.");
            q("#cms-teacher-editor").style.display = "none";
            state.statsData = res;
            renderStatsPanel();
            showToast("Teacher saved to website!", "success");
        } catch (err) {
            showToast(err.message || "Save failed.", "error");
        } finally {
            hideLoader();
        }
    });

    q("#btn-new-clerk")?.addEventListener("click", () => {
        q("#cms-clerk-id").value = "";
        q("#cms-clerk-name").value = "";
        q("#cms-clerk-designation").value = "";
        q("#cms-clerk-editor").style.display = "block";
    });
    q("#btn-cancel-clerk")?.addEventListener("click", () => {
        q("#cms-clerk-editor").style.display = "none";
    });
    q("#btn-save-clerk")?.addEventListener("click", async () => {
        const name = String(q("#cms-clerk-name").value || "").trim();
        if (!name) return showToast("Staff name is required.", "warning");
        showLoader();
        try {
            const res = await apiRequest("portal.staff.save", {
                method: "POST",
                body: JSON.stringify({
                    id: q("#cms-clerk-id").value || undefined,
                    type: "CLERK",
                    name,
                    designation: q("#cms-clerk-designation").value
                })
            });
            if (!res.success) throw new Error(res.error || "Failed to save staff.");
            q("#cms-clerk-editor").style.display = "none";
            state.statsData = res;
            renderStatsPanel();
            showToast("Office staff saved to website!", "success");
        } catch (err) {
            showToast(err.message || "Save failed.", "error");
        } finally {
            hideLoader();
        }
    });

    q("#btn-new-achievement")?.addEventListener("click", () => {
        q("#cms-ach-id").value = "";
        q("#cms-ach-title").value = "";
        q("#cms-ach-icon").value = "🏆";
        q("#cms-ach-color").value = "gold";
        q("#cms-ach-priority").value = "1";
        q("#cms-ach-desc").value = "";
        q("#cms-ach-active").checked = true;
        q("#cms-ach-editor").style.display = "block";
    });
    q("#btn-cancel-ach")?.addEventListener("click", () => {
        q("#cms-ach-editor").style.display = "none";
    });
    q("#btn-save-ach")?.addEventListener("click", async () => {
        const title = String(q("#cms-ach-title").value || "").trim();
        if (!title) return showToast("Achievement title is required.", "warning");
        showLoader();
        try {
            const res = await apiRequest("portal.achievement.save", {
                method: "POST",
                body: JSON.stringify({
                    id: q("#cms-ach-id").value || undefined,
                    title,
                    icon: q("#cms-ach-icon").value || "🏆",
                    color: q("#cms-ach-color").value || "gold",
                    priority: parseInt(q("#cms-ach-priority").value, 10) || 1,
                    description: q("#cms-ach-desc").value,
                    active: q("#cms-ach-active").checked
                })
            });
            if (!res.success) throw new Error(res.error || "Failed to save achievement.");
            q("#cms-ach-editor").style.display = "none";
            state.statsData = res;
            renderStatsPanel();
            showToast("Achievement saved to website!", "success");
        } catch (err) {
            showToast(err.message || "Save failed.", "error");
        } finally {
            hideLoader();
        }
    });

    // =====================================================================
    // TAB 4: PHOTO GALLERY
    // =====================================================================

    const albumSelect = q("#cms-gallery-album-select");
    const galleryGrid = q("#cms-gallery-grid");
    const galleryBadge = q("#cms-badge-gallery");
    const galleryUploadStatus = q("#cms-gallery-upload-status");

    const renderGallery = () => {
        const totalMedia = state.galleryCategories.reduce((sum, c) => sum + (c.photos ? c.photos.length : 0), 0);
        if (galleryBadge) {
            galleryBadge.textContent = String(totalMedia);
            galleryBadge.style.display = "inline-flex";
        }

        if (albumSelect) {
            if (!state.galleryCategories.length) {
                albumSelect.innerHTML = `<option value="">No albums found (click + New Album)</option>`;
                state.selectedAlbum = "";
            } else {
                if (!state.selectedAlbum || !state.galleryCategories.some(c => c.category === state.selectedAlbum)) {
                    state.selectedAlbum = state.galleryCategories[0].category;
                }
                albumSelect.innerHTML = state.galleryCategories
                    .map(c => `<option value="${escHtml(c.category)}">${escHtml(c.category)} (${(c.photos || []).length})</option>`)
                    .join("");
                albumSelect.value = state.selectedAlbum;
            }
        }

        if (!galleryGrid) return;
        const activeCat = state.galleryCategories.find(c => c.category === state.selectedAlbum);
        const photos = activeCat ? (activeCat.photos || []) : [];

        if (!photos.length) {
            galleryGrid.innerHTML = `<div class="cms-empty-state">No photos in this album yet. Tap <strong>Upload Photo(s)</strong> to add photos directly from your phone or PC.</div>`;
            return;
        }

        galleryGrid.innerHTML = photos.map(m => {
            const thumbUrl = safeHttpUrl(m.url) || safeHttpUrl(m.streamUrl);
            const openUrl = safeHttpUrl(m.streamUrl) || thumbUrl;
            return `
                <article class="cms-media-card">
                    <div class="cms-media-thumb">
                        <img src="${escHtml(thumbUrl)}" alt="${escHtml(m.name)}" loading="lazy" referrerpolicy="no-referrer">
                        ${m.isVideo ? `<span class="cms-media-badge">🎥 Video</span>` : ""}
                    </div>
                    <div class="cms-media-body">
                        <div class="cms-media-name" title="${escHtml(m.name)}">${escHtml(m.name || "Media")}</div>
                        <div class="cms-media-actions">
                            <a href="${escHtml(openUrl)}" target="_blank" rel="noopener" class="btn btn-ghost cms-btn-sm">View</a>
                            <button type="button" class="btn cms-btn-sm cms-btn-danger-soft cms-write-control btn-del-media" data-id="${escHtml(m.id)}" data-name="${escHtml(m.name)}">Delete</button>
                        </div>
                    </div>
                </article>
            `;
        }).join("");

        setWriteDisabledState();

        galleryGrid.querySelectorAll(".btn-del-media").forEach(btn => {
            btn.addEventListener("click", async () => {
                const fileId = btn.dataset.id;
                const name = btn.dataset.name || "this item";
                if (!fileId || !confirm(`Move "${name}" to Drive Trash and remove it from the website gallery?`)) return;
                showLoader();
                try {
                    const res = await apiRequest("portal.gallery.delete", {
                        method: "POST",
                        body: JSON.stringify({ fileId })
                    });
                    if (!res.success) throw new Error(res.error || "Delete failed.");
                    if (activeCat) {
                        activeCat.photos = activeCat.photos.filter(p => p.id !== fileId);
                        activeCat.count = activeCat.photos.length;
                    }
                    renderGallery();
                    showToast("Photo removed from gallery.", "success");
                } catch (err) {
                    showToast(err.message || "Delete failed.", "error");
                } finally {
                    hideLoader();
                }
            });
        });
    };

    const loadGallery = async (force = false) => {
        if (state.galleryLoaded && !force) return;
        if (galleryGrid) galleryGrid.innerHTML = `<div class="cms-empty-state">Loading photo albums from Drive...</div>`;
        try {
            const res = await apiRequest("portal.gallery.list", { bypassCache: force });
            if (!res.success) throw new Error(res.error || "Could not load gallery.");
            state.galleryCategories = Array.isArray(res.categories) ? res.categories : [];
            state.galleryLoaded = true;
            renderGallery();
        } catch (err) {
            if (galleryGrid) galleryGrid.innerHTML = `<div class="cms-empty-state">${escHtml(err.message || "Failed to load gallery.")}</div>`;
        }
    };

    albumSelect?.addEventListener("change", () => {
        state.selectedAlbum = albumSelect.value;
        renderGallery();
    });

    q("#btn-new-album")?.addEventListener("click", async () => {
        const albumName = prompt("Enter new Gallery Album name (e.g. 'वार्षिक खेलकूद 2026'):");
        if (!albumName || !albumName.trim()) return;
        showLoader();
        try {
            const res = await apiRequest("portal.gallery.createAlbum", {
                method: "POST",
                body: JSON.stringify({ albumName: albumName.trim() })
            });
            if (!res.success) throw new Error(res.error || "Could not create album.");
            state.selectedAlbum = res.album.category;
            await loadGallery(true);
            showToast(`Album "${res.album.category}" ready!`, "success");
        } catch (err) {
            showToast(err.message || "Album creation failed.", "error");
        } finally {
            hideLoader();
        }
    });

    const galleryFileInput = q("#cms-gallery-file-input");
    q("#btn-upload-gallery")?.addEventListener("click", () => {
        if (!state.selectedAlbum) {
            showToast("Please select or create an album first.", "warning");
            return;
        }
        galleryFileInput?.click();
    });

    galleryFileInput?.addEventListener("change", async (e) => {
        const files = Array.from(e.target.files || []);
        if (!files.length || !state.selectedAlbum) return;

        let uploaded = 0;
        let failed = 0;
        if (galleryUploadStatus) galleryUploadStatus.style.display = "block";

        for (let i = 0; i < files.length; i++) {
            const f = files[i];
            if (galleryUploadStatus) {
                galleryUploadStatus.textContent = `Compressing & uploading photo ${i + 1} of ${files.length}: ${f.name}...`;
            }
            try {
                const compressedB64 = await compressImageForWeb(f, 1280, 0.84);
                const res = await apiRequest("portal.gallery.upload", {
                    method: "POST",
                    body: JSON.stringify({
                        albumName: state.selectedAlbum,
                        base64Data: compressedB64,
                        fileName: f.name
                    })
                });
                if (!res.success) throw new Error(res.error || "Upload failed");
                uploaded += 1;
            } catch (err) {
                failed += 1;
                console.error("Gallery photo upload error:", err);
            }
        }

        galleryFileInput.value = "";
        if (galleryUploadStatus) galleryUploadStatus.style.display = "none";
        await loadGallery(true);
        if (uploaded > 0) {
            showToast(`Uploaded ${uploaded} photo(s) to "${state.selectedAlbum}"${failed ? ` (${failed} failed)` : ""}!`, failed ? "warning" : "success");
        } else {
            showToast("Photo upload failed. Please try smaller images.", "error");
        }
    });

    // =====================================================================
    // TAB SWITCHING & REFRESH
    // =====================================================================

    const activateTab = async (tab) => {
        state.activeTab = tab;
        card.querySelectorAll("[data-cms-tab]").forEach(btn => {
            const active = btn.dataset.cmsTab === tab;
            btn.classList.toggle("active", active);
            btn.setAttribute("aria-selected", active ? "true" : "false");
        });
        card.querySelectorAll(".cms-panel").forEach(p => p.classList.remove("active"));
        q(`#cms-panel-${tab}`)?.classList.add("active");

        if (tab === "notices") await loadNotices(false);
        else if (tab === "principal") await loadPrincipal(false);
        else if (tab === "stats") await loadStats(false);
        else if (tab === "gallery") await loadGallery(false);
    };

    card.querySelectorAll("[data-cms-tab]").forEach(btn => {
        btn.addEventListener("click", () => {
            void activateTab(btn.dataset.cmsTab);
        });
    });

    q("#btn-cms-refresh")?.addEventListener("click", async () => {
        if (state.activeTab === "notices") await loadNotices(true);
        else if (state.activeTab === "principal") await loadPrincipal(true);
        else if (state.activeTab === "stats") await loadStats(true);
        else if (state.activeTab === "gallery") await loadGallery(true);
        showToast("Website CMS refreshed.", "success");
    });

    // Load initial tab (Notices) in background and pre-warm gallery count silently
    await loadNotices(false);
    void apiRequest("portal.gallery.list").then((res) => {
        if (res && res.success && Array.isArray(res.categories)) {
            state.galleryCategories = res.categories;
            state.galleryLoaded = true;
            if (galleryBadge) {
                const cnt = res.categories.reduce((s, c) => s + (c.photos ? c.photos.length : 0), 0);
                galleryBadge.textContent = String(cnt);
                galleryBadge.style.display = "inline-flex";
            }
        }
    }).catch(() => {});
}

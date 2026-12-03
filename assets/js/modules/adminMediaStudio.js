"use strict";

/**
 * Shared Verification Utilities for Admission & Registration Admin Modules
 * - Interactive Canvas Crop / Zoom / Rotate + Auto Clean Paper + BSEB JPEG compression
 *   (Strictly Gallery/Camera + Crop ONLY — NO Draw Signature Pad)
 * - Fullscreen Image Lightbox
 * - IST-safe DOB formatting & Verhoeff Aadhaar validation
 * - Live Razorpay IFSC Lookup
 * - ExcelJS Styled Register Export (.xlsx)
 */

export const Verhoeff = {
    d: [
        [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
        [1, 2, 3, 4, 0, 6, 7, 8, 9, 5],
        [2, 3, 4, 0, 1, 7, 8, 9, 5, 6],
        [3, 4, 0, 1, 2, 8, 9, 5, 6, 7],
        [4, 0, 1, 2, 3, 9, 5, 6, 7, 8],
        [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
        [6, 5, 9, 8, 7, 1, 0, 4, 3, 2],
        [7, 6, 5, 9, 8, 2, 1, 0, 4, 3],
        [8, 7, 6, 5, 9, 3, 2, 1, 0, 4],
        [9, 8, 7, 6, 5, 4, 3, 2, 1, 0]
    ],
    p: [
        [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
        [1, 5, 7, 6, 2, 8, 3, 0, 9, 4],
        [5, 8, 0, 3, 7, 9, 6, 1, 4, 2],
        [8, 9, 1, 6, 0, 4, 3, 5, 2, 7],
        [9, 4, 5, 3, 1, 2, 6, 8, 7, 0],
        [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
        [2, 7, 9, 3, 8, 0, 6, 4, 1, 5],
        [7, 0, 4, 6, 9, 1, 3, 2, 5, 8]
    ],
    validate(num) {
        if (!num) return false;
        const clean = String(num).replace(/\D/g, "");
        if (clean.length !== 12) return false;
        if (/^(\d)\1{11}$/.test(clean)) return false;

        let c = 0;
        const inverted = clean.split("").map(Number).reverse();
        for (let i = 0; i < inverted.length; i++) {
            c = this.d[c][this.p[i % 8][inverted[i]]];
        }
        return c === 0;
    }
};

export function escapeHtml(str) {
    if (str === null || str === undefined) return "";
    return String(str)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}

export function extractDriveFileId(url) {
    const m = String(url || "").match(/\/d\/([a-zA-Z0-9_-]+)/) || String(url || "").match(/[?&]id=([a-zA-Z0-9_-]+)/);
    return m ? m[1] : "";
}

export function driveThumbnailUrl(url) {
    if (!url) return "";
    const s = String(url).trim();
    if (s.startsWith("data:") || s.startsWith("blob:")) return s;
    const id = extractDriveFileId(s);
    if (id) return `https://lh3.googleusercontent.com/d/${id}`;
    return s;
}

export function isValidMediaUrl(url) {
    const s = String(url || "").trim();
    return Boolean(s && s !== "UPLOAD_FAILED" && s !== "null" && s !== "undefined");
}

/**
 * IST-safe DOB normalization returning YYYY-MM-DD for <input type="date">
 */
export function normalizeDateForInput(rawDob) {
    if (!rawDob) return "";
    const raw = String(rawDob).trim();
    if (!raw) return "";

    if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
        return raw;
    }
    if (raw.includes("/")) {
        const parts = raw.split("/");
        if (parts.length === 3) {
            if (parts[2].length === 4) {
                return `${parts[2]}-${parts[1].padStart(2, "0")}-${parts[0].padStart(2, "0")}`;
            }
            return `${parts[0]}-${parts[1].padStart(2, "0")}-${parts[2].padStart(2, "0")}`;
        }
    }
    if (raw.includes("T")) {
        try {
            const d = new Date(raw);
            if (!isNaN(d.getTime())) {
                const ist = new Date(d.getTime() + 5.5 * 3600 * 1000);
                const y = ist.getUTCFullYear();
                const m = String(ist.getUTCMonth() + 1).padStart(2, "0");
                const day = String(ist.getUTCDate()).padStart(2, "0");
                return `${y}-${m}-${day}`;
            }
        } catch (_) {}
        return raw.split("T")[0];
    }

    const monMatch = raw.match(/([a-zA-Z]{3})\s+(\d{1,2})\s+(\d{4})/);
    if (monMatch) {
        const months = { Jan: "01", Feb: "02", Mar: "03", Apr: "04", May: "05", Jun: "06", Jul: "07", Aug: "08", Sep: "09", Oct: "10", Nov: "11", Dec: "12" };
        return `${monMatch[3]}-${months[monMatch[1]] || "01"}-${monMatch[2].padStart(2, "0")}`;
    }

    try {
        const d = new Date(raw);
        if (!isNaN(d.getTime())) {
            const y = d.getFullYear();
            const m = String(d.getMonth() + 1).padStart(2, "0");
            const day = String(d.getDate()).padStart(2, "0");
            return `${y}-${m}-${day}`;
        }
    } catch (_) {}

    return "";
}

export function renderDriveImgHtml(url, alt, styleStr, fallbackText) {
    if (!isValidMediaUrl(url)) {
        return `<span style="color: #94a3b8; font-size: 0.78rem;">${escapeHtml(fallbackText || "No Image")}</span>`;
    }
    const thumb = driveThumbnailUrl(url);
    const fileId = extractDriveFileId(url);
    const escapedThumb = escapeHtml(thumb);
    const escapedAlt = escapeHtml(alt || "Image");
    if (thumb.startsWith("data:") || thumb.startsWith("blob:") || !fileId) {
        return `<img src="${escapedThumb}" loading="lazy" decoding="async" referrerpolicy="no-referrer" alt="${escapedAlt}" style="${styleStr}">`;
    }
    return `<img src="${escapedThumb}" loading="lazy" decoding="async" referrerpolicy="no-referrer" alt="${escapedAlt}" style="${styleStr}" onerror="if(!this.dataset.tried){this.dataset.tried='1';this.src='https://drive.google.com/thumbnail?id=${fileId}&sz=w800';}else if(this.dataset.tried==='1'){this.dataset.tried='2';this.src='https://drive.google.com/uc?export=view&id=${fileId}';}else{this.onerror=null;this.parentElement.innerHTML='<span style=\\'color:#ef4444;font-size:0.75rem;\\'>Load error</span>';}">`;
}

/**
 * Fullscreen zoomable preview modal for Photo / Signature
 */
export function openImageLightbox(url, title = "Image Preview") {
    if (!isValidMediaUrl(url)) return;
    const existing = document.getElementById("adminMediaLightbox");
    if (existing) existing.remove();

    const thumb = driveThumbnailUrl(url);
    const fileId = extractDriveFileId(url);
    const largeSrc = fileId && !thumb.startsWith("data:") ? `https://drive.google.com/thumbnail?id=${fileId}&sz=w1200` : thumb;

    const overlay = document.createElement("div");
    overlay.id = "adminMediaLightbox";
    overlay.className = "adm-lightbox-overlay";
    overlay.innerHTML = `
        <div class="adm-lightbox-card">
            <div class="adm-lightbox-head">
                <strong style="font-size: 0.95rem;">🔍 ${escapeHtml(title)}</strong>
                <button type="button" class="adm-crop-close" aria-label="Close">✕</button>
            </div>
            <div class="adm-lightbox-body">
                ${renderDriveImgHtml(largeSrc, title, "", "No Image")}
            </div>
            <div class="adm-lightbox-foot">
                ${!thumb.startsWith("data:") ? `<a href="${escapeHtml(url)}" target="_blank" rel="noopener" class="adm-ctrl-btn" style="text-decoration:none;">↗️ Open Original Drive File</a>` : ""}
                <button type="button" class="adm-btn-apply" data-close-lb="1">Close</button>
            </div>
        </div>
    `;

    const close = () => overlay.remove();
    overlay.addEventListener("click", (e) => {
        if (e.target === overlay || e.target.closest(".adm-crop-close") || e.target.closest("[data-close-lb]")) {
            close();
        }
    });
    document.body.appendChild(overlay);
}

/**
 * Converts grey/shadowed paper background into crisp ink on pure white
 */
function applyAutoCleanPaper(ctx, w, h) {
    const imgData = ctx.getImageData(0, 0, w, h);
    const d = imgData.data;
    for (let i = 0; i < d.length; i += 4) {
        const r = d[i], g = d[i + 1], b = d[i + 2];
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        if (lum > 158) {
            d[i] = 255;
            d[i + 1] = 255;
            d[i + 2] = 255;
        } else {
            d[i] = Math.max(0, Math.round(r * 0.72));
            d[i + 1] = Math.max(0, Math.round(g * 0.72));
            d[i + 2] = Math.max(0, Math.round(b * 0.72));
        }
    }
    ctx.putImageData(imgData, 0, 0);
}

function exportCanvasToBsebJpeg(sourceCanvas, minKB, maxKB) {
    const trySize = (w, h) => {
        const c = document.createElement("canvas");
        c.width = w;
        c.height = h;
        const ctx = c.getContext("2d");
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, w, h);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(sourceCanvas, 0, 0, w, h);

        let bestUrl = "";
        let bestKB = 0;
        for (let q = 0.94; q >= 0.28; q -= 0.05) {
            const url = c.toDataURL("image/jpeg", Number(q.toFixed(2)));
            const b64 = url.split(",")[1] || "";
            const kb = (b64.length * 3) / 4 / 1024;
            bestUrl = url;
            bestKB = kb;
            if (kb <= maxKB && kb >= minKB) {
                return { dataUrl: url, pureBase64: b64, sizeKB: kb, width: w, height: h };
            }
        }
        const b64 = bestUrl.split(",")[1] || "";
        return { dataUrl: bestUrl, pureBase64: b64, sizeKB: bestKB, width: w, height: h };
    };

    let result = trySize(sourceCanvas.width, sourceCanvas.height);
    if (result.sizeKB > maxKB) {
        result = trySize(Math.round(sourceCanvas.width * 0.8), Math.round(sourceCanvas.height * 0.8));
    }
    if (result.sizeKB < minKB) {
        const upscaled = trySize(Math.round(sourceCanvas.width * 1.5), Math.round(sourceCanvas.height * 1.5));
        if (upscaled.sizeKB <= maxKB && upscaled.sizeKB >= result.sizeKB) {
            result = upscaled;
        }
    }
    return result;
}

/**
 * Interactive Canvas Crop / Zoom / Rotate Studio for Teachers (No Draw Signature Pad)
 */
export function openCropStudio({ kind = "photo", file, onComplete, onError }) {
    if (!file) return;
    if (!file.type.startsWith("image/") && !/\.(jpe?g|png|webp|bmp|heic)$/i.test(file.name)) {
        if (onError) onError("Please select a valid image file (JPG, PNG, WebP).");
        return;
    }
    if (file.size > 15 * 1024 * 1024) {
        if (onError) onError("Image size must be under 15 MB.");
        return;
    }

    const reader = new FileReader();
    reader.onload = (ev) => {
        const img = new Image();
        img.onload = () => {
            launchCropModal(kind, img, onComplete);
        };
        img.onerror = () => {
            if (onError) onError("Unable to read selected image file.");
        };
        img.src = ev.target.result;
    };
    reader.readAsDataURL(file);
}

function launchCropModal(kind, imgElement, onComplete) {
    const isPhoto = kind === "photo";
    const targetW = isPhoto ? 300 : 350;
    const targetH = isPhoto ? 350 : 100;
    const displayScale = isPhoto ? 0.9 : 1.15;
    const previewW = Math.round(targetW * displayScale);
    const previewH = Math.round(targetH * displayScale);
    const minKB = isPhoto ? 40 : 5;
    const maxKB = isPhoto ? 96 : 19;

    const existing = document.getElementById("admCropStudioOverlay");
    if (existing) existing.remove();

    const overlay = document.createElement("div");
    overlay.id = "admCropStudioOverlay";
    overlay.className = "adm-crop-overlay";
    overlay.innerHTML = `
        <div class="adm-crop-modal">
            <div class="adm-crop-header">
                <h3>${isPhoto ? "📸 फोटो क्रॉप एवं एडजस्ट करें (300×350)" : "✍️ हस्ताक्षर क्रॉप एवं साफ़ करें (350×100)"}</h3>
                <button type="button" class="adm-crop-close" aria-label="Close">✕</button>
            </div>
            <div class="adm-crop-stage">
                <div class="adm-crop-canvas-wrap" style="width:${previewW}px;height:${previewH}px;">
                    <canvas width="${targetW}" height="${targetH}" style="width:${previewW}px;height:${previewH}px;"></canvas>
                    ${isPhoto ? `
                        <div class="adm-crop-guide-photo">
                            <svg viewBox="0 0 300 350" width="100%" height="100%">
                                <ellipse cx="150" cy="130" rx="68" ry="84" fill="none" stroke="#f59e0b" stroke-width="2" stroke-dasharray="6 4"/>
                                <path d="M55,345 Q55,245 150,245 Q245,245 245,345" fill="none" stroke="#f59e0b" stroke-width="2" stroke-dasharray="6 4"/>
                            </svg>
                        </div>
                    ` : ""}
                </div>
                <div class="adm-crop-tip">Drag image to position • Use Zoom / Rotate below</div>
            </div>
            <div class="adm-crop-controls">
                <div class="adm-zoom-row">
                    <span>🔍 Zoom:</span>
                    <input type="range" class="adm-zoom-slider" min="0.4" max="3.2" step="0.02" value="1">
                </div>
                <div class="adm-rotate-row">
                    <button type="button" class="adm-ctrl-btn adm-rot-left">↺ Rotate Left 90°</button>
                    <button type="button" class="adm-ctrl-btn adm-rot-right">↻ Rotate Right 90°</button>
                    <button type="button" class="adm-ctrl-btn adm-reset-crop">⟲ Reset</button>
                </div>
                ${!isPhoto ? `
                    <label class="adm-clean-toggle">
                        <input type="checkbox" class="adm-clean-chk" checked>
                        ✨ Auto Clean Paper Background (Remove grey/shadow)
                    </label>
                ` : ""}
            </div>
            <div class="adm-crop-footer">
                <span class="adm-crop-spec">Target: ${minKB}–${maxKB} KB JPEG</span>
                <div style="display:flex;gap:8px;">
                    <button type="button" class="adm-btn-cancel">Cancel</button>
                    <button type="button" class="adm-btn-apply">✅ Apply &amp; Use</button>
                </div>
            </div>
        </div>
    `;
    document.body.appendChild(overlay);

    const canvas = overlay.querySelector("canvas");
    const ctx = canvas.getContext("2d");
    const wrap = overlay.querySelector(".adm-crop-canvas-wrap");
    const zoomSlider = overlay.querySelector(".adm-zoom-slider");
    const cleanChk = overlay.querySelector(".adm-clean-chk");

    let rotation = 0;
    let panX = 0;
    let panY = 0;
    let zoom = 1;

    const getBaseScale = () => {
        const rotated = (Math.abs(rotation) % 180) === 90;
        const iw = rotated ? imgElement.naturalHeight : imgElement.naturalWidth;
        const ih = rotated ? imgElement.naturalWidth : imgElement.naturalHeight;
        return isPhoto ? Math.max(targetW / iw, targetH / ih) : Math.min(targetW / iw, targetH / ih);
    };

    const draw = () => {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, targetW, targetH);

        const scale = getBaseScale() * zoom;
        ctx.save();
        ctx.translate(targetW / 2 + panX, targetH / 2 + panY);
        ctx.rotate((rotation * Math.PI) / 180);
        ctx.scale(scale, scale);
        ctx.drawImage(imgElement, -imgElement.naturalWidth / 2, -imgElement.naturalHeight / 2);
        ctx.restore();

        if (!isPhoto && cleanChk && cleanChk.checked) {
            applyAutoCleanPaper(ctx, targetW, targetH);
        }
    };

    draw();

    let dragging = false;
    let startX = 0, startY = 0, startPanX = 0, startPanY = 0;

    wrap.addEventListener("pointerdown", (e) => {
        dragging = true;
        startX = e.clientX;
        startY = e.clientY;
        startPanX = panX;
        startPanY = panY;
        try { wrap.setPointerCapture(e.pointerId); } catch (_) {}
    });

    wrap.addEventListener("pointermove", (e) => {
        if (!dragging) return;
        panX = startPanX + (e.clientX - startX) / displayScale;
        panY = startPanY + (e.clientY - startY) / displayScale;
        draw();
    });

    const stopDrag = () => { dragging = false; };
    wrap.addEventListener("pointerup", stopDrag);
    wrap.addEventListener("pointercancel", stopDrag);

    zoomSlider.addEventListener("input", () => {
        zoom = parseFloat(zoomSlider.value) || 1;
        draw();
    });

    overlay.querySelector(".adm-rot-left").addEventListener("click", () => {
        rotation = (rotation - 90 + 360) % 360;
        panX = 0; panY = 0;
        draw();
    });

    overlay.querySelector(".adm-rot-right").addEventListener("click", () => {
        rotation = (rotation + 90) % 360;
        panX = 0; panY = 0;
        draw();
    });

    overlay.querySelector(".adm-reset-crop").addEventListener("click", () => {
        rotation = 0; panX = 0; panY = 0; zoom = 1;
        zoomSlider.value = "1";
        draw();
    });

    if (cleanChk) cleanChk.addEventListener("change", draw);

    const closeModal = () => overlay.remove();
    overlay.querySelector(".adm-crop-close").addEventListener("click", closeModal);
    overlay.querySelector(".adm-btn-cancel").addEventListener("click", closeModal);

    overlay.querySelector(".adm-btn-apply").addEventListener("click", () => {
        draw();
        const out = exportCanvasToBsebJpeg(canvas, minKB, maxKB);
        closeModal();
        if (typeof onComplete === "function") onComplete(out);
    });
}

/* ── Live Aadhaar Badge ── */
export function wireLiveAadhaarBadge(inputEl, badgeEl) {
    if (!inputEl || !badgeEl) return () => {};
    const update = () => {
        const clean = String(inputEl.value || "").replace(/\D/g, "");
        if (!clean) {
            badgeEl.className = "adm-field-badge";
            badgeEl.textContent = "";
            return;
        }
        if (clean.length < 12) {
            badgeEl.className = "adm-field-badge warn";
            badgeEl.textContent = `${clean.length}/12 digits`;
            return;
        }
        if (Verhoeff.validate(clean)) {
            badgeEl.className = "adm-field-badge ok";
            badgeEl.textContent = "✓ Valid Aadhaar checksum";
        } else {
            badgeEl.className = "adm-field-badge err";
            badgeEl.textContent = "✕ Invalid Aadhaar checksum";
        }
    };
    inputEl.addEventListener("input", update);
    inputEl.addEventListener("blur", update);
    return update;
}

/* ── Live Razorpay IFSC Auto-Fill ── */
const ifscCache = new Map();

export async function lookupIfsc(code) {
    const clean = String(code || "").trim().toUpperCase();
    if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(clean)) return null;
    if (ifscCache.has(clean)) return ifscCache.get(clean);
    try {
        const res = await fetch(`https://ifsc.razorpay.com/${encodeURIComponent(clean)}`);
        if (!res.ok) throw new Error("Not found");
        const data = await res.json();
        if (!data || !data.BANK) throw new Error("Invalid response");
        const info = { bank: data.BANK, branch: data.BRANCH || "" };
        ifscCache.set(clean, info);
        return info;
    } catch (_) {
        ifscCache.set(clean, null);
        return null;
    }
}

export function wireLiveIfscAutoFill(ifscEl, bankEl, badgeEl) {
    if (!ifscEl || !bankEl || !badgeEl) return () => {};
    let reqCounter = 0;
    let userEditedBankForIfsc = false;
    let trackedIfsc = "";

    bankEl.addEventListener("input", () => {
        userEditedBankForIfsc = true;
        trackedIfsc = String(ifscEl.value || "").trim().toUpperCase();
    });

    const run = async (shouldUpdateBank = true) => {
        const code = String(ifscEl.value || "").trim().toUpperCase();
        if (!code) {
            badgeEl.className = "adm-field-badge";
            badgeEl.textContent = "";
            return;
        }
        if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(code)) {
            userEditedBankForIfsc = false;
            if (code.length >= 11) {
                badgeEl.className = "adm-field-badge warn";
                badgeEl.textContent = "⚠️ IFSC format: 4 letters + 0 + 6 chars (e.g. SBIN0001234)";
            } else {
                badgeEl.className = "adm-field-badge";
                badgeEl.textContent = `${code.length}/11 chars`;
            }
            return;
        }

        if (code !== trackedIfsc) {
            userEditedBankForIfsc = false;
        }

        const token = ++reqCounter;
        badgeEl.className = "adm-field-badge loading";
        badgeEl.textContent = "⏳ Checking IFSC...";
        const info = await lookupIfsc(code);
        if (token !== reqCounter) return;

        if (info) {
            if (shouldUpdateBank && (!userEditedBankForIfsc || !bankEl.value.trim())) {
                bankEl.value = String(info.bank).toUpperCase();
                trackedIfsc = code;
            }
            const branchClean = String(info.branch || "").trim();
            const bankClean = String(info.bank || "").trim();
            const showBranch = branchClean && branchClean.toLowerCase() !== bankClean.toLowerCase();
            badgeEl.className = "adm-field-badge ok";
            badgeEl.textContent = showBranch ? `✓ Verified IFSC • Branch: ${branchClean}` : "✓ Verified IFSC";
        } else {
            badgeEl.className = "adm-field-badge warn";
            badgeEl.textContent = "⚠️ IFSC not found — enter bank name manually";
        }
    };

    ifscEl.addEventListener("input", () => {
        const code = String(ifscEl.value || "").trim().toUpperCase();
        if (code.length === 11) {
            userEditedBankForIfsc = false;
            void run(true);
        } else {
            void run(false);
        }
    });
    ifscEl.addEventListener("blur", () => {
        if (String(ifscEl.value || "").trim().length === 11) void run(true);
    });
    return () => {
        userEditedBankForIfsc = false;
        trackedIfsc = "";
        void run(true);
    };
}

/* ── ExcelJS Styled Register Export (.xlsx) ── */
let excelJsPromise = null;

export function loadExcelJS() {
    if (window.ExcelJS) return Promise.resolve(window.ExcelJS);
    if (!excelJsPromise) {
        excelJsPromise = new Promise((resolve, reject) => {
            const script = document.createElement("script");
            script.src = "https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js";
            script.onload = () => {
                if (window.ExcelJS) resolve(window.ExcelJS);
                else reject(new Error("ExcelJS failed to initialize."));
            };
            script.onerror = () => reject(new Error("Failed to load ExcelJS CDN script."));
            document.head.appendChild(script);
        });
    }
    return excelJsPromise;
}

export async function exportStyledRegisterXlsx({ title, subtitle, sheetName = "Register", fileName = "Register.xlsx", columns = [], rows = [] }) {
    const ExcelJS = await loadExcelJS();
    const workbook = new ExcelJS.Workbook();
    workbook.creator = "UHS Kaparpura Admin Console";
    workbook.created = new Date();

    const ws = workbook.addWorksheet(String(sheetName || "Register").slice(0, 31), {
        views: [{ showGridLines: false, state: "frozen", ySplit: 3 }],
        pageSetup: {
            paperSize: 9, // A4
            orientation: "landscape",
            fitToPage: true,
            fitToWidth: 1,
            fitToHeight: 0,
            margins: { left: 0.25, right: 0.25, top: 0.35, bottom: 0.35, header: 0.2, footer: 0.2 }
        }
    });

    const totalCols = Math.max(1, columns.length);
    const lastColLetter = ws.getColumn(totalCols).letter;

    // Row 1: Title Banner
    ws.mergeCells(`A1:${lastColLetter}1`);
    const titleCell = ws.getCell("A1");
    titleCell.value = title;
    titleCell.font = { name: "Calibri", size: 14, bold: true, color: { argb: "FFFFFFFF" } };
    titleCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F172A" } };
    titleCell.alignment = { vertical: "middle", horizontal: "center" };
    ws.getRow(1).height = 28;

    // Row 2: Subtitle Bar
    ws.mergeCells(`A2:${lastColLetter}2`);
    const subCell = ws.getCell("A2");
    subCell.value = subtitle;
    subCell.font = { name: "Calibri", size: 10, italic: true, color: { argb: "FF1E3A8A" } };
    subCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFEF3C7" } };
    subCell.alignment = { vertical: "middle", horizontal: "center" };
    ws.getRow(2).height = 20;

    // Row 3: Header Row
    const headerRow = ws.getRow(3);
    headerRow.height = 24;
    columns.forEach((col, idx) => {
        const cell = headerRow.getCell(idx + 1);
        cell.value = col.header;
        cell.font = { name: "Calibri", size: 10, bold: true, color: { argb: "FFFFFFFF" } };
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E3A8A" } };
        cell.alignment = { vertical: "middle", horizontal: col.align || "center", wrapText: true };
        cell.border = {
            top: { style: "thin", color: { argb: "FF0F172A" } },
            left: { style: "thin", color: { argb: "FF334155" } },
            bottom: { style: "medium", color: { argb: "FF0F172A" } },
            right: { style: "thin", color: { argb: "FF334155" } }
        };
    });

    // Data Rows
    const maxLenByCol = columns.map((c) => String(c.header || "").length);
    rows.forEach((rowObj, rIdx) => {
        const excelRow = ws.getRow(4 + rIdx);
        excelRow.height = 20;
        const isEven = rIdx % 2 === 1;
        columns.forEach((col, cIdx) => {
            const cell = excelRow.getCell(cIdx + 1);
            const rawVal = rowObj[col.key] !== undefined && rowObj[col.key] !== null ? rowObj[col.key] : "";
            const strVal = col.text ? String(rawVal) : rawVal;
            cell.value = strVal;
            if (col.text) {
                cell.numFmt = "@";
            }
            cell.font = { name: "Calibri", size: 10, color: { argb: "FF0F172A" } };
            if (isEven) {
                cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF8FAFC" } };
            }
            cell.alignment = { vertical: "middle", horizontal: col.align || "left", wrapText: Boolean(col.wrap) };
            cell.border = {
                top: { style: "thin", color: { argb: "FFCBD5E1" } },
                left: { style: "thin", color: { argb: "FFCBD5E1" } },
                bottom: { style: "thin", color: { argb: "FFCBD5E1" } },
                right: { style: "thin", color: { argb: "FFCBD5E1" } }
            };
            const len = String(rawVal).length;
            if (len > maxLenByCol[cIdx]) maxLenByCol[cIdx] = len;
        });
    });

    // Auto-fit column widths
    columns.forEach((col, cIdx) => {
        const targetWidth = col.width || Math.min(Math.max(maxLenByCol[cIdx] + 4, 10), 34);
        ws.getColumn(cIdx + 1).width = targetWidth;
    });

    ws.pageSetup.printArea = `A1:${lastColLetter}${Math.max(4, 3 + rows.length)}`;
    ws.pageSetup.printTitlesRow = "1:3";

    const buffer = await workbook.xlsx.writeBuffer();
    const blob = new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
    const dlUrl = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = dlUrl;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(dlUrl), 1500);
}

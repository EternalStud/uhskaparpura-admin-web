"use strict";

let progressInterval = null;
let currentProgress = 0;
let activeNetworkRequests = 0;
let networkLabels = [];
let networkPillTimer = null;
let networkBarRemoveTimer = null;

/**
 * Injects required styles for the premium loader, eyes animation, progress bar, and local loaders.
 */
function injectStyles() {
    if (document.getElementById("loader-styles")) return;
    const style = document.createElement("style");
    style.id = "loader-styles";
    style.textContent = `
        .top-progress-bar {
            position: fixed;
            top: 0;
            left: 0;
            height: 3px;
            background: linear-gradient(90deg, var(--color-primary, #4f46e5), #818cf8);
            z-index: 99999;
            width: 0%;
            transition: width 200ms ease-out, opacity 300ms ease-in-out;
            box-shadow: 0 0 8px rgba(79, 70, 229, 0.4);
        }
        .loader-backdrop {
            background: rgba(248, 250, 252, 0.45) !important;
            backdrop-filter: blur(6px) !important;
            transition: opacity 300ms ease-in-out;
        }
        .loader-spinner-container {
            display: flex;
            flex-direction: column;
            align-items: center;
            gap: 12px;
            background: var(--color-bg, #ffffff);
            padding: 20px 32px;
            border-radius: var(--radius-lg, 12px);
            border: 1px solid var(--color-border, rgba(0, 0, 0, 0.05));
            box-shadow: 0 20px 25px -5px rgba(0, 0, 0, 0.08), 0 10px 10px -5px rgba(0, 0, 0, 0.03);
            animation: loaderPop 250ms cubic-bezier(0.34, 1.56, 0.64, 1);
        }
        .loader-spinner-text {
            font-size: 0.825rem;
            font-weight: 600;
            color: var(--color-text-dark, #1e293b);
            letter-spacing: -0.012em;
        }
        .eyes-loader {
            display: flex;
            justify-content: center;
            align-items: center;
            height: 32px;
            margin-bottom: 2px;
        }
        .eyes-loader svg {
            animation: eyesBlink 4s infinite ease-in-out;
            transform-origin: center;
        }
        .loader-pupil {
            animation: pupilLook 3s infinite ease-in-out;
            transform-origin: center;
        }
        
        /* Local Progress Indicator Styles */
        .local-progress-bar {
            position: absolute;
            bottom: 0;
            left: 0;
            width: 100%;
            height: 3px;
            background: rgba(79, 70, 229, 0.08);
            border-radius: 0 0 var(--radius-md, 6px) var(--radius-md, 6px);
            overflow: hidden;
            z-index: 10;
        }
        .local-progress-bar-fill {
            height: 100%;
            width: 40%;
            background: linear-gradient(90deg, var(--color-primary, #4f46e5), #818cf8);
            border-radius: inherit;
            animation: localProgressAnim 1s infinite linear;
            transform-origin: left;
        }
        .local-progress-bar.fade-out {
            opacity: 0;
            transition: opacity 250ms ease-in-out;
        }

        /* Global non-blocking network activity bar & pill */
        .network-progress-bar {
            position: fixed;
            top: 0;
            left: 0;
            width: 100%;
            height: 3px;
            background: rgba(79, 70, 229, 0.14);
            z-index: 100001;
            pointer-events: none;
            overflow: hidden;
            opacity: 1;
            transition: opacity 220ms ease;
        }
        .network-progress-bar.is-done {
            opacity: 0;
        }
        .network-progress-bar-fill {
            position: absolute;
            top: 0;
            left: 0;
            height: 100%;
            width: 38%;
            background: linear-gradient(90deg, #4f46e5, #6366f1, #06b6d4);
            border-radius: 999px;
            box-shadow: 0 0 10px rgba(79, 70, 229, 0.45);
            animation: networkBarSlide 1.15s infinite cubic-bezier(0.4, 0, 0.2, 1);
        }
        .network-status-pill {
            position: fixed;
            top: 66px;
            left: 50%;
            transform: translateX(-50%) translateY(-6px);
            z-index: 100000;
            pointer-events: none;
            display: inline-flex;
            align-items: center;
            gap: 8px;
            max-width: calc(100vw - 24px);
            padding: 8px 16px;
            border-radius: 999px;
            background: rgba(255, 255, 255, 0.96);
            color: #1e293b;
            border: 1px solid rgba(79, 70, 229, 0.35);
            box-shadow: 0 10px 25px -5px rgba(15, 23, 42, 0.16), 0 4px 10px -4px rgba(79, 70, 229, 0.18);
            backdrop-filter: blur(8px);
            font-size: 0.82rem;
            font-weight: 700;
            line-height: 1.2;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
            opacity: 0;
            transition: opacity 180ms ease, transform 180ms ease;
        }
        .network-status-pill.is-visible {
            opacity: 1;
            transform: translateX(-50%) translateY(0);
        }
        .network-status-pill.is-hidden {
            display: none !important;
        }
        :root[data-theme="dark"] .network-status-pill {
            background: rgba(30, 41, 59, 0.96);
            color: #f8fafc;
            border-color: #6366f1;
            box-shadow: 0 10px 28px rgba(0, 0, 0, 0.45);
        }
        .network-status-spinner {
            width: 14px;
            height: 14px;
            border-radius: 50%;
            border: 2px solid rgba(79, 70, 229, 0.22);
            border-top-color: #4f46e5;
            flex-shrink: 0;
            animation: networkPillSpin 0.72s linear infinite;
        }
        :root[data-theme="dark"] .network-status-spinner {
            border-color: rgba(129, 140, 248, 0.26);
            border-top-color: #818cf8;
        }

        @keyframes networkBarSlide {
            0% { left: -40%; width: 32%; }
            50% { left: 32%; width: 44%; }
            100% { left: 105%; width: 30%; }
        }
        @keyframes networkPillSpin {
            to { transform: rotate(360deg); }
        }

        @keyframes pupilLook {
            0%, 100% { transform: translate(0px, 0px); }
            15% { transform: translate(-3px, 0px); }
            30% { transform: translate(-3px, 0px); }
            45% { transform: translate(3px, 0px); }
            60% { transform: translate(3px, 0px); }
            75% { transform: translate(0px, -2px); }
            85% { transform: translate(0px, 0px); }
        }
        @keyframes eyesBlink {
            0%, 48%, 50%, 98%, 100% { transform: scaleY(1); }
            49%, 99% { transform: scaleY(0.08); }
        }
        @keyframes loaderPop {
            0% { transform: scale(0.9); opacity: 0; }
            100% { transform: scale(1); opacity: 1; }
        }
        @keyframes localProgressAnim {
            0% { transform: translateX(-100%) scaleX(1); }
            50% { transform: translateX(0%) scaleX(1.4); }
            100% { transform: translateX(100%) scaleX(1); }
        }
    `;
    document.head.appendChild(style);
}

function normalizeLoaderOptions(options) {
    if (typeof options === "string") {
        return { blocking: true, message: options.trim() || "Processing request..." };
    }
    if (options && typeof options === "object") {
        return {
            blocking: options.blocking !== false,
            message: typeof options.message === "string" && options.message.trim()
                ? options.message.trim()
                : "Processing request..."
        };
    }
    return { blocking: true, message: "Processing request..." };
}

function isBlockingLoaderOpen() {
    const root = document.querySelector("#loader-root");
    return Boolean(root && root.children.length > 0);
}

function escapeLoaderText(text) {
    return String(text || "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");
}

function updateNetworkPillVisibility() {
    const pill = document.querySelector(".network-status-pill");
    if (!pill) return;
    if (activeNetworkRequests <= 0 || isBlockingLoaderOpen()) {
        pill.classList.remove("is-visible");
        pill.classList.add("is-hidden");
        return;
    }
    const labelText = networkLabels.length ? networkLabels[networkLabels.length - 1] : "Processing request...";
    const textEl = pill.querySelector(".network-status-text");
    if (textEl) textEl.textContent = labelText;
    pill.classList.remove("is-hidden");
    requestAnimationFrame(() => {
        if (activeNetworkRequests > 0 && !isBlockingLoaderOpen()) {
            pill.classList.add("is-visible");
        }
    });
}

function ensureNetworkBar() {
    if (networkBarRemoveTimer) {
        clearTimeout(networkBarRemoveTimer);
        networkBarRemoveTimer = null;
    }
    let bar = document.querySelector(".network-progress-bar");
    if (!bar) {
        bar = document.createElement("div");
        bar.className = "network-progress-bar";
        bar.setAttribute("aria-hidden", "true");
        bar.innerHTML = `<div class="network-progress-bar-fill"></div>`;
        document.body.appendChild(bar);
    } else {
        bar.classList.remove("is-done");
    }
}

function ensureNetworkPill(label) {
    let pill = document.querySelector(".network-status-pill");
    if (!pill) {
        pill = document.createElement("div");
        pill.className = "network-status-pill is-hidden";
        pill.setAttribute("role", "status");
        pill.setAttribute("aria-live", "polite");
        pill.innerHTML = `<span class="network-status-spinner" aria-hidden="true"></span><span class="network-status-text"></span>`;
        document.body.appendChild(pill);
    }
    const textEl = pill.querySelector(".network-status-text");
    if (textEl) textEl.textContent = label;
    return pill;
}

/**
 * Starts a ref-counted global non-blocking indicator for server requests.
 * @param {string} label Contextual status text shown in the floating pill.
 */
export function beginNetworkActivity(label = "Processing request...") {
    try {
        injectStyles();
        const cleanLabel = typeof label === "string" && label.trim() ? label.trim() : "Processing request...";
        activeNetworkRequests += 1;
        networkLabels.push(cleanLabel);

        ensureNetworkBar();
        ensureNetworkPill(cleanLabel);

        if (isBlockingLoaderOpen()) {
            updateNetworkPillVisibility();
            return;
        }

        const existingPill = document.querySelector(".network-status-pill");
        if (existingPill && existingPill.classList.contains("is-visible")) {
            updateNetworkPillVisibility();
            return;
        }

        if (networkPillTimer) clearTimeout(networkPillTimer);
        networkPillTimer = setTimeout(() => {
            networkPillTimer = null;
            updateNetworkPillVisibility();
        }, 100);
    } catch (error) {
        console.error(error);
    }
}

/**
 * Finishes one active server request tracked by beginNetworkActivity().
 */
export function endNetworkActivity() {
    try {
        activeNetworkRequests = Math.max(0, activeNetworkRequests - 1);
        if (networkLabels.length > 0) networkLabels.pop();

        if (activeNetworkRequests > 0) {
            updateNetworkPillVisibility();
            return;
        }

        if (networkPillTimer) {
            clearTimeout(networkPillTimer);
            networkPillTimer = null;
        }

        const pill = document.querySelector(".network-status-pill");
        if (pill) {
            pill.classList.remove("is-visible");
            setTimeout(() => {
                if (activeNetworkRequests <= 0) pill.remove();
            }, 200);
        }

        const bar = document.querySelector(".network-progress-bar");
        if (bar) {
            bar.classList.add("is-done");
            if (networkBarRemoveTimer) clearTimeout(networkBarRemoveTimer);
            networkBarRemoveTimer = setTimeout(() => {
                networkBarRemoveTimer = null;
                if (activeNetworkRequests <= 0) bar.remove();
            }, 240);
        }
    } catch (error) {
        console.error(error);
    }
}

/**
 * Shows the global loading indicator with a top progress bar.
 * @param {string | { blocking?: boolean, message?: string }} options Optional message or options object.
 * @returns {void}
 */
export function showLoader(options = { blocking: true }) {
    try {
        injectStyles();
        const opts = normalizeLoaderOptions(options);
        
        // Add top progress bar directly to body
        if (!document.querySelector(".top-progress-bar")) {
            const bar = document.createElement("div");
            bar.className = "top-progress-bar";
            document.body.appendChild(bar);
        }

        if (opts.blocking) {
            const root = document.querySelector("#loader-root");
            if (root) {
                if (!root.children.length) {
                    root.innerHTML = `
                        <div class="loader-backdrop" role="status" aria-label="Loading">
                            <div class="loader-spinner-container">
                                <div class="eyes-loader">
                                    <svg width="70" height="30" viewBox="0 0 70 30" fill="none" xmlns="http://www.w3.org/2000/svg">
                                        <ellipse cx="22" cy="15" rx="12" ry="12" fill="white" stroke="var(--color-primary, #4f46e5)" stroke-width="2.5"/>
                                        <ellipse cx="48" cy="15" rx="12" ry="12" fill="white" stroke="var(--color-primary, #4f46e5)" stroke-width="2.5"/>
                                        <circle class="loader-pupil" cx="22" cy="15" r="4.5" fill="#1e293b"/>
                                        <circle class="loader-pupil" cx="48" cy="15" r="4.5" fill="#1e293b"/>
                                    </svg>
                                </div>
                                <div class="loader-spinner-text">${escapeLoaderText(opts.message)}</div>
                            </div>
                        </div>
                    `;
                } else {
                    const textEl = root.querySelector(".loader-spinner-text");
                    if (textEl) textEl.textContent = opts.message;
                }
            }
            updateNetworkPillVisibility();
        }

        startProgressBar();
    } catch (error) {
        console.error(error);
    }
}

/**
 * Hides the global loading indicator and finishes the progress bar.
 * @returns {void}
 */
export function hideLoader() {
    try {
        document.querySelector("#loader-root")?.replaceChildren();
        finishProgressBar();
        if (activeNetworkRequests > 0) {
            updateNetworkPillVisibility();
        }
    } catch (error) {
        console.error(error);
    }
}

/**
 * Shows an inline contextual progress bar at the bottom of the wrapper of a specific element.
 * @param {string} elementSelector CSS selector of the input/select element.
 */
export function showLocalLoader(elementSelector) {
    try {
        injectStyles();
        const element = document.querySelector(elementSelector);
        if (!element) return;
        
        const container = element.closest(".filter-field") || element.parentElement;
        if (!container) return;
        
        if (container.querySelector(".local-progress-bar")) return;
        
        container.style.position = "relative";
        const bar = document.createElement("div");
        bar.className = "local-progress-bar";
        bar.innerHTML = `<div class="local-progress-bar-fill"></div>`;
        container.appendChild(bar);
    } catch (error) {
        console.error(error);
    }
}

/**
 * Removes an inline contextual progress bar from the wrapper of a specific element.
 * @param {string} elementSelector CSS selector of the input/select element.
 */
export function hideLocalLoader(elementSelector) {
    try {
        const element = document.querySelector(elementSelector);
        if (!element) return;
        
        const container = element.closest(".filter-field") || element.parentElement;
        if (!container) return;
        
        const bar = container.querySelector(".local-progress-bar");
        if (bar) {
            bar.classList.add("fade-out");
            setTimeout(() => {
                bar.remove();
            }, 250);
        }
    } catch (error) {
        console.error(error);
    }
}

function startProgressBar() {
    const bar = document.querySelector(".top-progress-bar");
    if (!bar) return;
    
    currentProgress = 0;
    bar.style.width = "0%";
    bar.style.opacity = "1";
    
    if (progressInterval) clearInterval(progressInterval);
    
    progressInterval = setInterval(() => {
        if (currentProgress < 30) {
            currentProgress += 5 + Math.random() * 5;
        } else if (currentProgress < 70) {
            currentProgress += 2 + Math.random() * 3;
        } else if (currentProgress < 90) {
            currentProgress += 0.5 + Math.random() * 1;
        }
        
        if (currentProgress > 92) {
            currentProgress = 92;
            clearInterval(progressInterval);
        }
        
        bar.style.width = `${currentProgress}%`;
    }, 150);
}

function finishProgressBar() {
    const bar = document.querySelector(".top-progress-bar");
    if (!bar) return;
    
    if (progressInterval) clearInterval(progressInterval);
    
    bar.style.width = "100%";
    setTimeout(() => {
        bar.style.opacity = "0";
        setTimeout(() => {
            bar.remove();
        }, 300);
    }, 200);
}

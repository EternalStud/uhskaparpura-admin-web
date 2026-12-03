"use strict";

import { getSession, clearSession } from "../services/session.js";

const THEME_STORAGE_KEY = "uhs_admin_theme";

function getActiveTheme() {
    const attr = document.documentElement.getAttribute("data-theme");
    if (attr === "dark" || attr === "light") return attr;
    try {
        return localStorage.getItem(THEME_STORAGE_KEY) === "dark" ? "dark" : "light";
    } catch (_) {
        return "light";
    }
}

function applyTheme(theme) {
    const clean = theme === "dark" ? "dark" : "light";
    if (clean === "dark") {
        document.documentElement.setAttribute("data-theme", "dark");
    } else {
        document.documentElement.removeAttribute("data-theme");
    }
    try {
        localStorage.setItem(THEME_STORAGE_KEY, clean);
    } catch (_) {}
    return clean;
}

/**
 * Renders the dashboard navbar.
 * @param {Element|null} target Navbar container.
 * @returns {void}
 */
export function renderNavbar(target) {
    try {
        if (!target) {
            throw new Error("Navbar target is missing.");
        }

        const session = getSession();
        const currentTheme = getActiveTheme();
        const themeIcon = currentTheme === "dark" ? "light_mode" : "dark_mode";
        const themeLabel = currentTheme === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode";

        target.innerHTML = `
            <nav class="topbar" aria-label="Primary">
                <div class="topbar-brand" style="cursor: pointer; user-select: none;" id="nav-brand-container" title="Go to Dashboard">
                    <span class="topbar-mark" aria-hidden="true">
                        <span class="material-symbols-rounded">school</span>
                    </span>
                    <span class="topbar-title">
                        <strong>UHS Kaparpura</strong>
                        <span>${session?.user?.email ?? "Examination Portal"}</span>
                    </span>
                </div>
                <div style="display: flex; align-items: center; gap: 12px;">
                    <span class="status-pill">
                        <span class="material-symbols-rounded" aria-hidden="true">account_circle</span>
                        ${session?.user?.name ?? "Admin"}
                    </span>
                    <button id="nav-theme-toggle" type="button" class="btn btn-ghost" style="min-height: 36px; height: 36px; width: 36px; padding: 0; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center; transition: all 0.2s;" title="${themeLabel}" aria-label="${themeLabel}">
                        <span class="material-symbols-rounded" style="font-size: 1.2rem;">${themeIcon}</span>
                    </button>
                    <button id="nav-logout-btn" class="btn btn-ghost" style="min-height: 36px; height: 36px; width: 36px; padding: 0; border-radius: 50%; color: var(--color-danger); border-color: rgba(239, 68, 68, 0.15); background: rgba(239, 68, 68, 0.05); display: inline-flex; align-items: center; justify-content: center; transition: all 0.2s;" title="Logout" aria-label="Logout">
                        <span class="material-symbols-rounded" style="font-size: 1.2rem;">logout</span>
                    </button>
                </div>
            </nav>
        `;

        // Wire event handlers asynchronously to ensure DOM exists
        setTimeout(() => {
            const themeBtn = document.getElementById("nav-theme-toggle");
            if (themeBtn) {
                themeBtn.onclick = () => {
                    const nextTheme = getActiveTheme() === "dark" ? "light" : "dark";
                    applyTheme(nextTheme);
                    const nextIcon = nextTheme === "dark" ? "light_mode" : "dark_mode";
                    const nextLabel = nextTheme === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode";
                    const iconSpan = themeBtn.querySelector(".material-symbols-rounded");
                    if (iconSpan) iconSpan.textContent = nextIcon;
                    themeBtn.title = nextLabel;
                    themeBtn.setAttribute("aria-label", nextLabel);
                };
            }
            const logoutBtn = document.getElementById("nav-logout-btn");
            if (logoutBtn) {
                logoutBtn.onclick = () => {
                    clearSession();
                    window.location.hash = "#/login";
                };
            }
            const brandContainer = document.getElementById("nav-brand-container");
            if (brandContainer) {
                brandContainer.onclick = () => {
                    window.location.hash = "#/dashboard";
                };
            }
        }, 0);

    } catch (error) {
        console.error(error);
    }
}

"use strict";

import { getSession, clearSession } from "../services/session.js";

const THEME_STORAGE_KEY = "uhs_admin_theme";

const QUICK_ROUTES = [
    { hash: "#/dashboard", label: "Dashboard", icon: "dashboard", roles: ["ADMIN", "HM", "TEACHER"] },
    { hash: "#/student-master", label: "Student Master", icon: "group", roles: ["ADMIN", "HM", "TEACHER"] },
    { hash: "#/subject-tag", label: "Subject Tagging", icon: "bookmarks", roles: ["ADMIN", "HM", "TEACHER"] },
    { hash: "#/marks-entry", label: "Marks Entry", icon: "edit_note", roles: ["ADMIN", "HM", "TEACHER"] },
    { hash: "#/result-generation", label: "Result Generation", icon: "workspace_premium", roles: ["ADMIN", "HM"] },
    { hash: "#/admission-mgmt", label: "Admission Verification", icon: "how_to_reg", roles: ["ADMIN", "HM", "TEACHER"] },
    { hash: "#/registration-mgmt", label: "Registration Verification", icon: "app_registration", roles: ["ADMIN", "HM", "TEACHER"] },
    { hash: "#/sync-schooldb", label: "Sync SchoolDB", icon: "sync", roles: ["ADMIN"] },
    { hash: "#/exam-control", label: "Exam Lock Control", icon: "lock_open", roles: ["ADMIN", "HM"] },
    { hash: "#/portal-control", label: "School Web Portal", icon: "language", roles: ["ADMIN", "HM"] },
    { hash: "#/portal-control", label: "Notice Board", icon: "campaign", roles: ["TEACHER"] }
];

let globalShortcutsBound = false;

function ensureGlobalShortcuts() {
    if (globalShortcutsBound) return;
    globalShortcutsBound = true;

    document.addEventListener("keydown", (e) => {
        if ((e.ctrlKey || e.metaKey) && String(e.key || "").toLowerCase() === "k") {
            const menu = document.getElementById("nav-modules-menu");
            const btn = document.getElementById("nav-modules-btn");
            if (menu) {
                e.preventDefault();
                const open = menu.classList.toggle("is-open");
                if (btn) btn.setAttribute("aria-expanded", String(open));
            }
        } else if (e.key === "Escape") {
            const menu = document.getElementById("nav-modules-menu");
            const btn = document.getElementById("nav-modules-btn");
            if (menu) menu.classList.remove("is-open");
            if (btn) btn.setAttribute("aria-expanded", "false");
        }
    });

    document.addEventListener("click", (e) => {
        const wrap = e.target.closest(".nav-quick-wrap");
        if (!wrap) {
            const menu = document.getElementById("nav-modules-menu");
            const btn = document.getElementById("nav-modules-btn");
            if (menu) menu.classList.remove("is-open");
            if (btn) btn.setAttribute("aria-expanded", "false");
        }
    });
}

function getActiveTheme() {
    const attr = document.documentElement.getAttribute("data-theme");
    if (attr === "dark" || attr === "light") return attr;
    try {
        return localStorage.getItem(THEME_STORAGE_KEY) === "dark" ? "dark" : "light";
    } catch (_) {
        return "light";
    }
}

function syncMetaThemeColor(theme) {
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
        meta.setAttribute("content", theme === "dark" ? "#0B1120" : "#4F46E5");
    }
}

function applyTheme(theme) {
    const clean = theme === "dark" ? "dark" : "light";
    if (clean === "dark") {
        document.documentElement.setAttribute("data-theme", "dark");
    } else {
        document.documentElement.removeAttribute("data-theme");
    }
    syncMetaThemeColor(clean);
    try {
        localStorage.setItem(THEME_STORAGE_KEY, clean);
    } catch (_) {}
    return clean;
}

/**
 * Renders the dashboard navbar with persistent Quick Switcher, Theme Toggle & Logout.
 * @param {Element|null} target Navbar container.
 * @returns {void}
 */
export function renderNavbar(target) {
    try {
        if (!target) {
            throw new Error("Navbar target is missing.");
        }

        ensureGlobalShortcuts();

        const session = getSession();
        const role = String(session?.user?.role || "TEACHER").toUpperCase();
        const currentHash = window.location.hash || "#/dashboard";
        const currentTheme = getActiveTheme();
        syncMetaThemeColor(currentTheme);
        const themeIcon = currentTheme === "dark" ? "light_mode" : "dark_mode";
        const themeLabel = currentTheme === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode";

        const allowedRoutes = QUICK_ROUTES.filter((r) => r.roles.includes(role));
        const quickItemsHtml = allowedRoutes.map((item) => `
            <button type="button" class="nav-quick-item ${currentHash === item.hash ? "active" : ""}" data-nav-hash="${item.hash}">
                <span class="material-symbols-rounded" aria-hidden="true">${item.icon}</span>
                <span>${item.label}</span>
            </button>
        `).join("");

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
                <div class="nav-actions-group">
                    <span class="status-pill nav-user-pill">
                        <span class="material-symbols-rounded" aria-hidden="true">account_circle</span>
                        ${session?.user?.name ?? "Admin"}
                    </span>
                    <div class="nav-quick-wrap">
                        <button id="nav-modules-btn" type="button" class="btn btn-ghost nav-quick-btn" title="Quick Switch Module (Ctrl+K)" aria-label="Switch Module" aria-expanded="false">
                            <span class="material-symbols-rounded" style="font-size: 1.15rem;">apps</span>
                            <span class="nav-quick-label">Modules</span>
                            <span class="nav-kbd-hint">Ctrl+K</span>
                        </button>
                        <div id="nav-modules-menu" class="nav-quick-menu" role="menu">
                            <div class="nav-quick-heading">Quick Switch Module</div>
                            ${quickItemsHtml}
                        </div>
                    </div>
                    <button id="nav-theme-toggle" type="button" class="btn btn-ghost" style="min-height: 36px; height: 36px; width: 36px; padding: 0; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center; transition: all 0.2s;" title="${themeLabel}" aria-label="${themeLabel}">
                        <span class="material-symbols-rounded" style="font-size: 1.2rem;">${themeIcon}</span>
                    </button>
                    <button id="nav-logout-btn" class="btn btn-ghost" style="min-height: 36px; height: 36px; width: 36px; padding: 0; border-radius: 50%; color: var(--color-danger); border-color: rgba(239, 68, 68, 0.15); background: rgba(239, 68, 68, 0.05); display: inline-flex; align-items: center; justify-content: center; transition: all 0.2s;" title="Logout" aria-label="Logout">
                        <span class="material-symbols-rounded" style="font-size: 1.2rem;">logout</span>
                    </button>
                </div>
            </nav>
        `;

        setTimeout(() => {
            const modulesBtn = document.getElementById("nav-modules-btn");
            const modulesMenu = document.getElementById("nav-modules-menu");
            if (modulesBtn && modulesMenu) {
                modulesBtn.onclick = (e) => {
                    e.stopPropagation();
                    const open = modulesMenu.classList.toggle("is-open");
                    modulesBtn.setAttribute("aria-expanded", String(open));
                };
                modulesMenu.querySelectorAll("[data-nav-hash]").forEach((btn) => {
                    btn.onclick = () => {
                        const targetHash = btn.getAttribute("data-nav-hash");
                        modulesMenu.classList.remove("is-open");
                        if (targetHash && window.location.hash !== targetHash) {
                            window.location.hash = targetHash;
                        }
                    };
                });
            }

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

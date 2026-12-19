import { renderNavbar } from "../../components/navbar.js?t=202612191430";
import { logout } from "../../services/auth.js";
import { navigateTo } from "./router.js?t=202612191430";
import { showToast } from "../../components/toast.js";
import { getSession, saveSession } from "../../services/session.js";
import { apiRequest } from "../../services/api.js?t=202612191430";
import { getFallbackSessions } from "../../services/academicYear.js?t=202612191430";

const ROLE_META = {
    ADMIN: {
        icon: "admin_panel_settings",
        label: "School Admin Portal",
        subtitle: "Manage admissions, registrations, student records, exams, results, and website."
    },
    HM: {
        icon: "verified_user",
        label: "Headmaster Console",
        subtitle: "Monitor admissions, registrations, exams, results, and school notices."
    },
    TEACHER: {
        icon: "school",
        label: "Teacher Portal",
        subtitle: "Manage student records, subject tagging, marks entry, verifications, and notices."
    }
};

const modules = [
    {
        title: "Student Master",
        description: "Search & view student records.",
        icon: "group",
        action: "student-master",
        accent: "indigo"
    },
    {
        title: "Subject Tagging",
        description: "Assign BSEB student subjects.",
        icon: "bookmarks",
        action: "subject-tag",
        accent: "violet"
    },
    {
        title: "Marks Entry",
        description: "Enter subject-wise exam marks.",
        icon: "edit_note",
        action: "marks-entry",
        accent: "blue"
    },
    {
        title: "Result Generation",
        description: "Compile results & print cards.",
        icon: "workspace_premium",
        action: "result-generation",
        accent: "amber"
    },
    {
        title: "Admission Verification",
        description: "Review & verify online admissions.",
        icon: "how_to_reg",
        action: "admission-mgmt",
        accent: "emerald"
    },
    {
        title: "Registration Verification",
        description: "Review & verify registrations.",
        icon: "app_registration",
        action: "registration-mgmt",
        accent: "cyan"
    },
    {
        title: "Sync SchoolDB",
        description: "Import e-Shikshakosh Excel data.",
        icon: "sync",
        action: "sync-schooldb",
        accent: "teal"
    },
    {
        title: "Exam Lock Control",
        description: "Manage exams & lock marks entry.",
        icon: "lock_open",
        action: "exam-control",
        accent: "rose"
    },
    {
        title: "School Web Portal",
        description: "Website CMS, portal switches, report assets & session rollover.",
        icon: "language",
        action: "portal-control",
        accent: "sky"
    }
];

const createCard = (card) => {
    const button = document.createElement("button");
    button.className = `dashboard-card${card.danger ? " logout-card" : ""}`;
    button.type = "button";
    button.dataset.action = card.action;
    button.dataset.accent = card.accent || "indigo";
    button.innerHTML = `
        <div class="dashboard-card-top">
            <span class="dashboard-card-icon" aria-hidden="true">
                <span class="material-symbols-rounded">${card.icon}</span>
            </span>
            <span class="dashboard-card-arrow material-symbols-rounded" aria-hidden="true">arrow_forward</span>
        </div>
        <span>
            <h2>${card.title}</h2>
            <p>${card.description}</p>
        </span>
    `;
    return button;
};

const handleAction = async (action) => {
    try {
        if (action === "logout") {
            await logout();
            showToast("Signed out.", "success");
            await navigateTo("/login", { replace: true });
            return;
        }

        if (action === "student-master") {
            await navigateTo("/student-master");
            return;
        }

        if (action === "subject-tag") {
            await navigateTo("/subject-tag");
            return;
        }

        if (action === "marks-entry") {
            await navigateTo("/marks-entry");
            return;
        }

        if (action === "result-generation") {
            await navigateTo("/result-generation");
            return;
        }

        if (action === "sync-schooldb") {
            await navigateTo("/sync-schooldb");
            return;
        }

        if (action === "exam-control") {
            await navigateTo("/exam-control");
            return;
        }

        if (action === "portal-control") {
            await navigateTo("/portal-control");
            return;
        }

        if (action === "registration-mgmt") {
            await navigateTo("/registration-mgmt");
            return;
        }

        if (action === "admission-mgmt") {
            await navigateTo("/admission-mgmt");
            return;
        }

        showToast("This module will be implemented next.", "success");
    } catch (error) {
        console.error(error);
        showToast("Unable to complete the action.", "error");
    }
};

/**
 * Initializes the dashboard shell.
 * @returns {Promise<void>}
 */
export async function initDashboardView() {
    try {
        renderNavbar(document.querySelector("#navbar-root"));
        const actions = document.querySelector("#dashboard-actions");
        if (!actions) {
            throw new Error("Dashboard actions container is missing.");
        }

        const session = getSession();
        let userRole = (session?.user?.role || "").toUpperCase();
        if (session && !session.user.role) {
            try {
                const profileRes = await apiRequest("auth.profile");
                if (profileRes.success && profileRes.user) {
                    session.user.role = profileRes.user.role;
                    saveSession(session);
                    userRole = (profileRes.user.role || "").toUpperCase();
                }
            } catch (err) {
                console.error("Failed to load user role on dashboard load:", err);
            }
        }

        const roleMeta = ROLE_META[userRole] || ROLE_META.TEACHER;
        const roleIconEl = document.querySelector("#dashboard-role-icon");
        const roleLabelEl = document.querySelector("#dashboard-role-label");
        const titleEl = document.querySelector("#dashboard-title");
        const subtitleEl = document.querySelector("#dashboard-subtitle");
        const sessionLabelEl = document.querySelector("#dashboard-session-label");
        const displayName = String(session?.user?.name || "").trim();

        if (roleIconEl) roleIconEl.textContent = roleMeta.icon;
        if (roleLabelEl) roleLabelEl.textContent = roleMeta.label;
        if (titleEl) titleEl.textContent = displayName ? `Welcome, ${displayName}` : "School Portal Dashboard";
        if (subtitleEl) subtitleEl.textContent = roleMeta.subtitle;
        if (sessionLabelEl) sessionLabelEl.textContent = `Session ${getFallbackSessions().activeSession}`;

        const visibleCards = modules.filter(module => {
            if (module.hidden) return false;
            // Hide Admin/HM-only modules from TEACHERs (allow portal-control as Notice Board)
            if (userRole === "TEACHER") {
                if (module.action === "result-generation" || module.action === "sync-schooldb" || module.action === "exam-control") {
                    return false;
                }
            }
            // Sync SchoolDB is ADMIN only
            if (module.action === "sync-schooldb" && userRole !== "ADMIN") {
                return false;
            }
            // Exam Lock is ADMIN and HM only
            if (module.action === "exam-control" && userRole !== "ADMIN" && userRole !== "HM") {
                return false;
            }
            // Portal Control is ADMIN, HM, and TEACHER (Notice Board)
            if (module.action === "portal-control" && userRole !== "ADMIN" && userRole !== "HM" && userRole !== "TEACHER") {
                return false;
            }
            return true;
        }).map((module) => {
            if (userRole === "TEACHER" && module.action === "portal-control") {
                return {
                    ...module,
                    title: "Notice Board",
                    description: "Publish & manage school website notices.",
                    icon: "campaign"
                };
            }
            return module;
        });

        actions.replaceChildren(...visibleCards.map(createCard));
        actions.addEventListener("click", (event) => {
            const card = event.target.closest("[data-action]");
            if (card) {
                void handleAction(card.dataset.action);
            }
        });

        // Warm core caches in background so modules open near-instantly
        void apiRequest("exam.list", { silent: true }).catch(() => {});
        window.setTimeout(() => {
            void apiRequest("sessions.list", { silent: true })
                .then((res) => {
                    if (res?.activeSession && sessionLabelEl) {
                        sessionLabelEl.textContent = `Session ${res.activeSession}`;
                    }
                })
                .catch(() => {});
            if (userRole === "ADMIN" || userRole === "HM") {
                void apiRequest("settings.load", { silent: true }).catch(() => {});
            }
        }, 350);
    } catch (error) {
        console.error(error);
        showToast("Dashboard could not be initialized.", "error");
    }
}

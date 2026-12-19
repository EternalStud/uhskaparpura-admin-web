"use strict";

import { apiRequest } from "./api.js?t=202612191430";

let cachedSessionState = null;

/**
 * Fallback session calculation using April 1 - March 31 Indian academic cycle.
 * Keeps strictly 2 active sessions: [current, previous].
 */
export function getFallbackSessions() {
    const now = new Date();
    const y = now.getFullYear();
    const m = now.getMonth(); // 0-indexed (3 = April)
    const startYear = (m < 3) ? y - 1 : y;
    const activeSession = `${startYear}-${String(startYear + 1).slice(-2)}`;
    const prevStart = startYear - 1;
    const previousSession = `${prevStart}-${String(prevStart + 1).slice(-2)}`;
    const registrationSession = `${startYear}-${String(startYear + 2).slice(-2)}`;
    return {
        activeSession,
        previousSession,
        activeSessions: [activeSession, previousSession],
        registrationSession,
        detectedSessions: [activeSession, previousSession],
        unarchivedOldSessions: [],
        archives: []
    };
}

export function toRegistrationSession(academicYear) {
    const m = String(academicYear || "").match(/^(\d{4})/);
    if (!m) return "";
    const startYear = parseInt(m[1], 10);
    return `${startYear}-${String(startYear + 2).slice(-2)}`;
}

/**
 * Loads authoritative active 2-session state from backend (with instant fallback).
 */
export async function loadSessionState(forceRefresh = false) {
    if (cachedSessionState && !forceRefresh) {
        return cachedSessionState;
    }
    try {
        const res = await apiRequest("sessions.list");
        if (res && res.success && res.activeSession) {
            cachedSessionState = {
                activeSession: res.activeSession,
                previousSession: res.previousSession,
                activeSessions: Array.isArray(res.activeSessions) && res.activeSessions.length
                    ? res.activeSessions
                    : [res.activeSession, res.previousSession].filter(Boolean),
                registrationSession: res.registrationSession || toRegistrationSession(res.activeSession),
                detectedSessions: res.detectedSessions || [],
                unarchivedOldSessions: res.unarchivedOldSessions || [],
                archives: res.archives || []
            };
            return cachedSessionState;
        }
    } catch (err) {
        console.warn("Falling back to local session calculation:", err);
    }
    cachedSessionState = getFallbackSessions();
    return cachedSessionState;
}

export function clearCachedSessionState() {
    cachedSessionState = null;
}

/**
 * Populates a <select> dropdown with the 2 active sessions ([current, previous]),
 * with the current active session selected by default.
 */
export async function populateSessionSelect(selectEl, options = {}) {
    if (!selectEl) return getFallbackSessions();

    const fallback = getFallbackSessions();
    const renderOpts = (state) => {
        const list = state.activeSessions || [state.activeSession, state.previousSession].filter(Boolean);
        let html = "";
        if (options.includeAll) {
            html += `<option value="">${options.allLabel || "All Active Sessions"}</option>`;
        }
        html += list.map((sess, idx) => {
            const badge = idx === 0 ? " (Current)" : " (Previous)";
            const text = options.registrationFormat
                ? `${toRegistrationSession(sess)}${badge}`
                : `${sess}${badge}`;
            return `<option value="${sess}">${text}</option>`;
        }).join("");
        selectEl.innerHTML = html;
        if (!options.includeAll || options.defaultToActive !== false) {
            selectEl.value = state.activeSession;
        }
    };

    // Instant paint with fallback so UI renders without waiting, then sync from backend
    renderOpts(cachedSessionState || fallback);
    const state = await loadSessionState(!!options.forceRefresh);
    const prevSelection = selectEl.value;
    renderOpts(state);
    if (options.preserveSelection && prevSelection && state.activeSessions.includes(prevSelection)) {
        selectEl.value = prevSelection;
    } else if (!options.includeAll || options.defaultToActive !== false) {
        selectEl.value = state.activeSession;
    }
    return state;
}

/**
 * Returns true if a TEACHER is viewing a non-current (previous) academic session.
 */
export function isPreviousSessionReadOnly(selectedSession, sessionState, role) {
    const cleanRole = String(role || "").trim().toUpperCase();
    if (cleanRole !== "TEACHER") return false;
    const active = sessionState?.activeSession || getFallbackSessions().activeSession;
    return !!selectedSession && selectedSession !== active;
}

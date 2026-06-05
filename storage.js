/**
 * storage.js — All chrome.storage.local read/write helpers for Recap.
 * Used as an ES module from background.js and popup.js.
 */

// ─────────────────────────────────────────────
//  Keys
// ─────────────────────────────────────────────
export const KEYS = {
  OPENAI_KEY:        'recap_openai_key',
  CLAUDE_KEY:        'recap_claude_key',
  AUTO_DETECT:       'recap_auto_detect',
  SHOW_NOTIFICATION: 'recap_show_notification',
  MORNING_REMINDER:  'recap_morning_reminder',
  MEETINGS:          'recap_meetings',          // Array<MeetingSummary>
  ACTIVE_SESSIONS:   'recap_active_sessions',   // Map<tabId, SessionMeta>
};

// ─────────────────────────────────────────────
//  Generic helpers
// ─────────────────────────────────────────────
export async function get(key) {
  return new Promise(resolve => {
    chrome.storage.local.get(key, result => resolve(result[key]));
  });
}

export async function set(key, value) {
  return new Promise(resolve => {
    chrome.storage.local.set({ [key]: value }, resolve);
  });
}

export async function getMany(keys) {
  return new Promise(resolve => {
    chrome.storage.local.get(keys, resolve);
  });
}

// ─────────────────────────────────────────────
//  Settings
// ─────────────────────────────────────────────
export async function getSettings() {
  const result = await getMany([
    KEYS.OPENAI_KEY,
    KEYS.CLAUDE_KEY,
    KEYS.AUTO_DETECT,
    KEYS.SHOW_NOTIFICATION,
    KEYS.MORNING_REMINDER,
  ]);
  return {
    openaiKey:        result[KEYS.OPENAI_KEY]        ?? '',
    claudeKey:        result[KEYS.CLAUDE_KEY]        ?? '',
    autoDetect:       result[KEYS.AUTO_DETECT]       ?? true,
    showNotification: result[KEYS.SHOW_NOTIFICATION] ?? true,
    morningReminder:  result[KEYS.MORNING_REMINDER]  ?? true,
  };
}

export async function saveSettings(settings) {
  const data = {};
  if (settings.openaiKey        !== undefined) data[KEYS.OPENAI_KEY]        = settings.openaiKey;
  if (settings.claudeKey        !== undefined) data[KEYS.CLAUDE_KEY]        = settings.claudeKey;
  if (settings.autoDetect       !== undefined) data[KEYS.AUTO_DETECT]       = settings.autoDetect;
  if (settings.showNotification !== undefined) data[KEYS.SHOW_NOTIFICATION] = settings.showNotification;
  if (settings.morningReminder  !== undefined) data[KEYS.MORNING_REMINDER]  = settings.morningReminder;
  return new Promise(resolve => chrome.storage.local.set(data, resolve));
}

// ─────────────────────────────────────────────
//  Meeting History
// ─────────────────────────────────────────────

/**
 * @typedef {Object} ActionItem
 * @property {string} id
 * @property {string} owner       — Full name e.g. "Ananya Rao"
 * @property {string} initials    — e.g. "AR"
 * @property {string} task
 * @property {string} deadline    — e.g. "Fri", "Mon", or ISO date
 * @property {boolean} done
 */

/**
 * @typedef {Object} TranscriptLine
 * @property {string} speaker
 * @property {string} timestamp   — e.g. "00:03:42"
 * @property {string} text
 */

/**
 * @typedef {Object} MeetingSummary
 * @property {string}          id
 * @property {string}          title
 * @property {string}          platform      — "meet" | "zoom"
 * @property {number}          startedAt     — unix ms
 * @property {number}          endedAt       — unix ms
 * @property {number}          durationMin
 * @property {string[]}        participants
 * @property {string}          overview
 * @property {string[]}        keyDecisions
 * @property {ActionItem[]}    actionItems
 * @property {TranscriptLine[]} transcript
 */

export async function getMeetings() {
  const meetings = await get(KEYS.MEETINGS);
  return Array.isArray(meetings) ? meetings : [];
}

export async function saveMeeting(meeting) {
  const meetings = await getMeetings();
  const idx = meetings.findIndex(m => m.id === meeting.id);
  if (idx >= 0) {
    meetings[idx] = meeting;
  } else {
    meetings.unshift(meeting); // newest first
  }
  await set(KEYS.MEETINGS, meetings);
  return meeting;
}

export async function getMeetingById(id) {
  const meetings = await getMeetings();
  return meetings.find(m => m.id === id) ?? null;
}

export async function searchMeetings(query) {
  const meetings = await getMeetings();
  if (!query) return meetings;
  const q = query.toLowerCase();
  return meetings.filter(m =>
    m.title?.toLowerCase().includes(q) ||
    m.overview?.toLowerCase().includes(q) ||
    m.keyDecisions?.some(d => d.toLowerCase().includes(q)) ||
    m.actionItems?.some(a => a.task?.toLowerCase().includes(q) || a.owner?.toLowerCase().includes(q)) ||
    m.transcript?.some(t => t.text?.toLowerCase().includes(q))
  );
}

export async function updateActionItem(meetingId, itemId, updates) {
  const meetings = await getMeetings();
  const meeting = meetings.find(m => m.id === meetingId);
  if (!meeting) return;
  const item = meeting.actionItems?.find(a => a.id === itemId);
  if (!item) return;
  Object.assign(item, updates);
  await set(KEYS.MEETINGS, meetings);
}

export async function getPendingActionItems() {
  const meetings = await getMeetings();
  const pending = [];
  for (const m of meetings) {
    for (const a of (m.actionItems ?? [])) {
      if (!a.done) {
        pending.push({ ...a, meetingId: m.id, meetingTitle: m.title });
      }
    }
  }
  return pending;
}

// ─────────────────────────────────────────────
//  Active Sessions (tab-level state in memory + storage)
// ─────────────────────────────────────────────
export async function getActiveSessions() {
  const sessions = await get(KEYS.ACTIVE_SESSIONS);
  return sessions ?? {};
}

export async function setSession(tabId, meta) {
  const sessions = await getActiveSessions();
  sessions[String(tabId)] = meta;
  await set(KEYS.ACTIVE_SESSIONS, sessions);
}

export async function clearSession(tabId) {
  const sessions = await getActiveSessions();
  delete sessions[String(tabId)];
  await set(KEYS.ACTIVE_SESSIONS, sessions);
}

export async function getSession(tabId) {
  const sessions = await getActiveSessions();
  return sessions[String(tabId)] ?? null;
}

// ─────────────────────────────────────────────
//  Utility
// ─────────────────────────────────────────────
export function generateId() {
  return `recap_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

export function formatDuration(ms) {
  const totalMin = Math.round(ms / 60000);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h > 0) return `${h}h ${m}m`;
  return `${m} min`;
}

/**
 * popup.js — Recap popup controller.
 * Handles: state transitions, tab switching, rendering, share actions.
 */

import {
  getMeetings,
  getMeetingById,
  updateActionItem,
  getPendingActionItems,
  searchMeetings,
  getSettings,
  formatDuration,
} from './storage.js';

// ─────────────────────────────────────────────
//  DOM refs
// ─────────────────────────────────────────────
const $ = id => document.getElementById(id);

const stateLoading = $('state-loading');
const stateEmpty   = $('state-empty');
const stateMain    = $('state-main');

const meetingTitle    = $('meeting-title');
const meetingDuration = $('meeting-duration');
const meetingParticipants = $('meeting-participants');

const errorBanner = $('error-banner');
const errorText   = $('error-text');

const morningBanner = $('morning-banner');
const morningCount  = $('morning-banner-count');

// ─────────────────────────────────────────────
//  State
// ─────────────────────────────────────────────
let currentMeeting = null;
let allMeetings    = [];

// ─────────────────────────────────────────────
//  Boot
// ─────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', async () => {
  showState('loading');

  // Check if background wants us to show a specific meeting
  const { recap_view_meeting_id: viewId } = await storageGet(['recap_view_meeting_id']);
  if (viewId) {
    chrome.storage.local.remove('recap_view_meeting_id');
  }

  allMeetings = await getMeetings();

  if (allMeetings.length === 0) {
    showState('empty');
    return;
  }

  // Show the latest (or the one we're asked to view)
  currentMeeting = viewId
    ? (await getMeetingById(viewId) ?? allMeetings[0])
    : allMeetings[0];

  if (currentMeeting.processing) {
    showState('loading');
    pollForCompletion(currentMeeting.id);
    return;
  }

  await renderMeeting(currentMeeting);
  await checkMorningBanner();
  await checkPendingClipboard();

  // Check for error state
  if (currentMeeting.error) {
    showError(currentMeeting.error);
  }

  showState('main');
});

// ─────────────────────────────────────────────
//  State display
// ─────────────────────────────────────────────
function showState(name) {
  stateLoading.classList.toggle('hidden', name !== 'loading');
  stateEmpty.classList.toggle('hidden',   name !== 'empty');
  stateMain.classList.toggle('hidden',    name !== 'main');
}

// ─────────────────────────────────────────────
//  Poll while meeting is processing
// ─────────────────────────────────────────────
function pollForCompletion(meetingId) {
  const interval = setInterval(async () => {
    const m = await getMeetingById(meetingId);
    if (!m) return;
    if (!m.processing) {
      clearInterval(interval);
      currentMeeting = m;
      if (m.error) showError(m.error);
      await renderMeeting(m);
      showState('main');
    }
  }, 2000);
}

// ─────────────────────────────────────────────
//  Render meeting
// ─────────────────────────────────────────────
async function renderMeeting(meeting) {
  meetingTitle.textContent       = meeting.title ?? 'Meeting';
  meetingDuration.textContent    = `${meeting.durationMin ?? 0} min`;
  meetingParticipants.textContent = pluralize(meeting.participants?.length ?? 0, 'participant');

  renderSummary(meeting);
  renderActionItems(meeting);
  renderTranscript(meeting);
  renderHistory();
  updateActionBadge(meeting);
}

// ─── Summary panel ───────────────────────────
function renderSummary(meeting) {
  $('overview-text').textContent = meeting.overview || 'No overview available.';

  const decList = $('decisions-list');
  decList.innerHTML = '';
  (meeting.keyDecisions ?? []).forEach(d => {
    const li = document.createElement('li');
    li.textContent = d;
    decList.appendChild(li);
  });
  if (!meeting.keyDecisions?.length) {
    const li = document.createElement('li');
    li.textContent = 'No key decisions recorded.';
    li.style.color = 'var(--text-muted)';
    decList.appendChild(li);
  }

  const previewList = $('action-preview-list');
  previewList.innerHTML = '';
  const preview = (meeting.actionItems ?? []).slice(0, 3);
  if (preview.length === 0) {
    const li = document.createElement('li');
    li.className = 'no-content';
    li.textContent = 'No action items.';
    previewList.appendChild(li);
  }
  preview.forEach(a => {
    const li = document.createElement('li');
    li.className = 'action-preview-item';
    li.innerHTML = `
      <div class="avatar ${avatarClass(a.owner)}">${esc(a.initials)}</div>
      <div class="action-info">
        <div class="action-owner">${esc(a.owner)}</div>
        <div class="action-task">${esc(a.task)}</div>
      </div>
      ${renderPill(a.deadline)}
    `;
    previewList.appendChild(li);
  });
}

// ─── Full action items panel ─────────────────
function renderActionItems(meeting) {
  const list = $('full-action-list');
  const noMsg = $('no-actions-msg');
  const items = meeting.actionItems ?? [];

  $('actions-count').textContent =
    `${items.filter(a => !a.done).length} of ${items.length} pending`;

  list.innerHTML = '';

  if (items.length === 0) {
    noMsg.classList.remove('hidden');
    return;
  }
  noMsg.classList.add('hidden');

  items.forEach(a => {
    const li = document.createElement('li');
    li.className = `action-row${a.done ? ' done' : ''}`;
    li.dataset.id = a.id;
    li.innerHTML = `
      <div class="action-check">${a.done ? '✓' : ''}</div>
      <div class="avatar ${avatarClass(a.owner)}">${esc(a.initials)}</div>
      <div class="action-info">
        <div class="action-task">${esc(a.task)}</div>
        <div class="action-meta">
          <span class="action-owner">${esc(a.owner)}</span>
          ${renderPill(a.deadline)}
        </div>
      </div>
    `;
    li.addEventListener('click', () => toggleActionItem(a.id, li));
    list.appendChild(li);
  });
}

async function toggleActionItem(itemId, li) {
  if (!currentMeeting) return;
  const item = currentMeeting.actionItems.find(a => a.id === itemId);
  if (!item) return;

  item.done = !item.done;
  li.classList.toggle('done', item.done);
  li.querySelector('.action-check').textContent = item.done ? '✓' : '';

  await updateActionItem(currentMeeting.id, itemId, { done: item.done });

  const pending = currentMeeting.actionItems.filter(a => !a.done).length;
  $('actions-count').textContent =
    `${pending} of ${currentMeeting.actionItems.length} pending`;
  updateActionBadge(currentMeeting);
}

$('mark-all-done')?.addEventListener('click', async () => {
  if (!currentMeeting) return;
  for (const a of currentMeeting.actionItems) {
    if (!a.done) {
      a.done = true;
      await updateActionItem(currentMeeting.id, a.id, { done: true });
    }
  }
  renderActionItems(currentMeeting);
  updateActionBadge(currentMeeting);
});

function updateActionBadge(meeting) {
  const badge = $('action-badge');
  const pending = (meeting.actionItems ?? []).filter(a => !a.done).length;
  if (pending > 0) {
    badge.textContent = String(pending);
    badge.classList.remove('hidden');
  } else {
    badge.classList.add('hidden');
  }
}

// ─── Transcript panel ─────────────────────────
function renderTranscript(meeting, filter = '') {
  const list = $('transcript-list');
  const noMsg = $('no-transcript-msg');
  const lines = meeting.transcript ?? [];

  list.innerHTML = '';

  if (lines.length === 0) {
    noMsg.classList.remove('hidden');
    return;
  }
  noMsg.classList.add('hidden');

  const q = filter.toLowerCase();
  const visible = q ? lines.filter(l => l.text.toLowerCase().includes(q) || l.speaker.toLowerCase().includes(q)) : lines;

  if (visible.length === 0) {
    noMsg.textContent = 'No matches found.';
    noMsg.classList.remove('hidden');
    return;
  }
  noMsg.classList.add('hidden');

  visible.forEach(line => {
    const div = document.createElement('div');
    div.className = 'transcript-line';
    div.innerHTML = `
      <div class="transcript-ts">${esc(line.timestamp)}</div>
      <div class="transcript-body">
        <div class="transcript-speaker">${esc(line.speaker)}</div>
        <div class="transcript-text">${q ? highlight(esc(line.text), q) : esc(line.text)}</div>
      </div>
    `;
    list.appendChild(div);
  });
}

$('transcript-search')?.addEventListener('input', e => {
  if (currentMeeting) renderTranscript(currentMeeting, e.target.value);
});

// ─── History panel ────────────────────────────
async function renderHistory(filter = '') {
  const list    = $('history-list');
  const noMsg   = $('no-history-msg');
  const matches = filter ? await searchMeetings(filter) : allMeetings;

  list.innerHTML = '';

  if (matches.length === 0) {
    noMsg.classList.remove('hidden');
    return;
  }
  noMsg.classList.add('hidden');

  matches.forEach(m => {
    const div = document.createElement('div');
    div.className = 'history-item';
    const dateStr = new Date(m.endedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
    div.innerHTML = `
      <div class="history-item__title">${esc(m.title)}</div>
      <div class="history-item__meta">
        <span class="history-item__platform">${esc(m.platform === 'meet' ? 'Meet' : 'Zoom')}</span>
        ${esc(dateStr)} · ${m.durationMin} min · ${m.actionItems?.length ?? 0} action items
      </div>
    `;
    div.addEventListener('click', async () => {
      currentMeeting = m;
      await renderMeeting(m);
      switchTab('summary');
    });
    list.appendChild(div);
  });
}

$('history-search')?.addEventListener('input', e => {
  renderHistory(e.target.value);
});

// ─────────────────────────────────────────────
//  Tab switching
// ─────────────────────────────────────────────
const TAB_PANELS = {
  summary:    'panel-summary',
  actions:    'panel-actions',
  transcript: 'panel-transcript',
  history:    'panel-history',
};

function switchTab(name) {
  Object.entries(TAB_PANELS).forEach(([key, panelId]) => {
    const btn   = $(`tab-${key}`);
    const panel = $(panelId);
    const active = key === name;
    btn?.classList.toggle('active', active);
    btn?.setAttribute('aria-selected', String(active));
    panel?.classList.toggle('hidden', !active);
  });
  if (name === 'history') renderHistory();
}

['summary', 'actions', 'transcript', 'history'].forEach(name => {
  $(`tab-${name}`)?.addEventListener('click', () => switchTab(name));
});

$('btn-history')?.addEventListener('click', () => switchTab('history'));
$('btn-settings')?.addEventListener('click', () => chrome.runtime.openOptionsPage());
$('btn-settings-empty')?.addEventListener('click', () => chrome.runtime.openOptionsPage());

// ─────────────────────────────────────────────
//  Share bar
// ─────────────────────────────────────────────
$('btn-slack')?.addEventListener('click', async () => {
  if (!currentMeeting) return;
  await navigator.clipboard.writeText(formatSlack(currentMeeting));
  flashCopied($('btn-slack'), 'Slack');
});

$('btn-copy')?.addEventListener('click', async () => {
  if (!currentMeeting) return;
  await navigator.clipboard.writeText(formatPlainText(currentMeeting));
  flashCopied($('btn-copy'), 'Copied!');
});

$('btn-email')?.addEventListener('click', () => {
  if (!currentMeeting) return;
  const subject = encodeURIComponent(`Meeting Summary: ${currentMeeting.title}`);
  const body    = encodeURIComponent(formatPlainText(currentMeeting));
  window.open(`mailto:?subject=${subject}&body=${body}`, '_blank');
});

function flashCopied(btn, label) {
  const originalContent = btn.innerHTML;
  btn.classList.add('copied');
  btn.querySelector('span').textContent = label;
  setTimeout(() => {
    btn.classList.remove('copied');
    btn.innerHTML = originalContent;
  }, 1500);
}

// ─────────────────────────────────────────────
//  Morning banner
// ─────────────────────────────────────────────
async function checkMorningBanner() {
  const settings = await getSettings();
  if (!settings.morningReminder) return;

  const pending = await getPendingActionItems();
  if (pending.length === 0) return;

  morningCount.textContent = `${pending.length} unresolved action item${pending.length > 1 ? 's' : ''}`;
  morningBanner.classList.remove('hidden');
}

$('morning-banner-close')?.addEventListener('click', () => {
  morningBanner.classList.add('hidden');
});

// ─────────────────────────────────────────────
//  Pending clipboard (from notification button click)
// ─────────────────────────────────────────────
async function checkPendingClipboard() {
  const { recap_clipboard_pending: text } = await storageGet(['recap_clipboard_pending']);
  if (text) {
    chrome.storage.local.remove('recap_clipboard_pending');
    await navigator.clipboard.writeText(text).catch(() => {});
    flashCopied($('btn-slack'), 'Copied!');
  }
}

// ─────────────────────────────────────────────
//  Error display
// ─────────────────────────────────────────────
function showError(msg) {
  errorText.textContent = msg;
  errorBanner.classList.remove('hidden');
}

// ─────────────────────────────────────────────
//  Format helpers
// ─────────────────────────────────────────────
function formatSlack(m) {
  return [
    `*Meeting Summary: ${m.title}*`,
    `_${m.durationMin} min · ${(m.participants ?? []).join(', ')}_`,
    '',
    '*Overview*',
    m.overview,
    '',
    '*Key Decisions*',
    ...(m.keyDecisions ?? []).map(d => `• ${d}`),
    '',
    '*Action Items*',
    ...(m.actionItems ?? []).map(a => `• ${a.owner}: ${a.task} _(due ${a.deadline})_`),
  ].join('\n');
}

function formatPlainText(m) {
  return [
    `Meeting Summary: ${m.title}`,
    `${m.durationMin} min · ${(m.participants ?? []).join(', ')}`,
    '',
    'Overview',
    m.overview,
    '',
    'Key Decisions',
    ...(m.keyDecisions ?? []).map(d => `• ${d}`),
    '',
    'Action Items',
    ...(m.actionItems ?? []).map(a => `• ${a.owner}: ${a.task} (due ${a.deadline})`),
  ].join('\n');
}

function renderPill(deadline) {
  if (!deadline || deadline === 'TBD') return `<span class="pill pill-tbd">TBD</span>`;
  const early = ['Mon', 'Tue', 'Wed', 'Wed'].includes(deadline);
  return `<span class="pill ${early ? 'pill-filled' : 'pill-outline'}">${esc(deadline)}</span>`;
}

// ─────────────────────────────────────────────
//  Utilities
// ─────────────────────────────────────────────
const AVATAR_COLORS = 8;
function avatarClass(name = '') {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) & 0xffffffff;
  return `av-${Math.abs(hash) % AVATAR_COLORS}`;
}

function esc(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function highlight(text, query) {
  const re = new RegExp(`(${query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi');
  return text.replace(re, '<span class="highlight">$1</span>');
}

function pluralize(n, word) {
  return `${n} ${word}${n !== 1 ? 's' : ''}`;
}

function storageGet(keys) {
  return new Promise(resolve => chrome.storage.local.get(keys, resolve));
}

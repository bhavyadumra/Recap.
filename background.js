/**
 * background.js — Service Worker for Recap.
 * Handles: tab detection, audio capture orchestration,
 *          transcription/summarization pipeline, notifications, alarms.
 */

import {
  getSettings,
  getMeetingById,
  saveMeeting,
  setSession,
  getSession,
  clearSession,
  generateId,
  formatDuration,
  KEYS,
} from './storage.js';

import { transcribeAudio, mergeAudioChunks } from './transcribe.js';
import { summarizeMeeting }                  from './summarize.js';

// ─────────────────────────────────────────────
//  Constants
// ─────────────────────────────────────────────
const MEET_PATTERN = /^https:\/\/meet\.google\.com\//;
const ZOOM_PATTERN = /^https:\/\/zoom\.us\/wc\//;
const NOTIFICATION_DELAY_MS = 10_000; // 10 s after meeting ends

// In-memory map: tabId → { audioB64Pending: null, ... }
const pendingAudio = new Map();

// ─────────────────────────────────────────────
//  Icon helpers
// ─────────────────────────────────────────────
function setIconActive(tabId) {
  chrome.action.setIcon({
    tabId,
    path: {
      '16':  'icons/icon16_active.png',
      '48':  'icons/icon48_active.png',
      '128': 'icons/icon128_active.png',
    },
  });
  chrome.action.setBadgeBackgroundColor({ color: '#00d4aa' });
  chrome.action.setBadgeText({ tabId, text: '●' });
}

function setIconDefault(tabId) {
  chrome.action.setIcon({
    tabId,
    path: {
      '16':  'icons/icon16.png',
      '48':  'icons/icon48.png',
      '128': 'icons/icon128.png',
    },
  });
  chrome.action.setBadgeText({ tabId, text: '' });
}

// ─────────────────────────────────────────────
//  Platform detection
// ─────────────────────────────────────────────
function detectPlatform(url) {
  if (MEET_PATTERN.test(url)) return 'meet';
  if (ZOOM_PATTERN.test(url)) return 'zoom';
  return null;
}

// ─────────────────────────────────────────────
//  Offscreen document management
// ─────────────────────────────────────────────
async function ensureOffscreen() {
  const existing = await chrome.offscreen.getContexts({
    contextTypes: [chrome.offscreen.ContextType.USER_MEDIA],
  }).catch(() => []);

  if (existing && existing.length > 0) return;

  await chrome.offscreen.createDocument({
    url:      'offscreen.html',
    reasons:  [chrome.offscreen.Reason.USER_MEDIA],
    justification: 'Recording tab audio for meeting transcription',
  });
}

async function closeOffscreen() {
  await chrome.offscreen.closeDocument().catch(() => {});
}

// ─────────────────────────────────────────────
//  Tab capture start
// ─────────────────────────────────────────────
async function startCapture(tab) {
  const settings = await getSettings();
  if (!settings.autoDetect) return;

  const existing = await getSession(tab.id);
  if (existing) return; // already recording

  let streamId;
  try {
    streamId = await new Promise((resolve, reject) => {
      chrome.tabCapture.getMediaStreamId({ targetTabId: tab.id }, id => {
        if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
        else resolve(id);
      });
    });
  } catch (err) {
    console.warn('[Recap] tabCapture failed:', err.message);
    return;
  }

  await ensureOffscreen();

  const response = await chrome.runtime.sendMessage({
    type:     'OFFSCREEN_START_RECORDING',
    streamId,
  });

  if (!response?.ok) {
    console.warn('[Recap] Offscreen recording failed:', response?.error);
    return;
  }

  const session = {
    tabId:     tab.id,
    platform:  detectPlatform(tab.url),
    title:     'Meeting',
    speakers:  [],
    startedAt: Date.now(),
  };

  await setSession(tab.id, session);
  setIconActive(tab.id);

  console.log(`[Recap] Recording started for tab ${tab.id}`);
}

// ─────────────────────────────────────────────
//  Tab capture stop → pipeline
// ─────────────────────────────────────────────
async function stopCapture(tabId, reason = 'tab_closed') {
  const session = await getSession(tabId);
  if (!session) return;

  console.log(`[Recap] Stopping capture for tab ${tabId} (${reason})`);

  // Ask offscreen to stop & emit audio
  await chrome.runtime.sendMessage({ type: 'OFFSCREEN_STOP_RECORDING' }).catch(() => {});

  // The audio arrives via OFFSCREEN_RECORDING_DONE message
  // We store a pending handle keyed by tabId
  pendingAudio.set(tabId, { session, waitingForAudio: true });

  // Give offscreen 5s to deliver the audio blob
  setTimeout(() => {
    const pending = pendingAudio.get(tabId);
    if (pending?.waitingForAudio) {
      // No audio came — maybe the tab was too short or audio was silent
      console.warn('[Recap] No audio received within timeout for tab', tabId);
      pendingAudio.delete(tabId);
      clearSession(tabId);
      closeOffscreen();
    }
  }, 5000);
}

// ─────────────────────────────────────────────
//  Post-meeting pipeline (transcribe → summarize → notify)
// ─────────────────────────────────────────────
async function runPipeline(tabId, audioB64, mimeType) {
  const pending = pendingAudio.get(tabId);
  if (!pending) return;

  pendingAudio.delete(tabId);
  const { session } = pending;
  await clearSession(tabId);
  await closeOffscreen();

  // Guard: need at least one API key
  const settings = await getSettings();
  const { openaiKey, claudeKey } = settings;

  const meetingId  = generateId();
  const endedAt    = Date.now();
  const durationMs = endedAt - session.startedAt;

  // Create a stub meeting immediately so popup can show "processing" state
  const stubMeeting = {
    id:           meetingId,
    title:        session.title,
    platform:     session.platform,
    startedAt:    session.startedAt,
    endedAt,
    durationMin:  Math.round(durationMs / 60000),
    participants: session.speakers,
    overview:     '',
    keyDecisions: [],
    actionItems:  [],
    transcript:   [],
    processing:   true,
    error:        null,
  };
  await saveMeeting(stubMeeting);

  // Store meetingId so the notification can reference it
  await chrome.storage.session.set({ [`pending_meeting_${tabId}`]: meetingId }).catch(() => {});

  try {
    // 1. Decode base64 → Blob
    const binaryStr = atob(audioB64);
    const bytes     = new Uint8Array(binaryStr.length);
    for (let i = 0; i < binaryStr.length; i++) bytes[i] = binaryStr.charCodeAt(i);
    const audioBlob = new Blob([bytes], { type: mimeType });

    // 2. Transcribe
    const transcript = openaiKey
      ? await transcribeAudio(audioBlob, openaiKey, session.speakers)
      : generateDemoTranscript(session.speakers);

    // 3. Summarize
    const summary = claudeKey
      ? await summarizeMeeting(transcript, session.title, claudeKey)
      : generateDemoSummary(transcript, session.speakers);

    // 4. Persist complete meeting
    const meeting = {
      ...stubMeeting,
      overview:    summary.overview,
      keyDecisions: summary.keyDecisions,
      actionItems: summary.actionItems,
      transcript,
      participants: [...new Set([
        ...session.speakers,
        ...summary.actionItems.map(a => a.owner),
      ])],
      processing: false,
    };
    await saveMeeting(meeting);

    // 5. Notify
    if (settings.showNotification) {
      setTimeout(() => fireNotification(meeting), NOTIFICATION_DELAY_MS);
    }

    // Clear toolbar badge on meeting tab (tab may be closed; ignore errors)
    setIconDefault(tabId);

  } catch (err) {
    console.error('[Recap] Pipeline error:', err);
    await saveMeeting({ ...stubMeeting, processing: false, error: err.message });

    if (settings.showNotification) {
      chrome.notifications.create(`recap_error_${tabId}`, {
        type:    'basic',
        iconUrl: 'icons/icon48.png',
        title:   'Recap — Processing failed',
        message: err.message,
      });
    }
  }
}

// ─────────────────────────────────────────────
//  Notifications
// ─────────────────────────────────────────────
function fireNotification(meeting) {
  const aiCount = meeting.actionItems?.length ?? 0;
  const aiText  = aiCount === 1 ? '1 action item' : `${aiCount} action items`;

  chrome.notifications.create(`recap_${meeting.id}`, {
    type:     'basic',
    iconUrl:  'icons/icon48.png',
    title:    '✓ Your meeting summary is ready',
    message:  `${meeting.title} · ${meeting.durationMin} min · ${aiText}`,
    buttons:  [{ title: 'View Summary' }, { title: 'Share to Slack' }],
    priority: 2,
  });

  // Store the meeting ID so the notification click can open it
  chrome.storage.local.set({ recap_last_meeting_id: meeting.id });
}

// ─────────────────────────────────────────────
//  Demo fallbacks (no API keys set)
// ─────────────────────────────────────────────
function generateDemoTranscript(speakers) {
  const s = speakers.length > 0 ? speakers : ['Alex Johnson', 'Jordan Lee'];
  return [
    { speaker: s[0], timestamp: '00:00', text: 'Good morning everyone, let\'s get started with the Q3 planning sync.' },
    { speaker: s[1 % s.length], timestamp: '00:35', text: 'Thanks. I wanted to discuss the payment gateway timeline first — we\'re looking at a two-week slip.' },
    { speaker: s[0], timestamp: '01:12', text: 'Understood. Let\'s plan for the revised timeline to go out by Friday. Can you own that?' },
    { speaker: s[1 % s.length], timestamp: '01:20', text: 'Yes, I\'ll send the revised timeline to the team by end of week.' },
    { speaker: s[0], timestamp: '02:05', text: 'Great. Also agreed we\'re moving the launch to Q4 to accommodate this change.' },
  ];
}

function generateDemoSummary(transcript, speakers) {
  const s = speakers[0] ?? 'Team Member';
  return {
    overview: 'The team held a Q3 planning sync to review project timelines and upcoming deliverables. A key topic was the two-week delay in the payment gateway integration, which will shift the product launch to Q4. Action items were assigned to ensure the revised timeline is communicated promptly.',
    keyDecisions: [
      'Agreed to move product launch to Q4 to accommodate payment gateway delay',
      'Payment gateway timeline to be revised and communicated by end of week',
      'All stakeholders to be notified via email by Friday',
    ],
    actionItems: [
      {
        id:       `ai_demo_1`,
        owner:    s,
        initials: toInitials(s),
        task:     'Send revised payment gateway timeline to team',
        deadline: 'Fri',
        done:     false,
      },
    ],
  };
}

function toInitials(name = '') {
  return name.split(' ').filter(Boolean).slice(0, 2).map(w => w[0]?.toUpperCase() ?? '').join('');
}

// ─────────────────────────────────────────────
//  Event: Tab updated (navigation to a meeting URL)
// ─────────────────────────────────────────────
chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (changeInfo.status !== 'complete') return;
  if (!tab.url) return;

  const platform = detectPlatform(tab.url);
  if (!platform) {
    // Left a meeting URL — stop capture if active
    const session = await getSession(tabId);
    if (session) await stopCapture(tabId, 'navigation_away');
    return;
  }

  // New meeting URL — start capture
  await startCapture(tab);
});

// ─────────────────────────────────────────────
//  Event: Tab removed (browser tab closed)
// ─────────────────────────────────────────────
chrome.tabs.onRemoved.addListener(async (tabId) => {
  await stopCapture(tabId, 'tab_closed');
});

// ─────────────────────────────────────────────
//  Event: Messages from offscreen & content scripts
// ─────────────────────────────────────────────
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  switch (msg.type) {

    // Offscreen audio recording completed
    case 'OFFSCREEN_RECORDING_DONE': {
      const tabId = findRecordingTabId();
      if (tabId !== null) {
        const pending = pendingAudio.get(tabId);
        if (pending) {
          pending.waitingForAudio = false;
          runPipeline(tabId, msg.audioB64, msg.mimeType);
        }
      }
      break;
    }

    // Content script: metadata update (speakers, title)
    case 'RECAP_METADATA': {
      const tabId = sender.tab?.id;
      if (tabId == null) break;
      getSession(tabId).then(session => {
        if (!session) return;
        const updated = {
          ...session,
          title:    msg.title    || session.title,
          speakers: msg.speakers || session.speakers,
        };
        setSession(tabId, updated);
      });
      break;
    }

    // Content script: user navigating away from meeting
    case 'RECAP_TAB_LEAVING': {
      const tabId = sender.tab?.id;
      if (tabId != null) stopCapture(tabId, 'page_unload');
      break;
    }

    default:
      break;
  }

  return false;
});

// ─────────────────────────────────────────────
//  Notification click handlers
// ─────────────────────────────────────────────
chrome.notifications.onClicked.addListener(async (notifId) => {
  if (!notifId.startsWith('recap_')) return;
  chrome.action.openPopup().catch(() => {});
});

chrome.notifications.onButtonClicked.addListener(async (notifId, btnIdx) => {
  if (!notifId.startsWith('recap_')) return;
  const meetingId = notifId.replace('recap_', '');
  const meeting   = await getMeetingById(meetingId);
  if (!meeting) return;

  if (btnIdx === 0) {
    // View Summary
    chrome.storage.local.set({ recap_view_meeting_id: meetingId });
    chrome.action.openPopup().catch(() => {});
  } else if (btnIdx === 1) {
    // Share to Slack — copy Slack-formatted text
    const slackText = formatSlack(meeting);
    // Can't access clipboard from SW — store it and popup will copy
    chrome.storage.local.set({ recap_clipboard_pending: slackText });
    chrome.action.openPopup().catch(() => {});
  }
});

// ─────────────────────────────────────────────
//  Alarm: morning reminder for pending action items
// ─────────────────────────────────────────────
chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== 'recap_morning_reminder') return;
  const settings = await getSettings();
  if (!settings.morningReminder) return;

  // Import lazily to avoid circular deps in SW
  const { getPendingActionItems } = await import('./storage.js');
  const pending = await getPendingActionItems();
  if (pending.length === 0) return;

  chrome.notifications.create('recap_morning_reminder', {
    type:    'basic',
    iconUrl: 'icons/icon48.png',
    title:   '📋 Recap — Action items pending',
    message: `You have ${pending.length} unresolved action item${pending.length > 1 ? 's' : ''} from recent meetings.`,
    priority: 1,
  });
});

// Schedule morning reminder alarm at 9 AM daily
chrome.alarms.get('recap_morning_reminder', alarm => {
  if (!alarm) {
    // Next 9 AM
    const now   = new Date();
    const next9 = new Date();
    next9.setHours(9, 0, 0, 0);
    if (now >= next9) next9.setDate(next9.getDate() + 1);
    chrome.alarms.create('recap_morning_reminder', {
      when:        next9.getTime(),
      periodInMinutes: 24 * 60,
    });
  }
});

// ─────────────────────────────────────────────
//  Helpers
// ─────────────────────────────────────────────
function findRecordingTabId() {
  for (const [tabId, entry] of pendingAudio.entries()) {
    if (entry.waitingForAudio) return tabId;
  }
  return null;
}

function formatSlack(meeting) {
  const lines = [
    `*Meeting Summary: ${meeting.title}*`,
    `_${meeting.durationMin} min · ${meeting.participants?.join(', ')}_`,
    '',
    `*Overview*`,
    meeting.overview,
    '',
    `*Key Decisions*`,
    ...(meeting.keyDecisions ?? []).map(d => `• ${d}`),
    '',
    `*Action Items*`,
    ...(meeting.actionItems ?? []).map(a => `• ${a.owner}: ${a.task} _(${a.deadline})_`),
  ];
  return lines.join('\n');
}

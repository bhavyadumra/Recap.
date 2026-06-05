/**
 * options.js — Recap Settings page controller.
 */

import { getSettings, saveSettings, KEYS } from './storage.js';

// ─────────────────────────────────────────────
//  DOM refs
// ─────────────────────────────────────────────
const $ = id => document.getElementById(id);

// ─────────────────────────────────────────────
//  Boot
// ─────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', async () => {
  const settings = await getSettings();

  // Populate fields
  $('openai-key').value               = settings.openaiKey;
  $('claude-key').value               = settings.claudeKey;
  $('toggle-auto-detect').checked     = settings.autoDetect;
  $('toggle-show-notification').checked = settings.showNotification;
  $('toggle-morning-reminder').checked  = settings.morningReminder;

  // Show key status indicators
  updateKeyStatus('openai-key', 'openai-status', settings.openaiKey);
  updateKeyStatus('claude-key',  'claude-status',  settings.claudeKey);
});

// ─────────────────────────────────────────────
//  Save API keys
// ─────────────────────────────────────────────
$('save-keys')?.addEventListener('click', async () => {
  const openaiKey = $('openai-key').value.trim();
  const claudeKey = $('claude-key').value.trim();

  // Validate formats loosely
  const openaiOk = !openaiKey || openaiKey.startsWith('sk-');
  const claudeOk = !claudeKey || claudeKey.startsWith('sk-ant-');

  $('openai-status').textContent = '';
  $('claude-status').textContent = '';
  $('openai-status').className   = 'field-status';
  $('claude-status').className   = 'field-status';

  if (!openaiOk) {
    $('openai-status').textContent = '⚠ OpenAI keys should start with "sk-"';
    $('openai-status').classList.add('error');
  }
  if (!claudeOk) {
    $('claude-status').textContent = '⚠ Anthropic keys should start with "sk-ant-"';
    $('claude-status').classList.add('error');
  }

  if (!openaiOk || !claudeOk) return;

  await saveSettings({ openaiKey, claudeKey });

  updateKeyStatus('openai-key', 'openai-status', openaiKey);
  updateKeyStatus('claude-key',  'claude-status',  claudeKey);

  const fb = $('save-feedback');
  fb.classList.remove('hidden');
  setTimeout(() => fb.classList.add('hidden'), 3000);
});

// ─────────────────────────────────────────────
//  Save behavior toggles
// ─────────────────────────────────────────────
$('save-behavior')?.addEventListener('click', async () => {
  await saveSettings({
    autoDetect:       $('toggle-auto-detect').checked,
    showNotification: $('toggle-show-notification').checked,
    morningReminder:  $('toggle-morning-reminder').checked,
  });

  const fb = $('behavior-feedback');
  fb.classList.remove('hidden');
  setTimeout(() => fb.classList.add('hidden'), 3000);
});

// ─────────────────────────────────────────────
//  Clear all data
// ─────────────────────────────────────────────
$('clear-data')?.addEventListener('click', async () => {
  const confirmed = confirm(
    'This will permanently delete all meeting history, transcripts, and summaries. This cannot be undone.\n\nContinue?'
  );
  if (!confirmed) return;

  await chrome.storage.local.remove(KEYS.MEETINGS);
  await chrome.storage.local.remove(KEYS.ACTIVE_SESSIONS);

  const fb = $('clear-feedback');
  fb.classList.remove('hidden');
  setTimeout(() => fb.classList.add('hidden'), 4000);
});

// ─────────────────────────────────────────────
//  Show/hide password toggle
// ─────────────────────────────────────────────
document.querySelectorAll('.toggle-visibility').forEach(btn => {
  btn.addEventListener('click', () => {
    const targetId = btn.dataset.target;
    const input    = $(targetId);
    if (!input) return;
    input.type = input.type === 'password' ? 'text' : 'password';
    btn.querySelector('.eye-icon').style.opacity = input.type === 'text' ? '1' : '0.5';
  });
});

// ─────────────────────────────────────────────
//  Sidebar navigation
// ─────────────────────────────────────────────
document.querySelectorAll('.nav-item').forEach(link => {
  link.addEventListener('click', e => {
    e.preventDefault();
    const sectionName = link.dataset.section;

    // Update nav
    document.querySelectorAll('.nav-item').forEach(l => l.classList.remove('active'));
    link.classList.add('active');

    // Show/hide sections
    document.querySelectorAll('.settings-section').forEach(sec => {
      sec.classList.toggle('hidden', sec.id !== `section-${sectionName}`);
    });
  });
});

// ─────────────────────────────────────────────
//  Key status indicators
// ─────────────────────────────────────────────
function updateKeyStatus(inputId, statusId, keyValue) {
  const statusEl = $(statusId);
  if (!statusEl) return;
  if (!keyValue) {
    statusEl.textContent = 'Not configured — demo mode active';
    statusEl.className   = 'field-status';
    statusEl.style.color = 'var(--text-muted)';
  } else {
    const masked = keyValue.slice(0, 8) + '•'.repeat(8) + keyValue.slice(-4);
    statusEl.textContent = `✓ Key saved: ${masked}`;
    statusEl.className   = 'field-status';
    statusEl.style.color = 'var(--teal)';
  }
}

// ─────────────────────────────────────────────
//  Auto-save toggles on change
// ─────────────────────────────────────────────
['toggle-auto-detect', 'toggle-show-notification', 'toggle-morning-reminder'].forEach(id => {
  $(id)?.addEventListener('change', async () => {
    await saveSettings({
      autoDetect:       $('toggle-auto-detect').checked,
      showNotification: $('toggle-show-notification').checked,
      morningReminder:  $('toggle-morning-reminder').checked,
    });
  });
});

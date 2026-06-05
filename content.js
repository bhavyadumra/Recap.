/**
 * content.js — Injected into Google Meet and Zoom tabs.
 * Scrapes speaker names from the DOM and reports them to the background worker.
 */

(function () {
  'use strict';

  const platform = detectPlatform();
  if (!platform) return;

  let reportedSpeakers = new Set();
  let meetingTitle = '';
  let observerActive = false;

  // ─────────────────────────────────────────────
  //  Platform detection
  // ─────────────────────────────────────────────
  function detectPlatform() {
    const host = location.hostname;
    if (host === 'meet.google.com') return 'meet';
    if (host === 'zoom.us') return 'zoom';
    return null;
  }

  // ─────────────────────────────────────────────
  //  Speaker scraping selectors
  // ─────────────────────────────────────────────
  const SELECTORS = {
    meet: {
      // Participant names in the participants panel / tile labels
      speaker: [
        '[data-participant-id] [data-self-name]',
        '[data-participant-id] .zWfAFd',
        '.KF4T6b',                // Name labels on video tiles
        '[jsname="r4nke"]',       // Active speaker label
        '.cS7aqe',                // Participant list names
        '[data-self-name]',
      ],
      title: [
        'c-wiz[data-meeting-title]',
        '[data-meeting-title]',
        'title',
      ],
    },
    zoom: {
      speaker: [
        '.participants-item__name',
        '.video-avatar__avatar-name',
        '.active-speaker__name',
        '[class*="participant-name"]',
        '.display-name',
      ],
      title: [
        '.meeting-topic',
        '.meeting-info__topic',
        'title',
      ],
    },
  };

  // ─────────────────────────────────────────────
  //  Extract unique non-empty names
  // ─────────────────────────────────────────────
  function scrapeNames(selectors) {
    const names = new Set();
    for (const sel of selectors) {
      document.querySelectorAll(sel).forEach(el => {
        const text = (el.getAttribute('data-self-name') || el.textContent || '').trim();
        if (text && text.length > 1 && text.length < 80) names.add(text);
      });
    }
    return [...names];
  }

  function scrapeTitle(selectors) {
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (!el) continue;
      const text = el.getAttribute('data-meeting-title') || el.textContent || '';
      const trimmed = text.replace(' - Google Meet', '').replace(' - Zoom', '').trim();
      if (trimmed && trimmed !== 'Meet' && trimmed !== 'Zoom') return trimmed;
    }
    return document.title.replace(' - Google Meet', '').replace(' - Zoom', '').trim() || 'Meeting';
  }

  // ─────────────────────────────────────────────
  //  Send metadata update to background
  // ─────────────────────────────────────────────
  function report() {
    const { speaker: speakerSels, title: titleSels } = SELECTORS[platform];
    const names = scrapeNames(speakerSels);
    const title = scrapeTitle(titleSels);

    const newSpeakers = names.filter(n => !reportedSpeakers.has(n));
    const titleChanged = title !== meetingTitle;

    if (newSpeakers.length > 0 || titleChanged) {
      newSpeakers.forEach(n => reportedSpeakers.add(n));
      meetingTitle = title;

      chrome.runtime.sendMessage({
        type:     'RECAP_METADATA',
        platform,
        title:    meetingTitle,
        speakers: [...reportedSpeakers],
      });
    }
  }

  // ─────────────────────────────────────────────
  //  Observe DOM changes (participant joins/leaves)
  // ─────────────────────────────────────────────
  function startObserver() {
    if (observerActive) return;
    observerActive = true;

    // Initial scrape
    report();

    const observer = new MutationObserver(() => report());
    observer.observe(document.body, { childList: true, subtree: true });

    // Periodic fallback
    const interval = setInterval(report, 5000);

    // Cleanup on unload
    window.addEventListener('beforeunload', () => {
      observer.disconnect();
      clearInterval(interval);
      chrome.runtime.sendMessage({ type: 'RECAP_TAB_LEAVING', platform });
    });
  }

  // ─────────────────────────────────────────────
  //  Listen for background messages
  // ─────────────────────────────────────────────
  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg.type === 'RECAP_GET_METADATA') {
      const { speaker: speakerSels, title: titleSels } = SELECTORS[platform];
      sendResponse({
        platform,
        title:    scrapeTitle(titleSels),
        speakers: scrapeNames(speakerSels),
      });
    }
    return false;
  });

  // ─────────────────────────────────────────────
  //  Boot
  // ─────────────────────────────────────────────
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', startObserver);
  } else {
    startObserver();
  }
})();

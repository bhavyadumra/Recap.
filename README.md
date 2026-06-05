# Recap — AI Meeting Summaries

> Silently transcribes Google Meet and Zoom calls, then generates a structured meeting summary the moment you leave. Zero setup. Zero behavior change.

![Recap Extension](icons/icon128.png)

---

## Features

- 🎙️ **Auto-transcription** — Captures tab audio from Meet/Zoom using Chrome's tabCapture API + OpenAI Whisper
- 🤖 **AI Summaries** — Structured summaries via Claude Sonnet: overview paragraph, key decisions, named action items
- 👤 **Speaker attribution** — Scrapes participant names from the DOM; action items have real names, not "someone"
- 📋 **Action item tracking** — Check items off; morning reminders for pending ones at 9 AM daily
- 🔍 **Meeting history** — All past summaries stored locally and searchable by keyword
- 📤 **One-click sharing** — Slack-formatted copy, plain text copy, or email with pre-filled body
- 🔒 **100% local** — No backend server, no telemetry, no accounts. Your keys, your data.

---

## Installation

### 1. Install the extension

1. Open Chrome and navigate to `chrome://extensions/`
2. Enable **Developer Mode** (toggle in top-right)
3. Click **Load unpacked** and select this `Recap/` folder
4. The Recap icon appears in your toolbar

### 2. Generate icons (first time only)

```bash
npm install canvas --save-dev
node generate-icons.js
```

This creates all icon PNGs in `./icons/`.

### 3. Add your API keys

Click the Recap icon → **Settings** (gear icon), or right-click the extension → **Options**.

| Key | Where to get it | Used for |
|-----|----------------|---------|
| OpenAI API Key | [platform.openai.com/api-keys](https://platform.openai.com/api-keys) | Whisper transcription |
| Anthropic API Key | [console.anthropic.com](https://console.anthropic.com/settings/keys) | Claude summarization |

> Keys are stored in `chrome.storage.local` on your device only. Never sent to any Recap server.

**No keys?** Recap runs in demo mode with sample summaries so you can explore the UI.

---

## Usage

1. **Open a meeting** — Navigate to `meet.google.com/*` or `zoom.us/wc/*`
2. **Watch for the teal dot** — The toolbar icon shows a teal dot while recording is active
3. **Leave the meeting** — Close the tab or navigate away
4. **Notification fires** — ~10 seconds later: "Your meeting summary is ready"
5. **Click to view** — Opens the popup with Summary, Action Items, and Transcript tabs

---

## Popup Tabs

| Tab | Contents |
|-----|----------|
| **Summary** | Overview paragraph · Key Decisions · Action Items preview |
| **Action Items** | Full list with owner/task/deadline, checkable |
| **Transcript** | Raw timestamped transcript with speaker names, searchable |
| **History** | All past meetings, searchable by keyword |

### Share bar (bottom)

| Button | Action |
|--------|--------|
| **Slack** | Copies Slack-formatted `*bold*` summary |
| **Copy** | Copies plain text summary to clipboard |
| **Email team** | Opens `mailto:` with pre-filled subject + body |

---

## Architecture

```
Recap/
├── manifest.json        — MV3 manifest
├── background.js        — Service worker (tab detection, pipeline orchestration)
├── content.js           — Injected into Meet/Zoom (DOM scraping)
├── offscreen.html/js    — MediaRecorder in offscreen document (MV3 audio workaround)
├── transcribe.js        — OpenAI Whisper integration + diarization
├── summarize.js         — Claude API integration with structured JSON prompt
├── storage.js           — All chrome.storage.local helpers + type definitions
├── popup.html/js/css    — Extension popup UI (380px wide)
├── options.html/js/css  — Settings page
├── generate-icons.js    — Icon generation script
└── icons/               — Generated PNG icons (16/48/128 × normal/active)
```

### Audio Pipeline

```
Meet/Zoom tab opened
      ↓
tabCapture.getMediaStreamId()
      ↓
Offscreen document → MediaRecorder → audio chunks (10s intervals)
      ↓
Tab closed / user leaves
      ↓
offscreen stops → audio Blob → base64 → SW message
      ↓
Whisper API → TranscriptLine[]  (with heuristic diarization)
      ↓
Claude API → { overview, keyDecisions, actionItems }
      ↓
chrome.storage.local.set() → MeetingSummary
      ↓
chrome.notifications.create() — "Summary ready"
```

---

## Privacy

- ✅ Audio sent directly to OpenAI using **your** API key
- ✅ Transcript sent directly to Anthropic using **your** API key
- ✅ All summaries stored in `chrome.storage.local` (device only)
- ✅ Zero telemetry, zero analytics, zero external Recap servers
- ✅ Open source — read every line

---

## Settings

| Setting | Default | Description |
|---------|---------|-------------|
| Auto-detect meetings | On | Start recording when Meet/Zoom opens |
| Show notification | On | Browser notification when summary is ready |
| Morning reminders | On | 9 AM notification for pending action items |

---

## Limitations & Known Issues

- **Speaker diarization is heuristic** — Whisper doesn't natively separate speakers. Recap uses pause detection to guess turns. Accuracy improves when participant names are scraped from the DOM.
- **Tab audio capture requires user gesture** — In some Chrome versions, tabCapture may fail silently if no user interaction has occurred on the extension icon. Click the icon once on the meeting tab to ensure capture starts.
- **Offscreen document** — MV3 service workers can't access `getUserMedia` directly; Recap uses the offscreen document API (Chrome 116+).
- **Zoom Web Client only** — Zoom's desktop app is a separate process; only `zoom.us/wc/*` (browser-based meetings) are supported.

---

## License

MIT

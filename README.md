# Recap. — AI Meeting Summaries

> Silently transcribes Google Meet and Zoom calls, then generates a structured meeting summary the moment you leave. Zero setup. Zero behavior change.

![Chrome Extension](https://img.shields.io/badge/Chrome%20Extension-MV3-4285F4?style=flat-square&logo=googlechrome&logoColor=white)
![License](https://img.shields.io/badge/License-MIT-green?style=flat-square)
![Privacy](https://img.shields.io/badge/Privacy-100%25%20Local-teal?style=flat-square)
![AI](https://img.shields.io/badge/AI-Whisper%20%2B%20Claude-blueviolet?style=flat-square)

---

## What It Does

Recap runs quietly in the background while you're in a meeting. The moment you leave or close the tab, it sends you a browser notification — "Your meeting summary is ready." One click opens a structured breakdown of what was decided, who owns what, and a searchable transcript. No bots in the call. No accounts. No servers.

---

## Features

| | Feature | Description |
|---|---|---|
| 🎙️ | **Auto-transcription** | Captures tab audio via Chrome's `tabCapture` API and transcribes with OpenAI Whisper |
| 🤖 | **AI Summaries** | Structured summaries via Claude Sonnet: overview, key decisions, and named action items |
| 👤 | **Speaker attribution** | Scrapes participant names from the DOM so action items have real names, not "someone" |
| ✅ | **Action item tracking** | Check items off directly in the popup; 9 AM morning reminders for pending ones |
| 🔍 | **Meeting history** | All past summaries stored locally and searchable by keyword |
| 📤 | **One-click sharing** | Slack-formatted copy, plain text copy, or email with a pre-filled body |
| 🔒 | **100% local** | No backend server, no telemetry, no accounts. Your keys, your data. |

---

## Installation

### 1. Load the Extension

1. Open Chrome and go to `chrome://extensions/`
2. Enable **Developer Mode** (toggle in the top-right corner)
3. Click **Load unpacked** and select the `Recap/` folder
4. The Recap icon will appear in your Chrome toolbar

### 2. Generate Icons (First Time Only)

```bash
npm install canvas --save-dev
node generate-icons.js
```

This creates all required icon PNGs (16px, 48px, 128px) in `./icons/`.

### 3. Add Your API Keys

Click the Recap icon → **Settings** (gear icon), or right-click the extension icon → **Options**.

| Key | Where to Get It | Used For |
|---|---|---|
| OpenAI API Key | [platform.openai.com/api-keys](https://platform.openai.com/api-keys) | Whisper transcription |
| Anthropic API Key | [console.anthropic.com](https://console.anthropic.com/settings/keys) | Claude summarization |

> Keys are stored in `chrome.storage.local` on your device only and are never sent to any Recap server.

**No keys?** Recap runs in demo mode with sample summaries so you can explore the UI first.

---

## Usage

1. **Open a meeting** — Navigate to `meet.google.com/*` or `zoom.us/wc/*`
2. **Watch for the teal dot** — The toolbar icon shows a teal dot while recording is active
3. **Leave the meeting** — Close the tab or navigate away
4. **Notification fires** — ~10 seconds later: *"Your meeting summary is ready"*
5. **Click to view** — Opens the popup with Summary, Action Items, and Transcript tabs

---

## Popup Tabs

| Tab | Contents |
|---|---|
| **Summary** | Overview paragraph · Key decisions · Action items preview |
| **Action Items** | Full list with owner, task, and deadline — checkable |
| **Transcript** | Raw timestamped transcript with speaker names, searchable |
| **History** | All past meetings, searchable by keyword |

### Share Bar (Bottom of Popup)

| Button | Action |
|---|---|
| **Slack** | Copies a Slack-formatted `*bold*` summary to clipboard |
| **Copy** | Copies plain text summary to clipboard |
| **Email team** | Opens `mailto:` with pre-filled subject and body |

---

## Architecture

```
Recap/
├── manifest.json        — MV3 manifest
├── background.js        — Service worker (tab detection, pipeline orchestration)
├── content.js           — Injected into Meet/Zoom (DOM scraping for participant names)
├── offscreen.html/js    — MediaRecorder in offscreen document (MV3 audio workaround)
├── transcribe.js        — OpenAI Whisper integration + heuristic diarization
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
offscreen stops → audio Blob → base64 → service worker message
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

## Settings

| Setting | Default | Description |
|---|---|---|
| Auto-detect meetings | On | Start recording automatically when Meet/Zoom opens |
| Show notification | On | Browser notification when summary is ready |
| Morning reminders | On | 9 AM daily notification for pending action items |

---

## Privacy

- ✅ Audio sent **directly** to OpenAI using **your** API key
- ✅ Transcript sent **directly** to Anthropic using **your** API key
- ✅ All summaries stored in `chrome.storage.local` (your device only)
- ✅ Zero telemetry, zero analytics, zero external Recap servers
- ✅ Fully open source — read every line

---

## Limitations & Known Issues

- **Speaker diarization is heuristic** — Whisper doesn't natively separate speakers. Recap uses pause detection to estimate turn-taking. Accuracy improves when participant names can be scraped from the DOM.
- **Tab audio capture requires a user gesture** — In some Chrome versions, `tabCapture` may fail silently if no interaction has occurred with the extension icon. Click the icon once on the meeting tab to ensure capture starts.
- **Chrome 116+ required** — Recap uses the Offscreen Document API (an MV3 workaround for audio capture in service workers).
- **Zoom Web Client only** — The Zoom desktop app runs as a separate process. Only `zoom.us/wc/*` (browser-based meetings) are supported.

---

## Contributing

Pull requests are welcome. For significant changes, please open an issue first to discuss what you'd like to change.

```bash
# Clone the repo
git clone https://github.com/bhavyadumra/Recap..git

# Install dependencies
npm install

# Generate icons
node generate-icons.js
```

Then load the unpacked extension in Chrome as described in [Installation](#installation).

---

## License

[MIT](LICENSE)

---

*Built with OpenAI Whisper and Anthropic Claude. No data leaves your machine except what goes directly to those APIs using your own keys.*

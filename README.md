# ChatGPT Split View

> Read ChatGPT responses and type your next message **side by side** — no more scrolling up to re-read while composing.

[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
[![Manifest V3](https://img.shields.io/badge/Manifest-V3-blue.svg)](manifest.json)
[![Chrome Web Store](https://img.shields.io/badge/Chrome-Extension-yellow.svg)](#installation)

```
┌──────────────────────────┬──────────────────────────┐
│                          │   ┌─ Latest response ───┐ │
│   CONVERSATION           │   │  (live mirror)      │ │
│   (left panel)           │   └─────────────────────┘ │
│   — scrollable —         │                          │
│   You can keep reading ──►   Type your next         │
│   the answer here        │   message here           │
│                          │                          │
│                          │   [         Send  →  ]   │
└──────────────────────────┴──────────────────────────┘
```

## Features

- **Split layout** — conversation thread on the left, composer + latest reply on the right
- **Live response mirror** — the most recent assistant message streams into the right panel in real time
- **Scroll lock** — prevents ChatGPT from hijacking your scroll position while you read
- **Code block copy buttons** — fully functional in the mirror panel, with ✓ feedback
- **Image support** — inline images render correctly in the mirror
- **SPA-aware** — automatically re-applies when you open a new chat
- **State persistence** — remembers whether split view was on or off across page reloads

## Installation

### From source (Developer Mode)

1. Clone or download this repository
2. Open Chrome / Edge / Brave and navigate to `chrome://extensions`
3. Enable **Developer mode** (toggle in the top-right corner)
4. Click **Load unpacked** and select the `chatgpt-split-view/` folder
5. Open [chatgpt.com](https://chatgpt.com) — the **split-panel ⊟ button** appears at the bottom-right

### From the Chrome Web Store *(coming soon)*

Search for **"ChatGPT Split View"** in the [Chrome Web Store](https://chrome.google.com/webstore).

## Usage

| Action | Result |
|---|---|
| Click the **⊟ button** on the page | Toggle split view on / off |
| Click the extension **toolbar icon** | Open popup with on/off toggle |
| Scroll up in the left panel | Scroll lock activates — ChatGPT stops auto-scrolling |
| Scroll back to the bottom | Scroll lock releases automatically |

## Permissions

| Permission | Why it's needed |
|---|---|
| `activeTab` | Read the current tab's URL to show a warning if you're not on ChatGPT |
| `storage` | Persist your on/off preference across sessions |

**No other permissions are requested.** This extension does not access the internet, does not modify form data, and does not read your conversations.

## How it works

1. A **content script** (`content.js`) walks up the DOM from `#prompt-textarea` to discover the two key layout nodes: the conversation thread and the composer area — without relying on class names that change with every ChatGPT deploy.
2. It tags those nodes with `data-csv-role` attributes.
3. **`content.css`** uses those attributes to replace the vertical flex stack with a two-column layout.
4. A **MutationObserver** mirrors the latest assistant message into the right panel and re-wires copy buttons so they work outside React's event tree.
5. **`scroll-lock.js`** runs in the `MAIN` world (same JS context as ChatGPT) and patches `Element.prototype.scrollIntoView` / `scrollTop` to respect the lock attribute, preventing ChatGPT's auto-scroll from fighting the user.

## Security

- **Manifest V3** — no background service worker has network access; all logic runs as a content script scoped to `chatgpt.com` only.
- **No remote code** — zero network requests are made by the extension itself.
- **No `eval` / `new Function`** — all code is static and bundled locally.
- **Minimal DOM mutation** — the extension only adds `data-*` attributes and a mirror `<div>`; it never moves or deletes React-owned nodes.
- **Clipboard writes** are triggered exclusively by explicit user clicks on copy buttons.
- **No data collection** — see [PRIVACY.md](PRIVACY.md).

## Troubleshooting

| Problem | Fix |
|---|---|
| Layout looks broken | Hard-reload the page (`Cmd+Shift+R` / `Ctrl+Shift+R`) |
| ⊟ button not appearing | Wait for ChatGPT to fully load, then refresh |
| Split view stops working after a ChatGPT update | Open an issue — the DOM selectors may need updating |
| Right panel is blank | Start or continue a conversation; the mirror appears after the first assistant message |

## File structure

```
chatgpt-split-view/
├── manifest.json       ← Extension config (Manifest V3)
├── content.js          ← Layout discovery, mirror, toggle logic
├── content.css         ← All split-view CSS (activated by html.csv-active)
├── scroll-lock.js      ← MAIN-world scroll-lock patches
├── popup.html          ← Popup UI
├── popup.js            ← Popup ↔ content script messaging
├── icons/              ← Extension icons (16 / 48 / 128 px)
├── LICENSE             ← MIT
└── PRIVACY.md          ← Privacy policy
    ├── icon16.png
    ├── icon48.png
    └── icon128.png
```

## Compatibility

- **Chrome 109+**, **Edge 109+**, **Brave**, **Opera** (any Chromium-based browser with Manifest V3 support)
- **Firefox**: Requires small changes — `manifest_version: 2` and `browser.storage` instead of `chrome.storage`

## Limitations

- ChatGPT updates its frontend frequently. If they change their DOM structure significantly, the layout detection may need re-tuning (the selectors in `content.js → discoverNodes()`).
- On very narrow screens (< 900px), split view may feel cramped — consider using it only on wider displays.

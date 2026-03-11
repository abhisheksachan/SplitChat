# Privacy Policy — ChatGPT Split View

**Last updated: March 2026**

## Summary

ChatGPT Split View does **not** collect, transmit, store, or share any personal data or browsing activity.

---

## Data collected

**None.**

This extension does not:

- Read, record, or transmit conversation content
- Collect usage analytics or telemetry
- Make any network requests of its own
- Store cookies or track users
- Access your ChatGPT account credentials

## Data stored locally

The extension stores **one boolean value** (`csv_enabled`: true/false) in `chrome.storage.local` on your device. This value records only whether you have the split-view layout turned on or off. It never leaves your device.

## Permissions used

| Permission | Purpose |
|---|---|
| `activeTab` | Check whether the active tab is on chatgpt.com so the popup can show the correct warning if you are on a different site. The URL is checked in memory and is never stored or transmitted. |
| `storage` | Persist the on/off toggle state across browser sessions using `chrome.storage.local`. Data stays on your device. |

## Third parties

This extension does not use any third-party libraries, analytics services, or external APIs.

## Changes to this policy

Any updates to this policy will be reflected in this file and in the Chrome Web Store listing. The "Last updated" date at the top of this document will change accordingly.

## Contact

If you have questions or concerns, please open an issue at the project's GitHub repository.

# AI Companion — Thunderbird Extension

A Thunderbird WebExtension that classifies incoming email using the remote
[emailworker](https://github.com/anthonyc0603/emailworker) server
(`https://emailworker.kurnal.ai`), automatically removes unsolicited
messages, and uploads solicited ones to the server.

No local app is required — the extension talks directly to the server over
HTTPS with basic auth. (The `local-app/` directory is a legacy of the previous
localhost/WebSocket architecture and is no longer used.)

## Features

- **Event-driven filtering** — when new mail arrives, the extension sends the
  sender/subject metadata to the server for classification. Unsolicited
  messages are moved to Trash (if enabled in Settings); everything else is
  uploaded to the server (body + attachments).
- **Historic screening** — pick an account and date range, screen the inbox,
  review the results (unsolicited pre-selected), and delete in bulk.
- **Batch upload** — pick an account and date range and upload all inbox/sent
  emails to the server.
- **Hints** — user-defined classification rules (e.g. "Emails from recruiters
  are unsolicited") included with every classification request.

## Prerequisites

- **Thunderbird 115+** (Manifest V2, Spaces API)
- **Node.js 18+** (only to build the sidebar UI)
- A username/password for the emailworker server

## Project Structure

```
thunderbird-extension/
└── extension/
    ├── manifest.json
    ├── background.js        # classification, deletion, upload logic
    ├── icons/
    ├── src/                 # React sidebar UI (built with Vite)
    │   ├── App.jsx
    │   ├── tabs/ActionsTab.jsx
    │   ├── tabs/SettingsTab.jsx
    │   └── utils/helpers.js
    └── dist/                # built UI (loaded by the extension)
```

## Build the UI

```bash
cd extension
npm install
npm run build
```

## Load the Extension in Thunderbird

1. Open Thunderbird
2. Go to **Tools → Developer Tools → Debug Add-ons** (or `about:debugging`)
3. Click **Load Temporary Add-on...** and select `extension/manifest.json`
4. Open the AI Companion space from the left sidebar

> **Note:** Temporary add-ons are removed when Thunderbird closes. For
> permanent installation, package the `extension/` folder as a `.xpi` (zip the
> contents and rename to `.xpi`), then install via **Tools → Add-ons →
> Install Add-on From File**.

## Configure

In the **Settings** tab:

1. Enter the server URL (defaults to `https://emailworker.kurnal.ai`),
   username, and password, then click **Test Connection**.
2. Toggle **Delete Unsolicited Emails** to enable automatic filtering of
   incoming mail.

Incoming mail is only processed once credentials are configured. Hints for
the classifier live in the **Actions** tab.

## Extension Details

| Field | Value |
|---|---|
| Extension ID | `ai-companion@local.dev` |
| Min Thunderbird version | 115.0 |
| Manifest version | 2 |
| Server endpoints used | `POST /api/classify`, `POST /api/saved-email/download`, `GET /health` |

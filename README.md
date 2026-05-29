# AI Companion — Thunderbird Extension

A Thunderbird WebExtension that adds an AI Companion panel to the left sidebar with native messaging support for running local scripts.

It also includes a local Express app in `local-app/` so the extension can:

- Call HTTP APIs on localhost
- Keep a persistent WebSocket connection and receive pushed messages without polling

## Prerequisites

- **Thunderbird 115+** (Manifest V2, Spaces API)
- **Python 3** at `/usr/bin/python3` (macOS system Python works)
- **Node.js 18+** (for the localhost Express bridge)
- **macOS** (Linux paths differ — see notes below)

---

## Project Structure

```
thunderbird-extension/
├── manifest.json
├── background.js
├── icons/
│   ├── robot-space.svg
│   └── robot-space-light.svg
├── ui/
│   ├── sidebar.html
│   └── sidebar.js
└── node-scripts/
    ├── native-host.py      # Python native messaging host
    └── native-host.sh      # Shell wrapper (called by Thunderbird)
```

---

## 1. Load the Extension in Thunderbird

1. Open Thunderbird
2. Go to **Tools → Developer Tools → Debug Add-ons** (or navigate to `about:debugging`)
3. Click **Load Temporary Add-on...**
4. Select `manifest.json` from this project folder

The AI Companion icon will appear in the left sidebar.

> **Note:** Temporary add-ons are removed when Thunderbird closes. For permanent installation, package the extension as a `.xpi` (zip the project files and rename to `.xpi`), then install via **Tools → Add-ons → Install Add-on From File**.

---

## 2. Start the Localhost Express Bridge

From the project root:

```bash
cd local-app
npm install
npm start
```

This starts:

- HTTP API: `http://127.0.0.1:8787/api/hello`
- WebSocket stream: `ws://127.0.0.1:8787/ws`

The server also sends periodic push messages every 10 seconds and supports manual broadcast:

```bash
curl -X POST http://127.0.0.1:8787/api/broadcast \
  -H 'Content-Type: application/json' \
  -d '{"message":"Hello extension"}'
```

---

## 3. Set Up Native Messaging

Native messaging allows the extension to communicate with local scripts on your machine.

### 2a. Make scripts executable

```bash
chmod +x node-scripts/native-host.sh
chmod +x node-scripts/native-host.py
```

### 2b. Update the shell wrapper path

Edit `node-scripts/native-host.sh` and confirm the absolute path to `native-host.py` matches your local path:

```sh
exec /usr/bin/python3 /Users/YOUR_USERNAME/www/thunderbird-extension/node-scripts/native-host.py 2>> /tmp/thunderbird-native-host-errors.log
```

### 2c. Create the native messaging hosts directory

```bash
mkdir -p ~/Library/Mozilla/NativeMessagingHosts
```

> **Important (macOS):** The correct path is `~/Library/Mozilla/NativeMessagingHosts/`.  
> Do **not** use `~/.mozilla/`, `~/Library/Application Support/Mozilla/`, or the Thunderbird profile directory — those will not work.

### 2d. Create the native host manifest

Create `~/Library/Mozilla/NativeMessagingHosts/ai_companion.json` with the following content (update the `path` to match your system):

```json
{
  "name": "ai_companion",
  "description": "AI Companion Native Host",
  "path": "/Users/YOUR_USERNAME/www/thunderbird-extension/node-scripts/native-host.sh",
  "type": "stdio",
  "allowed_extensions": ["ai-companion@local.dev"]
}
```

You can copy the bundled manifest:

```bash
cp node-scripts/ai_companion.json ~/Library/Mozilla/NativeMessagingHosts/ai_companion.json
```

Then edit the `path` field to use your absolute path.

### 2e. Fully restart Thunderbird

After setting up the native host, you **must fully quit and relaunch Thunderbird** — reloading the add-on alone is not sufficient.

---

## 4. Verify It Works

1. Click the AI Companion icon in the left sidebar
2. Go to the **Settings** tab
3. Test localhost HTTP by clicking **Call Express HTTP Endpoint**
4. Click **Connect WebSocket** and confirm incoming messages appear without polling
5. (Optional) Click **Send Test Message** to see round-trip websocket echo
6. Click **Run Node.js Script** to verify native messaging response

---

## Troubleshooting

### Check the log files

The native host writes logs to:

- `/tmp/thunderbird-native-host.log` — stdout/general log
- `/tmp/thunderbird-native-host-errors.log` — stderr/error log

```bash
tail -f /tmp/thunderbird-native-host.log
tail -f /tmp/thunderbird-native-host-errors.log
```

### Common issues

| Symptom | Likely cause |
|---|---|
| No response when clicking the button | Native host manifest not found or wrong path |
| Script runs but returns an error | Check `/tmp/thunderbird-native-host-errors.log` |
| "Native host has exited" error | Shell wrapper path incorrect or script not executable |
| Works once, breaks after restart | Thunderbird was not fully restarted after setup |

### Validate the manifest JSON

```bash
python3 -m json.tool ~/Library/Mozilla/NativeMessagingHosts/ai_companion.json
```

### Test the Python host directly

```bash
echo -e '\x10\x00\x00\x00{"action":"browse"}' | /usr/bin/python3 node-scripts/native-host.py
```

---

## Extension Details

| Field | Value |
|---|---|
| Extension ID | `ai-companion@local.dev` |
| Native host name | `ai_companion` |
| Min Thunderbird version | 115.0 |
| Manifest version | 2 |

---

## Linux Notes

On Linux, the native messaging hosts directory is:

```
~/.mozilla/native-messaging-hosts/ai_companion.json
```

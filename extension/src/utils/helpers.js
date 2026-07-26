let ws = null
let reconnectTimer = null
const EMAIL_RESULT_LIMIT = 50

function getBrowserStorageLocal() {
  return globalThis.browser?.storage?.local || null
}

function parseIncomingMessage(rawData) {
  try {
    return JSON.parse(rawData)
  } catch {
    return { type: 'text', message: String(rawData) }
  }
}

export async function performEmailSearch(filter, mode = 'fullText') {
  const runtimeApi = globalThis.messenger?.runtime || globalThis.browser?.runtime
  if (!runtimeApi?.sendMessage) {
    throw new Error('Thunderbird runtime messaging API is unavailable')
  }

  return runtimeApi.sendMessage({
    type: 'email-search',
    filter: String(filter || ''),
    mode: ['body', 'subject', 'author'].includes(mode) ? mode : 'fullText',
  })
}

async function handleToolRequest(message, handler) {
  if (!message || typeof message !== 'object') {
    return false
  }

  if (message.type !== 'tool:search_email') {
    return false
  }

  if (!message.requestId) {
    return true
  }

  try {
    const result = await performEmailSearch(message.filter || '')
    sendWsJson({
      type: 'tool:search_email_result',
      requestId: message.requestId,
      result,
    })
  } catch (error) {
    sendWsJson({
      type: 'tool:search_email_result',
      requestId: message.requestId,
      error: error?.message || String(error),
    })
  }

  return true
}

function attachParsedMessageHandler(handler) {
  if (!ws) {
    return
  }

  ws.onmessage = (event) => {
    Promise.resolve().then(async () => {
      const message = parseIncomingMessage(event.data)
      const handled = await handleToolRequest(message, handler)
      if (!handled && handler) {
        handler(message)
      }
    }).catch((error) => {
      console.error('Failed to process WebSocket message:', error)
    })
  }
}

export async function ensureWsConnected(onMessage) {
  return new Promise((resolve, reject) => {
    if (ws && ws.readyState === WebSocket.OPEN) {
      attachParsedMessageHandler(onMessage)
      resolve()
      return
    }

    try {
      ws = new WebSocket('ws://127.0.0.1:8787/ws')

      ws.onopen = () => {
        console.log('WebSocket connected')
        attachParsedMessageHandler(onMessage)
        resolve()
      }

      ws.onerror = (error) => {
        console.error('WebSocket error:', error)
        reject(error)
      }

      ws.onclose = () => {
        console.log('WebSocket disconnected')
        ws = null
        // Auto-reconnect after 3 seconds and re-send settings
        clearTimeout(reconnectTimer)
        reconnectTimer = setTimeout(async () => {
          try {
            await ensureWsConnected()
            await sendSettingsToServer()
            console.log('WebSocket auto-reconnected and settings re-synced')
          } catch {
            // Will retry again on next close event
          }
        }, 3000)
      }
    } catch (error) {
      console.error('Failed to create WebSocket:', error)
      reject(error)
    }
  })
}

export function getWsState() {
  if (!ws) {
    return 'disconnected'
  }
  if (ws.readyState === WebSocket.OPEN) {
    return 'connected'
  }
  if (ws.readyState === WebSocket.CONNECTING) {
    return 'connecting'
  }
  return 'disconnected'
}

export function disconnectWs() {
  if (ws) {
    ws.close()
  }
}

export function sendWsJson(payload) {
  if (!ws || ws.readyState !== WebSocket.OPEN) {
    throw new Error('WebSocket not connected')
  }
  ws.send(JSON.stringify(payload))
}

export async function loadStoredSettings() {
  const storage = getBrowserStorageLocal()
  if (!storage) {
    return { vaultDirectory: '', openrouterApiKey: '' }
  }

  const saved = await storage.get(['vaultDirectory', 'openrouterApiKey', 'deleteUnsolicited', 'unsolicitedHints'])
  return {
    vaultDirectory: String(saved?.vaultDirectory || '').trim(),
    openrouterApiKey: String(saved?.openrouterApiKey || '').trim(),
    deleteUnsolicited: Boolean(saved?.deleteUnsolicited),
    unsolicitedHints: Array.isArray(saved?.unsolicitedHints) ? saved.unsolicitedHints : [],
  }
}

export async function saveStoredSettings({ vaultDirectory, openrouterApiKey, deleteUnsolicited, unsolicitedHints }) {
  const storage = getBrowserStorageLocal()
  if (!storage) {
    return
  }

  await storage.set({
    vaultDirectory: String(vaultDirectory || '').trim(),
    openrouterApiKey: String(openrouterApiKey || '').trim(),
    deleteUnsolicited: Boolean(deleteUnsolicited),
    unsolicitedHints: Array.isArray(unsolicitedHints) ? unsolicitedHints : [],
  })
}

export async function sendSettingsToServer() {
  if (!ws || ws.readyState !== WebSocket.OPEN) {
    throw new Error('WebSocket not connected')
  }

  const { vaultDirectory, openrouterApiKey } = await loadStoredSettings()
  const payload = {
    type: 'client-settings',
    vaultDirectory: vaultDirectory || null,
    openrouterApiKey: openrouterApiKey || null,
    sentAt: new Date().toISOString(),
  }

  ws.send(JSON.stringify(payload))
}

function escapeHtml(text) {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function renderInlineMarkdown(text) {
  let html = escapeHtml(text)
  html = html.replace(/`([^`]+)`/g, '<code>$1</code>')
  html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
  html = html.replace(/\*([^*]+)\*/g, '<em>$1</em>')
  html = html.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>')
  return html
}

export function renderMarkdownToHtml(markdown) {
  const source = String(markdown || '').replace(/\r\n/g, '\n')
  const lines = source.split('\n')
  const blocks = []
  let inList = false

  function closeList() {
    if (inList) {
      blocks.push('</ul>')
      inList = false
    }
  }

  for (const line of lines) {
    const trimmed = line.trim()

    if (!trimmed) {
      closeList()
      continue
    }

    const h3 = trimmed.match(/^###\s+(.+)$/)
    const h2 = trimmed.match(/^##\s+(.+)$/)
    const h1 = trimmed.match(/^#\s+(.+)$/)
    const list = trimmed.match(/^[-*]\s+(.+)$/)

    if (h1) {
      closeList()
      blocks.push(`<h1>${renderInlineMarkdown(h1[1])}</h1>`)
    } else if (h2) {
      closeList()
      blocks.push(`<h2>${renderInlineMarkdown(h2[1])}</h2>`)
    } else if (h3) {
      closeList()
      blocks.push(`<h3>${renderInlineMarkdown(h3[1])}</h3>`)
    } else if (list) {
      if (!inList) {
        blocks.push('<ul>')
        inList = true
      }
      blocks.push(`<li>${renderInlineMarkdown(list[1])}</li>`)
    } else {
      closeList()
      blocks.push(`<p>${renderInlineMarkdown(trimmed)}</p>`)
    }
  }

  closeList()
  return blocks.join('')
}

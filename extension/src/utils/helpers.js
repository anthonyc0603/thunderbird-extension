export const DEFAULT_SERVER_URL = 'https://emailworker.kurnal.ai'

function getBrowserStorageLocal() {
  return globalThis.browser?.storage?.local || globalThis.messenger?.storage?.local || null
}

export async function loadStoredSettings() {
  const storage = getBrowserStorageLocal()
  if (!storage) {
    return {
      serverUrl: DEFAULT_SERVER_URL,
      serverUsername: '',
      serverPassword: '',
      deleteUnsolicited: false,
      unsolicitedHints: [],
    }
  }

  const saved = await storage.get([
    'serverUrl',
    'serverUsername',
    'serverPassword',
    'deleteUnsolicited',
    'unsolicitedHints',
  ])
  return {
    serverUrl: String(saved?.serverUrl || DEFAULT_SERVER_URL).trim(),
    serverUsername: String(saved?.serverUsername || '').trim(),
    serverPassword: String(saved?.serverPassword || ''),
    deleteUnsolicited: Boolean(saved?.deleteUnsolicited),
    unsolicitedHints: Array.isArray(saved?.unsolicitedHints) ? saved.unsolicitedHints : [],
  }
}

export async function saveStoredSettings({ serverUrl, serverUsername, serverPassword, deleteUnsolicited, unsolicitedHints }) {
  const storage = getBrowserStorageLocal()
  if (!storage) {
    return
  }

  await storage.set({
    serverUrl: String(serverUrl || DEFAULT_SERVER_URL).trim(),
    serverUsername: String(serverUsername || '').trim(),
    serverPassword: String(serverPassword || ''),
    deleteUnsolicited: Boolean(deleteUnsolicited),
    unsolicitedHints: Array.isArray(unsolicitedHints) ? unsolicitedHints : [],
  })
}

export async function sendRuntimeMessage(message) {
  const runtimeApi = globalThis.messenger?.runtime || globalThis.browser?.runtime
  if (!runtimeApi?.sendMessage) {
    throw new Error('Thunderbird runtime messaging API is unavailable')
  }
  return runtimeApi.sendMessage(message)
}

/**
 * Check connectivity and credentials against the emailworker server.
 * Returns { serverOk, authOk, error }.
 */
export async function testServerConnection({ serverUrl, serverUsername, serverPassword }) {
  const base = String(serverUrl || DEFAULT_SERVER_URL).trim().replace(/\/+$/, '')

  try {
    const health = await fetch(`${base}/health`)
    if (!health.ok) {
      return { serverOk: false, authOk: false, error: `Server health check failed (HTTP ${health.status})` }
    }
  } catch (error) {
    return { serverOk: false, authOk: false, error: error?.message || 'Could not reach server' }
  }

  try {
    // An empty emails array returns 400 when authenticated, 401 when not —
    // a credential check that never triggers an LLM call.
    const resp = await fetch(`${base}/api/classify`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Basic ${btoa(`${serverUsername}:${serverPassword}`)}`,
      },
      body: JSON.stringify({ emails: [] }),
    })
    if (resp.status === 401) {
      return { serverOk: true, authOk: false, error: 'Invalid username or password' }
    }
    return { serverOk: true, authOk: true, error: '' }
  } catch (error) {
    return { serverOk: true, authOk: false, error: error?.message || 'Auth check failed' }
  }
}

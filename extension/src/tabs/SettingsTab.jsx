import { useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { loadStoredSettings, saveStoredSettings, testServerConnection, DEFAULT_SERVER_URL } from '../utils/helpers'

export default function SettingsTab() {
  const [serverUrl, setServerUrl] = useState(DEFAULT_SERVER_URL)
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [deleteUnsolicited, setDeleteUnsolicited] = useState(false)
  const [saveStatus, setSaveStatus] = useState({ text: '', isError: false })
  const [testStatus, setTestStatus] = useState({ text: 'Not tested yet', state: 'idle' })

  useEffect(() => {
    loadStoredSettings()
      .then((saved) => {
        setServerUrl(saved.serverUrl || DEFAULT_SERVER_URL)
        setUsername(saved.serverUsername)
        setPassword(saved.serverPassword)
        setDeleteUnsolicited(saved.deleteUnsolicited)
      })
      .catch((error) => {
        setSaveStatus({ text: `Failed to load settings: ${error.message}`, isError: true })
      })
  }, [])

  const persist = async (overrides = {}) => {
    const settings = {
      serverUrl,
      serverUsername: username,
      serverPassword: password,
      deleteUnsolicited,
      ...overrides,
    }
    try {
      const saved = await loadStoredSettings()
      await saveStoredSettings({ ...settings, unsolicitedHints: saved.unsolicitedHints })
      setSaveStatus({ text: 'Settings saved', isError: false })
    } catch (error) {
      setSaveStatus({ text: `Failed to save settings: ${error.message}`, isError: true })
    }
  }

  const toggleDeleteUnsolicited = (value) => {
    setDeleteUnsolicited(value)
    persist({ deleteUnsolicited: value })
  }

  const handleTest = async () => {
    setTestStatus({ text: 'Testing…', state: 'pending' })
    await persist()
    const result = await testServerConnection({ serverUrl, serverUsername: username, serverPassword: password })
    if (!result.serverOk) {
      setTestStatus({ text: `Server unreachable: ${result.error}`, state: 'error' })
    } else if (!result.authOk) {
      setTestStatus({ text: result.error || 'Invalid username or password', state: 'error' })
    } else {
      setTestStatus({ text: 'Connected and authenticated', state: 'ok' })
    }
  }

  return (
    <div className="h-full overflow-auto bg-white p-4 text-sm">
      <div className="mx-auto flex max-w-4xl flex-col gap-4">
        <section className="rounded-md border border-gray-200 p-3">
          <h2 className="mb-3 text-base font-semibold text-gray-900">Emailworker Server</h2>

          <label className="mb-1 block text-xs font-medium uppercase tracking-wide text-gray-500" htmlFor="server-url-input">
            Server URL
          </label>
          <input
            id="server-url-input"
            className="w-full rounded-md border border-gray-300 px-3 py-2"
            type="text"
            placeholder={DEFAULT_SERVER_URL}
            value={serverUrl}
            onChange={(e) => setServerUrl(e.target.value)}
            onBlur={() => persist()}
          />

          <label className="mb-1 mt-3 block text-xs font-medium uppercase tracking-wide text-gray-500" htmlFor="server-username-input">
            Username
          </label>
          <input
            id="server-username-input"
            className="w-full rounded-md border border-gray-300 px-3 py-2"
            type="text"
            autoComplete="off"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            onBlur={() => persist()}
          />

          <label className="mb-1 mt-3 block text-xs font-medium uppercase tracking-wide text-gray-500" htmlFor="server-password-input">
            Password
          </label>
          <input
            id="server-password-input"
            className="w-full rounded-md border border-gray-300 px-3 py-2"
            type="password"
            autoComplete="off"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            onBlur={() => persist()}
          />

          {saveStatus.text && (
            <div className={`mt-2 rounded-md px-3 py-2 ${saveStatus.isError ? 'bg-red-50 text-red-700' : 'bg-gray-50 text-gray-700'}`}>
              {saveStatus.text}
            </div>
          )}

          <div className="mt-3 flex items-center gap-3">
            <button
              type="button"
              className="flex items-center gap-2 rounded-md bg-blue-600 px-3 py-2 font-medium text-white disabled:opacity-50"
              onClick={handleTest}
              disabled={testStatus.state === 'pending' || !username || !password}
            >
              {testStatus.state === 'pending' && <Loader2 size={14} className="animate-spin" />}
              Test Connection
            </button>
            <span
              className={`rounded-md px-3 py-2 text-xs ${
                testStatus.state === 'ok'
                  ? 'bg-green-50 text-green-700'
                  : testStatus.state === 'error'
                    ? 'bg-red-50 text-red-700'
                    : 'bg-gray-50 text-gray-500'
              }`}
            >
              {testStatus.text}
            </span>
          </div>
        </section>

        <section className="rounded-md border border-gray-200 p-3">
          <h2 className="mb-3 text-base font-semibold text-gray-900">Email Filtering</h2>
          <label className="flex cursor-pointer items-center justify-between gap-3">
            <span className="text-sm text-gray-700">
              Delete Unsolicited Emails
              <span className="ml-2 text-xs text-gray-400">(classifies incoming mail on the server and moves spam/marketing to Trash)</span>
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={deleteUnsolicited}
              onClick={() => toggleDeleteUnsolicited(!deleteUnsolicited)}
              className={`relative inline-flex h-6 w-11 flex-shrink-0 rounded-full border-2 border-transparent transition-colors focus:outline-none ${
                deleteUnsolicited ? 'bg-blue-600' : 'bg-gray-200'
              }`}
            >
              <span
                className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                  deleteUnsolicited ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </label>
          <p className={`mt-2 text-xs ${deleteUnsolicited ? 'text-blue-600' : 'text-gray-400'}`}>
            {deleteUnsolicited ? '✓ Active — incoming unsolicited emails will be moved to Trash' : 'Off — no automatic deletion'}
          </p>
          <p className="mt-2 text-xs text-gray-400">
            Incoming mail that is not unsolicited is automatically uploaded to the server whenever credentials are configured.
          </p>
        </section>
      </div>
    </div>
  )
}

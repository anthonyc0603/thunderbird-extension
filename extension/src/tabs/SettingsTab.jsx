import { useEffect, useState } from 'react'
import { ensureWsConnected, loadStoredSettings, saveStoredSettings, sendSettingsToServer } from '../utils/helpers'

export default function SettingsTab() {
  const [vaultDirectory, setVaultDirectory] = useState('')
  const [apiKey, setApiKey] = useState('')
  const [deleteUnsolicited, setDeleteUnsolicited] = useState(false)
  const [vaultStatus, setVaultStatus] = useState({ text: 'No vault directory selected', isError: false })
  const [apiStatus, setApiStatus] = useState({ text: 'No API key set', isError: false })
  const [syncStatus, setSyncStatus] = useState({ text: 'Connecting…', state: 'pending' })

  useEffect(() => {
    const load = async () => {
      try {
        const saved = await loadStoredSettings()

        setVaultDirectory(saved.vaultDirectory)
        setApiKey(saved.openrouterApiKey)
        setDeleteUnsolicited(saved.deleteUnsolicited)

        if (saved.vaultDirectory) {
          setVaultStatus({ text: `Vault directory: ${saved.vaultDirectory}`, isError: false })
        }

        if (saved.openrouterApiKey) {
          setApiStatus({ text: 'API key loaded (masked)', isError: false })
        }
      } catch (error) {
        setVaultStatus({ text: `Failed to load saved vault directory: ${error.message}`, isError: true })
        setApiStatus({ text: `Failed to load API key: ${error.message}`, isError: true })
      }

      try {
        await ensureWsConnected()
        await sendSettingsToServer()
        setSyncStatus({ text: 'Connected and synced', state: 'ok' })
      } catch (error) {
        setSyncStatus({ text: `Connection failed: ${error.message || 'Could not reach local server'}`, state: 'error' })
      }
    }

    load()
  }, [])

  const saveVault = async (value) => {
    try {
      await saveStoredSettings({ vaultDirectory: value, openrouterApiKey: apiKey, deleteUnsolicited })
      await sendSettingsToServer()

      if (!value.trim()) {
        setVaultStatus({ text: 'No vault directory selected', isError: false })
        return
      }

      setVaultStatus({ text: `Vault directory: ${value.trim()}`, isError: false })
    } catch (error) {
      setVaultStatus({ text: `Failed to save vault directory: ${error.message}`, isError: true })
    }
  }

  const saveApiKey = async (value) => {
    try {
      await saveStoredSettings({ vaultDirectory, openrouterApiKey: value, deleteUnsolicited })
      await sendSettingsToServer()

      if (!value.trim()) {
        setApiStatus({ text: 'No API key set', isError: false })
        return
      }

      setApiStatus({ text: 'API key saved', isError: false })
    } catch (error) {
      setApiStatus({ text: `Failed to save API key: ${error.message}`, isError: true })
    }
  }

  const toggleDeleteUnsolicited = async (value) => {
    setDeleteUnsolicited(value)
    try {
      await saveStoredSettings({ vaultDirectory, openrouterApiKey: apiKey, deleteUnsolicited: value })
    } catch (error) {
      console.error('Failed to save deleteUnsolicited setting:', error)
    }
  }

  const reconnectAndSync = async () => {
    setSyncStatus({ text: 'Connecting…', state: 'pending' })
    try {
      await ensureWsConnected()
      await sendSettingsToServer()
      setSyncStatus({ text: 'Connected and synced', state: 'ok' })
    } catch (error) {
      setSyncStatus({ text: `Connection failed: ${error.message || 'Could not reach local server'}`, state: 'error' })
    }
  }

  return (
    <div className="h-full overflow-auto bg-white p-4 text-sm">
      <div className="mx-auto flex max-w-4xl flex-col gap-4">
        <section className="rounded-md border border-gray-200 p-3">
          <h2 className="mb-3 text-base font-semibold text-gray-900">Document Vault</h2>
          <label className="mb-1 block text-xs font-medium uppercase tracking-wide text-gray-500" htmlFor="vault-directory-input">
            Vault Directory
          </label>
          <input
            id="vault-directory-input"
            className="w-full rounded-md border border-gray-300 px-3 py-2"
            type="text"
            placeholder="/Users/yourname/Documents"
            value={vaultDirectory}
            onChange={(event) => {
              setVaultDirectory(event.target.value)
            }}
            onBlur={(event) => {
              saveVault(event.target.value)
            }}
          />
          <div
            className={`mt-2 rounded-md px-3 py-2 ${
              vaultStatus.isError ? 'bg-red-50 text-red-700' : 'bg-gray-50 text-gray-700'
            }`}
          >
            {vaultStatus.text}
          </div>
        </section>

        <section className="rounded-md border border-gray-200 p-3">
          <h2 className="mb-3 text-base font-semibold text-gray-900">OpenRouter API</h2>
          <label className="mb-1 block text-xs font-medium uppercase tracking-wide text-gray-500" htmlFor="openrouter-api-key-input">
            API Key
          </label>
          <input
            id="openrouter-api-key-input"
            className="w-full rounded-md border border-gray-300 px-3 py-2"
            type="password"
            placeholder="sk-or-..."
            value={apiKey}
            onChange={(event) => {
              setApiKey(event.target.value)
              if (event.target.value.trim()) {
                setApiStatus({ text: 'Unsaved changes (focus elsewhere to save)', isError: false })
              }
            }}
            onBlur={(event) => {
              saveApiKey(event.target.value)
            }}
          />
          <div
            className={`mt-2 rounded-md px-3 py-2 ${
              apiStatus.isError ? 'bg-red-50 text-red-700' : 'bg-gray-50 text-gray-700'
            }`}
          >
            {apiStatus.text}
          </div>
        </section>

        <section className="rounded-md border border-gray-200 p-3">
          <h2 className="mb-3 text-base font-semibold text-gray-900">Email Filtering</h2>
          <label className="flex cursor-pointer items-center justify-between gap-3">
            <span className="text-sm text-gray-700">
              Delete Unsolicited Emails
              <span className="ml-2 text-xs text-gray-400">(uses AI to classify incoming mail and move spam/marketing to Trash)</span>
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
        </section>

        <section className="rounded-md border border-gray-200 p-3">
          <div
            className={`rounded-md px-3 py-2 text-sm ${
              syncStatus.state === 'ok'
                ? 'bg-green-50 text-green-700'
                : syncStatus.state === 'error'
                  ? 'bg-red-50 text-red-700'
                  : 'bg-yellow-50 text-yellow-700'
            }`}
          >
            {syncStatus.text}
          </div>
          {syncStatus.state === 'error' && (
            <button
              type="button"
              className="mt-2 rounded-md bg-blue-600 px-3 py-2 font-medium text-white"
              onClick={reconnectAndSync}
            >
              Retry Connection
            </button>
          )}
        </section>
      </div>
    </div>
  )
}

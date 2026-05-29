import { useEffect, useState } from 'react'
import { ensureWsConnected, loadStoredSettings, saveStoredSettings, sendSettingsToServer } from '../utils/helpers'

export default function SettingsTab() {
  const [vaultDirectory, setVaultDirectory] = useState('')
  const [apiKey, setApiKey] = useState('')
  const [vaultStatus, setVaultStatus] = useState({ text: 'No vault directory selected', isError: false })
  const [apiStatus, setApiStatus] = useState({ text: 'No API key set', isError: false })

  useEffect(() => {
    const load = async () => {
      try {
        const saved = await loadStoredSettings()

        setVaultDirectory(saved.vaultDirectory)
        setApiKey(saved.openrouterApiKey)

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
    }

    load()
  }, [])

  const saveVault = async (value) => {
    try {
      await saveStoredSettings({ vaultDirectory: value, openrouterApiKey: apiKey })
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
      await saveStoredSettings({ vaultDirectory, openrouterApiKey: value })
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

  const connectAndSync = async () => {
    try {
      await ensureWsConnected()
      await sendSettingsToServer()
      setVaultStatus((prev) => ({ ...prev, text: `${prev.text} (synced)` }))
    } catch (error) {
      setVaultStatus({ text: `Failed to sync settings over WebSocket: ${error.message}`, isError: true })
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
          <h2 className="mb-3 text-base font-semibold text-gray-900">Server Sync</h2>
          <button
            type="button"
            className="rounded-md bg-blue-600 px-3 py-2 font-medium text-white"
            onClick={connectAndSync}
          >
            Connect WebSocket and Sync Settings
          </button>
        </section>
      </div>
    </div>
  )
}

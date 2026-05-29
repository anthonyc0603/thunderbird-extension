import { useEffect, useMemo, useState } from 'react'
import { Folder, FolderOpen, ChevronUp } from 'lucide-react'
import { loadStoredSettings, saveStoredSettings, sendSettingsToServer } from '../utils/helpers'

const LOCAL_DIRECTORIES_URL = 'http://127.0.0.1:8787/api/directories'

function getParentDirectory(directoryPath) {
  if (!directoryPath) {
    return '/'
  }

  let normalized = directoryPath
  if (normalized.length > 1) {
    normalized = normalized.replace(/\/+$/, '')
  }

  if (normalized === '/') {
    return '/'
  }

  const lastSlash = normalized.lastIndexOf('/')
  if (lastSlash <= 0) {
    return '/'
  }

  return normalized.slice(0, lastSlash)
}

export default function VaultTab() {
  const [vaultDirectory, setVaultDirectory] = useState('')
  const [status, setStatus] = useState({ text: 'No vault directory selected', isError: false })
  const [isLoadingBrowse, setIsLoadingBrowse] = useState(false)
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [modalCurrentDirectory, setModalCurrentDirectory] = useState('/')
  const [modalDirectories, setModalDirectories] = useState([])
  const [selectedModalDirectory, setSelectedModalDirectory] = useState(null)

  const selectedLabel = useMemo(() => selectedModalDirectory || 'None selected', [selectedModalDirectory])

  useEffect(() => {
    const load = async () => {
      try {
        const saved = await loadStoredSettings()
        const dir = String(saved.vaultDirectory || '').trim()
        setVaultDirectory(dir)

        if (dir) {
          setStatus({ text: `Vault directory: ${dir}`, isError: false })
        }
      } catch (error) {
        setStatus({ text: `Failed to load saved vault directory: ${error.message}`, isError: true })
      }
    }

    load()
  }, [])

  useEffect(() => {
    if (!isModalOpen) {
      return undefined
    }

    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        setIsModalOpen(false)
      }
    }

    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [isModalOpen])

  const saveVaultDirectory = async (directoryPath) => {
    try {
      const saved = await loadStoredSettings()
      await saveStoredSettings({
        vaultDirectory: String(directoryPath || '').trim(),
        openrouterApiKey: saved.openrouterApiKey || '',
      })
      await sendSettingsToServer()

      const clean = String(directoryPath || '').trim()
      if (!clean) {
        setStatus({ text: 'No vault directory selected', isError: false })
        return
      }

      setStatus({ text: `Vault directory: ${clean}`, isError: false })
    } catch (error) {
      setStatus({ text: `Failed to save vault directory: ${error.message}`, isError: true })
    }
  }

  const fetchDirectories = async (currentDirectory) => {
    const response = await fetch(LOCAL_DIRECTORIES_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ currentDirectory }),
    })

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`)
    }

    return response.json()
  }

  const loadDirectoryBrowser = async (currentDirectory) => {
    const data = await fetchDirectories(currentDirectory || null)
    setModalDirectories(Array.isArray(data.directories) ? data.directories : [])
    setSelectedModalDirectory(null)
    setModalCurrentDirectory(data.currentDirectory || '/')
  }

  const openModal = async () => {
    setIsLoadingBrowse(true)
    setStatus({ text: 'Loading directories...', isError: false })

    try {
      const currentDirectory = vaultDirectory.trim() || null
      await loadDirectoryBrowser(currentDirectory)
      setIsModalOpen(true)
      setStatus({ text: 'Choose a directory from the modal', isError: false })
    } catch (error) {
      setStatus({ text: `Failed to browse directories: ${error.message}`, isError: true })
    } finally {
      setIsLoadingBrowse(false)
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

          <div className="flex flex-wrap gap-2">
            <input
              id="vault-directory-input"
              className="min-w-[260px] flex-1 rounded-md border border-gray-300 px-3 py-2"
              type="text"
              placeholder="/Users/yourname/Documents"
              value={vaultDirectory}
              onChange={(event) => {
                setVaultDirectory(event.target.value)
              }}
              onBlur={(event) => {
                saveVaultDirectory(event.target.value)
              }}
            />

            <button
              type="button"
              className="inline-flex items-center gap-2 rounded-md bg-blue-600 px-3 py-2 font-medium text-white disabled:cursor-not-allowed disabled:opacity-50"
              onClick={openModal}
              disabled={isLoadingBrowse}
            >
              <FolderOpen size={14} />
              Browse
            </button>
          </div>

          <div
            className={`mt-2 rounded-md px-3 py-2 ${
              status.isError ? 'bg-red-50 text-red-700' : 'bg-gray-50 text-gray-700'
            }`}
          >
            {status.text}
          </div>
        </section>

        {isModalOpen && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="vault-modal-title"
            onClick={(event) => {
              if (event.target === event.currentTarget) {
                setIsModalOpen(false)
              }
            }}
          >
            <div className="flex max-h-[80vh] w-full max-w-xl flex-col rounded-md bg-white shadow-xl">
              <div className="border-b border-gray-200 px-4 py-3">
                <h3 id="vault-modal-title" className="text-base font-semibold text-gray-900">
                  Select Vault Directory
                </h3>
              </div>

              <div className="flex flex-col gap-2 p-4">
                <div className="rounded-md bg-gray-100 px-3 py-2 text-xs text-gray-700">{modalCurrentDirectory}</div>

                <div className="max-h-[42vh] overflow-auto rounded-md border border-gray-200 p-2">
                  <ul className="space-y-1" aria-label="Directories in current path">
                    <li>
                      <button
                        type="button"
                        className="inline-flex w-full items-center gap-2 rounded-md px-3 py-2 text-left hover:bg-gray-100"
                        onClick={() => {
                          const parentDirectory = getParentDirectory(modalCurrentDirectory)
                          loadDirectoryBrowser(parentDirectory).catch((error) => {
                            setStatus({ text: `Failed to browse directories: ${error.message}`, isError: true })
                          })
                        }}
                        onDoubleClick={() => {
                          const parentDirectory = getParentDirectory(modalCurrentDirectory)
                          loadDirectoryBrowser(parentDirectory).catch((error) => {
                            setStatus({ text: `Failed to browse directories: ${error.message}`, isError: true })
                          })
                        }}
                      >
                        <ChevronUp size={14} />
                        <span>..</span>
                      </button>
                    </li>

                    {modalDirectories.length === 0 ? (
                      <li className="rounded-md border border-dashed border-gray-300 px-3 py-6 text-center text-gray-500">
                        No child directories found in this location.
                      </li>
                    ) : (
                      modalDirectories.map((directory) => (
                        <li key={directory.path || directory.name}>
                          <button
                            type="button"
                            className={`inline-flex w-full items-center gap-2 rounded-md px-3 py-2 text-left ${
                              selectedModalDirectory === directory.path
                                ? 'bg-blue-100 text-blue-800'
                                : 'hover:bg-gray-100 text-gray-700'
                            }`}
                            onClick={() => {
                              setSelectedModalDirectory(directory.path)
                            }}
                            onDoubleClick={() => {
                              loadDirectoryBrowser(directory.path).catch((error) => {
                                setStatus({ text: `Failed to browse directories: ${error.message}`, isError: true })
                              })
                            }}
                          >
                            <Folder size={14} />
                            <span>{directory.name}</span>
                          </button>
                        </li>
                      ))
                    )}
                  </ul>
                </div>

                <div className="rounded-md bg-gray-50 px-3 py-2 text-xs text-gray-600">
                  Selected: {selectedLabel}
                </div>
              </div>

              <div className="flex justify-end gap-2 border-t border-gray-200 px-4 py-3">
                <button
                  type="button"
                  className="rounded-md border border-gray-300 bg-white px-3 py-2 font-medium text-gray-700"
                  onClick={() => {
                    setIsModalOpen(false)
                  }}
                >
                  Cancel
                </button>

                <button
                  type="button"
                  className="rounded-md bg-blue-600 px-3 py-2 font-medium text-white disabled:cursor-not-allowed disabled:opacity-50"
                  disabled={!selectedModalDirectory}
                  onClick={async () => {
                    if (!selectedModalDirectory) {
                      return
                    }

                    setVaultDirectory(selectedModalDirectory)
                    await saveVaultDirectory(selectedModalDirectory)
                    setIsModalOpen(false)
                  }}
                >
                  Select
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

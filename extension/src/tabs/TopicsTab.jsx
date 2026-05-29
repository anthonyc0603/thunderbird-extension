import { useEffect, useMemo, useState } from 'react'
import { RefreshCw, Save } from 'lucide-react'
import { loadStoredSettings } from '../utils/helpers'

const LOCAL_TOPICS_LIST_URL = 'http://127.0.0.1:8787/api/topics/list'
const LOCAL_TOPICS_READ_URL = 'http://127.0.0.1:8787/api/topics/read'
const LOCAL_TOPICS_SAVE_URL = 'http://127.0.0.1:8787/api/topics/save'
const LOCAL_TOPICS_CREATE_URL = 'http://127.0.0.1:8787/api/topics/create'

export default function TopicsTab() {
  const [topicName, setTopicName] = useState('')
  const [topicFiles, setTopicFiles] = useState([])
  const [selectedTopicFile, setSelectedTopicFile] = useState(null)
  const [topicEditor, setTopicEditor] = useState('')
  const [status, setStatus] = useState({ text: 'Topics idle', isError: false })
  const [isBusy, setIsBusy] = useState(false)

  const currentFileLabel = useMemo(
    () => (selectedTopicFile ? `Editing: ${selectedTopicFile}` : 'No topic selected'),
    [selectedTopicFile],
  )

  const setTopicsStatus = (text, isError = false) => {
    setStatus({ text, isError })
  }

  const callTopicsApi = async (url, payload = {}) => {
    const { vaultDirectory } = await loadStoredSettings()

    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        vaultDirectory: vaultDirectory || null,
        ...payload,
      }),
    })

    const data = await response.json()
    if (!response.ok || !data.success) {
      throw new Error(data.error || `HTTP ${response.status}`)
    }
    return data
  }

  const loadTopicsList = async () => {
    const data = await callTopicsApi(LOCAL_TOPICS_LIST_URL)
    const files = Array.isArray(data.topics) ? data.topics : []
    setTopicFiles(files)

    if (selectedTopicFile && !files.includes(selectedTopicFile)) {
      setSelectedTopicFile(null)
      setTopicEditor('')
    }

    setTopicsStatus(`Loaded ${files.length} topic file(s)`)
  }

  const loadTopicFile = async (topicFile) => {
    const data = await callTopicsApi(LOCAL_TOPICS_READ_URL, { topicFile })
    setSelectedTopicFile(data.topicFile)
    setTopicEditor(data.content || '')
    setTopicsStatus(`Loaded ${data.topicFile}`)
    await loadTopicsList()
  }

  const createTopic = async () => {
    const normalizedName = topicName.trim()
    if (!normalizedName) {
      setTopicsStatus('Enter a topic name first.', true)
      return
    }

    setIsBusy(true)
    try {
      const data = await callTopicsApi(LOCAL_TOPICS_CREATE_URL, { topicName: normalizedName })
      setTopicName('')
      await loadTopicsList()
      await loadTopicFile(data.topicFile)
      setTopicsStatus(`Created ${data.topicFile}`)
    } catch (error) {
      setTopicsStatus(`Failed to create topic: ${error.message}`, true)
    } finally {
      setIsBusy(false)
    }
  }

  const saveTopic = async () => {
    if (!selectedTopicFile) {
      setTopicsStatus('Select a topic before saving.', true)
      return
    }

    setIsBusy(true)
    try {
      await callTopicsApi(LOCAL_TOPICS_SAVE_URL, {
        topicFile: selectedTopicFile,
        content: topicEditor,
      })
      setTopicsStatus(`Saved ${selectedTopicFile}`)
    } catch (error) {
      setTopicsStatus(`Failed to save topic: ${error.message}`, true)
    } finally {
      setIsBusy(false)
    }
  }

  const refreshTopics = async () => {
    setIsBusy(true)
    try {
      await loadTopicsList()
    } catch (error) {
      setTopicsStatus(`Failed to refresh topics: ${error.message}`, true)
    } finally {
      setIsBusy(false)
    }
  }

  useEffect(() => {
    refreshTopics()
  }, [])

  return (
    <div className="h-full overflow-auto bg-white p-4 text-sm">
      <div className="mx-auto flex max-w-6xl flex-col gap-3">
        <h2 className="text-base font-semibold text-gray-900">Topics</h2>

        <div className="flex flex-wrap gap-2">
          <input
            className="min-w-[220px] flex-1 rounded-md border border-gray-300 px-3 py-2"
            type="text"
            placeholder="new-topic or new-topic.md"
            value={topicName}
            onChange={(event) => setTopicName(event.target.value)}
            aria-label="New topic file name"
          />
          <button
            className="rounded-md bg-blue-600 px-3 py-2 font-medium text-white disabled:cursor-not-allowed disabled:opacity-50"
            type="button"
            onClick={createTopic}
            disabled={isBusy}
          >
            Create Topic
          </button>
          <button
            className="inline-flex items-center gap-1 rounded-md border border-gray-300 bg-white px-3 py-2 font-medium text-gray-700 disabled:cursor-not-allowed disabled:opacity-50"
            type="button"
            onClick={refreshTopics}
            disabled={isBusy}
          >
            <RefreshCw size={14} />
            Refresh
          </button>
        </div>

        <div className="grid min-h-[420px] grid-cols-1 gap-3 md:grid-cols-[260px_1fr]">
          <div className="rounded-md border border-gray-200 bg-gray-50 p-2">
            {topicFiles.length === 0 ? (
              <div className="rounded-md border border-dashed border-gray-300 px-3 py-6 text-center text-gray-500">
                No topics yet. Create your first topic above.
              </div>
            ) : (
              <ul className="space-y-1" aria-label="Topic markdown files">
                {topicFiles.map((topicFile) => (
                  <li key={topicFile}>
                    <button
                      type="button"
                      className={`w-full rounded-md px-3 py-2 text-left ${
                        selectedTopicFile === topicFile
                          ? 'bg-blue-100 text-blue-800'
                          : 'hover:bg-gray-100 text-gray-700'
                      }`}
                      onClick={() => {
                        loadTopicFile(topicFile).catch((error) => {
                          setTopicsStatus(`Failed to read topic: ${error.message}`, true)
                        })
                      }}
                    >
                      {topicFile}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="flex min-h-[420px] flex-col gap-2 rounded-md border border-gray-200 p-2">
            <div className="rounded-md bg-gray-100 px-3 py-2 text-gray-700">{currentFileLabel}</div>
            <textarea
              className="min-h-[320px] flex-1 resize-y rounded-md border border-gray-300 px-3 py-2 font-mono text-[13px]"
              placeholder="Select or create a topic to edit markdown..."
              value={topicEditor}
              onChange={(event) => setTopicEditor(event.target.value)}
            />
            <button
              className="inline-flex items-center justify-center gap-1 rounded-md bg-blue-600 px-3 py-2 font-medium text-white disabled:cursor-not-allowed disabled:opacity-50"
              type="button"
              onClick={saveTopic}
              disabled={isBusy}
            >
              <Save size={14} />
              Save Topic
            </button>
          </div>
        </div>

        <div
          className={`rounded-md px-3 py-2 ${
            status.isError ? 'bg-red-50 text-red-700' : 'bg-green-50 text-green-700'
          }`}
        >
          {status.text}
        </div>
      </div>
    </div>
  )
}

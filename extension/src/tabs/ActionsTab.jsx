import { useEffect, useState, useCallback } from 'react'
import { Loader2, Search, Trash2, X, HardDriveDownload, Plus } from 'lucide-react'
import { loadStoredSettings, saveStoredSettings, sendRuntimeMessage } from '../utils/helpers'

function today() {
  return new Date().toISOString().slice(0, 10)
}

function monthAgo() {
  const d = new Date()
  d.setMonth(d.getMonth() - 1)
  return d.toISOString().slice(0, 10)
}

export default function ActionsTab() {
  const [accounts, setAccounts] = useState([])
  const [accountsError, setAccountsError] = useState('')

  // Screening state
  const [account, setAccount] = useState('')
  const [fromDate, setFromDate] = useState(monthAgo())
  const [toDate, setToDate] = useState(today())
  const [screenState, setScreenState] = useState({ isLoading: false, error: '', result: null })
  const [checked, setChecked] = useState(new Set())
  const [deleteState, setDeleteState] = useState({ isLoading: false, error: '', result: null })

  // Upload state
  const [uploadAccount, setUploadAccount] = useState('')
  const [uploadFrom, setUploadFrom] = useState(monthAgo())
  const [uploadTo, setUploadTo] = useState(today())
  const [uploadState, setUploadState] = useState({ isLoading: false, error: '', result: null })

  // Unsolicited hints
  const [hints, setHints] = useState([])
  const [newHint, setNewHint] = useState('')

  // Load accounts from Thunderbird on mount
  useEffect(() => {
    sendRuntimeMessage({ type: 'list-accounts' })
      .then((data) => {
        if (!data?.success || !data.accounts?.length) {
          setAccountsError('No mail accounts found in Thunderbird')
          return
        }
        setAccounts(data.accounts)
        setAccount(data.accounts[0])
        setUploadAccount(data.accounts[0])
      })
      .catch((err) => setAccountsError(err.message || 'Failed to load accounts'))

    loadStoredSettings().then((s) => setHints(s.unsolicitedHints || [])).catch(() => {})
  }, [])

  const saveHints = async (updated) => {
    setHints(updated)
    try {
      const s = await loadStoredSettings()
      await saveStoredSettings({ ...s, unsolicitedHints: updated })
    } catch { /* non-critical */ }
  }

  const addHint = () => {
    const trimmed = newHint.trim()
    if (!trimmed || hints.includes(trimmed)) return
    saveHints([...hints, trimmed])
    setNewHint('')
  }

  const removeHint = (i) => saveHints(hints.filter((_, idx) => idx !== i))

  const handleScreen = async () => {
    setScreenState({ isLoading: true, error: '', result: null })
    setChecked(new Set())
    setDeleteState({ isLoading: false, error: '', result: null })
    try {
      const data = await sendRuntimeMessage({
        type: 'screen-range',
        account,
        fromDate: new Date(fromDate).toISOString(),
        toDate: new Date(toDate + 'T23:59:59').toISOString(),
      })
      if (!data?.success) throw new Error(data?.error || 'Screening failed')
      const preChecked = new Set(
        (data.messages || []).reduce((acc, m, i) => { if (m.unsolicited) acc.push(i); return acc; }, [])
      )
      setChecked(preChecked)
      setScreenState({ isLoading: false, error: '', result: data })
    } catch (err) {
      setScreenState({ isLoading: false, error: err.message || String(err), result: null })
    }
  }

  const handleCloseResults = () => {
    setScreenState({ isLoading: false, error: '', result: null })
    setChecked(new Set())
    setDeleteState({ isLoading: false, error: '', result: null })
  }

  const toggleChecked = useCallback((idx) => {
    setChecked((prev) => {
      const next = new Set(prev)
      if (next.has(idx)) next.delete(idx); else next.add(idx)
      return next
    })
  }, [])

  const toggleAll = () => {
    const messages = screenState.result?.messages || []
    if (checked.size === messages.length) {
      setChecked(new Set())
    } else {
      setChecked(new Set(messages.map((_, i) => i)))
    }
  }

  const handleDelete = async () => {
    const messages = screenState.result?.messages || []
    const toDelete = [...checked].map((i) => messages[i]).filter(Boolean)
    if (!toDelete.length) return

    setDeleteState({ isLoading: true, error: '', result: null })
    try {
      const result = await sendRuntimeMessage({
        type: 'delete-by-ids',
        ids: toDelete.map((m) => m.id),
      })
      if (!result?.success) throw new Error(result?.error || 'Delete failed')

      const remaining = messages.filter((_, i) => !checked.has(i))
      setChecked(new Set())
      setScreenState((prev) => ({
        ...prev,
        result: {
          ...prev.result,
          messages: remaining,
          unsolicitedCount: remaining.filter((m) => m.unsolicited).length,
          total: remaining.length,
        },
      }))
      setDeleteState({ isLoading: false, error: '', result })
    } catch (err) {
      setDeleteState({ isLoading: false, error: err.message || String(err), result: null })
    }
  }

  const handleUpload = async () => {
    setUploadState({ isLoading: true, error: '', result: null })
    try {
      const result = await sendRuntimeMessage({
        type: 'upload-range',
        account: uploadAccount,
        fromDate: new Date(uploadFrom).toISOString(),
        toDate: new Date(uploadTo + 'T23:59:59').toISOString(),
      })
      if (result?.error) throw new Error(result.error)
      setUploadState({ isLoading: false, error: '', result })
    } catch (err) {
      setUploadState({ isLoading: false, error: err.message || String(err), result: null })
    }
  }

  const messages = screenState.result?.messages || []

  const accountSelector = (id, value, onChange) => (
    <select
      id={id}
      className="rounded-md border border-gray-300 px-2 py-2 bg-white"
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      {accounts.map((a) => <option key={a} value={a}>{a}</option>)}
    </select>
  )

  const dateRangeFields = (fromId, fromVal, setFrom, toId, toVal, setTo) => (
    <>
      <div className="flex flex-col gap-1">
        <label className="text-xs font-medium uppercase tracking-wide text-gray-500" htmlFor={fromId}>From</label>
        <input id={fromId} type="date" className="rounded-md border border-gray-300 px-2 py-2" value={fromVal} onChange={(e) => setFrom(e.target.value)} />
      </div>
      <div className="flex flex-col gap-1">
        <label className="text-xs font-medium uppercase tracking-wide text-gray-500" htmlFor={toId}>To</label>
        <input id={toId} type="date" className="rounded-md border border-gray-300 px-2 py-2" value={toVal} onChange={(e) => setTo(e.target.value)} />
      </div>
    </>
  )

  return (
    <div className="h-full overflow-auto bg-white p-4 text-sm">
      <div className="mx-auto flex max-w-4xl flex-col gap-4">

        {/* Unsolicited Email Hints */}
        <section className="rounded-md border border-gray-200 p-3">
          <h2 className="mb-1 text-base font-semibold text-gray-900">Unsolicited Email Hints</h2>
          <p className="mb-3 text-xs text-gray-500">
            Add hints to guide the AI when classifying unsolicited emails. These are included in every screening request.
          </p>
          <div className="flex flex-col gap-2">
            {hints.length === 0 && (
              <div className="text-xs text-gray-400 italic">No hints yet.</div>
            )}
            {hints.map((h, i) => (
              <div key={i} className="flex items-center gap-2 rounded border border-gray-200 bg-gray-50 px-2 py-1.5 text-xs">
                <span className="flex-1 text-gray-800">{h}</span>
                <button onClick={() => removeHint(i)} className="text-gray-400 hover:text-red-500 transition-colors">
                  <X size={12} />
                </button>
              </div>
            ))}
            <div className="flex gap-2 mt-1">
              <input
                type="text"
                value={newHint}
                onChange={(e) => setNewHint(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && addHint()}
                placeholder="e.g. Emails from recruiters are unsolicited"
                className="flex-1 rounded border border-gray-300 px-2 py-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-blue-400"
              />
              <button
                onClick={addHint}
                disabled={!newHint.trim()}
                className="flex items-center gap-1 rounded px-2 py-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-40 transition-colors"
              >
                <Plus size={12} /> Add
              </button>
            </div>
          </div>
        </section>

        {/* Historic Email Screening */}
        <section className="rounded-md border border-gray-200 p-3">
          <h2 className="mb-3 text-base font-semibold text-gray-900">Historic Email Screening</h2>
          <p className="mb-3 text-xs text-gray-500">
            Select an account and date range to scan the inbox for unsolicited emails. Results will be pre-selected for deletion — review and confirm.
          </p>

          {accountsError ? (
            <div className="rounded-md bg-red-50 px-3 py-2 text-red-700">{accountsError}</div>
          ) : (
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap gap-3 items-end">
                <div className="flex flex-col gap-1 flex-1 min-w-[180px]">
                  <label className="text-xs font-medium uppercase tracking-wide text-gray-500" htmlFor="screen-account">Account</label>
                  {accountSelector('screen-account', account, setAccount)}
                </div>
                {dateRangeFields('screen-from', fromDate, setFromDate, 'screen-to', toDate, setToDate)}
              </div>
              <button
                type="button"
                className="flex w-fit items-center gap-2 rounded-md bg-blue-600 px-3 py-2 font-medium text-white disabled:opacity-50"
                onClick={handleScreen}
                disabled={screenState.isLoading || !account}
              >
                {screenState.isLoading ? <Loader2 size={14} className="animate-spin" /> : <Search size={14} />}
                {screenState.isLoading ? 'Screening…' : 'Screen Emails'}
              </button>
            </div>
          )}
        </section>

        {/* Screen error */}
        {screenState.error && (
          <div className="rounded-md bg-red-50 px-3 py-2 text-red-700">{screenState.error}</div>
        )}

        {/* Results */}
        {screenState.result && (
          <section className="rounded-md border border-gray-200 p-3">
            <div className="mb-3 flex items-center justify-between gap-2 flex-wrap">
              <div className="flex gap-4 text-xs text-gray-500">
                <span>Total: <strong className="text-gray-800">{screenState.result.total}</strong></span>
                <span>Unsolicited: <strong className="text-red-600">{screenState.result.unsolicitedCount}</strong></span>
                <span>Selected: <strong className="text-gray-800">{checked.size}</strong></span>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  className="rounded-md border border-gray-300 px-2 py-1 text-xs text-gray-600 hover:bg-gray-50"
                  onClick={toggleAll}
                >
                  {checked.size === messages.length ? 'Deselect All' : 'Select All'}
                </button>
                <button
                  type="button"
                  className="flex items-center gap-1 rounded-md bg-red-600 px-3 py-1 text-xs font-medium text-white disabled:opacity-50"
                  onClick={handleDelete}
                  disabled={deleteState.isLoading || checked.size === 0}
                >
                  {deleteState.isLoading ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />}
                  Delete Selected ({checked.size})
                </button>
                <button
                  type="button"
                  className="flex items-center gap-1 rounded-md border border-gray-300 px-2 py-1 text-xs text-gray-600 hover:bg-gray-50"
                  onClick={handleCloseResults}
                  title="Close results"
                >
                  <X size={12} /> Close
                </button>
              </div>
            </div>

            {deleteState.error && (
              <div className="mb-2 rounded-md bg-red-50 px-3 py-2 text-xs text-red-700">{deleteState.error}</div>
            )}
            {deleteState.result && (
              <div className="mb-2 rounded-md bg-green-50 px-3 py-2 text-xs text-green-700">
                Moved {deleteState.result.deleted ?? 0} message(s) to Trash
              </div>
            )}

            {messages.length === 0 ? (
              <div className="py-4 text-center text-gray-400">No messages in this range.</div>
            ) : (
              <div className="divide-y divide-gray-100 rounded-md border border-gray-200 overflow-hidden">
                {messages.map((m, i) => (
                  <div
                    key={i}
                    className={`flex items-start gap-2 px-3 py-2 cursor-pointer hover:bg-slate-50 ${m.unsolicited ? 'bg-red-50' : ''}`}
                    onClick={() => toggleChecked(i)}
                  >
                    <input
                      type="checkbox"
                      className="mt-0.5 shrink-0"
                      checked={checked.has(i)}
                      onChange={() => toggleChecked(i)}
                      onClick={(e) => e.stopPropagation()}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-medium text-gray-800 truncate">{m.subject || '(no subject)'}</span>
                        {m.unsolicited && <span className="text-red-500 font-semibold text-xs">[unsolicited]</span>}
                      </div>
                      <div className="mt-0.5 flex gap-3 text-xs text-gray-500 flex-wrap">
                        <span>{m.author}</span>
                        <span>{m.date ? new Date(m.date).toLocaleDateString() : ''}</span>
                        {m.folderName && <span className="text-gray-400">{m.folderName}</span>}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {/* Upload to Server */}
        <section className="rounded-md border border-gray-200 p-3">
          <h2 className="mb-3 text-base font-semibold text-gray-900">Upload to Server</h2>
          <p className="mb-3 text-xs text-gray-500">
            Upload inbox and sent emails from a date range to the emailworker server. Any previously uploaded emails in this range will be overwritten.
          </p>

          {accountsError ? (
            <div className="rounded-md bg-red-50 px-3 py-2 text-red-700">{accountsError}</div>
          ) : (
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap gap-3 items-end">
                <div className="flex flex-col gap-1 flex-1 min-w-[180px]">
                  <label className="text-xs font-medium uppercase tracking-wide text-gray-500" htmlFor="upload-account">Account</label>
                  {accountSelector('upload-account', uploadAccount, setUploadAccount)}
                </div>
                {dateRangeFields('upload-from', uploadFrom, setUploadFrom, 'upload-to', uploadTo, setUploadTo)}
              </div>
              <button
                type="button"
                className="flex w-fit items-center gap-2 rounded-md bg-blue-600 px-3 py-2 font-medium text-white disabled:opacity-50"
                onClick={handleUpload}
                disabled={uploadState.isLoading || !uploadAccount}
              >
                {uploadState.isLoading ? <Loader2 size={14} className="animate-spin" /> : <HardDriveDownload size={14} />}
                {uploadState.isLoading ? 'Uploading…' : 'Upload to Server'}
              </button>

              {uploadState.error && (
                <div className="rounded-md bg-red-50 px-3 py-2 text-xs text-red-700">{uploadState.error}</div>
              )}
              {uploadState.result && (
                <div className="rounded-md bg-green-50 px-3 py-2 text-xs text-green-700">
                  Done — {uploadState.result.saved} saved, {uploadState.result.skipped} skipped, {uploadState.result.failed} failed
                  {' '}(of {uploadState.result.total} total)
                </div>
              )}
            </div>
          )}
        </section>

      </div>
    </div>
  )
}

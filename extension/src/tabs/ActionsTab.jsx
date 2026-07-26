import { useEffect, useState, useCallback } from 'react'
import { Loader2, Search, Trash2, X, HardDriveDownload, Plus, Paperclip, CheckCircle2, MinusCircle, AlertCircle } from 'lucide-react'
import { loadStoredSettings, saveStoredSettings, ensureWsConnected } from '../utils/helpers'

const API_BASE = 'http://127.0.0.1:8787'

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

  // Shared account + date range for both sections
  const [account, setAccount] = useState('')
  const [fromDate, setFromDate] = useState(monthAgo())
  const [toDate, setToDate] = useState(today())

  // Screening state
  const [screenState, setScreenState] = useState({ isLoading: false, error: '', result: null })
  const [checked, setChecked] = useState(new Set())
  const [deleteState, setDeleteState] = useState({ isLoading: false, error: '', result: null })

  // Vault save state (uses its own account/date range)
  const [vaultAccount, setVaultAccount] = useState('')
  const [vaultFrom, setVaultFrom] = useState(monthAgo())
  const [vaultTo, setVaultTo] = useState(today())
  const [vaultState, setVaultState] = useState({ isLoading: false, error: '', result: null })

  // Attachment batch processing state
  const [attAccount, setAttAccount] = useState('')
  const [attFrom, setAttFrom] = useState(monthAgo())
  const [attTo, setAttTo] = useState(today())
  const [attBatchState, setAttBatchState] = useState({
    status: 'idle', // idle | starting | running | complete | error
    jobId: null, total: 0, items: [], copied: 0, skipped: 0, failed: 0, error: ''
  })

  // Unsolicited hints
  const [hints, setHints] = useState([])
  const [newHint, setNewHint] = useState('')

  // Load accounts on mount
  useEffect(() => {
    fetch(`${API_BASE}/api/gloda/accounts`)
      .then((r) => r.json())
      .then((data) => {
        if (!data.success || !data.accounts?.length) {
          setAccountsError('No IMAP accounts found in Gloda index')
          return
        }
        setAccounts(data.accounts)
        setAccount(data.accounts[0])
        setVaultAccount(data.accounts[0])
        setAttAccount(data.accounts[0])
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
      const resp = await fetch(`${API_BASE}/api/gloda/unsolicited-range`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          account,
          fromDate: new Date(fromDate).toISOString(),
          toDate: new Date(toDate + 'T23:59:59').toISOString(),
          hints,
        }),
      })
      const data = await resp.json()
      if (!data.success) throw new Error(data.error)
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
      const runtimeApi = globalThis.messenger?.runtime || globalThis.browser?.runtime
      if (!runtimeApi?.sendMessage) throw new Error('Thunderbird runtime messaging API is unavailable')

      const result = await runtimeApi.sendMessage({
        type: 'delete-messages',
        messages: toDelete.map((m) => ({ subject: m.subject, date: m.date })),
      })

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

  const handleVaultSave = async () => {
    setVaultState({ isLoading: true, error: '', result: null })
    try {
      const runtimeApi = globalThis.messenger?.runtime || globalThis.browser?.runtime
      if (!runtimeApi?.sendMessage) throw new Error('Thunderbird runtime messaging API is unavailable')

      const result = await runtimeApi.sendMessage({
        type: 'download-emails-range',
        account: vaultAccount,
        fromDate: new Date(vaultFrom).toISOString(),
        toDate: new Date(vaultTo + 'T23:59:59').toISOString(),
      })

      if (result?.error) throw new Error(result.error)
      setVaultState({ isLoading: false, error: '', result })
    } catch (err) {
      setVaultState({ isLoading: false, error: err.message || String(err), result: null })
    }
  }

  const handleProcessAttachments = async () => {
    setAttBatchState({ status: 'starting', jobId: null, total: 0, items: [], copied: 0, skipped: 0, failed: 0, error: '' })
    try {
      await ensureWsConnected((msg) => {
        if (!msg || typeof msg !== 'object') return
        if (msg.type === 'attachment-batch-start') {
          setAttBatchState((prev) => ({ ...prev, status: 'running', total: msg.total }))
        } else if (msg.type === 'attachment-batch-progress') {
          setAttBatchState((prev) => ({
            ...prev,
            items: [...prev.items, { fileName: msg.fileName, result: msg.result, error: msg.error }],
          }))
        } else if (msg.type === 'attachment-batch-complete') {
          setAttBatchState((prev) => ({
            ...prev,
            status: 'complete',
            copied: Number(msg.copied || 0),
            skipped: Number(msg.skipped || 0),
            failed: Number(msg.failed || 0),
          }))
        }
      })

      const resp = await fetch(`${API_BASE}/api/docling/process-vault-attachments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accountEmail: attAccount,
          fromDate: new Date(attFrom).toISOString(),
          toDate: new Date(attTo + 'T23:59:59').toISOString(),
        }),
      })
      const data = await resp.json()
      if (!data.success) throw new Error(data.error)

      if (data.total === 0) {
        setAttBatchState((prev) => ({ ...prev, status: 'complete', total: 0, copied: 0, skipped: 0, failed: 0 }))
      } else {
        setAttBatchState((prev) => ({ ...prev, jobId: data.jobId, total: data.total }))
      }
    } catch (err) {
      setAttBatchState({ status: 'error', jobId: null, total: 0, items: [], copied: 0, skipped: 0, failed: 0, error: err.message || String(err) })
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
            Add hints to guide the AI when classifying unsolicited emails. These are included in every screening prompt.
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
            Select an account and date range to scan for unsolicited emails. Results will be pre-selected for deletion — review and confirm.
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
                Deleted {deleteState.result.deleted?.length ?? 0} message(s)
                {deleteState.result.notFound?.length > 0 && ` · ${deleteState.result.notFound.length} not found`}
                {deleteState.result.errors?.length > 0 && ` · ${deleteState.result.errors.length} error(s)`}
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

        {/* Save to Document Vault */}
        <section className="rounded-md border border-gray-200 p-3">
          <h2 className="mb-3 text-base font-semibold text-gray-900">Save to Document Vault</h2>
          <p className="mb-3 text-xs text-gray-500">
            Download emails from a date range into the document vault. Any previously saved emails in this range will be overwritten.
          </p>

          {accountsError ? (
            <div className="rounded-md bg-red-50 px-3 py-2 text-red-700">{accountsError}</div>
          ) : (
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap gap-3 items-end">
                <div className="flex flex-col gap-1 flex-1 min-w-[180px]">
                  <label className="text-xs font-medium uppercase tracking-wide text-gray-500" htmlFor="vault-account">Account</label>
                  {accountSelector('vault-account', vaultAccount, setVaultAccount)}
                </div>
                {dateRangeFields('vault-from', vaultFrom, setVaultFrom, 'vault-to', vaultTo, setVaultTo)}
              </div>
              <button
                type="button"
                className="flex w-fit items-center gap-2 rounded-md bg-blue-600 px-3 py-2 font-medium text-white disabled:opacity-50"
                onClick={handleVaultSave}
                disabled={vaultState.isLoading || !vaultAccount}
              >
                {vaultState.isLoading ? <Loader2 size={14} className="animate-spin" /> : <HardDriveDownload size={14} />}
                {vaultState.isLoading ? 'Saving…' : 'Save to Vault'}
              </button>

              {vaultState.error && (
                <div className="rounded-md bg-red-50 px-3 py-2 text-xs text-red-700">{vaultState.error}</div>
              )}
              {vaultState.result && (
                <div className="rounded-md bg-green-50 px-3 py-2 text-xs text-green-700">
                  Done — {vaultState.result.saved} saved, {vaultState.result.skipped} skipped, {vaultState.result.failed} failed
                  {' '}(of {vaultState.result.total} total)
                </div>
              )}
            </div>
          )}
        </section>

        {/* Process Email Attachments */}
        <section className="rounded-md border border-gray-200 p-3">
          <h2 className="mb-3 text-base font-semibold text-gray-900">Process Email Attachments</h2>
          <p className="mb-3 text-xs text-gray-500">
            Scan saved vault emails for a date range and run PDF/Word attachments through the document pipeline.
            Already-processed files are skipped automatically.
          </p>

          {accountsError ? (
            <div className="rounded-md bg-red-50 px-3 py-2 text-red-700">{accountsError}</div>
          ) : (
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap gap-3 items-end">
                <div className="flex flex-col gap-1 flex-1 min-w-[180px]">
                  <label className="text-xs font-medium uppercase tracking-wide text-gray-500" htmlFor="att-account">Account</label>
                  {accountSelector('att-account', attAccount, setAttAccount)}
                </div>
                {dateRangeFields('att-from', attFrom, setAttFrom, 'att-to', attTo, setAttTo)}
              </div>

              <button
                type="button"
                className="flex w-fit items-center gap-2 rounded-md bg-indigo-600 px-3 py-2 font-medium text-white disabled:opacity-50"
                onClick={handleProcessAttachments}
                disabled={attBatchState.status === 'starting' || attBatchState.status === 'running' || !attAccount}
              >
                {attBatchState.status === 'starting' || attBatchState.status === 'running'
                  ? <Loader2 size={14} className="animate-spin" />
                  : <Paperclip size={14} />}
                {attBatchState.status === 'starting'
                  ? 'Starting…'
                  : attBatchState.status === 'running'
                    ? `Processing ${attBatchState.items.length} of ${attBatchState.total}…`
                    : 'Process Attachments'}
              </button>

              {attBatchState.error && (
                <div className="rounded-md bg-red-50 px-3 py-2 text-xs text-red-700">{attBatchState.error}</div>
              )}

              {(attBatchState.status === 'complete' || attBatchState.status === 'running') && attBatchState.items.length === 0 && attBatchState.total === 0 && (
                <div className="rounded-md bg-gray-50 px-3 py-2 text-xs text-gray-500">No eligible PDF or Word attachments found in this date range.</div>
              )}

              {attBatchState.status === 'complete' && attBatchState.total > 0 && (
                <div className="rounded-md bg-green-50 px-3 py-2 text-xs text-green-700">
                  Done — {attBatchState.copied} copied, {attBatchState.skipped} skipped, {attBatchState.failed} failed
                </div>
              )}

              {attBatchState.items.length > 0 && (
                <div className="max-h-56 overflow-y-auto divide-y divide-gray-100 rounded-md border border-gray-200 text-xs">
                  {attBatchState.items.map((item, i) => (
                    <div
                      key={i}
                      className={`flex items-start gap-2 px-3 py-2 ${
                        item.error ? 'bg-red-50' : item.result?.skipped ? 'bg-gray-50' : 'bg-green-50'
                      }`}
                    >
                      {item.error
                        ? <AlertCircle size={12} className="mt-0.5 shrink-0 text-red-500" />
                        : item.result?.skipped
                          ? <MinusCircle size={12} className="mt-0.5 shrink-0 text-gray-400" />
                          : <CheckCircle2 size={12} className="mt-0.5 shrink-0 text-green-600" />}
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium text-gray-700">{item.fileName}</div>
                        {item.error && <div className="text-red-600 break-words">{item.error}</div>}
                        {!item.error && item.result?.skipped && <div className="text-gray-400">Already processed — skipped</div>}
                        {!item.error && !item.result?.skipped && item.result?.rawFileName && (
                          <div className="truncate text-green-700">→ {item.result.rawFileName}</div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>

      </div>
    </div>
  )
}

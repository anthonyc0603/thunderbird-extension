import { useState, useCallback, useRef } from 'react'
import { Loader2, Inbox, Trash2, PlayCircle, StopCircle } from 'lucide-react'

const ACCOUNT_HINT = 'setl.io'
const API_BASE = 'http://127.0.0.1:8787'

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]

function generateMonths(count = 24) {
  const months = []
  const now = new Date()
  for (let i = 0; i < count; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1)
    months.push({ year: d.getFullYear(), month: d.getMonth() + 1 })
  }
  return months
}

const MONTHS = generateMonths()

// Auto-run range: August 2025 → January 2020 (backwards)
function generateAutoRunMonths() {
  const months = []
  let year = 2025
  let month = 8
  while (year > 2020 || (year === 2020 && month >= 1)) {
    months.push({ year, month })
    month -= 1
    if (month === 0) { month = 12; year -= 1 }
  }
  return months
}
const AUTO_RUN_MONTHS = generateAutoRunMonths()

export default function SetlTab() {
  const [selectedIdx, setSelectedIdx] = useState(0)
  const [scanState, setScanState] = useState({ isLoading: false, error: '', result: null })
  const [checked, setChecked] = useState(new Set())
  const [deleteState, setDeleteState] = useState({ isLoading: false, error: '', result: null })
  const [autoState, setAutoState] = useState({
    isRunning: false,
    currentLabel: '',
    progress: 0,
    total: AUTO_RUN_MONTHS.length,
    log: [],
    error: '',
  })
  const abortRef = useRef(false)

  const getSetlAccount = async () => {
    const resp = await fetch(`${API_BASE}/api/gloda/accounts`)
    const data = await resp.json()
    if (!data.success || !data.accounts?.length) {
      throw new Error('No IMAP accounts found in Gloda index')
    }
    const acct = data.accounts.find((a) => a.toLowerCase().includes(ACCOUNT_HINT))
    if (!acct) {
      throw new Error(`No ${ACCOUNT_HINT} account found — is Thunderbird running and Gloda indexed?`)
    }
    return acct
  }

  const handleMonthChange = (idx) => {
    setSelectedIdx(idx)
    setScanState({ isLoading: false, error: '', result: null })
    setChecked(new Set())
    setDeleteState({ isLoading: false, error: '', result: null })
  }

  const handleScan = async () => {
    setScanState({ isLoading: true, error: '', result: null })
    setChecked(new Set())
    setDeleteState({ isLoading: false, error: '', result: null })
    try {
      const account = await getSetlAccount()
      const { year, month } = MONTHS[selectedIdx]
      const resp = await fetch(`${API_BASE}/api/gloda/unsolicited-month`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ account, year, month }),
      })
      const data = await resp.json()
      if (!data.success) throw new Error(data.error)
      const preChecked = new Set(
        data.messages.reduce((acc, m, i) => { if (m.unsolicited) acc.push(i); return acc; }, [])
      )
      setChecked(preChecked)
      setScanState({ isLoading: false, error: '', result: data })
    } catch (error) {
      setScanState({ isLoading: false, error: error.message || String(error), result: null })
    }
  }

  const handleAutoRun = async () => {
    abortRef.current = false
    setAutoState({
      isRunning: true,
      currentLabel: '',
      progress: 0,
      total: AUTO_RUN_MONTHS.length,
      log: [],
      error: '',
    })

    let account
    try {
      account = await getSetlAccount()
    } catch (err) {
      setAutoState((prev) => ({ ...prev, isRunning: false, error: err.message || String(err) }))
      return
    }

    const runtimeApi = globalThis.messenger?.runtime || globalThis.browser?.runtime

    for (let i = 0; i < AUTO_RUN_MONTHS.length; i++) {
      if (abortRef.current) {
        setAutoState((prev) => ({ ...prev, isRunning: false, currentLabel: '', error: 'Stopped by user.' }))
        return
      }

      const { year, month } = AUTO_RUN_MONTHS[i]
      const label = `${MONTH_NAMES[month - 1]} ${year}`
      setAutoState((prev) => ({ ...prev, currentLabel: label, progress: i }))

      let messages = []
      try {
        const resp = await fetch(`${API_BASE}/api/gloda/unsolicited-month`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ account, year, month }),
        })
        const data = await resp.json()
        if (!data.success) throw new Error(data.error)
        messages = (data.messages || []).filter((m) => m.unsolicited)
      } catch (err) {
        const msg = `${label}: scan failed — ${err.message || String(err)}`
        setAutoState((prev) => ({ ...prev, log: [...prev.log, { label, status: 'error', detail: msg }] }))
        continue
      }

      if (messages.length === 0) {
        setAutoState((prev) => ({
          ...prev,
          log: [...prev.log, { label, status: 'ok', detail: `${label}: 0 unsolicited` }],
        }))
        continue
      }

      try {
        if (!runtimeApi?.sendMessage) throw new Error('Thunderbird runtime API unavailable')
        const result = await runtimeApi.sendMessage({
          type: 'delete-messages',
          messages: messages.map((m) => ({ subject: m.subject, date: m.date })),
        })
        const deleted = result?.deleted?.length ?? 0
        setAutoState((prev) => ({
          ...prev,
          log: [...prev.log, { label, status: 'deleted', detail: `${label}: deleted ${deleted} of ${messages.length} unsolicited` }],
        }))
      } catch (err) {
        setAutoState((prev) => ({
          ...prev,
          log: [...prev.log, { label, status: 'error', detail: `${label}: delete failed — ${err.message || String(err)}` }],
        }))
      }
    }

    setAutoState((prev) => ({
      ...prev,
      isRunning: false,
      currentLabel: '',
      progress: AUTO_RUN_MONTHS.length,
    }))
  }

  const handleStopAuto = () => {
    abortRef.current = true
  }

  const toggleChecked = useCallback((idx) => {
    setChecked((prev) => {
      const next = new Set(prev)
      if (next.has(idx)) next.delete(idx)
      else next.add(idx)
      return next
    })
  }, [])

  const handleDeleteSelected = async () => {
    const messages = scanState.result?.messages ?? []
    const toDelete = [...checked].map((i) => messages[i]).filter(Boolean)
    if (toDelete.length === 0) return

    setDeleteState({ isLoading: true, error: '', result: null })
    try {
      const runtimeApi = globalThis.messenger?.runtime || globalThis.browser?.runtime
      if (!runtimeApi?.sendMessage) throw new Error('Thunderbird runtime API unavailable')
      const result = await runtimeApi.sendMessage({
        type: 'delete-messages',
        messages: toDelete.map((m) => ({ subject: m.subject, date: m.date })),
      })
      setDeleteState({ isLoading: false, error: '', result })
      const deletedSubjects = new Set((result.deleted || []).map((s) => s.toLowerCase()))
      setScanState((prev) => {
        if (!prev.result) return prev
        const remaining = prev.result.messages.filter(
          (m) => !deletedSubjects.has(String(m.subject || '').toLowerCase())
        )
        return {
          ...prev,
          result: {
            ...prev.result,
            messages: remaining,
            unsolicitedCount: remaining.filter((m) => m.unsolicited).length,
            total: remaining.length,
          },
        }
      })
      setChecked(new Set())
    } catch (error) {
      setDeleteState({ isLoading: false, error: error.message || String(error), result: null })
    }
  }

  const { year, month } = MONTHS[selectedIdx]
  const monthLabel = `${MONTH_NAMES[month - 1]} ${year}`

  return (
    <div className="p-3 flex flex-col gap-3 h-full overflow-y-auto">

      <div className="text-xs font-semibold uppercase tracking-wide text-slate-600">
        Unsolicited Emails — anthony.culligan@setl.io
      </div>

      {/* Month selector */}
      <div className="flex flex-col gap-1">
        <label className="text-xs text-slate-500">Calendar month</label>
        <select
          value={selectedIdx}
          onChange={(e) => handleMonthChange(Number(e.target.value))}
          className="rounded-lg border border-slate-300 px-2 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-blue-400 bg-white"
        >
          {MONTHS.map((m, i) => (
            <option key={i} value={i}>
              {MONTH_NAMES[m.month - 1]} {m.year}
            </option>
          ))}
        </select>
      </div>

      {/* Scan button */}
      <button
        onClick={handleScan}
        disabled={scanState.isLoading}
        className={`px-3 py-2 rounded-lg text-sm font-medium transition-colors flex items-center justify-center gap-2 ${
          scanState.isLoading
            ? 'bg-slate-300 text-slate-600 cursor-not-allowed'
            : 'bg-blue-700 text-white hover:bg-blue-800'
        }`}
      >
        {scanState.isLoading ? (
          <><Loader2 size={16} className="animate-spin" />Classifying {monthLabel}…</>
        ) : (
          <><Inbox size={16} />Find Unsolicited — {monthLabel}</>
        )}
      </button>

      {scanState.error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {scanState.error}
        </div>
      )}

      {scanState.result && (
        <div className="flex flex-col gap-2">
          <div className="text-xs text-slate-600 flex gap-3">
            <span>Total: <strong>{scanState.result.total}</strong></span>
            <span>Unsolicited: <strong>{scanState.result.unsolicitedCount}</strong></span>
            {checked.size > 0 && (
              <span className="text-red-600">Selected: <strong>{checked.size}</strong></span>
            )}
          </div>

          {scanState.result.messages.length === 0 ? (
            <div className="text-sm text-slate-500 px-1">No emails found for {monthLabel}.</div>
          ) : (
            <div className="rounded-lg border border-slate-200 bg-white divide-y divide-slate-100 overflow-y-auto max-h-80">
              {scanState.result.messages.map((m, i) => (
                <label
                  key={m.glodaId ?? i}
                  className={`flex items-start gap-2 px-3 py-2 cursor-pointer hover:bg-slate-50 ${m.unsolicited ? 'bg-red-50' : ''}`}
                >
                  <input
                    type="checkbox"
                    className="mt-0.5 flex-shrink-0 accent-red-600"
                    checked={checked.has(i)}
                    onChange={() => toggleChecked(i)}
                  />
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium text-slate-900 truncate">
                      {m.subject || '(no subject)'}
                    </div>
                    <div className="text-xs text-slate-500 truncate">
                      {m.author} · {m.date ? new Date(m.date).toLocaleDateString() : ''} · {m.folderName}
                      {m.unsolicited && (
                        <span className="ml-1 text-red-500 font-semibold">[unsolicited]</span>
                      )}
                    </div>
                  </div>
                </label>
              ))}
            </div>
          )}

          {checked.size > 0 && (
            <button
              onClick={handleDeleteSelected}
              disabled={deleteState.isLoading}
              className={`px-3 py-2 rounded-lg text-sm font-medium transition-colors flex items-center justify-center gap-2 ${
                deleteState.isLoading
                  ? 'bg-slate-300 text-slate-600 cursor-not-allowed'
                  : 'bg-red-600 text-white hover:bg-red-700'
              }`}
            >
              {deleteState.isLoading ? (
                <><Loader2 size={16} className="animate-spin" />Deleting…</>
              ) : (
                <><Trash2 size={16} />Delete {checked.size} selected email{checked.size !== 1 ? 's' : ''}</>
              )}
            </button>
          )}

          {deleteState.error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              {deleteState.error}
            </div>
          )}
          {deleteState.result && (
            <div className="rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-xs text-green-800 flex flex-col gap-1">
              <div>Deleted: <strong>{deleteState.result.deleted?.length ?? 0}</strong></div>
              {deleteState.result.notFound?.length > 0 && (
                <div className="text-amber-700">Not found: {deleteState.result.notFound.join(', ')}</div>
              )}
              {deleteState.result.errors?.length > 0 && (
                <div className="text-red-700 flex flex-col gap-1">
                  {deleteState.result.errors.map((e, i) => (
                    <div key={i}><span className="font-semibold">{e.subject}:</span> {e.error}</div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
      {/* Auto-run section */}
      <div className="border-t border-slate-200 pt-3 flex flex-col gap-2">
        <div className="text-xs font-semibold uppercase tracking-wide text-slate-600">
          Auto-Delete Aug 2025 → Jan 2020
        </div>

        {!autoState.isRunning ? (
          <button
            onClick={handleAutoRun}
            disabled={scanState.isLoading}
            className="px-3 py-2 rounded-lg text-sm font-medium bg-amber-600 text-white hover:bg-amber-700 transition-colors flex items-center justify-center gap-2 disabled:bg-slate-300 disabled:text-slate-600 disabled:cursor-not-allowed"
          >
            <PlayCircle size={16} />
            Run Auto-Delete (Aug 2025 → Jan 2020)
          </button>
        ) : (
          <button
            onClick={handleStopAuto}
            className="px-3 py-2 rounded-lg text-sm font-medium bg-slate-600 text-white hover:bg-slate-700 transition-colors flex items-center justify-center gap-2"
          >
            <StopCircle size={16} />
            Stop
          </button>
        )}

        {(autoState.isRunning || autoState.progress > 0 || autoState.log.length > 0 || autoState.error) && (
          <div className="flex flex-col gap-1">
            {autoState.isRunning && (
              <div className="flex items-center gap-2 text-sm text-slate-700">
                <Loader2 size={14} className="animate-spin" />
                <span>
                  {autoState.currentLabel} ({autoState.progress + 1} / {autoState.total})
                </span>
              </div>
            )}
            {!autoState.isRunning && autoState.progress > 0 && (
              <div className="text-xs text-slate-500">
                Completed {autoState.progress} / {autoState.total} months
              </div>
            )}
            {autoState.error && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                {autoState.error}
              </div>
            )}
            {autoState.log.length > 0 && (
              <div className="rounded-lg border border-slate-200 bg-white divide-y divide-slate-100 overflow-y-auto max-h-48 text-xs">
                {[...autoState.log].reverse().map((entry, i) => (
                  <div
                    key={i}
                    className={`px-3 py-1.5 ${
                      entry.status === 'error'
                        ? 'text-red-700 bg-red-50'
                        : entry.status === 'deleted'
                        ? 'text-green-800 bg-green-50'
                        : 'text-slate-500'
                    }`}
                  >
                    {entry.detail}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

    </div>
  )
}

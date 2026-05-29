import { useState, useCallback } from 'react'
import { Loader2, Search, RefreshCw, Inbox, Trash2, Download, HardDriveDownload, DatabaseZap } from 'lucide-react'
import { performEmailSearch } from '../utils/helpers'

export default function DebugTab() {
  const [searchFilter, setSearchFilter] = useState('')
  const [searchMode, setSearchMode] = useState('gloda')
  const [searchState, setSearchState] = useState({ isLoading: false, error: '', result: null })
  const [latestEmailState, setLatestEmailState] = useState({ isLoading: false, error: '', result: null })
  const [unsavedState, setUnsavedState] = useState({ isLoading: false, error: '', result: null })
  // checked: Set of indices that are ticked for deletion
  const [checked, setChecked] = useState(new Set())
  const [deleteState, setDeleteState] = useState({ isLoading: false, error: '', result: null })
  const [downloadState, setDownloadState] = useState({ isLoading: false, error: '', result: null })
  const [fullDownloadState, setFullDownloadState] = useState({ isLoading: false, error: '', result: null })
  const [vaultIndexState, setVaultIndexState] = useState({ isLoading: false, error: '', result: null })
  const [vaultQuery, setVaultQuery] = useState('')
  const [vaultSearchState, setVaultSearchState] = useState({ isLoading: false, error: '', result: null })

  const getYahooAccount = async () => {
    const accountsResp = await fetch('http://127.0.0.1:8787/api/gloda/accounts')
    const accountsData = await accountsResp.json()
    if (!accountsData.success || !accountsData.accounts?.length) {
      throw new Error('No IMAP accounts found in Gloda index')
    }
    return accountsData.accounts.find((a) => a.toLowerCase().includes('yahoo'))
      ?? accountsData.accounts[0]
  }

  const handleFetchLatestEmail = async () => {
    setLatestEmailState({ isLoading: true, error: '', result: null })
    try {
      const yahooAccount = await getYahooAccount()
      const resp = await fetch('http://127.0.0.1:8787/api/saved-email/latest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ account: yahooAccount }),
      })
      const data = await resp.json()
      if (!data.success) throw new Error(data.error)
      setLatestEmailState({ isLoading: false, error: '', result: data })
    } catch (error) {
      setLatestEmailState({ isLoading: false, error: error.message || String(error), result: null })
    }
  }

  const handleFetchUnsaved = async () => {
    setUnsavedState({ isLoading: true, error: '', result: null })
    setChecked(new Set())
    setDeleteState({ isLoading: false, error: '', result: null })
    setDownloadState({ isLoading: false, error: '', result: null })
    try {
      const yahooAccount = await getYahooAccount()
      const resp = await fetch('http://127.0.0.1:8787/api/saved-email/unsaved', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ account: yahooAccount }),
      })
      const data = await resp.json()
      if (!data.success) throw new Error(data.error)
      // Pre-tick all messages classified as unsolicited
      const preChecked = new Set(
        data.messages.reduce((acc, m, i) => { if (m.unsolicited) acc.push(i); return acc; }, [])
      )
      setChecked(preChecked)
      setUnsavedState({ isLoading: false, error: '', result: data })
    } catch (error) {
      setUnsavedState({ isLoading: false, error: error.message || String(error), result: null })
    }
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
    const messages = unsavedState.result?.messages ?? []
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
      // Remove successfully deleted rows from the list
      const deletedSubjects = new Set((result.deleted || []).map((s) => s.toLowerCase()))
      setUnsavedState((prev) => {
        if (!prev.result) return prev
        const remaining = prev.result.messages.filter(
          (m) => !deletedSubjects.has(String(m.subject || '').toLowerCase())
        )
        return { ...prev, result: { ...prev.result, messages: remaining, unsolicitedCount: remaining.filter((m) => m.unsolicited).length, totalSince: remaining.length } }
      })
      setChecked(new Set())
    } catch (error) {
      setDeleteState({ isLoading: false, error: error.message || String(error), result: null })
    }
  }

  const handleDownload = async () => {
    const messages = unsavedState.result?.messages ?? []
    if (messages.length === 0) return
    setDownloadState({ isLoading: true, error: '', result: null })
    try {
      const yahooAccount = await getYahooAccount()
      const runtimeApi = globalThis.messenger?.runtime || globalThis.browser?.runtime
      if (!runtimeApi?.sendMessage) throw new Error('Thunderbird runtime API unavailable')
      const result = await runtimeApi.sendMessage({
        type: 'download-emails',
        account: yahooAccount,
        messages: messages.map((m) => ({ subject: m.subject, date: m.date })),
      })
      setDownloadState({ isLoading: false, error: '', result })
    } catch (error) {
      setDownloadState({ isLoading: false, error: error.message || String(error), result: null })
    }
  }

  const handleFullDownload = async () => {
    setFullDownloadState({ isLoading: true, error: '', result: null })
    try {
      const yahooAccount = await getYahooAccount()
      const runtimeApi = globalThis.messenger?.runtime || globalThis.browser?.runtime
      if (!runtimeApi?.sendMessage) throw new Error('Thunderbird runtime API unavailable')
      const result = await runtimeApi.sendMessage({
        type: 'download-all-emails',
        account: yahooAccount,
      })
      if (result?.error) throw new Error(result.error)
      setFullDownloadState({ isLoading: false, error: '', result })
    } catch (error) {
      setFullDownloadState({ isLoading: false, error: error.message || String(error), result: null })
    }
  }

  const [vaultAccount, setVaultAccount] = useState('')

  const handleVaultIndex = async () => {
    setVaultIndexState({ isLoading: true, error: '', result: null })
    try {
      const yahooAccount = await getYahooAccount()
      const resp = await fetch('http://127.0.0.1:8787/api/vault/index', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ account: yahooAccount }),
      })
      const data = await resp.json()
      if (!data.success) throw new Error(data.error)
      setVaultIndexState({ isLoading: false, error: '', result: data })
    } catch (error) {
      setVaultIndexState({ isLoading: false, error: error.message || String(error), result: null })
    }
  }

  const [vaultExpandedHit, setVaultExpandedHit] = useState(null) // { fileName, record } | null
  const [vaultExpandLoading, setVaultExpandLoading] = useState(false)

  const handleHitClick = async (hit, account) => {
    if (vaultExpandedHit?.fileName === hit.fileName) {
      setVaultExpandedHit(null)
      return
    }
    setVaultExpandLoading(true)
    try {
      const resp = await fetch(`http://127.0.0.1:8787/api/vault/email?account=${encodeURIComponent(account)}&file=${encodeURIComponent(hit.fileName)}`)
      if (!resp.ok) throw new Error(`Server returned ${resp.status} — try restarting the local server`)
      const data = await resp.json()
      if (!data.success) throw new Error(data.error)
      setVaultExpandedHit({ fileName: hit.fileName, record: data.record })
    } catch (e) {
      setVaultExpandedHit({ fileName: hit.fileName, record: null, error: e.message })
    } finally {
      setVaultExpandLoading(false)
    }
  }

  const handleVaultSearch = async () => {
    const q = vaultQuery.trim()
    if (!q) return
    setVaultSearchState({ isLoading: true, error: '', result: null })
    setVaultExpandedHit(null)
    try {
      const account = await getYahooAccount()
      setVaultAccount(account)
      const resp = await fetch('http://127.0.0.1:8787/api/vault/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: q }),
      })
      const data = await resp.json()
      if (!data.success) throw new Error(data.error)
      setVaultSearchState({ isLoading: false, error: '', result: data })
    } catch (error) {
      setVaultSearchState({ isLoading: false, error: error.message || String(error), result: null })
    }
  }

  const handleSearch = async () => {
    const normalizedFilter = searchFilter.trim()

    if (!normalizedFilter) {
      setSearchState({ isLoading: false, error: 'Enter a search term first.', result: null })
      return
    }

    setSearchState({ isLoading: true, error: '', result: null })

    try {
      let result
      if (searchMode === 'gloda') {
        const resp = await fetch('http://127.0.0.1:8787/api/gloda/search', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ filter: normalizedFilter, mode: 'fullText' }),
        })
        result = await resp.json()
      } else {
        result = await performEmailSearch(normalizedFilter, searchMode)
      }
      setSearchState({ isLoading: false, error: '', result })
    } catch (error) {
      setSearchState({ isLoading: false, error: error.message || String(error), result: null })
    }
  }

  return (
    <div className="p-3 flex flex-col gap-3 h-full overflow-y-auto">

      {/* Latest saved email section */}
      <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 flex flex-col gap-2">
        <div className="text-xs font-semibold uppercase tracking-wide text-slate-600">
          Latest Saved Email
        </div>
        <button
          className={`px-3 py-2 rounded-lg text-sm font-medium transition-colors flex items-center justify-center gap-2 ${
            latestEmailState.isLoading
              ? 'bg-slate-300 text-slate-600 cursor-not-allowed'
              : 'bg-slate-900 text-white hover:bg-slate-800'
          }`}
          onClick={handleFetchLatestEmail}
          disabled={latestEmailState.isLoading}
        >
          {latestEmailState.isLoading ? (
            <><Loader2 size={16} className="animate-spin" />Loading...</>
          ) : (
            <><RefreshCw size={16} />Fetch Latest Saved Email</>
          )}
        </button>
        {latestEmailState.error && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            {latestEmailState.error}
          </div>
        )}
        {latestEmailState.result && (
          <div className="rounded-lg border border-slate-200 bg-white divide-y divide-slate-200 text-sm">
            <div className="px-3 py-2 flex flex-col gap-1 text-slate-700">
              <div><span className="font-semibold">Account:</span> {latestEmailState.result.account}</div>
              <div><span className="font-semibold">File:</span> {latestEmailState.result.fileName}</div>
              <div><span className="font-semibold">Modified:</span> {new Date(latestEmailState.result.modifiedAt).toLocaleString()}</div>
              <div><span className="font-semibold">Total .eml files:</span> {latestEmailState.result.totalEmlFiles}</div>
            </div>
            <div className="px-3 py-2 flex flex-col gap-1 text-slate-700">
              <div><span className="font-semibold">Subject:</span> {latestEmailState.result.subject || '(none)'}</div>
              <div><span className="font-semibold">From:</span> {latestEmailState.result.from || '(none)'}</div>
              <div><span className="font-semibold">To:</span> {latestEmailState.result.to || '(none)'}</div>
              <div><span className="font-semibold">Date:</span> {latestEmailState.result.date || '(none)'}</div>
            </div>
            {latestEmailState.result.snippet && (
              <div className="px-3 py-2">
                <div className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1">Snippet</div>
                <p className="text-xs text-slate-600 whitespace-pre-wrap break-words">{latestEmailState.result.snippet}</p>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Unsaved emails section */}
      <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 flex flex-col gap-2">
        <div className="text-xs font-semibold uppercase tracking-wide text-slate-600">
          Unsolicited Emails Since Last Save
        </div>
        <button
          className={`px-3 py-2 rounded-lg text-sm font-medium transition-colors flex items-center justify-center gap-2 ${
            unsavedState.isLoading
              ? 'bg-slate-300 text-slate-600 cursor-not-allowed'
              : 'bg-blue-700 text-white hover:bg-blue-800'
          }`}
          onClick={handleFetchUnsaved}
          disabled={unsavedState.isLoading}
        >
          {unsavedState.isLoading ? (
            <><Loader2 size={16} className="animate-spin" />Classifying with Gemini...</>
          ) : (
            <><Inbox size={16} />Find Unsolicited Emails</>
          )}
        </button>
        {unsavedState.error && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            {unsavedState.error}
          </div>
        )}
        {unsavedState.result && (
          <div className="flex flex-col gap-2">
            <div className="text-xs text-slate-600 flex gap-3">
              <span>Since: <strong>{new Date(unsavedState.result.since).toLocaleDateString()}</strong></span>
              <span>Total: <strong>{unsavedState.result.totalSince}</strong></span>
              <span>Unsolicited: <strong>{unsavedState.result.unsolicitedCount}</strong></span>
            </div>

            {unsavedState.result.messages.length === 0 ? (
              <div className="text-sm text-slate-500 px-1">No emails found.</div>
            ) : (
              <div className="rounded-lg border border-slate-200 bg-white divide-y divide-slate-100 overflow-y-auto max-h-72">
                {unsavedState.result.messages.map((m, i) => (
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
                      <div className="text-sm font-medium text-slate-900 truncate">{m.subject || '(no subject)'}</div>
                      <div className="text-xs text-slate-500 truncate">
                        {m.author} · {m.date ? new Date(m.date).toLocaleDateString() : ''} · {m.folderName}
                        {m.unsolicited && <span className="ml-1 text-red-500 font-semibold">[unsolicited]</span>}
                      </div>
                    </div>
                  </label>
                ))}
              </div>
            )}

            {checked.size > 0 && (
              <button
                className={`px-3 py-2 rounded-lg text-sm font-medium transition-colors flex items-center justify-center gap-2 ${
                  deleteState.isLoading
                    ? 'bg-slate-300 text-slate-600 cursor-not-allowed'
                    : 'bg-red-600 text-white hover:bg-red-700'
                }`}
                onClick={handleDeleteSelected}
                disabled={deleteState.isLoading}
              >
                {deleteState.isLoading ? (
                  <><Loader2 size={16} className="animate-spin" />Deleting...</>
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
                <div>Deleted: {deleteState.result.deleted?.length ?? 0}</div>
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
      </div>

      {/* Download to Vault section */}
      {unsavedState.result && unsavedState.result.messages.length > 0 && (
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 flex flex-col gap-2">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-600">
            Download to Vault
          </div>
          <div className="text-xs text-slate-500">
            Save all {unsavedState.result.messages.length} listed email{unsavedState.result.messages.length !== 1 ? 's' : ''} as <code>.eml</code> files (with attachments) to the vault directory.
            Each file is named <code>YYYY-MM-DD_subject-slug.eml</code>.
          </div>
          <button
            className={`px-3 py-2 rounded-lg text-sm font-medium transition-colors flex items-center justify-center gap-2 ${
              downloadState.isLoading
                ? 'bg-slate-300 text-slate-600 cursor-not-allowed'
                : 'bg-emerald-700 text-white hover:bg-emerald-800'
            }`}
            onClick={handleDownload}
            disabled={downloadState.isLoading}
          >
            {downloadState.isLoading ? (
              <><Loader2 size={16} className="animate-spin" />Downloading...</>
            ) : (
              <><Download size={16} />Download {unsavedState.result.messages.length} Emails to Vault</>
            )}
          </button>
          {downloadState.error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              {downloadState.error}
            </div>
          )}
          {downloadState.result && (
            <div className="rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-xs text-green-800 flex flex-col gap-1">
              <div className="font-semibold">Saved {downloadState.result.saved} of {downloadState.result.total}</div>
              {downloadState.result.savedFiles?.map((f, i) => (
                <div key={i} className="text-green-700">
                  {f.fileName}{f.attachments?.length > 0 && ` + ${f.attachments.length} attachment${f.attachments.length !== 1 ? 's' : ''}`}
                </div>
              ))}
              {downloadState.result.failed?.length > 0 && (
                <div className="mt-1 flex flex-col gap-1">
                  {downloadState.result.failed.map((e, i) => (
                    <div key={i} className="text-red-700"><span className="font-semibold">{e.subject}:</span> {e.error}</div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      <hr className="border-slate-200" />

      {/* Full inbox/sent download */}
      <div className="flex flex-col gap-2">
        <div className="text-xs font-semibold uppercase tracking-wide text-slate-600">Full Inbox &amp; Sent Download</div>
        <button
          onClick={handleFullDownload}
          disabled={fullDownloadState.isLoading}
          className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-white bg-teal-600 hover:bg-teal-700 disabled:opacity-50 transition-colors w-fit"
        >
          {fullDownloadState.isLoading
            ? <><Loader2 size={14} className="animate-spin" /> Downloading all…</>
            : <><HardDriveDownload size={14} /> Download All Inbox &amp; Sent to Vault</>}
        </button>
        {fullDownloadState.error && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">{fullDownloadState.error}</div>
        )}
        {fullDownloadState.result && (
          <div className="rounded-lg border border-teal-200 bg-teal-50 px-3 py-2 text-xs text-teal-900 flex flex-col gap-0.5">
            <div className="font-semibold">Done — {fullDownloadState.result.total} messages scanned</div>
            <div>Saved: <span className="font-semibold">{fullDownloadState.result.saved}</span></div>
            <div>Skipped (already in vault): <span className="font-semibold">{fullDownloadState.result.skipped}</span></div>
            {fullDownloadState.result.failed > 0 && (
              <div className="text-red-700">Failed: {fullDownloadState.result.failed}</div>
            )}
          </div>
        )}
      </div>

      <hr className="border-slate-200" />

      {/* Vault MiniSearch */}
      <div className="flex flex-col gap-2">
        <div className="text-xs font-semibold uppercase tracking-wide text-slate-600">Vault Search (MiniSearch)</div>
        <div className="flex gap-2">
          <button
            onClick={handleVaultIndex}
            disabled={vaultIndexState.isLoading}
            className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-white bg-violet-600 hover:bg-violet-700 disabled:opacity-50 transition-colors"
          >
            {vaultIndexState.isLoading ? <Loader2 size={12} className="animate-spin" /> : <DatabaseZap size={12} />}
            Build Index
          </button>
        </div>
        {vaultIndexState.error && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs text-red-800">{vaultIndexState.error}</div>
        )}
        {vaultIndexState.result && (
          <div className="text-xs text-violet-700">
            Indexed <span className="font-semibold">{vaultIndexState.result.count}</span> emails in {vaultIndexState.result.durationMs}ms
          </div>
        )}

        <div className="flex gap-2">
          <input
            type="text"
            value={vaultQuery}
            onChange={(e) => setVaultQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleVaultSearch()}
            placeholder="Search vault…"
            className="flex-1 rounded-lg border border-slate-300 px-2 py-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-violet-400"
          />
          <button
            onClick={handleVaultSearch}
            disabled={vaultSearchState.isLoading || !vaultQuery.trim()}
            className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-white bg-slate-700 hover:bg-slate-800 disabled:opacity-50 transition-colors"
          >
            {vaultSearchState.isLoading ? <Loader2 size={12} className="animate-spin" /> : <Search size={12} />}
            Search
          </button>
        </div>
        {vaultSearchState.error && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs text-red-800">{vaultSearchState.error}</div>
        )}
        {vaultSearchState.result && (
          <div className="flex flex-col gap-1">
            <div className="text-xs text-slate-500">{vaultSearchState.result.total} hits (showing top 20)</div>
            {vaultSearchState.result.hits.map((hit, i) => {
              const isExpanded = vaultExpandedHit?.fileName === hit.fileName
              const rec = isExpanded ? vaultExpandedHit?.record : null
              const expandErr = isExpanded ? vaultExpandedHit?.error : null
              return (
                <div key={i} className="rounded border border-slate-200 bg-slate-50 text-xs flex flex-col">
                  <button
                    onClick={() => handleHitClick(hit, vaultAccount)}
                    className="px-2 py-1.5 text-left hover:bg-slate-100 transition-colors flex flex-col gap-0.5 w-full"
                  >
                    <div className="font-semibold text-slate-800 truncate">{hit.subject || '(no subject)'}</div>
                    <div className="text-slate-500 truncate">{hit.from}</div>
                    <div className="flex gap-2 text-slate-400">
                      <span>{hit.date ? new Date(hit.date).toLocaleDateString() : ''}</span>
                      <span className="ml-auto">score {hit.score}</span>
                    </div>
                  </button>
                  {isExpanded && (
                    <div className="border-t border-slate-200 px-2 py-2 bg-white flex flex-col gap-1">
                      {vaultExpandLoading && <div className="text-slate-400 flex items-center gap-1"><Loader2 size={11} className="animate-spin" /> Loading…</div>}
                      {expandErr && <div className="text-red-600">{expandErr}</div>}
                      {rec && (
                        <>
                          <div><span className="text-slate-400">From:</span> {rec.from}</div>
                          <div><span className="text-slate-400">To:</span> {rec.to}</div>
                          {rec.cc && <div><span className="text-slate-400">CC:</span> {rec.cc}</div>}
                          <div><span className="text-slate-400">Date:</span> {rec.date ? new Date(rec.date).toLocaleString() : '—'}</div>
                          {rec.messageId && <div className="text-slate-400 break-all">{rec.messageId}</div>}
                          {rec.attachments?.length > 0 && (
                            <div><span className="text-slate-400">Attachments:</span> {rec.attachments.map((a) => a.name || a.fileName).join(', ')}</div>
                          )}
                          <div className="mt-1 border-t border-slate-100 pt-1 text-slate-700 whitespace-pre-wrap break-words max-h-64 overflow-y-auto">{rec.body || '(no body)'}</div>
                        </>
                      )}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>

      <hr className="border-slate-200" />

      {/* Search section */}
      <div className="text-xs font-semibold uppercase tracking-wide text-slate-600">
        Email Search Debug
      </div>

      <div className="flex flex-wrap gap-2 text-xs">
        {['gloda', 'subject', 'author', 'fullText', 'body'].map((m) => (
          <button
            key={m}
            onClick={() => setSearchMode(m)}
            className={`px-2 py-1 rounded border font-medium transition-colors ${
              searchMode === m
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-600 border-slate-300 hover:border-slate-500'
            }`}
          >
            {m}
          </button>
        ))}
      </div>

      <div className="flex gap-2">
        <input
          className="flex-1 px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          placeholder={`Search using ${searchMode}...`}
          value={searchFilter}
          onChange={(e) => setSearchFilter(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !searchState.isLoading) handleSearch()
          }}
        />
        <button
          className={`px-3 py-2 rounded-lg text-sm font-medium transition-colors flex items-center justify-center gap-2 min-w-28 ${
            searchState.isLoading
              ? 'bg-slate-300 text-slate-600 cursor-not-allowed'
              : 'bg-slate-900 text-white hover:bg-slate-800'
          }`}
          onClick={handleSearch}
          disabled={searchState.isLoading}
        >
          {searchState.isLoading ? (
            <>
              <Loader2 size={16} className="animate-spin" />
              Searching...
            </>
          ) : (
            <>
              <Search size={16} />
              Search
            </>
          )}
        </button>
      </div>

      {searchState.error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {searchState.error}
        </div>
      )}

      {searchState.result && (
        <div className="rounded-lg border border-slate-200 bg-white flex flex-col">
          <div className="border-b border-slate-200 px-3 py-2 text-sm text-slate-700 flex flex-col gap-1">
            <div><span className="font-semibold">Mode:</span> {searchState.result.mode || searchState.result.searchMode || searchMode}</div>
            <div><span className="font-semibold">Filter:</span> {searchState.result.filter || '(empty)'}</div>
            <div><span className="font-semibold">Elapsed:</span> {searchState.result.elapsedMs} ms</div>
            <div>
              <span className="font-semibold">Matched:</span> {searchState.result.matchedCount}
              {' '}
              <span className="font-semibold">Shown:</span> {searchState.result.returnedCount}
            </div>
            {searchState.result.warning && (
              <div className="text-amber-700">{searchState.result.warning}</div>
            )}
          </div>

          {searchState.result.folderDiagnostics?.length > 0 && (
            <div className="border-b border-slate-200 px-3 py-2 text-xs text-slate-700 bg-slate-50 flex flex-col gap-1">
              <div className="font-semibold uppercase tracking-wide text-slate-600">Folder Diagnostics</div>
              {searchState.result.folderDiagnostics.map((folder) => (
                <div key={folder.folderId} className="rounded border border-slate-200 bg-white px-2 py-2">
                  <div>
                    <span className="font-semibold">{folder.folderName || folder.folderId}</span>
                    {folder.folderType ? ` (${folder.folderType})` : ''}
                  </div>
                  <div>Matched: {folder.matchedCount} | Time: {folder.elapsedMs} ms | Pages: {folder.pageCount}</div>
                  <div>Fallback folder API: {folder.usedFallbackFolder ? 'yes' : 'no'}</div>
                  {folder.error && <div className="text-red-700">Error: {folder.error}</div>}
                </div>
              ))}
            </div>
          )}

          <div className="overflow-y-auto divide-y divide-slate-200">
            {searchState.result.messages?.length === 0 ? (
              <div className="px-3 py-4 text-sm text-slate-500">No matching emails found.</div>
            ) : (
              searchState.result.messages?.map((message, i) => (
                <div key={message.id || message.glodaId || i} className="px-3 py-3 text-sm flex flex-col gap-1">
                  <div className="font-medium text-slate-900">{message.subject || '(no subject)'}</div>
                  <div className="text-slate-600">From: {message.author || '(unknown sender)'}</div>
                  <div className="text-slate-600">Folder: {message.folderName || message.folderId || '(unknown folder)'}</div>
                  <div className="text-slate-600">Date: {message.date ? new Date(message.date).toLocaleString() : '(no date)'}</div>
                  {message.snippet && (
                    <div className="text-slate-500 break-words">{message.snippet}</div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  )
}

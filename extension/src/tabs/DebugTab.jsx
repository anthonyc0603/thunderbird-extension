import { useState, useEffect } from 'react'
import { Loader2, Search, DatabaseZap, FileText } from 'lucide-react'
import { performEmailSearch } from '../utils/helpers'

export default function DebugTab() {
  const [searchFilter, setSearchFilter] = useState('')
  const [searchMode, setSearchMode] = useState('gloda')
  const [searchState, setSearchState] = useState({ isLoading: false, error: '', result: null })
  const [vaultIndexState, setVaultIndexState] = useState({ isLoading: false, error: '', result: null })
  const [vaultQuery, setVaultQuery] = useState('')
  const [vaultSearchState, setVaultSearchState] = useState({ isLoading: false, error: '', result: null })

  // Docling parse test
  const [doclingAccounts, setDoclingAccounts] = useState([])
  const [doclingAccount, setDoclingAccount] = useState('')
  const [doclingEmailsState, setDoclingEmailsState] = useState({ isLoading: false, error: '', emails: null })
  const [doclingParseState, setDoclingParseState] = useState({}) // keyed by attFilePath

  useEffect(() => {
    fetch('http://127.0.0.1:8787/api/saved-email/accounts')
      .then((r) => r.json())
      .then((data) => {
        if (data.success && data.accounts?.length) {
          setDoclingAccounts(data.accounts)
          setDoclingAccount(data.accounts[0])
        }
      })
      .catch(() => {})
  }, [])

  const handleLoadDoclingEmails = async () => {
    if (!doclingAccount) return
    setDoclingEmailsState({ isLoading: true, error: '', emails: null })
    setDoclingParseState({})
    try {
      const resp = await fetch(`http://127.0.0.1:8787/api/vault/emails-with-attachments?account=${encodeURIComponent(doclingAccount)}`)
      const data = await resp.json()
      if (!data.success) throw new Error(data.error)
      setDoclingEmailsState({ isLoading: false, error: '', emails: data.emails })
    } catch (error) {
      setDoclingEmailsState({ isLoading: false, error: error.message || String(error), emails: null })
    }
  }

  const handleParseAttachment = async (filePath) => {
    setDoclingParseState((prev) => ({ ...prev, [filePath]: { isLoading: true, error: '', result: null } }))
    try {
      const resp = await fetch('http://127.0.0.1:8787/api/docling/extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filePath }),
      })
      const data = await resp.json()
      if (!data.success) throw new Error(data.error)
      setDoclingParseState((prev) => ({ ...prev, [filePath]: { isLoading: false, error: '', result: data } }))
    } catch (error) {
      setDoclingParseState((prev) => ({ ...prev, [filePath]: { isLoading: false, error: error.message || String(error), result: null } }))
    }
  }

  const getYahooAccount = async () => {
    const accountsResp = await fetch('http://127.0.0.1:8787/api/gloda/accounts')
    const accountsData = await accountsResp.json()
    if (!accountsData.success || !accountsData.accounts?.length) {
      throw new Error('No IMAP accounts found in Gloda index')
    }
    return accountsData.accounts.find((a) => a.toLowerCase().includes('yahoo'))
      ?? accountsData.accounts[0]
  }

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

      <hr className="border-slate-200" />

      {/* Docling Parse Test */}
      <div className="flex flex-col gap-2">
        <div className="text-xs font-semibold uppercase tracking-wide text-slate-600">Docling Parse Test</div>
        <div className="flex gap-2 items-end flex-wrap">
          <div className="flex flex-col gap-1">
            <label className="text-xs text-slate-500">Account</label>
            <select
              value={doclingAccount}
              onChange={(e) => setDoclingAccount(e.target.value)}
              className="rounded border border-slate-300 px-2 py-1 text-xs bg-white"
            >
              {doclingAccounts.map((a) => <option key={a} value={a}>{a}</option>)}
            </select>
          </div>
          <button
            onClick={handleLoadDoclingEmails}
            disabled={doclingEmailsState.isLoading || !doclingAccount}
            className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 transition-colors"
          >
            {doclingEmailsState.isLoading ? <Loader2 size={12} className="animate-spin" /> : <FileText size={12} />}
            Load Emails
          </button>
        </div>

        {doclingEmailsState.error && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs text-red-800">{doclingEmailsState.error}</div>
        )}

        {doclingEmailsState.emails !== null && doclingEmailsState.emails.length === 0 && (
          <div className="text-xs text-slate-500">No emails with attachments found.</div>
        )}

        {doclingEmailsState.emails?.map((email, i) => (
          <div key={i} className="rounded-lg border border-slate-200 bg-slate-50 flex flex-col divide-y divide-slate-200">
            <div className="px-3 py-2 flex flex-col gap-0.5">
              <div className="text-xs font-semibold text-slate-800 truncate">{email.subject || '(no subject)'}</div>
              <div className="text-xs text-slate-500 truncate">{email.from} · {email.date ? new Date(email.date).toLocaleDateString() : ''}</div>
            </div>
            {email.attachments.map((att, j) => {
              const state = doclingParseState[att.filePath]
              return (
                <div key={j} className="px-3 py-2 flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex flex-col min-w-0">
                      <span className="text-xs font-medium text-slate-700 truncate">{att.name}</span>
                      <span className="text-xs text-slate-400 truncate">{att.contentType}</span>
                    </div>
                    <button
                      onClick={() => handleParseAttachment(att.filePath)}
                      disabled={state?.isLoading}
                      className="flex-shrink-0 flex items-center gap-1 rounded px-2 py-1 text-xs font-medium text-white bg-indigo-500 hover:bg-indigo-600 disabled:opacity-50 transition-colors"
                    >
                      {state?.isLoading ? <Loader2 size={11} className="animate-spin" /> : <FileText size={11} />}
                      Parse
                    </button>
                  </div>
                  {state?.error && (
                    <div className="rounded border border-red-200 bg-red-50 px-2 py-1 text-xs text-red-700">{state.error}</div>
                  )}
                  {state?.result && (
                    <div className="rounded border border-green-200 bg-green-50 px-2 py-1.5 text-xs text-green-900 flex flex-col gap-1">
                      <div className="font-semibold">Parsed ✓ — written to <code className="font-mono break-all">{state.result.outputPath}</code></div>
                      {state.result.result?.text_content && (
                        <div className="mt-1 max-h-40 overflow-y-auto border-t border-green-200 pt-1 text-green-800 whitespace-pre-wrap break-words">
                          {state.result.result.text_content.slice(0, 800)}{state.result.result.text_content.length > 800 ? '…' : ''}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        ))}
      </div>
    </div>
  )
}

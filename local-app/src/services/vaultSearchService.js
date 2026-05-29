const fs = require('fs/promises');
const path = require('path');
const MiniSearch = require('minisearch');
const { runtime } = require('../runtime');

// In-memory index — rebuilt on demand
let miniSearch = null;
let indexedCount = 0;
let indexedAt = null;

function emailsDir(account) {
  const vaultDir = runtime.clientSettings.vaultDirectory;
  if (!vaultDir) throw new Error('Vault directory is not configured');
  return path.join(vaultDir, 'documents', 'emails', account);
}

/**
 * Build (or rebuild) the MiniSearch index from all JSON files for an account.
 * Returns { count, durationMs }.
 */
async function buildIndex(account) {
  const dir = emailsDir(account);

  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch (err) {
    if (err.code === 'ENOENT') throw new Error(`No email directory found for ${account}`);
    throw err;
  }

  const jsonFiles = entries.filter((e) => e.isFile() && e.name.toLowerCase().endsWith('.json'));

  const ms = new MiniSearch({
    fields: ['subject', 'from', 'to', 'body'],
    storeFields: ['subject', 'from', 'to', 'date', 'fileName'],
    searchOptions: { prefix: true, fuzzy: 0.1, combineWith: 'AND', boost: { subject: 2 } },
  });

  const docs = [];
  for (const entry of jsonFiles) {
    try {
      const raw = await fs.readFile(path.join(dir, entry.name), 'utf8');
      const record = JSON.parse(raw);
      docs.push({
        id: entry.name,
        fileName: entry.name,
        subject: record.subject || '',
        from: record.from || '',
        to: record.to || '',
        date: record.date || '',
        body: (record.body || '').slice(0, 5000), // cap to keep memory sane
      });
    } catch { /* skip unreadable/invalid files */ }
  }

  const t0 = Date.now();
  // Deduplicate by filename ID (vault may have duplicate slugs)
  const seen = new Set();
  const uniqueDocs = docs.filter((d) => { if (seen.has(d.id)) return false; seen.add(d.id); return true; });
  ms.addAll(uniqueDocs);

  miniSearch = ms;
  indexedCount = uniqueDocs.length;
  indexedAt = new Date().toISOString();

  return { count: uniqueDocs.length, durationMs: Date.now() - t0 };
}

/**
 * Search the in-memory index. Returns top 20 hits.
 */
function searchIndex(query) {
  if (!miniSearch) throw new Error('Index not built — click "Build Index" first');
  if (!query || !query.trim()) throw new Error('Query is required');

  const results = miniSearch.search(query.trim(), { combineWith: 'OR' });

  return {
    total: results.length,
    indexedCount,
    indexedAt,
    hits: results.slice(0, 20).map((r) => ({
      fileName: r.fileName,
      subject: r.subject,
      from: r.from,
      to: r.to,
      date: r.date,
      score: Math.round(r.score * 100) / 100,
    })),
  };
}

/**
 * Returns current index status without searching.
 */
function indexStatus() {
  return { ready: miniSearch !== null, indexedCount, indexedAt };
}

module.exports = { buildIndex, searchIndex, indexStatus };

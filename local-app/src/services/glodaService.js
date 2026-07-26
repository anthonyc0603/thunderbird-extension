const Database = require('better-sqlite3');
const path = require('path');
const os = require('os');
const fs = require('fs');

const GLODA_FILENAME = 'global-messages-db.sqlite';
const RESULT_LIMIT = 50;

function findGlodaDb() {
  const candidates = process.platform === 'win32'
    ? [path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'Thunderbird', 'Profiles')]
    : [
        path.join(os.homedir(), 'Library', 'Thunderbird', 'Profiles'), // macOS
        path.join(os.homedir(), '.thunderbird'),                        // Linux
      ];

  const base = candidates.find((p) => fs.existsSync(p));
  if (!base) {
    throw new Error('Thunderbird profiles directory not found');
  }
  const profiles = fs.readdirSync(base);
  for (const profile of profiles) {
    const candidate = path.join(base, profile, GLODA_FILENAME);
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  throw new Error('Gloda database not found in any Thunderbird profile');
}

// Copy the DB to a temp file so we don't hit the Thunderbird write-lock.
function openSnapshot() {
  const src = findGlodaDb();
  const tmp = path.join(os.tmpdir(), `gloda-snap-${Date.now()}.sqlite`);
  fs.copyFileSync(src, tmp);
  const db = new Database(tmp, { readonly: true });
  // Clean up temp file when process exits or on next open.
  db._tmpPath = tmp;
  return db;
}

function closeSnapshot(db) {
  try {
    db.close();
    if (db._tmpPath) fs.unlinkSync(db._tmpPath);
  } catch {
    // best-effort cleanup
  }
}

/**
 * Search Gloda directly via the messagesText_content backing table.
 * Supports modes: subject, author, body, fullText (subject+author+body).
 */
function glodaSearch(filter, mode = 'subject') {
  const normalizedFilter = String(filter || '').trim();
  if (!normalizedFilter) {
    return { filter: normalizedFilter, mode, elapsedMs: 0, matchedCount: 0, returnedCount: 0, messages: [] };
  }

  const startedAt = Date.now();
  const db = openSnapshot();

  try {
    const like = `%${normalizedFilter.replace(/%/g, '\\%').replace(/_/g, '\\_')}%`;
    const escape = "ESCAPE '\\'";

    let whereClause;
    if (mode === 'body') {
      whereClause = `c0body LIKE ? ${escape}`;
    } else if (mode === 'author') {
      whereClause = `c3author LIKE ? ${escape}`;
    } else if (mode === 'fullText') {
      whereClause = `(c0body LIKE ? ${escape} OR c1subject LIKE ? ${escape} OR c3author LIKE ? ${escape})`;
    } else {
      // default: subject
      whereClause = `c1subject LIKE ? ${escape}`;
    }

    const params = mode === 'fullText' ? [like, like, like] : [like];

    const rows = db.prepare(`
      SELECT
        mt.docid AS glodaId,
        mt.c1subject AS subject,
        mt.c3author AS author,
        mt.c4recipients AS recipients,
        substr(mt.c0body, 1, 300) AS snippet,
        m.date AS dateMicros,
        fl.folderURI AS folderURI,
        fl.name AS folderName
      FROM messagesText_content mt
      JOIN messages m ON m.id = mt.docid
      LEFT JOIN folderLocations fl ON fl.id = m.folderID
      WHERE ${whereClause}
      ORDER BY m.date DESC
    `).all(...params);

    const results = rows.map((r) => ({
      glodaId: r.glodaId,
      subject: r.subject || '',
      author: r.author ? r.author.replace(/ undefined$/, '').trim() : '',
      recipients: r.recipients ? r.recipients.replace(/ undefined$/, '').trim() : '',
      snippet: r.snippet ? r.snippet.replace(/\s+/g, ' ').trim() : '',
      date: r.dateMicros ? new Date(r.dateMicros / 1000).toISOString() : null,
      folderURI: r.folderURI || null,
      folderName: r.folderName || null,
    }));

    return {
      filter: normalizedFilter,
      mode,
      elapsedMs: Date.now() - startedAt,
      matchedCount: results.length,
      returnedCount: results.length,
      messages: results,
    };
  } finally {
    closeSnapshot(db);
  }
}

/**
 * Parse the email address from a Thunderbird folder URI.
 * e.g. imap://anthonyculligan%40yahoo.co.uk@imap.mail.yahoo.com/INBOX
 *   -> anthonyculligan@yahoo.co.uk
 */
function accountEmailFromFolderURI(uri) {
  try {
    const parsed = new URL(uri);
    // username is the percent-encoded email address (@ encoded as %40)
    return decodeURIComponent(parsed.username);
  } catch {
    return null;
  }
}

/**
 * Return a deduplicated list of IMAP account email addresses indexed in Gloda.
 */
function listGlodaAccounts() {
  const db = openSnapshot();
  try {
    const rows = db.prepare(`SELECT folderURI FROM folderLocations WHERE folderURI LIKE 'imap://%'`).all();
    const seen = new Set();
    const accounts = [];
    for (const row of rows) {
      const email = accountEmailFromFolderURI(row.folderURI);
      if (email && !seen.has(email)) {
        seen.add(email);
        accounts.push(email);
      }
    }
    return accounts;
  } finally {
    closeSnapshot(db);
  }
}

/**
 * Return messages in Gloda for a given IMAP account received after sinceDate.
 * sinceDate is a JS Date object.
 */
function glodaMessagesSince(accountEmail, sinceDate) {
  const db = openSnapshot();
  try {
    // Gloda stores dates as microseconds since Unix epoch
    const sinceMicros = sinceDate.getTime() * 1000;
    // Encode email address the same way Thunderbird does in URIs (%40 for @)
    const encodedEmail = encodeURIComponent(accountEmail);
    const folderPrefix = `imap://${encodedEmail}@`;

    const rows = db.prepare(`
      SELECT
        mt.docid AS glodaId,
        mt.c1subject AS subject,
        mt.c3author AS author,
        mt.c4recipients AS recipients,
        substr(mt.c0body, 1, 300) AS snippet,
        m.date AS dateMicros,
        fl.folderURI AS folderURI,
        fl.name AS folderName
      FROM messages m
      JOIN messagesText_content mt ON mt.docid = m.id
      JOIN folderLocations fl ON fl.id = m.folderID
      WHERE m.date > ?
        AND m.deleted = 0
        AND fl.folderURI LIKE ?
      ORDER BY m.date DESC
    `).all(sinceMicros, `${folderPrefix}%`);

    return rows.map((r) => ({
      glodaId: r.glodaId,
      subject: r.subject || '',
      author: r.author ? r.author.replace(/ undefined$/, '').trim() : '',
      recipients: r.recipients ? r.recipients.replace(/ undefined$/, '').trim() : '',
      snippet: r.snippet ? r.snippet.replace(/\s+/g, ' ').trim() : '',
      date: r.dateMicros ? new Date(r.dateMicros / 1000).toISOString() : null,
      folderURI: r.folderURI || null,
      folderName: r.folderName || null,
    }));
  } finally {
    closeSnapshot(db);
  }
}

/**
 * Return messages in Gloda for a given IMAP account within a date range.
 * startDate is inclusive, endDate is exclusive. Both are JS Date objects.
 */
function glodaMessagesInRange(accountEmail, startDate, endDate) {
  const db = openSnapshot();
  try {
    const startMicros = startDate.getTime() * 1000;
    const endMicros = endDate.getTime() * 1000;
    const encodedEmail = encodeURIComponent(accountEmail);
    const folderPrefix = `imap://${encodedEmail}@`;

    const rows = db.prepare(`
      SELECT
        mt.docid AS glodaId,
        mt.c1subject AS subject,
        mt.c3author AS author,
        mt.c4recipients AS recipients,
        substr(mt.c0body, 1, 300) AS snippet,
        m.date AS dateMicros,
        fl.folderURI AS folderURI,
        fl.name AS folderName
      FROM messages m
      JOIN messagesText_content mt ON mt.docid = m.id
      JOIN folderLocations fl ON fl.id = m.folderID
      WHERE m.date >= ? AND m.date < ?
        AND m.deleted = 0
        AND fl.folderURI LIKE ?
      ORDER BY m.date DESC
    `).all(startMicros, endMicros, `${folderPrefix}%`);

    return rows.map((r) => ({
      glodaId: r.glodaId,
      subject: r.subject || '',
      author: r.author ? r.author.replace(/ undefined$/, '').trim() : '',
      recipients: r.recipients ? r.recipients.replace(/ undefined$/, '').trim() : '',
      snippet: r.snippet ? r.snippet.replace(/\s+/g, ' ').trim() : '',
      date: r.dateMicros ? new Date(r.dateMicros / 1000).toISOString() : null,
      folderURI: r.folderURI || null,
      folderName: r.folderName || null,
    }));
  } finally {
    closeSnapshot(db);
  }
}

module.exports = { glodaSearch, listGlodaAccounts, glodaMessagesSince, glodaMessagesInRange };

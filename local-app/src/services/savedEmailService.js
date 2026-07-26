const fs = require('fs/promises');
const path = require('path');
const { runtime } = require('../runtime');
const { processEmailAttachments } = require('./attachmentProcessingService');

function emailsBaseDir(vaultDirectory) {
  return path.join(vaultDirectory, 'documents', 'emails');
}

/**
 * Parse key headers and a plain-text snippet from raw EML content.
 */
function parseEml(raw) {
  const lines = raw.split(/\r?\n/);
  const headers = {};
  let i = 0;

  // Parse headers (handles folded header lines)
  while (i < lines.length) {
    const line = lines[i];
    if (line === '') { i++; break; } // blank line = end of headers
    const fold = /^[ \t]/.test(line);
    if (fold && Object.keys(headers).length > 0) {
      const lastKey = Object.keys(headers).at(-1);
      headers[lastKey] += ' ' + line.trim();
    } else {
      const colon = line.indexOf(':');
      if (colon > 0) {
        const key = line.slice(0, colon).toLowerCase().trim();
        headers[key] = line.slice(colon + 1).trim();
      }
    }
    i++;
  }

  // Find first text/plain part for snippet
  const bodyLines = lines.slice(i);
  const plainText = bodyLines
    .filter((l) => !/^--/.test(l) && !/^Content-/i.test(l) && l.trim())
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 400);

  return {
    from: headers['from'] || null,
    to: headers['to'] || null,
    subject: headers['subject'] || null,
    date: headers['date'] || null,
    messageId: headers['message-id'] || null,
    snippet: plainText || null,
  };
}

/**
 * Return the most recently modified .eml file and its parsed headers
 * under {vaultDirectory}/documents/email/{accountEmail}/
 */
async function getLatestSavedEmail(accountEmail) {
  const vaultDirectory = runtime.clientSettings.vaultDirectory;
  if (!vaultDirectory) {
    throw new Error('Vault directory is not configured');
  }

  const accountDir = path.join(emailsBaseDir(vaultDirectory), accountEmail);

  let entries;
  try {
    entries = await fs.readdir(accountDir, { withFileTypes: true });
  } catch (err) {
    if (err.code === 'ENOENT') {
      throw new Error(`No saved emails found for account: ${accountEmail} (directory does not exist)`);
    }
    throw err;
  }

  const emlFiles = entries.filter((e) => e.isFile() && (e.name.toLowerCase().endsWith('.eml') || e.name.toLowerCase().endsWith('.json')));
  if (emlFiles.length === 0) {
    throw new Error(`No saved email files found for account: ${accountEmail}`);
  }

  // Sort by filename descending — filenames are prefixed with ISO date (YYYY-MM-DD_...)
  // so lexicographic sort gives the most recent email first.
  emlFiles.sort((a, b) => b.name.localeCompare(a.name));
  const latest = emlFiles[0];
  const filePath = path.join(accountDir, latest.name);
  const stat = await fs.stat(filePath);
  const raw = await fs.readFile(filePath, 'utf8');
  const parsed = parseEml(raw);

  return {
    account: accountEmail,
    fileName: latest.name,
    filePath,
    modifiedAt: new Date(stat.mtimeMs).toISOString(),
    totalEmlFiles: emlFiles.length,
    ...parsed,
  };
}

/**
 * Parse the ISO date prefix from a saved email filename (YYYY-MM-DD_...).
 * Returns a Date set to the start of that day, or null if unparseable.
 */
function dateFromEmlFilename(fileName) {
  const match = fileName.match(/^(\d{4}-\d{2}-\d{2})/);
  if (!match) return null;
  const d = new Date(`${match[1]}T00:00:00.000Z`);
  return isNaN(d.getTime()) ? null : d;
}

/**
 * Return the date of the latest saved .eml file for an account,
 * derived from the filename prefix.
 */
async function getLatestSavedEmailDate(accountEmail) {
  const vaultDirectory = runtime.clientSettings.vaultDirectory;
  if (!vaultDirectory) throw new Error('Vault directory is not configured');

  const accountDir = path.join(emailsBaseDir(vaultDirectory), accountEmail);
  let entries;
  try {
    entries = await fs.readdir(accountDir, { withFileTypes: true });
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw err;
  }

  const emlFiles = entries
    .filter((e) => e.isFile() && (e.name.toLowerCase().endsWith('.eml') || e.name.toLowerCase().endsWith('.json')))
    .sort((a, b) => b.name.localeCompare(a.name));

  if (emlFiles.length === 0) return null;
  return dateFromEmlFilename(emlFiles[0].name);
}

/**
 * List all account subdirectories under {vaultDirectory}/documents/email/
 */
async function listSavedEmailAccounts() {
  const vaultDirectory = runtime.clientSettings.vaultDirectory;
  if (!vaultDirectory) {
    throw new Error('Vault directory is not configured');
  }

  const base = emailsBaseDir(vaultDirectory);
  let entries;
  try {
    entries = await fs.readdir(base, { withFileTypes: true });
  } catch (err) {
    if (err.code === 'ENOENT') {
      return { accounts: [] };
    }
    throw err;
  }

  return { accounts: entries.filter((e) => e.isDirectory()).map((e) => e.name) };
}

module.exports = { getLatestSavedEmail, getLatestSavedEmailDate, listSavedEmailAccounts, saveDownloadedEmails, purgeNonInboxSent, listEmailsWithAttachments, listVaultAttachmentsInRange };

/**
 * Sanitise an email subject into a safe filename slug.
 */
function subjectToSlug(subject) {
  return (subject || 'no-subject')
    .toLowerCase()
    .replace(/[^\w\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'no-subject';
}

/**
 * Strip HTML tags from a string and decode common HTML entities,
 * returning readable plain text suitable for an LLM.
 */
function htmlToText(html) {
  return html
    // Remove <style> and <script> blocks entirely
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
    // Replace block-level tags with newlines
    .replace(/<\/?(p|div|br|li|tr|h[1-6]|blockquote|section|article|header|footer)[^>]*>/gi, '\n')
    // Strip remaining tags
    .replace(/<[^>]+>/g, '')
    // Decode common HTML entities
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&mdash;/gi, '—')
    .replace(/&ndash;/gi, '–')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
    // Collapse whitespace
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function looksLikeHtml(text) {
  return /<[a-z][^>]*>/i.test(text);
}

/**
 * Save a batch of downloaded emails as structured JSON files to the vault.
 * Each email is saved as YYYY-MM-DD_subject-slug.json
 * Attachments saved alongside as YYYY-MM-DD_subject-slug_N_filename
 */
async function saveDownloadedEmails(accountEmail, emails, skipExisting = false) {
  const vaultDirectory = runtime.clientSettings.vaultDirectory;
  if (!vaultDirectory) throw new Error('Vault directory is not configured');

  const accountDir = path.join(emailsBaseDir(vaultDirectory), accountEmail);
  await fs.mkdir(accountDir, { recursive: true });

  const saved = [];
  const failed = [];
  let skipped = 0;
  const allAttachments = [];

  for (const email of emails) {
    try {
      const date = email.date ? new Date(email.date) : new Date();
      const dateStr = date.toISOString().slice(0, 10); // YYYY-MM-DD
      const slug = subjectToSlug(email.subject);
      let baseName = `${dateStr}_${slug}`;

      const baseJsonPath = path.join(accountDir, `${baseName}.json`);

      // If skipExisting and the base file already exists, skip without writing
      if (skipExisting) {
        try {
          await fs.access(baseJsonPath);
          skipped += 1;
          continue;
        } catch { /* file does not exist — proceed */ }
      }

      // Avoid overwriting — append _2, _3 etc. if file already exists
      let jsonPath = path.join(accountDir, `${baseName}.json`);
      let suffix = 1;
      while (true) {
        try {
          await fs.access(jsonPath);
          suffix += 1;
          jsonPath = path.join(accountDir, `${dateStr}_${slug}_${suffix}.json`);
        } catch {
          break;
        }
      }
      baseName = path.basename(jsonPath, '.json');

      // Build attachment list and save attachment files
      const savedAttachments = [];
      for (let i = 0; i < (email.attachments || []).length; i++) {
        const att = email.attachments[i];
        if (!att.dataBase64) continue; // metadata-only entry, skip writing
        const attSlug = (att.name || 'attachment').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80);
        const attFileName = `${baseName}_${i + 1}_${attSlug}`;
        const attPath = path.join(accountDir, attFileName);
        await fs.writeFile(attPath, Buffer.from(att.dataBase64, 'base64'));
        savedAttachments.push({ fileName: attFileName, name: att.name, contentType: att.contentType });
        allAttachments.push({ fileName: attFileName, name: att.name, filePath: attPath });
      }

      // Build the JSON record — strip HTML if the body contains markup
      const bodyText = email.body && looksLikeHtml(email.body) ? htmlToText(email.body) : (email.body || '');
      const record = {
        thunderbirdId: email.thunderbirdId ?? null,
        messageId: email.messageId || '',
        threadId: email.threadId || (email.messageId || '').replace(/^<|>$/g, '').trim(),
        inReplyTo: email.inReplyTo || '',
        references: email.references || '',
        from: email.from || '',
        to: email.to || '',
        cc: email.cc || '',
        bcc: email.bcc || '',
        subject: email.subject || '',
        date: email.date || date.toISOString(),
        body: bodyText,
        attachments: savedAttachments.map((a) => ({
          fileName: a.fileName,
          name: a.name,
          contentType: a.contentType,
        })),
      };

      await fs.writeFile(jsonPath, JSON.stringify(record, null, 2), 'utf8');

      saved.push({
        fileName: path.basename(jsonPath),
        attachments: savedAttachments.map((a) => a.fileName),
      });
    } catch (e) {
      failed.push({ subject: email.subject, error: e.message });
    }
  }

  if (allAttachments.length > 0) {
    processEmailAttachments(accountEmail, allAttachments).catch(() => {});
  }

  return { saved: saved.length, skipped, savedFiles: saved, failed };
}

/**
 * Scan vault JSON files for a given account in a date range.
 * For each file, read the folderName/folderURI field.
 * If the email is NOT from inbox or sent, include it as a candidate for deletion.
 * If dryRun is false, delete those files.
 */
async function purgeNonInboxSent(accountEmail, fromDate, toDate, dryRun = true) {
  const vaultDirectory = runtime.clientSettings.vaultDirectory;
  if (!vaultDirectory) throw new Error('Vault directory is not configured');

  const accountDir = path.join(emailsBaseDir(vaultDirectory), accountEmail);

  let entries;
  try {
    entries = await fs.readdir(accountDir, { withFileTypes: true });
  } catch (err) {
    if (err.code === 'ENOENT') return { scanned: 0, candidates: [], deleted: 0, errors: [] };
    throw err;
  }

  const fromStr = fromDate.toISOString().slice(0, 10);
  const toStr = toDate.toISOString().slice(0, 10);

  const jsonFiles = entries.filter((e) => e.isFile() && e.name.endsWith('.json'));

  const candidates = [];
  const errors = [];

  for (const entry of jsonFiles) {
    // Filename prefix is YYYY-MM-DD — use it as a fast range filter
    const datePrefix = entry.name.slice(0, 10);
    if (datePrefix < fromStr || datePrefix > toStr) continue;

    const filePath = path.join(accountDir, entry.name);
    try {
      const raw = await fs.readFile(filePath, 'utf8');
      const record = JSON.parse(raw);

      const folderName = String(record.folderName || '').toLowerCase();
      const folderURI = String(record.folderURI || '');

      const isInbox = folderName === 'inbox' || /\/inbox$/i.test(folderURI);
      const isSent = folderName === 'sent' || folderName === 'sent items'
        || /\/(sent|sent%20items|sent items)$/i.test(folderURI);

      if (!isInbox && !isSent) {
        candidates.push({ fileName: entry.name, folderName: record.folderName || null, folderURI: record.folderURI || null, subject: record.subject || '' });
        if (!dryRun) {
          await fs.unlink(filePath);
        }
      }
    } catch (e) {
      errors.push({ fileName: entry.name, error: e.message });
    }
  }

  return {
    scanned: jsonFiles.length,
    candidates,
    deleted: dryRun ? 0 : candidates.length - errors.length,
    errors,
  };
}

/**
 * Return the most recent `limit` vault emails for an account that have at least one attachment.
 * Each entry includes email metadata and the absolute file paths of attachments.
 */
async function listEmailsWithAttachments(accountEmail, limit = 10) {
  const vaultDirectory = runtime.clientSettings.vaultDirectory;
  if (!vaultDirectory) throw new Error('Vault directory is not configured');

  const accountDir = path.join(emailsBaseDir(vaultDirectory), accountEmail);

  let entries;
  try {
    entries = await fs.readdir(accountDir, { withFileTypes: true });
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }

  const jsonFiles = entries
    .filter((e) => e.isFile() && e.name.endsWith('.json'))
    .sort((a, b) => b.name.localeCompare(a.name));

  const results = [];
  for (const entry of jsonFiles) {
    if (results.length >= limit) break;
    const filePath = path.join(accountDir, entry.name);
    try {
      const raw = await fs.readFile(filePath, 'utf8');
      const record = JSON.parse(raw);
      if (!record.attachments?.length) continue;

      const attachments = record.attachments.map((att) => ({
        name: att.name || att.fileName,
        contentType: att.contentType || '',
        filePath: path.join(accountDir, att.fileName),
        fileName: att.fileName,
      }));

      results.push({
        fileName: entry.name,
        subject: record.subject || '',
        from: record.from || '',
        date: record.date || null,
        attachments,
      });
    } catch { /* skip unreadable files */ }
  }

  return results;
}

/**
 * Scan vault JSON email files for an account within a date range and return
 * all PDF/Word attachment entries whose files exist on disk.
 */
async function listVaultAttachmentsInRange(accountEmail, fromDate, toDate) {
  const vaultDirectory = runtime.clientSettings.vaultDirectory;
  if (!vaultDirectory) throw new Error('Vault directory is not configured');

  const accountDir = path.join(emailsBaseDir(vaultDirectory), accountEmail);
  const PROCESSABLE_EXTS = new Set(['.pdf', '.doc', '.docx']);

  let entries;
  try {
    entries = await fs.readdir(accountDir, { withFileTypes: true });
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }

  const fromStr = fromDate.toISOString().slice(0, 10);
  const toStr = toDate.toISOString().slice(0, 10);

  const jsonFiles = entries
    .filter((e) => e.isFile() && e.name.endsWith('.json'))
    .filter((e) => { const p = e.name.slice(0, 10); return p >= fromStr && p <= toStr; })
    .sort((a, b) => a.name.localeCompare(b.name));

  const results = [];

  for (const entry of jsonFiles) {
    const filePath = path.join(accountDir, entry.name);
    try {
      const raw = await fs.readFile(filePath, 'utf8');
      const record = JSON.parse(raw);

      for (const att of (record.attachments || [])) {
        const attFileName = att.fileName;
        if (!attFileName) continue;
        const ext = path.extname(attFileName).toLowerCase();
        if (!PROCESSABLE_EXTS.has(ext)) continue;
        const attPath = path.join(accountDir, attFileName);
        try {
          await fs.access(attPath);
          results.push({ fileName: attFileName, name: att.name || attFileName, filePath: attPath });
        } catch { /* file missing on disk — skip */ }
      }
    } catch { /* skip unreadable email files */ }
  }

  return results;
}

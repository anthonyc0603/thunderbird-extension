const SPACE_NAME = 'ai_companion';
const SPACE_TITLE = 'AI Companion';
const SPACE_URL = 'dist/index.html';
const SPACE_ICON = 'icons/robot-space.svg';
const SPACE_ICON_LIGHT = 'icons/robot-space-light.svg';

const spaceButtonProperties = {
  title: SPACE_TITLE,
  defaultIcons: {
    16: SPACE_ICON,
    32: SPACE_ICON,
  },
  themeIcons: [
    {
      size: 16,
      dark: SPACE_ICON,
      light: SPACE_ICON_LIGHT,
    },
    {
      size: 32,
      dark: SPACE_ICON,
      light: SPACE_ICON_LIGHT,
    },
  ],
};

const EMAIL_RESULT_LIMIT = 50;

async function collectTargetFolders() {
  if (!messenger.accounts || typeof messenger.accounts.list !== 'function') {
    throw new Error('Thunderbird accounts API is unavailable.');
  }

  const accounts = await messenger.accounts.list();
  const folders = [];
  const seenFolderIds = new Set();

  function visit(folder) {
    if (!folder) {
      return;
    }

    const folderType = String(folder.type || '').toLowerCase();
    const folderName = String(folder.name || '').toLowerCase();
    const isCanonicalInboxOrSent = folderType === 'inbox' || folderType === 'sent';
    const isNamedInboxOrSentWithoutType = !folderType && (folderName === 'inbox' || folderName === 'sent');

    if ((isCanonicalInboxOrSent || isNamedInboxOrSentWithoutType) && !seenFolderIds.has(String(folder.id))) {
      seenFolderIds.add(String(folder.id));
      folders.push(folder);
    }

    const children = Array.isArray(folder.subFolders) ? folder.subFolders : [];
    for (const child of children) {
      visit(child);
    }
  }

  for (const account of accounts || []) {
    const rootFolders = Array.isArray(account.folders) ? account.folders : [];
    for (const folder of rootFolders) {
      visit(folder);
    }
  }

  return folders;
}

async function getAllMessagesForQuery(queryInfo, folderById = new Map(), limit = Infinity) {
  if (!messenger.messages || typeof messenger.messages.query !== 'function') {
    throw new Error('Thunderbird messages.query API is unavailable.');
  }

  const startedAt = Date.now();
  const collected = [];
  let pageCount = 0;
  let usedFallbackFolder = false;
  let page;

  try {
    page = await messenger.messages.query(queryInfo);
    pageCount += 1;
  } catch (error) {
    const fallbackFolderId = queryInfo?.folderId;
    if (fallbackFolderId && !Array.isArray(fallbackFolderId)) {
      const fallbackFolder = folderById.get(String(fallbackFolderId));
      if (!fallbackFolder) {
        throw error;
      }

      const fallbackQuery = { ...queryInfo };
      delete fallbackQuery.folderId;
      fallbackQuery.folder = fallbackFolder;

      page = await messenger.messages.query(fallbackQuery);
      pageCount += 1;
      usedFallbackFolder = true;
    } else {
      throw error;
    }
  }

  if (Array.isArray(page?.messages)) {
    collected.push(...page.messages);
  }

  while (page?.id && messenger.messages.continueList && collected.length < limit) {
    page = await messenger.messages.continueList(page.id);
    pageCount += 1;
    if (Array.isArray(page?.messages)) {
      collected.push(...page.messages);
    }
  }

  return {
    messages: collected.slice(0, limit),
    diagnostics: {
      elapsedMs: Date.now() - startedAt,
      pageCount,
      usedFallbackFolder,
    },
  };
}

function summarizeMessage(message, folderNameById) {
  const folderId = String(message.folder?.id || message.folderId || '');
  return {
    id: message.id,
    subject: message.subject || '',
    author: message.author || '',
    recipients: Array.isArray(message.recipients) ? message.recipients : [],
    date: message.date || message.receivedDate || null,
    snippet: message.snippet || '',
    unread: Boolean(message.read === false || message.unread),
    flagged: Boolean(message.flagged),
    tags: Array.isArray(message.tags) ? message.tags : [],
    folderId: folderId || null,
    folderName: folderNameById.get(folderId) || null,
  };
}

async function performEmailSearch(filter, mode = 'fullText') {
  const normalizedFilter = String(filter || '').trim();
  const searchMode = ['body', 'subject', 'author'].includes(mode) ? mode : 'fullText';
  if (!normalizedFilter) {
    return {
      filter: normalizedFilter,
      searchMode,
      elapsedMs: 0,
      matchedCount: 0,
      returnedCount: 0,
      messages: [],
      foldersSearched: [],
      folderDiagnostics: [],
    };
  }

  const startedAt = Date.now();
  const folders = await collectTargetFolders();
  const folderIds = folders.map((folder) => folder.id).filter(Boolean);
  const folderById = new Map(folders.map((folder) => [String(folder.id), folder]));
  const folderNameById = new Map(folders.map((folder) => [String(folder.id), folder.name || folder.path || String(folder.id)]));

  if (folderIds.length === 0) {
    return {
      filter: normalizedFilter,
      elapsedMs: Date.now() - startedAt,
      matchedCount: 0,
      returnedCount: 0,
      messages: [],
      foldersSearched: [],
      folderDiagnostics: [],
      warning: 'No Inbox/Sent folders found.',
    };
  }

  // For body/fullText modes, issue a single global query without a folderId so Thunderbird
  // can use the Gloda full-text index rather than scanning each folder individually.
  // For author mode, fetch all metadata (no filter) and do client-side substring matching
  // because the API only supports exact/prefix matching on the address part.
  const filterLower = normalizedFilter.toLowerCase();
  const usesGloda = searchMode === 'body' || searchMode === 'fullText';

  if (usesGloda) {
    const glodaStartedAt = Date.now();
    let glodaResult;
    try {
      glodaResult = await getAllMessagesForQuery(
        { [searchMode]: normalizedFilter, folderId: folderIds },
        folderById,
        EMAIL_RESULT_LIMIT,
      );
    } catch {
      // folderId array may not be supported in older TB builds — fall back to no folder filter
      glodaResult = await getAllMessagesForQuery(
        { [searchMode]: normalizedFilter },
        folderById,
        EMAIL_RESULT_LIMIT,
      );
    }

    const summarized = glodaResult.messages
      .map((m) => summarizeMessage(m, folderNameById))
      .sort((l, r) => new Date(r.date || 0).getTime() - new Date(l.date || 0).getTime());
    const topMessages = summarized.slice(0, EMAIL_RESULT_LIMIT);

    return {
      filter: normalizedFilter,
      searchMode,
      elapsedMs: Date.now() - glodaStartedAt,
      matchedCount: summarized.length,
      returnedCount: topMessages.length,
      foldersSearched: folders.map((f) => ({ id: f.id, name: f.name || null, type: f.type || null })),
      folderDiagnostics: [{
        folderId: 'global',
        folderName: 'global (Gloda)',
        folderType: null,
        matchedCount: glodaResult.messages.length,
        elapsedMs: glodaResult.diagnostics.elapsedMs,
        pageCount: glodaResult.diagnostics.pageCount,
        usedFallbackFolder: glodaResult.diagnostics.usedFallbackFolder,
        error: null,
      }],
      messages: topMessages,
    };
  }

  const messagesById = new Map();
  const folderResults = await Promise.all(
    folderIds.map(async (folderId) => {
      const folder = folderById.get(String(folderId));

      try {
        const isClientFiltered = searchMode === 'author' || searchMode === 'subject';
        const queryInfo = isClientFiltered ? { folderId } : { [searchMode]: normalizedFilter, folderId };
        // For metadata-only modes (subject/author) there's no body to fetch so use no limit —
        // all headers are lightweight and we need to scan the full folder to avoid missing matches.
        const fetchLimit = isClientFiltered ? Infinity : EMAIL_RESULT_LIMIT;

        const result = await getAllMessagesForQuery(queryInfo, folderById, fetchLimit);

        const messages = searchMode === 'author'
          ? result.messages.filter((m) => String(m.author || '').toLowerCase().includes(filterLower))
          : searchMode === 'subject'
            ? result.messages.filter((m) => String(m.subject || '').toLowerCase().includes(filterLower))
            : result.messages;

        return {
          folderId: String(folderId),
          folderName: folder?.name || folder?.path || String(folderId),
          folderType: folder?.type || null,
          matchedCount: messages.length,
          elapsedMs: result.diagnostics.elapsedMs,
          pageCount: result.diagnostics.pageCount,
          usedFallbackFolder: result.diagnostics.usedFallbackFolder,
          error: null,
          messages,
        };
      } catch (error) {
        return {
          folderId: String(folderId),
          folderName: folder?.name || folder?.path || String(folderId),
          folderType: folder?.type || null,
          matchedCount: 0,
          elapsedMs: 0,
          pageCount: 0,
          usedFallbackFolder: false,
          error: error?.message || String(error),
          messages: [],
        };
      }
    })
  );

  for (const folderResult of folderResults) {
    for (const message of folderResult.messages) {
      messagesById.set(String(message.id), summarizeMessage(message, folderNameById));
    }
  }

  const summarized = Array.from(messagesById.values())
    .sort((left, right) => new Date(right.date || 0).getTime() - new Date(left.date || 0).getTime());

  const topMessages = summarized.slice(0, EMAIL_RESULT_LIMIT);
  return {
    filter: normalizedFilter,
    searchMode,
    elapsedMs: Date.now() - startedAt,
    matchedCount: summarized.length,
    returnedCount: topMessages.length,
    foldersSearched: folders.map((folder) => ({ id: folder.id, name: folder.name || null, type: folder.type || null })),
    folderDiagnostics: folderResults.map(({ messages, ...diagnostics }) => diagnostics),
    messages: topMessages,
  };
}

async function ensureCompanionSpace() {
  try {
    if (!messenger.spaces || typeof messenger.spaces.query !== 'function') {
      console.warn('Spaces API unavailable in this Thunderbird build.');
      return;
    }

    const existing = await messenger.spaces.query({
      isSelfOwned: true,
      name: SPACE_NAME,
    });

    if (existing.length > 0) {
      await messenger.spaces.update(
        existing[0].id,
        SPACE_URL,
        spaceButtonProperties
      );
      return;
    }

    await messenger.spaces.create(
      SPACE_NAME,
      SPACE_URL,
      spaceButtonProperties
    );
  } catch (error) {
    console.error('Failed to initialize AI Companion space:', error);
  }
}

messenger.runtime.onInstalled.addListener(() => {
  ensureCompanionSpace();
});

messenger.runtime.onStartup.addListener(() => {
  ensureCompanionSpace();
});

messenger.runtime.onMessage.addListener((message) => {
  if (!message || typeof message !== 'object') {
    return undefined;
  }

  if (message.type === 'email-search') {
    return performEmailSearch(message.filter || '', message.mode || 'fullText');
  }

  if (message.type === 'delete-messages') {
    return deleteMessagesByMeta(message.messages || []);
  }

  if (message.type === 'open-email') {
    return openEmailByMeta(message.subject, message.date);
  }

  if (message.type === 'download-emails') {
    return downloadEmailsByMeta(message.messages || [], message.account || '');
  }

  if (message.type === 'download-all-emails') {
    return downloadAllAccountEmails(message.account || '');
  }

  if (message.type === 'download-emails-range') {
    return downloadAccountEmailsInRange(message.account || '', message.fromDate, message.toDate);
  }

  return undefined;
});

/**
 * Delete messages identified by {subject, date} pairs.
 * Searches all inbox/sent folders per-message using fromDate/toDate + subject filter.
 */
async function deleteMessagesByMeta(messageMetas) {
  const deleted = [];
  const notFound = [];
  const errors = [];

  // Collect ALL folders across all accounts (not just Inbox/Sent) so we can find any email
  let allFolders = [];
  try {
    const accounts = await messenger.accounts.list();
    function visit(folder) {
      allFolders.push(folder);
      for (const child of (folder.subFolders || [])) visit(child);
    }
    for (const account of accounts) {
      for (const folder of (account.folders || [])) visit(folder);
    }
  } catch (e) {
    // fall back to empty — per-message queries will try without a folder
  }

  const folderById = new Map(allFolders.map((f) => [String(f.id), f]));

  for (const meta of messageMetas) {
    try {
      const subject = String(meta.subject || '').trim();
      if (!subject) {
        notFound.push('(no subject)');
        continue;
      }

      const subjectLower = subject.toLowerCase();
      const dateMs = meta.date ? new Date(meta.date).getTime() : NaN;

      let matched = [];

      if (!Number.isNaN(dateMs)) {
        // Use a ±5 minute date window across all folders in parallel
        const fromDate = new Date(dateMs - 5 * 60 * 1000);
        const toDate = new Date(dateMs + 5 * 60 * 1000);

        const perFolderResults = await Promise.all(
          allFolders.map(async (folder) => {
            try {
              const result = await getAllMessagesForQuery(
                { folderId: folder.id, fromDate, toDate },
                folderById,
                100,
              );
              return result.messages;
            } catch {
              return [];
            }
          })
        );

        const candidates = perFolderResults.flat();
        matched = candidates.filter(
          (m) => String(m.subject || '').trim().toLowerCase() === subjectLower,
        );
      }

      // Fallback: subject-only global search if date unavailable or no match found
      if (matched.length === 0) {
        try {
          const result = await getAllMessagesForQuery({ subject }, folderById, 200);
          matched = result.messages.filter(
            (m) => String(m.subject || '').trim().toLowerCase() === subjectLower,
          );
        } catch {
          // ignore — will report notFound below
        }
      }

      if (matched.length === 0) {
        notFound.push(subject);
        continue;
      }

      // Deduplicate by message id
      const uniqueIds = [...new Set(matched.map((m) => m.id))];

      // Move to Trash (skipTrash=false)
      await messenger.messages.delete(uniqueIds, false);
      deleted.push(subject);
    } catch (error) {
      errors.push({ subject: meta.subject, error: error?.message || String(error) });
    }
  }

  return { deleted, notFound, errors };
}

/**
 * Build a full email payload (body, headers, attachments) from a Thunderbird message object.
 * Shared by both download functions.
 */
async function buildEmailPayload(msg) {
  let from = msg.author || '';
  let to = (msg.recipients || []).join(', ');
  let cc = '', bcc = '', messageId = '';
  let date = msg.date ? new Date(msg.date).toISOString() : null;
  const thunderbirdId = msg.id;
  let body = '';
  const attachmentMeta = [];
  let inReplyTo = '';
  let references = '';

  try {
    const full = await messenger.messages.getFull(msg.id);
    const bodyParts = [], htmlParts = [];
    walkMessageParts(full, bodyParts, htmlParts, attachmentMeta);
    if (bodyParts.length > 0) {
      body = bodyParts.join('\n\n').trim();
    } else if (htmlParts.length > 0) {
      body = htmlParts.join('\n\n').trim();
    }
    const hdrs = full.headers || {};
    if (hdrs.from?.[0]) from = hdrs.from[0];
    if (hdrs.to?.[0]) to = hdrs.to[0];
    if (hdrs.cc?.[0]) cc = hdrs.cc[0];
    if (hdrs.bcc?.[0]) bcc = hdrs.bcc[0];
    if (hdrs['message-id']?.[0]) messageId = hdrs['message-id'][0].trim();
    if (hdrs.date?.[0] && !date) date = hdrs.date[0];
    if (hdrs['in-reply-to']?.[0]) inReplyTo = hdrs['in-reply-to'][0].trim();
    if (hdrs['references']?.[0]) references = hdrs['references'][0].trim();
  } catch { /* fall back to message header values */ }

  // Derive a thread ID: the root Message-ID of the thread.
  // Use the first Message-ID in the References chain, falling back to
  // In-Reply-To, then the email's own Message-ID.
  const normalise = (id) => id ? id.replace(/^<|>$/g, '').trim() : '';
  const threadId = (() => {
    if (references) {
      const ids = references.match(/<[^>]+>/g);
      if (ids && ids.length > 0) return normalise(ids[0]);
    }
    if (inReplyTo) return normalise(inReplyTo);
    return normalise(messageId);
  })();

  const attachments = [];
  try {
    const attList = await messenger.messages.listAttachments(msg.id);
    for (const att of (attList || [])) {
      try {
        const file = await messenger.messages.getAttachmentFile(msg.id, att.partName);
        const buffer = await file.arrayBuffer();
        const uint8 = new Uint8Array(buffer);
        let binary = '';
        const CHUNK = 8192;
        for (let i = 0; i < uint8.length; i += CHUNK) {
          binary += String.fromCharCode(...uint8.subarray(i, i + CHUNK));
        }
        attachments.push({
          name: att.name || 'attachment',
          contentType: att.contentType || 'application/octet-stream',
          dataBase64: btoa(binary),
        });
      } catch { /* skip unreadable attachment */ }
    }
  } catch { /* listAttachments may fail */ }

  const finalAttachments = attachments.length > 0 ? attachments
    : attachmentMeta.map((a) => ({ name: a.name, contentType: a.contentType, dataBase64: null }));

  return { thunderbirdId, messageId, threadId, inReplyTo, references, from, to, cc, bcc, subject: msg.subject || '', date, body, attachments: finalAttachments };
}

/**
 * Download all inbox/sent emails for a given account email address, in batches.
 */
async function downloadAllAccountEmails(accountEmail) {
  const BATCH = 20;

  // Find the target account by identity email
  const accounts = await messenger.accounts.list();
  const targetAccount = accounts.find((a) =>
    (a.identities || []).some((id) => String(id.email || '').toLowerCase() === accountEmail.toLowerCase())
  );

  if (!targetAccount) {
    return { error: `Account not found: ${accountEmail}`, total: 0, saved: 0, skipped: 0, failed: 0 };
  }

  // Collect inbox/sent folders for this account only
  const folders = [];
  const seenIds = new Set();
  function visitForDownload(folder) {
    const type = String(folder.type || '').toLowerCase();
    const name = String(folder.name || '').toLowerCase();
    if ((type === 'inbox' || type === 'sent' || (!type && (name === 'inbox' || name === 'sent'))) && !seenIds.has(folder.id)) {
      seenIds.add(folder.id);
      folders.push(folder);
    }
    for (const child of (folder.subFolders || [])) visitForDownload(child);
  }
  for (const folder of (targetAccount.folders || [])) visitForDownload(folder);

  if (folders.length === 0) {
    return { error: 'No inbox/sent folders found for this account', total: 0, saved: 0, skipped: 0, failed: 0 };
  }

  const folderById = new Map(folders.map((f) => [String(f.id), f]));

  const SENT_CUTOFF = new Date('2020-07-01T00:00:00.000Z');

  // Gather all message headers (lightweight — no body fetch yet)
  const allMessages = [];
  for (const folder of folders) {
    try {
      const type = String(folder.type || '').toLowerCase();
      const name = String(folder.name || '').toLowerCase();
      const isSent = type === 'sent' || (!type && name === 'sent');
      const queryInfo = isSent
        ? { folderId: folder.id, fromDate: SENT_CUTOFF }
        : { folderId: folder.id };
      const result = await getAllMessagesForQuery(queryInfo, folderById, Infinity);
      allMessages.push(...result.messages);
    } catch { /* skip inaccessible folder */ }
  }

  let totalSaved = 0, totalSkipped = 0, totalFailed = 0;

  // Process in batches to keep request sizes manageable
  for (let i = 0; i < allMessages.length; i += BATCH) {
    const batch = allMessages.slice(i, i + BATCH);
    const emailPayloads = [];

    for (const msg of batch) {
      try {
        const payload = await buildEmailPayload(msg);
        emailPayloads.push(payload);
      } catch (e) {
        totalFailed += 1;
      }
    }

    if (emailPayloads.length > 0) {
      try {
        const resp = await fetch('http://127.0.0.1:8787/api/saved-email/download', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ account: accountEmail, emails: emailPayloads, skipExisting: true }),
        });
        const result = await resp.json();
        totalSaved += result.saved || 0;
        totalSkipped += result.skipped || 0;
        totalFailed += (result.failed || []).length;
      } catch (e) {
        totalFailed += emailPayloads.length;
      }
    }
  }

  return { total: allMessages.length, saved: totalSaved, skipped: totalSkipped, failed: totalFailed };
}

/**
 * Download emails for an account within a date range and save to vault (overwriting existing).
 */
async function downloadAccountEmailsInRange(accountEmail, fromDateStr, toDateStr) {
  const BATCH = 20;
  const fromDate = fromDateStr ? new Date(fromDateStr) : null;
  const toDate = toDateStr ? new Date(toDateStr) : null;

  if (!fromDate || isNaN(fromDate) || !toDate || isNaN(toDate)) {
    return { error: 'Invalid fromDate or toDate', total: 0, saved: 0, skipped: 0, failed: 0 };
  }

  const accounts = await messenger.accounts.list();
  const targetAccount = accounts.find((a) =>
    (a.identities || []).some((id) => String(id.email || '').toLowerCase() === accountEmail.toLowerCase())
  );

  if (!targetAccount) {
    return { error: `Account not found: ${accountEmail}`, total: 0, saved: 0, skipped: 0, failed: 0 };
  }

  const folders = [];
  const seenIds = new Set();
  function visitForRange(folder) {
    const type = String(folder.type || '').toLowerCase();
    const name = String(folder.name || '').toLowerCase();
    const isInboxOrSent = type === 'inbox' || type === 'sent'
      || (!type && (name === 'inbox' || name === 'sent'));
    if (isInboxOrSent && !seenIds.has(folder.id)) {
      seenIds.add(folder.id);
      folders.push(folder);
    }
    for (const child of (folder.subFolders || [])) visitForRange(child);
  }
  for (const folder of (targetAccount.folders || [])) visitForRange(folder);

  if (folders.length === 0) {
    return { error: 'No inbox/sent folders found for this account', total: 0, saved: 0, skipped: 0, failed: 0 };
  }

  const folderById = new Map(folders.map((f) => [String(f.id), f]));

  const allMessages = [];
  for (const folder of folders) {
    try {
      const result = await getAllMessagesForQuery(
        { folderId: folder.id, fromDate, toDate },
        folderById,
        Infinity,
      );
      allMessages.push(...result.messages);
    } catch { /* skip inaccessible folder */ }
  }

  // Deduplicate by message id
  const seen = new Set();
  const unique = allMessages.filter((m) => {
    const key = String(m.id);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  let totalSaved = 0, totalSkipped = 0, totalFailed = 0;

  for (let i = 0; i < unique.length; i += BATCH) {
    const batch = unique.slice(i, i + BATCH);
    const emailPayloads = [];

    for (const msg of batch) {
      try {
        const payload = await buildEmailPayload(msg);
        emailPayloads.push(payload);
      } catch {
        totalFailed += 1;
      }
    }

    if (emailPayloads.length > 0) {
      try {
        const resp = await fetch('http://127.0.0.1:8787/api/saved-email/download', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ account: accountEmail, emails: emailPayloads, skipExisting: false }),
        });
        const result = await resp.json();
        totalSaved += result.saved || 0;
        totalSkipped += result.skipped || 0;
        totalFailed += (result.failed || []).length;
      } catch {
        totalFailed += emailPayloads.length;
      }
    }
  }

  return { total: unique.length, saved: totalSaved, skipped: totalSkipped, failed: totalFailed };
}

async function collectAllFolders() {
  const all = [];
  const accounts = await messenger.accounts.list();
  function visit(folder) {
    all.push(folder);
    for (const child of (folder.subFolders || [])) visit(child);
  }
  for (const account of accounts) {
    for (const folder of (account.folders || [])) visit(folder);
  }
  return all;
}

/**
 * Find a single Thunderbird message object by subject + date.
 */
async function findThunderbirdMessage(subject, date, allFolders, folderById) {
  const subjectLower = String(subject || '').trim().toLowerCase();
  const dateMs = date ? new Date(date).getTime() : NaN;

  if (!Number.isNaN(dateMs)) {
    const fromDate = new Date(dateMs - 5 * 60 * 1000);
    const toDate = new Date(dateMs + 5 * 60 * 1000);
    const perFolder = await Promise.all(
      allFolders.map(async (folder) => {
        try {
          const r = await getAllMessagesForQuery({ folderId: folder.id, fromDate, toDate }, folderById, 100);
          return r.messages;
        } catch { return []; }
      })
    );
    const found = perFolder.flat().find((m) => String(m.subject || '').trim().toLowerCase() === subjectLower);
    if (found) return found;
  }

  // Fallback: subject search
  try {
    const r = await getAllMessagesForQuery({ subject: String(subject || '') }, folderById, 50);
    return r.messages.find((m) => String(m.subject || '').trim().toLowerCase() === subjectLower) || null;
  } catch { return null; }
}

/**
 * Download emails from Thunderbird (raw EML + attachments) and POST to local server for saving.
 */
/**
 * Walk a MessagePart tree, collecting plain-text body parts and attachment metadata.
 */
function walkMessageParts(part, bodyParts, htmlParts, attachmentMeta) {
  if (!part) return;
  const ct = String(part.contentType || '').toLowerCase();
  const disp = String(part.headers?.['content-disposition']?.[0] || '').toLowerCase();
  const isAttachment = disp.startsWith('attachment') || (part.name && ct !== 'text/plain' && ct !== 'text/html');

  if (isAttachment) {
    attachmentMeta.push({ name: part.name || 'attachment', contentType: ct });
  } else if (ct === 'text/plain') {
    if (part.body) bodyParts.push(part.body);
  } else if (ct === 'text/html') {
    if (part.body) htmlParts.push(part.body);
  }

  for (const sub of (part.parts || [])) {
    walkMessageParts(sub, bodyParts, htmlParts, attachmentMeta);
  }
}

async function downloadEmailsByMeta(messageMetas, accountEmail) {
  let allFolders = [];
  try { allFolders = await collectAllFolders(); } catch {}
  const folderById = new Map(allFolders.map((f) => [String(f.id), f]));

  const emailPayloads = [];
  const failed = [];

  for (const meta of messageMetas) {
    const subject = String(meta.subject || '').trim();
    try {
      const matched = await findThunderbirdMessage(subject, meta.date, allFolders, folderById);
      if (!matched) {
        failed.push({ subject, error: 'Not found in Thunderbird' });
        continue;
      }
      const payload = await buildEmailPayload(matched);
      emailPayloads.push(payload);
    } catch (error) {
      failed.push({ subject, error: error?.message || String(error) });
    }
  }

  if (emailPayloads.length === 0) {
    return { total: messageMetas.length, saved: 0, savedFiles: [], failed };
  }

  try {
    const resp = await fetch('http://127.0.0.1:8787/api/saved-email/download', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ account: accountEmail, emails: emailPayloads }),
    });
    const serverResult = await resp.json();
    return {
      total: messageMetas.length,
      saved: serverResult.saved || 0,
      savedFiles: serverResult.savedFiles || [],
      failed: [...failed, ...(serverResult.failed || [])],
    };
  } catch (e) {
    return { total: messageMetas.length, saved: 0, savedFiles: [], failed: [...failed, { subject: '(server)', error: e.message }] };
  }
}

/**
 * Open a message in Thunderbird by finding it via subject + date window.
 */
async function openEmailByMeta(subject, date) {
  const subjectStr = String(subject || '').trim();
  if (!subjectStr) {
    return { success: false, error: 'No subject provided' };
  }

  const subjectLower = subjectStr.toLowerCase();
  const dateMs = date ? new Date(date).getTime() : NaN;

  let matched = null;

  // Try date-windowed search first
  if (!Number.isNaN(dateMs)) {
    const fromDate = new Date(dateMs - 5 * 60 * 1000);
    const toDate = new Date(dateMs + 5 * 60 * 1000);
    const folders = await collectTargetFolders();
    const folderById = new Map(folders.map((f) => [String(f.id), f]));

    const perFolderResults = await Promise.all(
      folders.map(async (folder) => {
        try {
          const result = await getAllMessagesForQuery(
            { folderId: folder.id, fromDate, toDate },
            folderById,
            100,
          );
          return result.messages;
        } catch {
          return [];
        }
      })
    );

    matched = perFolderResults.flat().find(
      (m) => String(m.subject || '').trim().toLowerCase() === subjectLower,
    ) || null;
  }

  // Fallback: subject search
  if (!matched) {
    try {
      const result = await getAllMessagesForQuery({ subject: subjectStr }, new Map(), 50);
      matched = result.messages.find(
        (m) => String(m.subject || '').trim().toLowerCase() === subjectLower,
      ) || null;
    } catch {
      // ignore
    }
  }

  if (!matched) {
    return { success: false, error: `Message not found: ${subjectStr}` };
  }

  try {
    await messenger.messageDisplay.open({ messageId: matched.id });
    return { success: true };
  } catch {
    // Fallback: open in a new window
    try {
      await messenger.windows.create({ type: 'messageDisplay', messageId: matched.id });
      return { success: true };
    } catch (err2) {
      return { success: false, error: err2?.message || String(err2) };
    }
  }
}

ensureCompanionSpace();

/**
 * Auto-delete unsolicited emails on receipt if the setting is enabled.
 */
if (messenger.messages?.onNewMailReceived) {
  messenger.messages.onNewMailReceived.addListener(async (folder, messageList) => {
    try {
      const storage = messenger.storage?.local;
      if (!storage) return;

      const saved = await storage.get(['deleteUnsolicited', 'unsolicitedHints']);
      const messages = Array.isArray(messageList?.messages) ? messageList.messages : [];
      if (messages.length === 0) return;

      const hints = Array.isArray(saved?.unsolicitedHints) ? saved.unsolicitedHints : [];

      const payload = messages.map((m) => ({
        subject: m.subject || '',
        author: m.author || '',
        date: m.date ? new Date(m.date).toISOString() : null,
        folderName: folder?.name || '',
      }));

      const resp = await fetch('http://127.0.0.1:8787/api/classify/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: payload, hints }),
      });

      if (!resp.ok) return;
      const data = await resp.json();
      if (!data.success) return;

      const unsolicitedIds = [];
      const solicitedMessages = [];

      (data.messages || []).forEach((m, i) => {
        if (m.unsolicited) {
          if (messages[i]?.id != null) unsolicitedIds.push(messages[i].id);
        } else {
          if (messages[i]) solicitedMessages.push(messages[i]);
        }
      });

      // Delete unsolicited if setting enabled
      if (saved?.deleteUnsolicited && unsolicitedIds.length > 0) {
        await messenger.messages.delete(unsolicitedIds, false);
        console.log(`Auto-deleted ${unsolicitedIds.length} unsolicited message(s) from ${folder?.name}`);
      }

      // Save solicited emails to vault
      if (solicitedMessages.length > 0) {
        // Determine account from folder
        const accountEmail = folder?.accountId
          ? await messenger.accounts.get(folder.accountId).then((a) => a?.identities?.[0]?.email || '').catch(() => '')
          : '';

        if (accountEmail) {
          const emailPayloads = await Promise.all(
            solicitedMessages.map((msg) => buildEmailPayload(msg).catch(() => null))
          );
          const valid = emailPayloads.filter(Boolean);
          if (valid.length > 0) {
            await fetch('http://127.0.0.1:8787/api/saved-email/download', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ account: accountEmail, emails: valid, skipExisting: true }),
            });
            console.log(`Saved ${valid.length} solicited message(s) to vault for ${accountEmail}`);
          }
        }
      }
    } catch (error) {
      console.error('onNewMailReceived: error', error);
    }
  });
}

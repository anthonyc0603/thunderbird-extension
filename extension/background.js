const SPACE_NAME = 'ai_companion';
const SPACE_TITLE = 'AI Companion';
const SPACE_URL = 'dist/index.html';
const SPACE_ICON = 'icons/robot-space.svg';
const SPACE_ICON_LIGHT = 'icons/robot-space-light.svg';

const DEFAULT_SERVER_URL = 'https://emailworker.kurnal.ai';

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

/* ------------------------------------------------------------------ */
/* Remote emailworker API                                              */
/* ------------------------------------------------------------------ */

async function getServerSettings() {
  const saved = await messenger.storage.local.get([
    'serverUrl',
    'serverUsername',
    'serverPassword',
    'deleteUnsolicited',
    'unsolicitedHints',
  ]);
  return {
    serverUrl: String(saved?.serverUrl || DEFAULT_SERVER_URL).trim().replace(/\/+$/, ''),
    serverUsername: String(saved?.serverUsername || '').trim(),
    serverPassword: String(saved?.serverPassword || ''),
    deleteUnsolicited: Boolean(saved?.deleteUnsolicited),
    unsolicitedHints: Array.isArray(saved?.unsolicitedHints) ? saved.unsolicitedHints : [],
  };
}

async function serverPost(path, body) {
  const { serverUrl, serverUsername, serverPassword } = await getServerSettings();
  if (!serverUsername || !serverPassword) {
    throw new Error('Server credentials are not configured (see Settings tab)');
  }

  const resp = await fetch(`${serverUrl}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Basic ${btoa(`${serverUsername}:${serverPassword}`)}`,
    },
    body: JSON.stringify(body),
  });

  let data = null;
  try {
    data = await resp.json();
  } catch { /* non-JSON error response */ }

  if (resp.status === 401) {
    throw new Error('Server rejected the username/password (see Settings tab)');
  }
  if (!resp.ok || data?.success === false) {
    throw new Error(data?.error || `Server error (HTTP ${resp.status})`);
  }
  return data;
}

/**
 * Classify emails as solicited/unsolicited via the remote server.
 * Input: [{author, subject, date, folderName}] — returns the server's
 * annotated array (same order) with an `unsolicited` boolean on each.
 */
async function classifyRemote(emails, hints) {
  // The server accepts at most 500 emails per request — chunk large batches.
  const CHUNK = 400;
  const annotated = [];
  for (let i = 0; i < emails.length; i += CHUNK) {
    const data = await serverPost('/api/classify', { emails: emails.slice(i, i + CHUNK), hints });
    annotated.push(...(Array.isArray(data.emails) ? data.emails : []));
  }
  return annotated;
}

/**
 * Upload full email payloads to the remote server.
 */
async function uploadRemote(account, emails, skipExisting) {
  return serverPost('/api/saved-email/download', { account, emails, skipExisting });
}

/* ------------------------------------------------------------------ */
/* Thunderbird helpers                                                 */
/* ------------------------------------------------------------------ */

function isInboxFolder(folder) {
  const type = String(folder.type || '').toLowerCase();
  const name = String(folder.name || '').toLowerCase();
  return type === 'inbox' || (!type && name === 'inbox');
}

function isInboxOrSentFolder(folder) {
  const type = String(folder.type || '').toLowerCase();
  const name = String(folder.name || '').toLowerCase();
  return type === 'inbox' || type === 'sent' || (!type && (name === 'inbox' || name === 'sent'));
}

function collectFolders(rootFolders, predicate) {
  const folders = [];
  const seen = new Set();
  function visit(folder) {
    if (!folder) return;
    if (predicate(folder) && !seen.has(String(folder.id))) {
      seen.add(String(folder.id));
      folders.push(folder);
    }
    for (const child of (folder.subFolders || [])) visit(child);
  }
  for (const folder of (rootFolders || [])) visit(folder);
  return folders;
}

async function findAccountByEmail(accountEmail) {
  const accounts = await messenger.accounts.list();
  return accounts.find((a) =>
    (a.identities || []).some((id) => String(id.email || '').toLowerCase() === String(accountEmail).toLowerCase())
  ) || null;
}

async function getAllMessagesForQuery(queryInfo, folderById = new Map(), limit = Infinity) {
  if (!messenger.messages || typeof messenger.messages.query !== 'function') {
    throw new Error('Thunderbird messages.query API is unavailable.');
  }

  const collected = [];
  let page;

  try {
    page = await messenger.messages.query(queryInfo);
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
    } else {
      throw error;
    }
  }

  if (Array.isArray(page?.messages)) {
    collected.push(...page.messages);
  }

  while (page?.id && messenger.messages.continueList && collected.length < limit) {
    page = await messenger.messages.continueList(page.id);
    if (Array.isArray(page?.messages)) {
      collected.push(...page.messages);
    }
  }

  return collected.slice(0, limit);
}

/**
 * Collect message headers for an account's folders within a date range.
 * Deduplicates by message id.
 */
async function collectMessagesInRange(accountEmail, fromDateStr, toDateStr, folderPredicate) {
  const fromDate = fromDateStr ? new Date(fromDateStr) : null;
  const toDate = toDateStr ? new Date(toDateStr) : null;
  if (!fromDate || isNaN(fromDate) || !toDate || isNaN(toDate)) {
    throw new Error('Invalid fromDate or toDate');
  }

  const account = await findAccountByEmail(accountEmail);
  if (!account) {
    throw new Error(`Account not found: ${accountEmail}`);
  }

  const folders = collectFolders(account.folders, folderPredicate);
  if (folders.length === 0) {
    throw new Error('No matching folders found for this account');
  }

  const folderById = new Map(folders.map((f) => [String(f.id), f]));
  const folderNameById = new Map(folders.map((f) => [String(f.id), f.name || f.path || String(f.id)]));

  const all = [];
  for (const folder of folders) {
    try {
      const messages = await getAllMessagesForQuery(
        { folderId: folder.id, fromDate, toDate },
        folderById,
        Infinity,
      );
      all.push(...messages);
    } catch { /* skip inaccessible folder */ }
  }

  const seen = new Set();
  const unique = all.filter((m) => {
    const key = String(m.id);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  return { messages: unique, folderNameById };
}

/* ------------------------------------------------------------------ */
/* Message handlers                                                    */
/* ------------------------------------------------------------------ */

/**
 * List account email addresses known to Thunderbird.
 */
async function listAccounts() {
  const accounts = await messenger.accounts.list();
  const emails = [];
  for (const account of (accounts || [])) {
    for (const identity of (account.identities || [])) {
      const email = String(identity.email || '').trim();
      if (email && !emails.includes(email)) emails.push(email);
    }
  }
  return { success: true, accounts: emails };
}

/**
 * Screen an account's inbox for a date range: classify every message via the
 * remote server and return summaries (including Thunderbird message ids so
 * the UI can delete precisely).
 */
async function screenRange(accountEmail, fromDateStr, toDateStr) {
  try {
    const { messages, folderNameById } = await collectMessagesInRange(
      accountEmail, fromDateStr, toDateStr, isInboxFolder,
    );

    if (messages.length === 0) {
      return { success: true, total: 0, unsolicitedCount: 0, messages: [] };
    }

    const { unsolicitedHints } = await getServerSettings();

    const payload = messages.map((m) => ({
      author: m.author || '',
      subject: m.subject || '',
      date: m.date ? new Date(m.date).toISOString() : null,
      folderName: folderNameById.get(String(m.folder?.id || m.folderId || '')) || 'Inbox',
    }));

    const annotated = await classifyRemote(payload, unsolicitedHints);

    const results = messages.map((m, i) => ({
      id: m.id,
      subject: m.subject || '',
      author: m.author || '',
      date: m.date ? new Date(m.date).toISOString() : null,
      folderName: payload[i].folderName,
      unsolicited: Boolean(annotated[i]?.unsolicited),
    })).sort((l, r) => new Date(r.date || 0).getTime() - new Date(l.date || 0).getTime());

    return {
      success: true,
      total: results.length,
      unsolicitedCount: results.filter((m) => m.unsolicited).length,
      messages: results,
    };
  } catch (error) {
    return { success: false, error: error?.message || String(error) };
  }
}

/**
 * Move messages to Trash by Thunderbird message id.
 */
async function deleteMessagesByIds(ids) {
  const validIds = (ids || []).filter((id) => id != null);
  if (validIds.length === 0) {
    return { success: true, deleted: 0 };
  }
  try {
    await messenger.messages.delete(validIds, false);
    return { success: true, deleted: validIds.length };
  } catch (error) {
    return { success: false, error: error?.message || String(error) };
  }
}

/**
 * Upload an account's inbox/sent emails in a date range to the remote server.
 */
async function uploadRange(accountEmail, fromDateStr, toDateStr) {
  const BATCH = 20;

  let collected;
  try {
    collected = await collectMessagesInRange(accountEmail, fromDateStr, toDateStr, isInboxOrSentFolder);
  } catch (error) {
    return { success: false, error: error?.message || String(error), total: 0, saved: 0, skipped: 0, failed: 0 };
  }

  const { messages } = collected;
  let totalSaved = 0, totalSkipped = 0, totalFailed = 0;
  let serverError = '';

  for (let i = 0; i < messages.length; i += BATCH) {
    const batch = messages.slice(i, i + BATCH);
    const emailPayloads = [];

    for (const msg of batch) {
      try {
        emailPayloads.push(await buildEmailPayload(msg));
      } catch {
        totalFailed += 1;
      }
    }

    if (emailPayloads.length > 0) {
      try {
        const result = await uploadRemote(accountEmail, emailPayloads, false);
        totalSaved += result.saved || 0;
        totalSkipped += result.skipped || 0;
        totalFailed += (result.failed || []).length;
      } catch (e) {
        totalFailed += emailPayloads.length;
        serverError = e?.message || String(e);
      }
    }
  }

  return {
    success: !serverError,
    ...(serverError ? { error: serverError } : {}),
    total: messages.length,
    saved: totalSaved,
    skipped: totalSkipped,
    failed: totalFailed,
  };
}

/* ------------------------------------------------------------------ */
/* Email payload building                                              */
/* ------------------------------------------------------------------ */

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

/**
 * Build a full email payload (body, headers, attachments) from a Thunderbird message object.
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

/* ------------------------------------------------------------------ */
/* Companion space + runtime wiring                                    */
/* ------------------------------------------------------------------ */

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

  if (message.type === 'list-accounts') {
    return listAccounts();
  }

  if (message.type === 'screen-range') {
    return screenRange(message.account || '', message.fromDate, message.toDate);
  }

  if (message.type === 'delete-by-ids') {
    return deleteMessagesByIds(message.ids || []);
  }

  if (message.type === 'upload-range') {
    return uploadRange(message.account || '', message.fromDate, message.toDate);
  }

  return undefined;
});

ensureCompanionSpace();

/**
 * On new mail: classify via the remote server, delete unsolicited messages
 * (if the setting is enabled) and upload the rest.
 */
if (messenger.messages?.onNewMailReceived) {
  messenger.messages.onNewMailReceived.addListener(async (folder, messageList) => {
    try {
      const settings = await getServerSettings();
      if (!settings.serverUsername || !settings.serverPassword) return;

      const messages = Array.isArray(messageList?.messages) ? messageList.messages : [];
      if (messages.length === 0) return;

      const payload = messages.map((m) => ({
        subject: m.subject || '',
        author: m.author || '',
        date: m.date ? new Date(m.date).toISOString() : null,
        folderName: folder?.name || '',
      }));

      const annotated = await classifyRemote(payload, settings.unsolicitedHints);

      const unsolicitedIds = [];
      const solicitedMessages = [];

      annotated.forEach((m, i) => {
        if (m.unsolicited) {
          if (messages[i]?.id != null) unsolicitedIds.push(messages[i].id);
        } else {
          if (messages[i]) solicitedMessages.push(messages[i]);
        }
      });

      // Delete unsolicited if setting enabled
      if (settings.deleteUnsolicited && unsolicitedIds.length > 0) {
        await messenger.messages.delete(unsolicitedIds, false);
        console.log(`Auto-deleted ${unsolicitedIds.length} unsolicited message(s) from ${folder?.name}`);
      }

      // Upload solicited emails to the server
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
            await uploadRemote(accountEmail, valid, true);
            console.log(`Uploaded ${valid.length} solicited message(s) for ${accountEmail}`);
          }
        }
      }
    } catch (error) {
      console.error('onNewMailReceived: error', error);
    }
  });
}

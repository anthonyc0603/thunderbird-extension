const fs = require('fs/promises');
const path = require('path');
const { runtime } = require('../runtime');

const PROCESSABLE_EXTENSIONS = new Set(['.pdf', '.doc', '.docx']);

function isProcessable(fileName) {
  return PROCESSABLE_EXTENSIONS.has(path.extname(fileName).toLowerCase());
}

/**
 * Copy a single PDF/Word attachment to RAW_DOCUMENTS_DIR.
 * Use a provided target name (typically the unique vault attachment filename)
 * or fall back to the source basename.
 * Returns { copied: true, destPath } or { skipped: true, destPath } if already present.
 */
async function processAttachment(attachmentFilePath, targetFileName) {
  const rawDocsDir = process.env.RAW_DOCUMENTS_DIR;
  if (!rawDocsDir) throw new Error('RAW_DOCUMENTS_DIR must be set in .env');

  await fs.mkdir(rawDocsDir, { recursive: true });

  const outputName = path.basename(targetFileName || path.basename(attachmentFilePath));
  const destPath = path.join(rawDocsDir, outputName);

  // Skip if already present (idempotency)
  try {
    await fs.access(destPath);
    return { skipped: true, destPath };
  } catch { /* not yet present — continue */ }

  await fs.copyFile(attachmentFilePath, destPath);
  return { copied: true, destPath };
}

/**
 * Copy all PDF/Word attachments in a batch to RAW_DOCUMENTS_DIR.
 * Broadcasts attachment-processed / attachment-processing-error events via WebSocket.
 */
async function processEmailAttachments(accountEmail, attachments) {
  const processable = attachments.filter((a) => isProcessable(a.fileName));
  if (processable.length === 0) return;

  for (const att of processable) {
    try {
      const result = await processAttachment(att.filePath, att.fileName || att.name);
      runtime.topicBroadcast?.({
        type: 'attachment-processed',
        account: accountEmail,
        fileName: att.fileName,
        ...result,
        sentAt: new Date().toISOString(),
      });
    } catch (err) {
      runtime.topicBroadcast?.({
        type: 'attachment-processing-error',
        account: accountEmail,
        fileName: att.fileName,
        error: err.message,
        sentAt: new Date().toISOString(),
      });
    }
  }
}

module.exports = { processEmailAttachments, processAttachment };


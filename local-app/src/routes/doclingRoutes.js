const express = require('express');
const path = require('path');
const { extractDocument } = require('../services/doclingService');
const { listVaultAttachmentsInRange } = require('../services/savedEmailService');
const { processAttachment } = require('../services/attachmentProcessingService');
const { runtime } = require('../runtime');

function buildDoclingRoutes() {
  const router = express.Router();

  /**
   * POST /api/docling/extract
   * Body: { filePath: string, options?: { engine, noVision, model, visionProvider, dpi, accelerator } }
   * Runs extract.py on the given file and returns the DocumentResult JSON.
   * The .extract.json file is also written alongside the source file.
   */
  router.post('/api/docling/extract', async (req, res) => {
    const filePath = String(req.body?.filePath || '').trim();

    if (!filePath) {
      return res.status(400).json({ success: false, error: 'filePath is required' });
    }

    // Basic path traversal guard
    const resolved = path.resolve(filePath);
    if (resolved !== filePath && !filePath.startsWith('/') && !filePath.match(/^[A-Za-z]:\\/)) {
      // Accept absolute paths only
      return res.status(400).json({ success: false, error: 'filePath must be an absolute path' });
    }

    const options = req.body?.options || {};

    try {
      const { result, outputPath } = await extractDocument(resolved, options);
      res.json({ success: true, outputPath, result });
    } catch (error) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  /**
   * POST /api/docling/process-vault-attachments
   * Body: { accountEmail, fromDate, toDate }
   * Scans vault emails in the date range, finds PDF/Word attachments not yet processed,
   * and runs them through the document pipeline in the background.
   * Broadcasts attachment-batch-start / attachment-batch-progress / attachment-batch-complete via WebSocket.
   */
  router.post('/api/docling/process-vault-attachments', async (req, res) => {
    const accountEmail = String(req.body?.accountEmail || '').trim();
    const fromDateStr = String(req.body?.fromDate || '').trim();
    const toDateStr = String(req.body?.toDate || '').trim();

    if (!accountEmail || !fromDateStr || !toDateStr) {
      return res.status(400).json({ success: false, error: 'accountEmail, fromDate, and toDate are required' });
    }

    const fromDate = new Date(fromDateStr);
    const toDate = new Date(toDateStr);
    if (isNaN(fromDate.getTime()) || isNaN(toDate.getTime())) {
      return res.status(400).json({ success: false, error: 'Invalid date format' });
    }

    let attachments;
    try {
      attachments = await listVaultAttachmentsInRange(accountEmail, fromDate, toDate);
    } catch (err) {
      return res.status(500).json({ success: false, error: err.message });
    }

    const jobId = `attbatch_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

    // Respond immediately — processing happens in background
    res.json({ success: true, accepted: true, jobId, total: attachments.length });

    if (attachments.length === 0) return;

    (async () => {
      runtime.topicBroadcast?.({
        type: 'attachment-batch-start',
        jobId,
        total: attachments.length,
        account: accountEmail,
        rawDocumentsDir: process.env.RAW_DOCUMENTS_DIR || null,
        sentAt: new Date().toISOString(),
      });

      let copied = 0;
      let skipped = 0;
      let failed = 0;

      for (let i = 0; i < attachments.length; i++) {
        const att = attachments[i];
        try {
          const result = await processAttachment(att.filePath, att.fileName || att.name);
          if (result?.skipped) {
            skipped++;
          } else {
            copied++;
          }
          runtime.topicBroadcast?.({
            type: 'attachment-batch-progress',
            jobId,
            index: i + 1,
            total: attachments.length,
            fileName: att.fileName,
            result,
            sentAt: new Date().toISOString(),
          });
        } catch (err) {
          failed++;
          runtime.topicBroadcast?.({
            type: 'attachment-batch-progress',
            jobId,
            index: i + 1,
            total: attachments.length,
            fileName: att.fileName,
            error: err.message,
            sentAt: new Date().toISOString(),
          });
        }
      }

      runtime.topicBroadcast?.({
        type: 'attachment-batch-complete',
        jobId,
        copied,
        skipped,
        succeeded: copied + skipped,
        failed,
        total: attachments.length,
        rawDocumentsDir: process.env.RAW_DOCUMENTS_DIR || null,
        sentAt: new Date().toISOString(),
      });
    })().catch(() => {});
  });

  return router;
}

module.exports = { buildDoclingRoutes };

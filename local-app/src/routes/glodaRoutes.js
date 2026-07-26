const express = require('express');
const fs = require('fs/promises');
const path = require('path');
const { glodaSearch, listGlodaAccounts, glodaMessagesSince, glodaMessagesInRange } = require('../services/glodaService');
const { getLatestSavedEmail, getLatestSavedEmailDate, listSavedEmailAccounts, saveDownloadedEmails, purgeNonInboxSent, listEmailsWithAttachments } = require('../services/savedEmailService');
const { classifyUnsolicited } = require('../services/unsolicitedService');
const { buildIndex, searchIndex, indexStatus } = require('../services/vaultSearchService');
const { runtime } = require('../runtime');

function buildGlodaRoutes() {
  const router = express.Router();

  router.post('/api/gloda/search', (req, res) => {
    const filter = String(req.body?.filter || '').trim();
    const mode = String(req.body?.mode || 'subject');

    if (!filter) {
      return res.status(400).json({ success: false, error: 'filter is required' });
    }

    try {
      const result = glodaSearch(filter, mode);
      res.json({ success: true, ...result });
    } catch (error) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  router.get('/api/gloda/accounts', (_req, res) => {
    try {
      const accounts = listGlodaAccounts();
      res.json({ success: true, accounts });
    } catch (error) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  router.get('/api/saved-email/accounts', async (_req, res) => {
    try {
      const result = await listSavedEmailAccounts();
      res.json({ success: true, ...result });
    } catch (error) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  router.post('/api/saved-email/latest', async (req, res) => {
    const account = String(req.body?.account || '').trim();
    if (!account) {
      return res.status(400).json({ success: false, error: 'account is required' });
    }
    // Prevent path traversal
    if (account.includes('/') || account.includes('..') || account.includes('\\')) {
      return res.status(400).json({ success: false, error: 'Invalid account identifier' });
    }
    try {
      const result = await getLatestSavedEmail(account);
      res.json({ success: true, ...result });
    } catch (error) {
      res.status(404).json({ success: false, error: error.message });
    }
  });

  router.post('/api/saved-email/unsaved', async (req, res) => {
    const account = String(req.body?.account || '').trim();
    if (!account) {
      return res.status(400).json({ success: false, error: 'account is required' });
    }
    if (account.includes('/') || account.includes('..') || account.includes('\\')) {
      return res.status(400).json({ success: false, error: 'Invalid account identifier' });
    }
    try {
      const sinceDate = await getLatestSavedEmailDate(account);
      if (!sinceDate) {
        return res.status(404).json({ success: false, error: 'Could not determine date of latest saved email' });
      }
      const messages = glodaMessagesSince(account, sinceDate);
      const apiKey = runtime.clientSettings.openrouterApiKey;
      const annotated = await classifyUnsolicited(messages, apiKey);
      const unsolicited = annotated.filter((m) => m.unsolicited);
      res.json({
        success: true,
        account,
        since: sinceDate.toISOString(),
        totalSince: messages.length,
        unsolicitedCount: unsolicited.length,
        messages: annotated,
      });
    } catch (error) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  router.post('/api/saved-email/download', async (req, res) => {
    const account = String(req.body?.account || '').trim();
    if (!account) {
      return res.status(400).json({ success: false, error: 'account is required' });
    }
    if (account.includes('/') || account.includes('..') || account.includes('\\')) {
      return res.status(400).json({ success: false, error: 'Invalid account identifier' });
    }
    const emails = Array.isArray(req.body?.emails) ? req.body.emails : [];
    if (emails.length === 0) {
      return res.status(400).json({ success: false, error: 'No emails provided' });
    }
    const skipExisting = req.body?.skipExisting === true;
    try {
      const result = await saveDownloadedEmails(account, emails, skipExisting);
      res.json({ success: true, ...result });
    } catch (error) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  router.post('/api/classify/messages', async (req, res) => {
    const messages = Array.isArray(req.body?.messages) ? req.body.messages : [];
    if (messages.length === 0) {
      return res.status(400).json({ success: false, error: 'No messages provided' });
    }
    const hints = Array.isArray(req.body?.hints) ? req.body.hints.map(String).filter(Boolean) : [];
    try {
      const apiKey = runtime.clientSettings.openrouterApiKey;
      const annotated = await classifyUnsolicited(messages, apiKey, hints);
      res.json({ success: true, messages: annotated });
    } catch (error) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  router.post('/api/gloda/unsolicited-range', async (req, res) => {
    const account = String(req.body?.account || '').trim();
    if (!account) {
      return res.status(400).json({ success: false, error: 'account is required' });
    }
    if (account.includes('/') || account.includes('..') || account.includes('\\')) {
      return res.status(400).json({ success: false, error: 'Invalid account identifier' });
    }
    const fromDate = req.body?.fromDate ? new Date(req.body.fromDate) : null;
    const toDate = req.body?.toDate ? new Date(req.body.toDate) : null;
    if (!fromDate || isNaN(fromDate) || !toDate || isNaN(toDate)) {
      return res.status(400).json({ success: false, error: 'Valid fromDate and toDate are required' });
    }
    if (fromDate >= toDate) {
      return res.status(400).json({ success: false, error: 'fromDate must be before toDate' });
    }
    const hints = Array.isArray(req.body?.hints) ? req.body.hints.map(String).filter(Boolean) : [];
    try {
      const messages = glodaMessagesInRange(account, fromDate, toDate);
      const apiKey = runtime.clientSettings.openrouterApiKey;
      const annotated = await classifyUnsolicited(messages, apiKey, hints);
      const unsolicited = annotated.filter((m) => m.unsolicited);
      res.json({
        success: true,
        account,
        fromDate: fromDate.toISOString(),
        toDate: toDate.toISOString(),
        total: messages.length,
        unsolicitedCount: unsolicited.length,
        messages: annotated,
      });
    } catch (error) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  router.post('/api/gloda/unsolicited-month', async (req, res) => {
    const account = String(req.body?.account || '').trim();
    if (!account) {
      return res.status(400).json({ success: false, error: 'account is required' });
    }
    if (account.includes('/') || account.includes('..') || account.includes('\\')) {
      return res.status(400).json({ success: false, error: 'Invalid account identifier' });
    }
    const year = parseInt(req.body?.year, 10);
    const month = parseInt(req.body?.month, 10); // 1-12
    if (!year || !month || month < 1 || month > 12) {
      return res.status(400).json({ success: false, error: 'Valid year and month (1-12) are required' });
    }
    try {
      const startDate = new Date(year, month - 1, 1);
      const endDate = new Date(year, month, 1);
      const messages = glodaMessagesInRange(account, startDate, endDate);
      const apiKey = runtime.clientSettings.openrouterApiKey;
      const annotated = await classifyUnsolicited(messages, apiKey);
      const unsolicited = annotated.filter((m) => m.unsolicited);
      res.json({
        success: true,
        account,
        year,
        month,
        total: messages.length,
        unsolicitedCount: unsolicited.length,
        messages: annotated,
      });
    } catch (error) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  router.post('/api/vault/purge-non-inbox-sent', async (req, res) => {
    const account = String(req.body?.account || '').trim();
    if (!account) return res.status(400).json({ success: false, error: 'account is required' });
    if (account.includes('/') || account.includes('..') || account.includes('\\')) {
      return res.status(400).json({ success: false, error: 'Invalid account identifier' });
    }
    const fromDate = req.body?.fromDate ? new Date(req.body.fromDate) : null;
    const toDate = req.body?.toDate ? new Date(req.body.toDate) : null;
    if (!fromDate || isNaN(fromDate) || !toDate || isNaN(toDate)) {
      return res.status(400).json({ success: false, error: 'Valid fromDate and toDate are required' });
    }
    const dryRun = req.body?.dryRun !== false; // default to dry run
    try {
      const result = await purgeNonInboxSent(account, fromDate, toDate, dryRun);
      res.json({ success: true, ...result });
    } catch (error) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  router.post('/api/vault/index', async (req, res) => {
    const account = String(req.body?.account || '').trim();
    if (!account) return res.status(400).json({ success: false, error: 'account is required' });
    if (account.includes('/') || account.includes('..') || account.includes('\\')) {
      return res.status(400).json({ success: false, error: 'Invalid account identifier' });
    }
    try {
      const result = await buildIndex(account);
      res.json({ success: true, ...result });
    } catch (error) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  router.post('/api/vault/search', (req, res) => {
    const query = String(req.body?.query || '').trim();
    if (!query) return res.status(400).json({ success: false, error: 'query is required' });
    try {
      const result = searchIndex(query);
      res.json({ success: true, ...result });
    } catch (error) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  router.get('/api/vault/status', (_req, res) => {
    res.json({ success: true, ...indexStatus() });
  });

  router.get('/api/vault/email', async (req, res) => {
    const account = String(req.query.account || '').trim();
    const file = String(req.query.file || '').trim();
    if (!account || !file) return res.status(400).json({ success: false, error: 'account and file are required' });
    // Prevent path traversal
    if ([account, file].some((s) => s.includes('/') || s.includes('..') || s.includes('\\'))) {
      return res.status(400).json({ success: false, error: 'Invalid path component' });
    }
    const vaultDir = runtime.clientSettings.vaultDirectory;
    if (!vaultDir) return res.status(500).json({ success: false, error: 'Vault directory not configured' });
    const filePath = path.join(vaultDir, 'documents', 'emails', account, file);
    try {
      const raw = await fs.readFile(filePath, 'utf8');
      const record = JSON.parse(raw);
      res.json({ success: true, record });
    } catch (error) {
      res.status(404).json({ success: false, error: error.message });
    }
  });

  router.get('/api/vault/emails-with-attachments', async (req, res) => {
    const account = String(req.query.account || '').trim();
    if (!account) return res.status(400).json({ success: false, error: 'account is required' });
    try {
      const emails = await listEmailsWithAttachments(account, 10);
      res.json({ success: true, emails });
    } catch (error) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  return router;
}

module.exports = { buildGlodaRoutes };

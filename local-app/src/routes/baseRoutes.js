const express = require('express');
const { listDirectories } = require('../services/directoriesService');

function buildBaseRoutes() {
  const router = express.Router();

  router.get('/health', (_req, res) => {
    res.json({ ok: true, service: 'ai-companion-local-app' });
  });

  router.get('/api/hello', (_req, res) => {
    res.json({
      success: true,
      message: 'Hello from Express on localhost',
      now: new Date().toISOString()
    });
  });

  router.post('/api/directories', async (req, res) => {
    try {
      const result = await listDirectories(req.body?.currentDirectory);
      res.json({ success: true, ...result });
    } catch (error) {
      const status = error.message.includes('not a directory') ? 400 : 500;
      res.status(status).json({ success: false, error: `Unable to read directories: ${error.message}` });
    }
  });

  return router;
}

module.exports = { buildBaseRoutes };

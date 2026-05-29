const express = require('express');
const {
  listTopics,
  readTopic,
  saveTopic,
  createTopic
} = require('../services/topicsService');

function buildTopicsRoutes() {
  const router = express.Router();

  router.post('/api/topics/list', async (req, res) => {
    try {
      const result = await listTopics(req.body?.vaultDirectory);
      res.json({ success: true, ...result });
    } catch (error) {
      res.status(400).json({ success: false, error: error.message });
    }
  });

  router.post('/api/topics/read', async (req, res) => {
    try {
      const result = await readTopic(req.body?.vaultDirectory, req.body?.topicFile);
      res.json({ success: true, ...result });
    } catch (error) {
      res.status(400).json({ success: false, error: error.message });
    }
  });

  router.post('/api/topics/save', async (req, res) => {
    try {
      const result = await saveTopic(req.body?.vaultDirectory, req.body?.topicFile, req.body?.content);
      res.json({ success: true, ...result });
    } catch (error) {
      res.status(400).json({ success: false, error: error.message });
    }
  });

  router.post('/api/topics/create', async (req, res) => {
    try {
      const result = await createTopic(req.body?.vaultDirectory, req.body?.topicName);
      res.json({ success: true, ...result });
    } catch (error) {
      const status = error.message.includes('already exists') ? 409 : 400;
      res.status(status).json({ success: false, error: error.message });
    }
  });

  return router;
}

module.exports = { buildTopicsRoutes };

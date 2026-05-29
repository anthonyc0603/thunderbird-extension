const express = require('express');
const { runQuestion } = require('../services/reactAgentService');
const { runtime } = require('../runtime');

function buildAgentRoutes() {
  const router = express.Router();

  router.post('/api/broadcast', (req, res) => {
    const payload = {
      type: 'server-broadcast',
      sentAt: new Date().toISOString(),
      message: req.body?.message || 'Manual broadcast from HTTP endpoint'
    };

    runtime.topicBroadcast?.(payload);
    res.json({ success: true, sent: payload });
  });

  router.post('/api/question', async (req, res) => {
    const question = String(req.body?.question || '').trim();

    if (!question) {
      res.status(400).json({ success: false, error: 'question is required' });
      return;
    }

    const questionId = `q_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

    runtime.reactBroadcast?.({
      type: 'react-step',
      questionId,
      stepNumber: 1,
      message: 'Planning response and deciding tool use...',
      sentAt: new Date().toISOString()
    });

    runQuestion(questionId, question).catch((error) => {
      runtime.reactBroadcast?.({
        type: 'react-final',
        questionId,
        answer: `Agent error: ${error.message}`,
        sentAt: new Date().toISOString()
      });
    });

    res.json({ success: true, accepted: true, questionId });
  });

  return router;
}

module.exports = { buildAgentRoutes };

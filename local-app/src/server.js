const express = require('express');
const cors = require('cors');
const { WebSocketServer } = require('ws');
const { setBroadcasters } = require('./runtime');
const { buildBaseRoutes } = require('./routes/baseRoutes');
const { buildTopicsRoutes } = require('./routes/topicsRoutes');
const { buildAgentRoutes } = require('./routes/agentRoutes');
const { buildGlodaRoutes } = require('./routes/glodaRoutes');
const { buildDoclingRoutes } = require('./routes/doclingRoutes');
const { createSocketHandler } = require('./ws/socketHandler');

function startServer() {
  const app = express();
  const PORT = process.env.PORT || 8787;

  app.use(cors());
  app.use(express.json({ limit: '50mb' }));

  app.use(buildBaseRoutes());
  app.use(buildTopicsRoutes());
  app.use(buildAgentRoutes());
  app.use(buildGlodaRoutes());
  app.use(buildDoclingRoutes());

  const server = app.listen(PORT, () => {
    console.log(`Local app listening on http://127.0.0.1:${PORT}`);
    console.log(`WebSocket endpoint ws://127.0.0.1:${PORT}/ws`);
  });

  const wss = new WebSocketServer({
    server,
    path: '/ws'
  });

  function broadcast(payload) {
    const serialized = JSON.stringify(payload);
    for (const client of wss.clients) {
      if (client.readyState === 1) {
        client.send(serialized);
      }
    }
  }

  setBroadcasters({
    topicBroadcast: broadcast,
    reactBroadcast: broadcast
  });

  wss.on('connection', createSocketHandler({ broadcast }));

  setInterval(() => {
    broadcast({
      type: 'server-tick',
      sentAt: new Date().toISOString(),
      message: 'Periodic server push message'
    });
  }, 10000);

  return { app, server, wss };
}

module.exports = {
  startServer
};

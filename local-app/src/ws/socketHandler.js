const {
  setActiveSocket,
  clearActiveSocket,
  setClientSettings,
  resolveToolResponse
} = require('../runtime');

function createSocketHandler({ broadcast }) {
  return function onConnection(socket) {
    setActiveSocket(socket);
    console.log('WebSocket client connected');

    socket.send(JSON.stringify({
      type: 'server-welcome',
      message: 'Connected to Express WebSocket stream',
      sentAt: new Date().toISOString()
    }));

    socket.on('message', (rawData) => {
      let parsed;
      const text = rawData.toString();

      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = { type: 'client-message', text };
      }

      if (parsed.type === 'client-settings') {
        setClientSettings({
          vaultDirectory: parsed.vaultDirectory || null,
          openrouterApiKey: parsed.openrouterApiKey || null
        });

        console.log('Updated client settings:', {
          vaultDirectory: parsed.vaultDirectory ? '<set>' : '<not set>',
          openrouterApiKey: parsed.openrouterApiKey ? '<set>' : '<not set>'
        });
        return;
      }

      if (parsed.type === 'tool:search_email_result') {
        resolveToolResponse(parsed.requestId, parsed.result, parsed.error || null);
        return;
      }

      console.log('Message from client:', parsed);
      broadcast({
        type: 'server-echo',
        from: 'express-app',
        original: parsed,
        sentAt: new Date().toISOString()
      });
    });

    socket.on('close', () => {
      clearActiveSocket(socket);
      console.log('WebSocket client disconnected');
    });
  };
}

module.exports = {
  createSocketHandler
};

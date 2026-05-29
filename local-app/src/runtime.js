const runtime = {
  clientSettings: {
    vaultDirectory: null,
    openrouterApiKey: null
  },
  activeSocket: null,
  pendingToolRequests: new Map(),
  topicBroadcast: null,
  reactBroadcast: null
};

function setActiveSocket(socket) {
  runtime.activeSocket = socket;
}

function clearActiveSocket(socket) {
  if (runtime.activeSocket === socket) {
    runtime.activeSocket = null;
  }
}

function setClientSettings(settings) {
  runtime.clientSettings = {
    ...runtime.clientSettings,
    ...settings
  };
}

function setBroadcasters({ topicBroadcast, reactBroadcast }) {
  runtime.topicBroadcast = topicBroadcast;
  runtime.reactBroadcast = reactBroadcast;
}

function requestTool(type, payload, timeoutMs = 25000) {
  if (!runtime.activeSocket || runtime.activeSocket.readyState !== 1) {
    throw new Error('No active extension WebSocket connection');
  }

  const requestId = `${type}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const message = {
    type,
    requestId,
    ...payload
  };

  runtime.activeSocket.send(JSON.stringify(message));

  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      runtime.pendingToolRequests.delete(requestId);
      reject(new Error(`Timed out waiting for ${type} response`));
    }, timeoutMs);

    runtime.pendingToolRequests.set(requestId, {
      resolve: (data) => {
        clearTimeout(timeout);
        resolve(data);
      },
      reject: (error) => {
        clearTimeout(timeout);
        reject(error);
      }
    });
  });
}

function resolveToolResponse(requestId, data, error) {
  const pending = runtime.pendingToolRequests.get(requestId);
  if (!pending) {
    return false;
  }

  runtime.pendingToolRequests.delete(requestId);

  if (error) {
    pending.reject(new Error(error));
  } else {
    pending.resolve(data);
  }

  return true;
}

module.exports = {
  runtime,
  setActiveSocket,
  clearActiveSocket,
  setClientSettings,
  setBroadcasters,
  requestTool,
  resolveToolResponse
};

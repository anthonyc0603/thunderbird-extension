import { useState } from 'react'

const LOCAL_HTTP_URL = 'http://127.0.0.1:8787/api/hello'
const LOCAL_WS_URL = 'ws://127.0.0.1:8787/ws'

export default function ConnectTab() {
  const [httpResponse, setHttpResponse] = useState({ text: 'HTTP idle', isError: false })
  const [wsStatus, setWsStatus] = useState({ text: 'WebSocket disconnected', isError: false })
  const [wsStream, setWsStream] = useState('No incoming messages yet')
  const [isHttpBusy, setIsHttpBusy] = useState(false)
  const [wsSocket, setWsSocket] = useState(null)

  const callHttpEndpoint = async () => {
    setIsHttpBusy(true)
    setHttpResponse({ text: 'Calling localhost API...', isError: false })

    try {
      const response = await fetch(LOCAL_HTTP_URL, {
        method: 'GET',
        headers: { Accept: 'application/json' },
      })

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`)
      }

      const data = await response.json()
      setHttpResponse({ text: JSON.stringify(data, null, 2), isError: false })
    } catch (error) {
      setHttpResponse({ text: `Failed to call localhost: ${error.message}`, isError: true })
    } finally {
      setIsHttpBusy(false)
    }
  }

  const connectWs = () => {
    if (wsSocket && wsSocket.readyState === WebSocket.OPEN) {
      setWsStatus({ text: 'WebSocket already connected', isError: false })
      return
    }

    setWsStatus({ text: 'Connecting WebSocket...', isError: false })
    const socket = new WebSocket(LOCAL_WS_URL)

    socket.addEventListener('open', () => {
      setWsStatus({ text: 'WebSocket connected', isError: false })
      setWsStream('Connected to local Express WebSocket')
    })

    socket.addEventListener('message', (event) => {
      setWsStream(`Incoming: ${event.data}`)
    })

    socket.addEventListener('close', () => {
      setWsStatus({ text: 'WebSocket disconnected', isError: false })
      setWsStream('Connection closed')
      setWsSocket(null)
    })

    socket.addEventListener('error', () => {
      setWsStatus({ text: 'WebSocket error', isError: true })
      setWsStream('Connection error')
    })

    setWsSocket(socket)
  }

  const disconnectWs = () => {
    if (!wsSocket) {
      setWsStatus({ text: 'WebSocket not connected', isError: true })
      return
    }
    wsSocket.close()
  }

  const sendTestMessage = () => {
    if (!wsSocket || wsSocket.readyState !== WebSocket.OPEN) {
      setWsStatus({ text: 'Cannot send: WebSocket not connected', isError: true })
      return
    }

    const payload = {
      type: 'client-message',
      sentAt: new Date().toISOString(),
      text: 'Hello from Thunderbird extension',
    }

    wsSocket.send(JSON.stringify(payload))
    setWsStream(`Outgoing: ${JSON.stringify(payload)}`)
  }

  return (
    <div className="h-full overflow-auto bg-white p-4 text-sm">
      <div className="mx-auto flex max-w-4xl flex-col gap-4">
        <h2 className="text-base font-semibold text-gray-900">Localhost Bridge</h2>

        <section className="rounded-md border border-gray-200 p-3">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="font-medium text-gray-800">HTTP Endpoint</span>
            <button
              type="button"
              className="rounded-md bg-blue-600 px-3 py-2 font-medium text-white disabled:cursor-not-allowed disabled:opacity-50"
              onClick={callHttpEndpoint}
              disabled={isHttpBusy}
            >
              Call Express HTTP Endpoint
            </button>
          </div>
          <pre
            className={`min-h-[52px] overflow-auto rounded-md px-3 py-2 text-xs ${
              httpResponse.isError ? 'bg-red-50 text-red-700' : 'bg-gray-50 text-gray-700'
            }`}
          >
            {httpResponse.text}
          </pre>
        </section>

        <section className="rounded-md border border-gray-200 p-3">
          <div className="mb-2 flex flex-wrap gap-2">
            <button
              type="button"
              className="rounded-md bg-blue-600 px-3 py-2 font-medium text-white"
              onClick={connectWs}
            >
              Connect WebSocket
            </button>
            <button
              type="button"
              className="rounded-md border border-gray-300 bg-white px-3 py-2 font-medium text-gray-700"
              onClick={disconnectWs}
            >
              Disconnect WebSocket
            </button>
            <button
              type="button"
              className="rounded-md border border-gray-300 bg-white px-3 py-2 font-medium text-gray-700"
              onClick={sendTestMessage}
            >
              Send Test Message
            </button>
          </div>

          <div
            className={`mb-2 rounded-md px-3 py-2 ${
              wsStatus.isError ? 'bg-red-50 text-red-700' : 'bg-gray-50 text-gray-700'
            }`}
          >
            {wsStatus.text}
          </div>

          <pre className="min-h-[88px] overflow-auto rounded-md bg-gray-50 px-3 py-2 text-xs text-gray-700">
            {wsStream}
          </pre>
        </section>
      </div>
    </div>
  )
}

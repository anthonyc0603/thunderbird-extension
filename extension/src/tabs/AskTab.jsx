import { useState, useRef, useEffect } from 'react'
import { Loader2, Check, AlertCircle, Send } from 'lucide-react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import rehypeRaw from 'rehype-raw'
import { ensureWsConnected } from '../utils/helpers'

const LOCAL_QUESTION_URL = 'http://127.0.0.1:8787/api/question'

export default function AskTab() {
  const [question, setQuestion] = useState('')
  const [timeline, setTimeline] = useState([])
  const [finalAnswer, setFinalAnswer] = useState('')
  const [emailRefs, setEmailRefs] = useState({})
  const [isLoading, setIsLoading] = useState(false)
  const textareaRef = useRef(null)
  const contentAreaRef = useRef(null)
  let activeQuestionId = null

  // Auto-scroll to bottom when new timeline items added
  useEffect(() => {
    if (contentAreaRef.current) {
      contentAreaRef.current.scrollTop = contentAreaRef.current.scrollHeight
    }
  }, [timeline, finalAnswer])

  // Auto-grow textarea
  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto'
      textareaRef.current.style.height = Math.min(textareaRef.current.scrollHeight, 100) + 'px'
    }
  }, [question])

  const addTimelineItem = (message) => {
    setTimeline((prev) => [...prev, { id: Date.now(), message, status: 'waiting' }])
  }

  const markLastItemDone = () => {
    setTimeline((prev) => {
      const updated = [...prev]
      if (updated.length > 0) {
        updated[updated.length - 1].status = 'done'
      }
      return updated
    })
  }

  const handleWsMessage = (message) => {
    if (!message || typeof message !== 'object') {
      return
    }

    if (activeQuestionId && message.questionId && message.questionId !== activeQuestionId) {
      return
    }

    if (message.type === 'react-step') {
      markLastItemDone()
      addTimelineItem(message.message || '')
    }

    if (message.type === 'react-final') {
      markLastItemDone()
      setFinalAnswer(message.answer || 'No answer returned')
      setEmailRefs(message.emailRefs || {})
      setIsLoading(false)
      setQuestion('')
    }
  }

  const handleSubmit = async () => {
    const trimmedQuestion = question.trim()

    if (!trimmedQuestion) {
      addTimelineItem('Error: Please enter a question first.')
      setIsLoading(false)
      return
    }

    setIsLoading(true)
    setTimeline([])
    setFinalAnswer('')
    setEmailRefs({})
    addTimelineItem('Processing...')

    try {
      await ensureWsConnected(handleWsMessage)

      const response = await fetch(LOCAL_QUESTION_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json',
        },
        body: JSON.stringify({ question: trimmedQuestion }),
      })

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`)
      }

      const data = await response.json()
      activeQuestionId = data.questionId || null
    } catch (error) {
      addTimelineItem(`Error: ${error.message}`)
      setIsLoading(false)
    }
  }

  return (
    <div className="ask-panel">
      <div className="ask-sticky-header p-3 gap-2 flex flex-col">
        <textarea
          ref={textareaRef}
          className="ask-question-input w-full px-3 py-2 border border-gray-300 rounded-lg resize-none text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          placeholder="Ask your question here..."
          rows="1"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyPress={(e) => {
            if (e.key === 'Enter' && e.ctrlKey) {
              handleSubmit()
            }
          }}
        />
        <button
          className={`ask-submit-btn w-full px-4 py-2 rounded-lg font-medium transition-colors flex items-center justify-center gap-2 ${
            isLoading
              ? 'bg-gray-300 text-gray-600 cursor-not-allowed'
              : 'bg-blue-600 text-white hover:bg-blue-700'
          }`}
          onClick={handleSubmit}
          disabled={isLoading}
        >
          {isLoading ? (
            <>
              <Loader2 size={16} className="animate-spin" />
              Processing...
            </>
          ) : (
            <>
              <Send size={16} />
              Send
            </>
          )}
        </button>
      </div>

      <div className="ask-content-area" ref={contentAreaRef}>
        <div className="ask-timeline">
          {timeline.map((item) => (
            <div key={item.id} className="timeline-item">
              <div className={`timeline-icon ${item.status}`}>
                {item.status === 'done' ? (
                  <Check size={16} />
                ) : item.message.startsWith('Error') ? (
                  <AlertCircle size={16} className="text-red-600" />
                ) : (
                  <Loader2 size={16} className="animate-spin text-blue-500" />
                )}
              </div>
              <div className="timeline-content text-sm">{item.message}</div>
            </div>
          ))}
        </div>

        {finalAnswer && (
          <div className="ask-final-answer markdown-content">
            <ReactMarkdown
              remarkPlugins={[remarkGfm]}
              rehypePlugins={[rehypeRaw]}
              components={{
                h1: ({ node, ...props }) => <h1 className="text-base font-semibold mt-3 mb-2" {...props} />,
                h2: ({ node, ...props }) => <h2 className="text-sm font-semibold mt-3 mb-2" {...props} />,
                h3: ({ node, ...props }) => <h3 className="text-sm font-semibold mt-2 mb-1" {...props} />,
                p: ({ node, ...props }) => <p className="mb-2" {...props} />,
                ul: ({ node, ...props }) => <ul className="list-disc list-inside ml-2 mb-2" {...props} />,
                ol: ({ node, ...props }) => <ol className="list-decimal list-inside ml-2 mb-2" {...props} />,
                li: ({ node, ...props }) => <li className="mb-1" {...props} />,
                code: ({ node, inline, ...props }) =>
                  inline ? (
                    <code className="bg-gray-100 px-1.5 py-0.5 rounded font-mono text-xs" {...props} />
                  ) : (
                    <code className="bg-gray-100 p-2 rounded block font-mono text-xs overflow-x-auto mb-2" {...props} />
                  ),
                a: ({ node, href, children, ...props }) => (
                  <a className="text-blue-600 hover:underline" href={href} {...props}>{children}</a>
                ),
                emailref: ({ node, 'data-n': n }) => {
                  const ref = emailRefs[parseInt(n, 10)]
                  if (!ref) return null
                  return (
                    <button
                      className="inline-flex items-center gap-1 text-xs px-1.5 py-0.5 rounded bg-blue-100 text-blue-700 hover:bg-blue-200 transition-colors align-middle"
                      onClick={() => {
                        const runtimeApi = globalThis.messenger?.runtime || globalThis.browser?.runtime
                        runtimeApi?.sendMessage({ type: 'open-email', subject: ref.subject, date: ref.date })
                      }}
                      title={`${ref.subject} — ${ref.author}`}
                    >
                      ✉ Open
                    </button>
                  )
                },
              }}
            >
              {/* Replace [ref:N] markers with custom HTML tags; rehypeRaw parses them, the emailref component renders the button */}
              {finalAnswer.replace(/\[ref:(\d+)\]/g, '<emailref data-n="$1"/>')}
            </ReactMarkdown>
          </div>
        )}
      </div>
    </div>
  )
}

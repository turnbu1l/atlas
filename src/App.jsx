import { useState, useEffect, useRef, useCallback } from 'react'
import './index.css'

const WORKER_URL = import.meta.env.VITE_WORKER_URL || 'http://localhost:8787'

// ── Speech utilities ──────────────────────────────────────────────────────────

function speak(text) {
  if (!window.speechSynthesis) return
  window.speechSynthesis.cancel()
  const utt = new SpeechSynthesisUtterance(text)
  // Prefer a deep male voice
  const voices = window.speechSynthesis.getVoices()
  const preferred = voices.find(v =>
    /daniel|google uk english male|alex|david/i.test(v.name)
  ) || voices.find(v => v.lang.startsWith('en') && !v.name.toLowerCase().includes('female'))
  if (preferred) utt.voice = preferred
  utt.rate = 0.95
  utt.pitch = 0.85
  utt.volume = 1
  window.speechSynthesis.speak(utt)
}

// ── Components ────────────────────────────────────────────────────────────────

function MicButton({ listening, onClick, disabled }) {
  return (
    <button
      onPointerDown={onClick}
      disabled={disabled}
      style={{
        width: 72, height: 72, borderRadius: '50%',
        border: listening ? '2px solid var(--accent)' : '2px solid var(--border)',
        background: listening ? 'var(--accent-glow)' : 'var(--surface)',
        color: listening ? 'var(--accent)' : 'var(--text-muted)',
        cursor: disabled ? 'default' : 'pointer',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        transition: 'all 0.2s',
        boxShadow: listening ? '0 0 24px var(--accent-glow)' : 'none',
        flexShrink: 0,
      }}
    >
      <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 1a3 3 0 00-3 3v8a3 3 0 006 0V4a3 3 0 00-3-3z"/>
        <path d="M19 10v2a7 7 0 01-14 0v-2"/>
        <line x1="12" y1="19" x2="12" y2="23"/>
        <line x1="8" y1="23" x2="16" y2="23"/>
      </svg>
    </button>
  )
}

function Message({ msg }) {
  const isAtlas = msg.role === 'assistant'
  return (
    <div style={{
      display: 'flex', gap: 12, padding: '16px 0',
      flexDirection: isAtlas ? 'row' : 'row-reverse',
      borderBottom: '1px solid var(--border)',
    }}>
      <div style={{
        width: 32, height: 32, borderRadius: '50%', flexShrink: 0,
        background: isAtlas ? 'var(--accent)' : 'var(--surface2)',
        border: '1px solid var(--border)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontSize: 12, fontWeight: 600, color: isAtlas ? '#fff' : 'var(--text-muted)',
        letterSpacing: 0.5,
      }}>
        {isAtlas ? 'A' : 'J'}
      </div>
      <div style={{
        flex: 1, fontSize: 15, lineHeight: 1.6, color: 'var(--text)',
        textAlign: isAtlas ? 'left' : 'right',
        whiteSpace: 'pre-wrap', wordBreak: 'break-word',
      }}>
        {msg.content}
      </div>
    </div>
  )
}

function TypingIndicator() {
  return (
    <div style={{ display: 'flex', gap: 12, padding: '16px 0', alignItems: 'center' }}>
      <div style={{
        width: 32, height: 32, borderRadius: '50%', flexShrink: 0,
        background: 'var(--accent)', display: 'flex', alignItems: 'center',
        justifyContent: 'center', fontSize: 12, fontWeight: 600, color: '#fff',
      }}>A</div>
      <div style={{ display: 'flex', gap: 5, alignItems: 'center', height: 20 }}>
        {[0, 1, 2].map(i => (
          <div key={i} style={{
            width: 6, height: 6, borderRadius: '50%', background: 'var(--accent)',
            opacity: 0.6,
            animation: `pulse 1.2s ease-in-out ${i * 0.2}s infinite`,
          }} />
        ))}
      </div>
    </div>
  )
}

// ── Main App ──────────────────────────────────────────────────────────────────

export default function App() {
  const [messages, setMessages] = useState([
    { role: 'assistant', content: 'Atlas online. How can I help?' }
  ])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [listening, setListening] = useState(false)
  const [voiceEnabled, setVoiceEnabled] = useState(true)
  const [error, setError] = useState(null)

  const bottomRef = useRef(null)
  const inputRef = useRef(null)
  const recognitionRef = useRef(null)

  // Auto-scroll
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, loading])

  // Load voices on mount
  useEffect(() => {
    if (window.speechSynthesis) {
      window.speechSynthesis.getVoices()
      window.speechSynthesis.onvoiceschanged = () => window.speechSynthesis.getVoices()
    }
  }, [])

  const sendMessage = useCallback(async (text) => {
    const trimmed = text.trim()
    if (!trimmed || loading) return

    const userMsg = { role: 'user', content: trimmed }
    const history = [...messages, userMsg]
    setMessages(history)
    setInput('')
    setLoading(true)
    setError(null)

    try {
      const res = await fetch(`${WORKER_URL}/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: history.map(m => ({ role: m.role, content: m.content })),
        }),
      })

      if (!res.ok) throw new Error(`Worker error ${res.status}`)
      const { reply } = await res.json()

      const assistantMsg = { role: 'assistant', content: reply }
      setMessages(prev => [...prev, assistantMsg])
      if (voiceEnabled) speak(reply)
    } catch (err) {
      setError('Could not reach Atlas. Check the worker is running.')
    } finally {
      setLoading(false)
    }
  }, [messages, loading, voiceEnabled])

  const toggleListen = useCallback(() => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition
    if (!SR) { setError('Voice not supported in this browser.'); return }

    if (listening) {
      recognitionRef.current?.stop()
      setListening(false)
      return
    }

    const rec = new SR()
    rec.lang = 'en-GB'
    rec.interimResults = false
    rec.maxAlternatives = 1
    recognitionRef.current = rec

    rec.onstart = () => setListening(true)
    rec.onend = () => setListening(false)
    rec.onerror = () => setListening(false)
    rec.onresult = e => {
      const transcript = e.results[0][0].transcript
      sendMessage(transcript)
    }
    rec.start()
  }, [listening, sendMessage])

  const handleKey = e => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage(input) }
  }

  return (
    <>
      <style>{`
        @keyframes pulse {
          0%, 80%, 100% { transform: scale(0.8); opacity: 0.4; }
          40% { transform: scale(1.2); opacity: 1; }
        }
      `}</style>

      {/* Header */}
      <div style={{
        padding: '16px 20px', borderBottom: '1px solid var(--border)',
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        background: 'var(--surface)', flexShrink: 0,
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{
            width: 8, height: 8, borderRadius: '50%', background: 'var(--accent)',
            boxShadow: '0 0 8px var(--accent)',
          }} />
          <span style={{ fontWeight: 600, fontSize: 15, letterSpacing: 2, textTransform: 'uppercase', color: 'var(--text)' }}>
            Atlas
          </span>
        </div>
        <button
          onClick={() => { setVoiceEnabled(v => !v); window.speechSynthesis?.cancel() }}
          style={{
            background: 'transparent', border: '1px solid var(--border)',
            borderRadius: 6, padding: '5px 12px', color: voiceEnabled ? 'var(--accent)' : 'var(--text-muted)',
            fontSize: 12, cursor: 'pointer', letterSpacing: 0.5,
          }}
        >
          {voiceEnabled ? '🔊 Voice on' : '🔇 Voice off'}
        </button>
      </div>

      {/* Messages */}
      <div style={{
        flex: 1, overflowY: 'auto', padding: '0 20px',
        display: 'flex', flexDirection: 'column',
      }}>
        {messages.map((m, i) => <Message key={i} msg={m} />)}
        {loading && <TypingIndicator />}
        {error && (
          <div style={{
            margin: '12px 0', padding: '10px 14px', borderRadius: 6,
            background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.3)',
            color: '#ef4444', fontSize: 13,
          }}>{error}</div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Input bar */}
      <div style={{
        padding: '16px 20px', borderTop: '1px solid var(--border)',
        background: 'var(--surface)', flexShrink: 0,
        display: 'flex', gap: 12, alignItems: 'flex-end',
        paddingBottom: 'max(16px, env(safe-area-inset-bottom))',
      }}>
        <MicButton listening={listening} onClick={toggleListen} disabled={loading} />
        <textarea
          ref={inputRef}
          value={input}
          onChange={e => setInput(e.target.value)}
          onKeyDown={handleKey}
          placeholder="Ask Atlas anything…"
          rows={1}
          style={{
            flex: 1, background: 'var(--surface2)', border: '1px solid var(--border)',
            borderRadius: 12, padding: '12px 16px', color: 'var(--text)',
            fontSize: 15, fontFamily: 'inherit', resize: 'none', outline: 'none',
            lineHeight: 1.5, maxHeight: 120, overflowY: 'auto',
          }}
        />
        <button
          onClick={() => sendMessage(input)}
          disabled={!input.trim() || loading}
          style={{
            width: 44, height: 44, borderRadius: '50%', border: 'none',
            background: input.trim() && !loading ? 'var(--accent)' : 'var(--surface2)',
            color: input.trim() && !loading ? '#fff' : 'var(--text-muted)',
            cursor: input.trim() && !loading ? 'pointer' : 'default',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            flexShrink: 0, transition: 'all 0.15s',
          }}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <line x1="12" y1="19" x2="12" y2="5"/><polyline points="5 12 12 5 19 12"/>
          </svg>
        </button>
      </div>
    </>
  )
}

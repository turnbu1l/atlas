import { useState, useEffect, useRef, useCallback } from 'react'
import './index.css'

const WORKER_URL = import.meta.env.VITE_WORKER_URL || 'http://localhost:8787'

// ── Speech ────────────────────────────────────────────────────────────────────

function speak(text, onStart, onEnd) {
  if (!window.speechSynthesis) return
  window.speechSynthesis.cancel()
  const utt = new SpeechSynthesisUtterance(text)
  const voices = window.speechSynthesis.getVoices()
  const preferred = voices.find(v =>
    /daniel|google uk english male|alex|david/i.test(v.name)
  ) || voices.find(v => v.lang.startsWith('en') && !v.name.toLowerCase().includes('female'))
  if (preferred) utt.voice = preferred
  utt.rate = 0.95
  utt.pitch = 0.85
  utt.volume = 1
  utt.onstart = onStart
  utt.onend = onEnd
  utt.onerror = onEnd
  window.speechSynthesis.speak(utt)
}

// ── Jarvis Orb ────────────────────────────────────────────────────────────────

function JarvisOrb({ speaking, listening }) {
  const state = speaking ? 'speaking' : listening ? 'listening' : 'idle'
  const label = speaking ? 'TRANSMITTING' : listening ? 'LISTENING' : 'STANDBY'

  return (
    <div className="orb-section">
      <div className={`orb-container orb-${state}`}>
        <div className="orb-arc" />
        <div className="orb-arc-inner" />
        <div className="orb-ring orb-ring-1" />
        <div className="orb-ring orb-ring-2" />
        <div className="orb-ring orb-ring-3" />
        <div className="orb-ring orb-ring-4" />
        <div className="orb-core" />
      </div>
      <div className={`orb-status orb-${state}`}>{label}</div>
    </div>
  )
}

// ── Mic Button ────────────────────────────────────────────────────────────────

function MicButton({ listening, onClick, disabled }) {
  return (
    <button
      onPointerDown={onClick}
      disabled={disabled}
      style={{
        width: 52, height: 52, borderRadius: '50%', flexShrink: 0,
        border: listening ? '1px solid #00ffaa' : '1px solid var(--border)',
        background: listening ? 'rgba(0,255,170,0.08)' : 'var(--surface2)',
        color: listening ? '#00ffaa' : 'var(--text-muted)',
        cursor: disabled ? 'default' : 'pointer',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        transition: 'all 0.2s',
        boxShadow: listening ? '0 0 16px rgba(0,255,170,0.35)' : 'none',
      }}
    >
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 1a3 3 0 00-3 3v8a3 3 0 006 0V4a3 3 0 00-3-3z"/>
        <path d="M19 10v2a7 7 0 01-14 0v-2"/>
        <line x1="12" y1="19" x2="12" y2="23"/>
        <line x1="8" y1="23" x2="16" y2="23"/>
      </svg>
    </button>
  )
}

// ── Message ───────────────────────────────────────────────────────────────────

function Message({ msg }) {
  const isAtlas = msg.role === 'assistant'
  return (
    <div style={{
      display: 'flex', gap: 10, padding: '12px 0',
      flexDirection: isAtlas ? 'row' : 'row-reverse',
      borderBottom: '1px solid rgba(0,229,255,0.06)',
    }}>
      <div style={{
        width: 28, height: 28, borderRadius: '50%', flexShrink: 0,
        background: isAtlas ? 'rgba(0,229,255,0.12)' : 'rgba(255,255,255,0.05)',
        border: isAtlas ? '1px solid rgba(0,229,255,0.4)' : '1px solid rgba(255,255,255,0.1)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontSize: 10, fontWeight: 700, letterSpacing: 0.5,
        color: isAtlas ? 'var(--accent)' : 'var(--text-muted)',
      }}>
        {isAtlas ? 'A' : 'U'}
      </div>
      <div style={{
        flex: 1, fontSize: 14, lineHeight: 1.65,
        color: isAtlas ? 'var(--text)' : 'rgba(150,200,255,0.75)',
        textAlign: isAtlas ? 'left' : 'right',
        whiteSpace: 'pre-wrap', wordBreak: 'break-word',
      }}>
        {msg.content}
      </div>
    </div>
  )
}

// ── Typing Indicator ──────────────────────────────────────────────────────────

function TypingIndicator() {
  return (
    <div style={{ display: 'flex', gap: 10, padding: '12px 0', alignItems: 'center' }}>
      <div style={{
        width: 28, height: 28, borderRadius: '50%', flexShrink: 0,
        background: 'rgba(0,229,255,0.12)', border: '1px solid rgba(0,229,255,0.4)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontSize: 10, fontWeight: 700, color: 'var(--accent)',
      }}>A</div>
      <div style={{ display: 'flex', gap: 5, alignItems: 'center' }}>
        {[0, 1, 2].map(i => (
          <div key={i} style={{
            width: 5, height: 5, borderRadius: '50%', background: 'var(--accent)',
            animation: `pulse 1.2s ease-in-out ${i * 0.2}s infinite`,
          }} />
        ))}
      </div>
    </div>
  )
}

// ── App ───────────────────────────────────────────────────────────────────────

export default function App() {
  const [messages, setMessages] = useState([
    { role: 'assistant', content: 'Atlas online. How can I help?' }
  ])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [listening, setListening] = useState(false)
  const [speaking, setSpeaking] = useState(false)
  const [voiceEnabled, setVoiceEnabled] = useState(true)
  const [error, setError] = useState(null)

  const bottomRef = useRef(null)
  const inputRef = useRef(null)
  const recognitionRef = useRef(null)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, loading])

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
      setMessages(prev => [...prev, { role: 'assistant', content: reply }])

      if (voiceEnabled) {
        speak(reply, () => setSpeaking(true), () => setSpeaking(false))
      }
    } catch {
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
    rec.onresult = e => sendMessage(e.results[0][0].transcript)
    rec.start()
  }, [listening, sendMessage])

  const handleKey = e => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage(input) }
  }

  return (
    <>
      {/* Header */}
      <div className="hud-panel" style={{
        padding: '14px 20px',
        borderBottom: '1px solid var(--border)',
        background: 'var(--surface)',
        flexShrink: 0,
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{
            width: 7, height: 7, borderRadius: '50%',
            background: 'var(--accent)',
            boxShadow: '0 0 10px var(--accent)',
          }} />
          <span style={{
            fontWeight: 700, fontSize: 13, letterSpacing: 5,
            textTransform: 'uppercase', color: 'var(--accent)',
            textShadow: '0 0 12px rgba(0,229,255,0.5)',
          }}>
            Atlas
          </span>
        </div>
        <button
          onClick={() => {
            setVoiceEnabled(v => !v)
            window.speechSynthesis?.cancel()
            setSpeaking(false)
          }}
          style={{
            background: 'transparent',
            border: '1px solid var(--border)',
            borderRadius: 4, padding: '4px 10px',
            color: voiceEnabled ? 'var(--accent)' : 'var(--text-muted)',
            fontSize: 11, cursor: 'pointer', letterSpacing: 1,
            textTransform: 'uppercase',
          }}
        >
          {voiceEnabled ? 'Voice On' : 'Voice Off'}
        </button>
      </div>

      {/* Jarvis Orb */}
      <JarvisOrb speaking={speaking} listening={listening} />

      {/* Messages */}
      <div style={{
        flex: 1, overflowY: 'auto', padding: '0 20px',
        borderTop: '1px solid var(--border)',
      }}>
        {messages.map((m, i) => <Message key={i} msg={m} />)}
        {loading && <TypingIndicator />}
        {error && (
          <div style={{
            margin: '10px 0', padding: '9px 13px', borderRadius: 4,
            background: 'rgba(255,61,110,0.08)', border: '1px solid rgba(255,61,110,0.3)',
            color: '#ff3d6e', fontSize: 12, letterSpacing: 0.5,
          }}>{error}</div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Input bar */}
      <div style={{
        padding: '14px 20px', borderTop: '1px solid var(--border)',
        background: 'var(--surface)', flexShrink: 0,
        display: 'flex', gap: 10, alignItems: 'flex-end',
        paddingBottom: 'max(14px, env(safe-area-inset-bottom))',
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
            flex: 1,
            background: 'var(--surface2)',
            border: '1px solid var(--border)',
            borderRadius: 6, padding: '11px 14px',
            color: 'var(--text)', fontSize: 14,
            fontFamily: 'inherit', resize: 'none', outline: 'none',
            lineHeight: 1.5, maxHeight: 110, overflowY: 'auto',
          }}
        />
        <button
          onClick={() => sendMessage(input)}
          disabled={!input.trim() || loading}
          style={{
            width: 44, height: 44, borderRadius: '50%', border: 'none',
            background: input.trim() && !loading
              ? 'linear-gradient(135deg, #00aaff, #0044cc)'
              : 'var(--surface2)',
            color: input.trim() && !loading ? '#fff' : 'var(--text-muted)',
            cursor: input.trim() && !loading ? 'pointer' : 'default',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            flexShrink: 0, transition: 'all 0.15s',
            boxShadow: input.trim() && !loading ? '0 0 14px rgba(0,170,255,0.4)' : 'none',
          }}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <line x1="12" y1="19" x2="12" y2="5"/>
            <polyline points="5 12 12 5 19 12"/>
          </svg>
        </button>
      </div>
    </>
  )
}

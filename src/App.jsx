import { useState, useEffect, useRef, useCallback } from 'react'
import './index.css'

const WORKER_URL = import.meta.env.VITE_WORKER_URL || 'https://atlas-worker.mountainmulletmechanic.workers.dev'
const HISTORY_KEY = 'atlas_history'
const MAX_HISTORY = 30

// ── WMO weather code → emoji ──────────────────────────────────────────────────
function weatherIcon(code) {
  if (code === 0) return '☀️'
  if (code <= 2) return '⛅'
  if (code === 3) return '☁️'
  if (code <= 48) return '🌫️'
  if (code <= 55) return '🌦️'
  if (code <= 65) return '🌧️'
  if (code <= 77) return '❄️'
  if (code <= 82) return '🌧️'
  if (code <= 99) return '⛈️'
  return '🌡️'
}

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

// ── History helpers ───────────────────────────────────────────────────────────
function loadHistory() {
  try { return JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]') } catch { return [] }
}

function saveSession(sessionId, messages) {
  if (messages.length < 2) return
  const title = messages.find(m => m.role === 'user')?.content?.slice(0, 60) || 'Conversation'
  const history = loadHistory().filter(s => s.id !== sessionId)
  history.unshift({ id: sessionId, title, messages, savedAt: Date.now() })
  localStorage.setItem(HISTORY_KEY, JSON.stringify(history.slice(0, MAX_HISTORY)))
}

// ── Jarvis Orb ────────────────────────────────────────────────────────────────
function JarvisOrb({ speaking, listening, onClick }) {
  const state = speaking ? 'speaking' : listening ? 'listening' : 'idle'
  const label = speaking ? 'TRANSMITTING' : listening ? 'LISTENING' : 'STANDBY'
  return (
    <div className="orb-section" onClick={onClick} style={{ cursor: 'pointer' }}>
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
      <div style={{ fontSize: 9, letterSpacing: 2, color: 'var(--text-muted)', marginTop: 2 }}>
        TAP FOR IMMERSIVE
      </div>
    </div>
  )
}

// ── Fullscreen Orb Overlay ────────────────────────────────────────────────────
function FullscreenOrb({ speaking, listening, onClose, onToggleMic }) {
  const state = speaking ? 'speaking' : listening ? 'listening' : 'idle'
  const label = speaking ? 'TRANSMITTING' : listening ? 'LISTENING' : 'STANDBY'

  return (
    <div className="fs-orb-overlay" onClick={onClose}>
      <button
        className="fs-close-btn"
        onClick={e => { e.stopPropagation(); onClose() }}
      >✕</button>

      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 24 }}
        onClick={e => e.stopPropagation()}
      >
        <div className={`orb-container orb-${state}`} style={{ width: 260, height: 260 }}>
          <div className="orb-arc" style={{ width: 230, height: 230 }} />
          <div className="orb-arc-inner" style={{ width: 170, height: 170 }} />
          <div className="orb-ring orb-ring-1" />
          <div className="orb-ring orb-ring-2" />
          <div className="orb-ring orb-ring-3" />
          <div className="orb-ring orb-ring-4" />
          <div className="orb-core" style={{ width: 64, height: 64 }} />
        </div>

        <div style={{ fontSize: 11, letterSpacing: 4, color: 'var(--accent)', opacity: 0.8 }}>
          {label}
        </div>

        <button
          onClick={onToggleMic}
          style={{
            width: 72, height: 72, borderRadius: '50%',
            border: listening ? '1px solid #00ffaa' : '1px solid var(--border)',
            background: listening ? 'rgba(0,255,170,0.1)' : 'var(--surface2)',
            color: listening ? '#00ffaa' : 'var(--text-muted)',
            cursor: 'pointer',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            boxShadow: listening ? '0 0 20px rgba(0,255,170,0.4)' : 'none',
            transition: 'all 0.2s',
          }}
        >
          <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 1a3 3 0 00-3 3v8a3 3 0 006 0V4a3 3 0 00-3-3z"/>
            <path d="M19 10v2a7 7 0 01-14 0v-2"/>
            <line x1="12" y1="19" x2="12" y2="23"/>
            <line x1="8" y1="23" x2="16" y2="23"/>
          </svg>
        </button>

        <div style={{ fontSize: 11, color: 'var(--text-muted)', letterSpacing: 1 }}>
          {listening ? 'Tap to stop' : 'Tap to speak'}
        </div>
      </div>
    </div>
  )
}

// ── History Drawer ────────────────────────────────────────────────────────────
function HistoryDrawer({ history, onLoad, onClose, onClear }) {
  return (
    <>
      <div className="drawer-backdrop" onClick={onClose} />
      <div className="history-drawer">
        <div style={{
          padding: '16px 16px 12px',
          borderBottom: '1px solid var(--border)',
          display: 'flex', justifyContent: 'space-between', alignItems: 'center',
        }}>
          <span style={{ fontSize: 11, letterSpacing: 3, color: 'var(--accent)', textTransform: 'uppercase' }}>
            History
          </span>
          <div style={{ display: 'flex', gap: 8 }}>
            <button onClick={onClear} style={ghostBtn} title="Clear all history">
              Clear
            </button>
            <button onClick={onClose} style={ghostBtn}>✕</button>
          </div>
        </div>
        <div style={{ overflowY: 'auto', flex: 1 }}>
          {history.length === 0 ? (
            <div style={{ padding: 24, color: 'var(--text-muted)', fontSize: 13, textAlign: 'center' }}>
              No history yet
            </div>
          ) : history.map(session => (
            <div
              key={session.id}
              onClick={() => { onLoad(session); onClose() }}
              style={{
                padding: '12px 16px',
                borderBottom: '1px solid rgba(0,229,255,0.06)',
                cursor: 'pointer',
                transition: 'background 0.15s',
              }}
              onMouseEnter={e => e.currentTarget.style.background = 'rgba(0,229,255,0.05)'}
              onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
            >
              <div style={{ fontSize: 13, color: 'var(--text)', marginBottom: 3, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {session.title}
              </div>
              <div style={{ fontSize: 10, color: 'var(--text-muted)', letterSpacing: 0.5 }}>
                {new Date(session.savedAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                {' · '}{session.messages.length} messages
              </div>
            </div>
          ))}
        </div>
      </div>
    </>
  )
}

const ghostBtn = {
  background: 'transparent', border: '1px solid var(--border)',
  borderRadius: 4, padding: '3px 8px', color: 'var(--text-muted)',
  fontSize: 11, cursor: 'pointer', letterSpacing: 0.5,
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
const INIT_MESSAGES = [{ role: 'assistant', content: 'Atlas online. How can I help?' }]

export default function App() {
  const [messages, setMessages] = useState(INIT_MESSAGES)
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [listening, setListening] = useState(false)
  const [speaking, setSpeaking] = useState(false)
  const [voiceEnabled, setVoiceEnabled] = useState(true)
  const [error, setError] = useState(null)
  const [showHistory, setShowHistory] = useState(false)
  const [history, setHistory] = useState(loadHistory)
  const [orbFullscreen, setOrbFullscreen] = useState(false)
  const [weather, setWeather] = useState(null)
  const [clock, setClock] = useState('')

  const bottomRef = useRef(null)
  const inputRef = useRef(null)
  const recognitionRef = useRef(null)
  const sessionId = useRef(Date.now().toString())

  // Clock
  useEffect(() => {
    const tick = () => setClock(new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' }))
    tick()
    const id = setInterval(tick, 1000)
    return () => clearInterval(id)
  }, [])

  // Weather via geolocation + Open-Meteo
  useEffect(() => {
    if (!navigator.geolocation) return
    navigator.geolocation.getCurrentPosition(async pos => {
      try {
        const { latitude: lat, longitude: lon } = pos.coords
        const res = await fetch(
          `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,weather_code&temperature_unit=celsius`
        )
        const data = await res.json()
        const temp = Math.round(data.current.temperature_2m)
        const code = data.current.weather_code
        setWeather({ temp, icon: weatherIcon(code) })
      } catch {}
    }, () => {})
  }, [])

  // Load voices
  useEffect(() => {
    if (window.speechSynthesis) {
      window.speechSynthesis.getVoices()
      window.speechSynthesis.onvoiceschanged = () => window.speechSynthesis.getVoices()
    }
  }, [])

  // Auto-scroll
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, loading])

  // Escape exits fullscreen
  useEffect(() => {
    const handler = e => { if (e.key === 'Escape') setOrbFullscreen(false) }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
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
        body: JSON.stringify({ messages: history }),
      })
      if (!res.ok) throw new Error(`Worker error ${res.status}`)
      const { reply } = await res.json()
      const next = [...history, { role: 'assistant', content: reply }]
      setMessages(next)
      saveSession(sessionId.current, next)
      setHistory(loadHistory())
      if (voiceEnabled) speak(reply, () => setSpeaking(true), () => setSpeaking(false))
    } catch {
      setError('Could not reach Atlas. Check your connection.')
    } finally {
      setLoading(false)
    }
  }, [messages, loading, voiceEnabled])

  const toggleListen = useCallback(() => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition
    if (!SR) { setError('Voice not supported in this browser.'); return }
    if (listening) { recognitionRef.current?.stop(); setListening(false); return }
    const rec = new SR()
    rec.lang = 'en-GB'; rec.interimResults = false; rec.maxAlternatives = 1
    recognitionRef.current = rec
    rec.onstart = () => setListening(true)
    rec.onend = () => setListening(false)
    rec.onerror = () => setListening(false)
    rec.onresult = e => sendMessage(e.results[0][0].transcript)
    rec.start()
  }, [listening, sendMessage])

  const startNewChat = () => {
    sessionId.current = Date.now().toString()
    setMessages(INIT_MESSAGES)
    setError(null)
    window.speechSynthesis?.cancel()
    setSpeaking(false)
  }

  const loadSession = (session) => {
    sessionId.current = session.id
    setMessages(session.messages)
    setError(null)
  }

  const clearHistory = () => {
    localStorage.removeItem(HISTORY_KEY)
    setHistory([])
  }

  const handleKey = e => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage(input) }
  }

  const today = new Date().toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })

  return (
    <>
      {/* History Drawer */}
      {showHistory && (
        <HistoryDrawer
          history={history}
          onLoad={loadSession}
          onClose={() => setShowHistory(false)}
          onClear={clearHistory}
        />
      )}

      {/* Fullscreen Orb */}
      {orbFullscreen && (
        <FullscreenOrb
          speaking={speaking}
          listening={listening}
          onClose={() => setOrbFullscreen(false)}
          onToggleMic={toggleListen}
        />
      )}

      {/* Header */}
      <div className="hud-panel" style={{
        padding: '10px 16px',
        borderBottom: '1px solid var(--border)',
        background: 'var(--surface)',
        flexShrink: 0,
        display: 'flex', flexDirection: 'column', gap: 6,
      }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <button
              onClick={() => setShowHistory(v => !v)}
              style={{ ...ghostBtn, fontSize: 16, padding: '2px 6px', border: 'none', color: 'var(--text-muted)' }}
              title="History"
            >☰</button>
            <div style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--accent)', boxShadow: '0 0 8px var(--accent)' }} />
            <span style={{ fontWeight: 700, fontSize: 12, letterSpacing: 5, textTransform: 'uppercase', color: 'var(--accent)', textShadow: '0 0 12px rgba(0,229,255,0.5)' }}>
              Atlas
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button onClick={startNewChat} style={ghostBtn} title="New conversation">+ New</button>
            <button
              onClick={() => { setVoiceEnabled(v => !v); window.speechSynthesis?.cancel(); setSpeaking(false) }}
              style={{ ...ghostBtn, color: voiceEnabled ? 'var(--accent)' : 'var(--text-muted)' }}
            >
              {voiceEnabled ? '🔊' : '🔇'}
            </button>
          </div>
        </div>

        {/* Status bar */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span style={{ fontSize: 10, color: 'var(--text-muted)', letterSpacing: 1 }}>{today}</span>
          <span style={{ fontSize: 11, color: 'var(--accent)', letterSpacing: 2, fontVariantNumeric: 'tabular-nums', opacity: 0.8 }}>{clock}</span>
          <span style={{ fontSize: 10, color: 'var(--text-muted)', letterSpacing: 0.5 }}>
            {weather ? `${weather.icon} ${weather.temp}°C` : '—'}
          </span>
        </div>
      </div>

      {/* Orb */}
      <JarvisOrb
        speaking={speaking}
        listening={listening}
        onClick={() => setOrbFullscreen(true)}
      />

      {/* Messages */}
      <div style={{ flex: 1, overflowY: 'auto', padding: '0 20px', borderTop: '1px solid var(--border)' }}>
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
        padding: '14px 16px', borderTop: '1px solid var(--border)',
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
            flex: 1, background: 'var(--surface2)', border: '1px solid var(--border)',
            borderRadius: 6, padding: '11px 14px', color: 'var(--text)',
            fontSize: 14, fontFamily: 'inherit', resize: 'none', outline: 'none',
            lineHeight: 1.5, maxHeight: 110, overflowY: 'auto',
          }}
        />
        <button
          onClick={() => sendMessage(input)}
          disabled={!input.trim() || loading}
          style={{
            width: 44, height: 44, borderRadius: '50%', border: 'none',
            background: input.trim() && !loading ? 'linear-gradient(135deg, #00aaff, #0044cc)' : 'var(--surface2)',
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

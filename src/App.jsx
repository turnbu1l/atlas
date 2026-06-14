import { useState, useEffect, useRef, useCallback } from 'react'

const WORKER_URL = import.meta.env.VITE_WORKER_URL || 'http://127.0.0.1:3737'
const HISTORY_KEY = 'atlas_history'
const MAX_HISTORY = 30

function saveSession(sessionId, messages) {
  if (messages.length < 2) return
  const title = messages.find(m => m.role === 'user')?.content?.slice(0, 60) || 'Conversation'
  try {
    const history = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]').filter(s => s.id !== sessionId)
    history.unshift({ id: sessionId, title, messages, savedAt: Date.now() })
    localStorage.setItem(HISTORY_KEY, JSON.stringify(history.slice(0, MAX_HISTORY)))
  } catch {}
}

// ── Speech ────────────────────────────────────────────────────────────────────
function browserSpeak(text, onStart, onEnd) {
  if (!window.speechSynthesis) { onEnd?.(); return }
  window.speechSynthesis.cancel()
  const utt = new SpeechSynthesisUtterance(text)
  const voices = window.speechSynthesis.getVoices()
  const preferred = voices.find(v => /daniel|google uk english male|alex|david/i.test(v.name))
    || voices.find(v => v.lang.startsWith('en') && !v.name.toLowerCase().includes('female'))
  if (preferred) utt.voice = preferred
  utt.rate = 0.95; utt.pitch = 0.85; utt.volume = 1
  utt.onstart = onStart; utt.onend = onEnd; utt.onerror = onEnd
  window.speechSynthesis.speak(utt)
}

let currentAudio = null

async function speak(text, onStart, onEnd) {
  try {
    const res = await fetch(`${WORKER_URL}/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
    })
    if (res.ok) {
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const audio = new Audio(url)
      currentAudio = audio
      audio.onplay = onStart
      audio.onended = () => { currentAudio = null; URL.revokeObjectURL(url); onEnd?.() }
      audio.onerror = () => { currentAudio = null; URL.revokeObjectURL(url); browserSpeak(text, onStart, onEnd) }
      await audio.play()
      return
    }
  } catch {}
  browserSpeak(text, onStart, onEnd)
}

function stopSpeaking() {
  if (currentAudio) { currentAudio.pause(); currentAudio = null }
  if (window.speechSynthesis) window.speechSynthesis.cancel()
}

// ── Readout Panel ─────────────────────────────────────────────────────────────
function ReadoutPanel({ items, align }) {
  return (
    <div style={{
      position: 'absolute',
      top: '50%', transform: 'translateY(-50%)',
      ...(align === 'left' ? { left: 28 } : { right: 28 }),
      display: 'flex', flexDirection: 'column', gap: 16,
      pointerEvents: 'none', zIndex: 1,
    }}>
      {items.map(({ label, value }) => (
        <div key={label} style={{ textAlign: align }}>
          <div style={{ fontSize: 7, letterSpacing: 3, color: 'rgba(0,229,255,0.28)', fontWeight: 700, fontFamily: "'Courier New', monospace" }}>{label}</div>
          <div style={{ fontSize: 9, letterSpacing: 2, color: 'rgba(0,229,255,0.55)', marginTop: 2, fontFamily: "'Courier New', monospace" }}>{value}</div>
        </div>
      ))}
    </div>
  )
}

// ── Radar Overlay ─────────────────────────────────────────────────────────────
function RadarOverlay({ data, onClose }) {
  const [timeLeft, setTimeLeft] = useState(30)
  const [selected, setSelected] = useState(null)
  const { userLat, userLon, aircraft } = data
  const R = 158
  const circ = 2 * Math.PI * R

  useEffect(() => {
    if (timeLeft <= 0) { onClose(); return }
    const id = setTimeout(() => setTimeLeft(t => t - 1), 1000)
    return () => clearTimeout(id)
  }, [timeLeft, onClose])

  function toSVG(lat, lon) {
    let px = ((lon - userLon) / 1.2) * 160
    let py = -((lat - userLat) / 0.9) * 160
    const d = Math.sqrt(px * px + py * py)
    if (d > 155) { const s = 155 / d; px *= s; py *= s }
    return { x: 160 + px, y: 160 + py }
  }

  return (
    <div style={{
      position: 'absolute', inset: 0,
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      background: 'rgba(0,0,0,0.55)', zIndex: 20, pointerEvents: 'all',
    }}>
      <style>{`
        @keyframes radar-sweep { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
        .rsweep { transform-origin: 160px 160px; animation: radar-sweep 4s linear infinite; }
      `}</style>
      <div style={{ position: 'relative', width: 360, height: 360 }}>
        <div onClick={onClose} style={{
          position: 'absolute', top: -14, right: -14, width: 28, height: 28,
          borderRadius: '50%', background: 'rgba(5,9,26,0.95)',
          border: '1px solid rgba(0,229,255,0.4)', display: 'flex',
          alignItems: 'center', justifyContent: 'center',
          cursor: 'pointer', color: '#00e5ff', fontSize: 14, zIndex: 21,
        }}>×</div>
        <div style={{
          position: 'absolute', bottom: -26, left: '50%', transform: 'translateX(-50%)',
          fontSize: 9, letterSpacing: 3, color: 'rgba(0,229,255,0.4)',
          fontFamily: "'Courier New', monospace", whiteSpace: 'nowrap',
        }}>RADAR — {timeLeft}s</div>
        <svg width="360" height="360" viewBox="0 0 320 320">
          <circle cx="160" cy="160" r="160" fill="rgba(5,9,26,0.96)" />
          {[40, 80, 120].map(r => (
            <circle key={r} cx="160" cy="160" r={r}
              fill="none" stroke="rgba(0,229,255,0.12)" strokeWidth="1" />
          ))}
          <line x1="160" y1="4" x2="160" y2="316" stroke="rgba(0,229,255,0.1)" strokeWidth="1" />
          <line x1="4" y1="160" x2="316" y2="160" stroke="rgba(0,229,255,0.1)" strokeWidth="1" />
          <g className="rsweep">
            <line x1="160" y1="160" x2="160" y2="4"
              stroke="rgba(0,229,255,0.6)" strokeWidth="1.5" />
          </g>
          <circle cx="160" cy="160" r={R}
            fill="none" stroke="#00e5ff" strokeWidth="2"
            strokeDasharray={circ}
            strokeDashoffset={circ - (circ * timeLeft / 30)}
            strokeLinecap="round"
            transform="rotate(-90 160 160)"
            style={{ transition: 'stroke-dashoffset 1s linear' }}
            opacity="0.4" />
          <circle cx="160" cy="160" r="160"
            fill="none" stroke="rgba(0,229,255,0.15)" strokeWidth="1" />
          {[['N',160,13],['E',308,164],['S',160,312],['W',12,164]].map(([l,x,y]) => (
            <text key={l} x={x} y={y} textAnchor="middle"
              fill="rgba(0,229,255,0.25)" fontSize="9"
              fontFamily="'Courier New', monospace">{l}</text>
          ))}
          <circle cx="160" cy="160" r="4" fill="#00ffaa" />
          <circle cx="160" cy="160" r="9"
            fill="none" stroke="#00ffaa" strokeWidth="1" opacity="0.4" />
          {aircraft.map((a, i) => {
            const { x, y } = toSVG(a.lat, a.lon)
            const isSel = selected?.icao === a.icao
            return (
              <g key={a.icao || i}
                onClick={() => setSelected(isSel ? null : a)}
                style={{ cursor: 'pointer' }}>
                <circle cx={x} cy={y} r="10" fill="transparent" />
                <path
                  d="M0,-4 L0.6,-1.5 L3.5,0.5 L0.6,0.5 L1,3 L0,2.5 L-1,3 L-0.6,0.5 L-3.5,0.5 L-0.6,-1.5 Z"
                  transform={`translate(${x},${y}) rotate(${a.heading ?? 0})`}
                  fill={isSel ? '#00ffaa' : 'rgba(0,229,255,0.85)'}
                  stroke={isSel ? '#00ffaa' : '#00e5ff'}
                  strokeWidth="0.4"
                  strokeLinejoin="round"
                />
              </g>
            )
          })}
          {aircraft.length === 0 && (
            <text x="160" y="168" textAnchor="middle"
              fill="rgba(0,229,255,0.3)" fontSize="11" letterSpacing="2"
              fontFamily="'Courier New', monospace">NO CONTACTS</text>
          )}
        </svg>
        {selected && (
          <div style={{
            position: 'absolute', bottom: 32, left: '50%',
            transform: 'translateX(-50%)',
            background: 'rgba(5,9,26,0.97)',
            border: '1px solid rgba(0,229,255,0.3)',
            borderRadius: 6, padding: '10px 18px',
            minWidth: 180, textAlign: 'center',
            fontFamily: "'Courier New', monospace", pointerEvents: 'none',
          }}>
            <div style={{ fontSize: 13, letterSpacing: 2, color: '#00e5ff', marginBottom: 6 }}>
              {selected.callsign || selected.icao.toUpperCase()}
            </div>
            <div style={{ fontSize: 10, color: 'rgba(0,229,255,0.6)', lineHeight: 1.9 }}>
              {selected.altFt !== null ? `ALT  ${selected.altFt.toLocaleString()} ft` : 'ALT  —'}<br />
              {selected.speedKts !== null ? `SPD  ${selected.speedKts} kts` : 'SPD  —'}<br />
              {selected.heading !== null ? `HDG  ${selected.heading}°` : 'HDG  —'}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

// ── Particle Ball ─────────────────────────────────────────────────────────────
function ParticleBall({ speaking, listening, loading, onClick }) {
  const canvasRef = useRef(null)
  const stateRef = useRef({ speaking, listening, loading })

  useEffect(() => {
    stateRef.current = { speaking, listening, loading }
  }, [speaking, listening, loading])

  useEffect(() => {
    const canvas = canvasRef.current
    const size = Math.min(window.innerWidth * 0.88, window.innerHeight * 0.62)
    canvas.width = size
    canvas.height = size
    const ctx = canvas.getContext('2d')
    const cx = size / 2, cy = size / 2
    const R = size * 0.38

    const N = 320
    const gr = (1 + Math.sqrt(5)) / 2
    const basePoints = Array.from({ length: N }, (_, i) => {
      const theta = Math.acos(1 - 2 * (i + 0.5) / N)
      const p = 2 * Math.PI * i / gr
      return {
        ox: Math.sin(theta) * Math.cos(p),
        oy: Math.sin(theta) * Math.sin(p),
        oz: Math.cos(theta),
      }
    })

    const sinX = Math.sin(0.25)
    const cosX = Math.cos(0.25)
    let rotY = 0, t = 0, animId

    function animate() {
      const { speaking, listening, loading } = stateRef.current
      t += 0.016
      ctx.clearRect(0, 0, size, size)

      rotY += speaking ? 0.025 : listening ? 0.013 : loading ? 0.009 : 0.004

      const sinY = Math.sin(rotY), cosY = Math.cos(rotY)
      const color = listening ? '0,255,140' : '0,229,255'

      const projected = basePoints.map((p, i) => {
        let nr = 1
        if (speaking)       nr = 1 + 0.11 * Math.sin(t * 5.5 + i * 0.22)
        else if (listening) nr = 1 + 0.055 * Math.sin(t * 2.8 + i * 0.38)
        else if (loading)   nr = 1 + 0.025 * Math.sin(t * 1.5 + i * 0.5)

        const x = p.ox * nr, y = p.oy * nr, z = p.oz * nr
        const x1 = x * cosY - z * sinY
        const z1 = x * sinY + z * cosY
        const y2 = y * cosX - z1 * sinX
        const z2 = y * sinX + z1 * cosX
        const scale = (z2 + 2.2) / 3.2
        return { px: cx + x1 * R * scale, py: cy + y2 * R * scale, z: z2, scale }
      })

      projected.sort((a, b) => a.z - b.z)

      projected.forEach(({ px, py, z, scale }) => {
        const alpha = (z + 1) / 2
        const r = scale * (speaking ? 2.8 : listening ? 2.2 : 1.5)
        ctx.beginPath()
        ctx.arc(px, py, Math.max(0.5, r), 0, Math.PI * 2)
        ctx.fillStyle = `rgba(${color},${0.1 + alpha * 0.82})`
        ctx.fill()
      })

      const glowR = speaking
        ? 62 + 22 * Math.sin(t * 7)
        : listening
          ? 52 + 12 * Math.sin(t * 3.2)
          : 36 + 4 * Math.sin(t * 1.2)
      const grd = ctx.createRadialGradient(cx, cy, 0, cx, cy, glowR * (size / 380))
      grd.addColorStop(0, `rgba(${color},0.3)`)
      grd.addColorStop(1, 'rgba(0,0,0,0)')
      ctx.beginPath()
      ctx.arc(cx, cy, glowR * (size / 380), 0, Math.PI * 2)
      ctx.fillStyle = grd
      ctx.fill()

      animId = requestAnimationFrame(animate)
    }

    animate()
    return () => cancelAnimationFrame(animId)
  }, [])

  return (
    <canvas
      ref={canvasRef}
      onClick={onClick}
      style={{ cursor: 'pointer', display: 'block', maxWidth: '100%', position: 'relative', zIndex: 1 }}
    />
  )
}

// ── App ───────────────────────────────────────────────────────────────────────
export default function App() {
  const [messages, setMessages] = useState([])
  const [loading, setLoading] = useState(false)
  const [listening, setListening] = useState(false)
  const [speaking, setSpeaking] = useState(false)
  const [lastReply, setLastReply] = useState('Online. Tap to speak.')
  const [screenshot, setScreenshot] = useState(null)
  const [clock, setClock] = useState('')
  const [date, setDate] = useState('')
  const [memoryCount, setMemoryCount] = useState(0)
  const [radarData, setRadarData] = useState(null)

  const mediaRecorderRef = useRef(null)
  const audioChunksRef = useRef([])
  const sessionId = useRef(Date.now().toString())
  const sessionNum = useRef(JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]').length + 1)

  const handleStop = useCallback(() => {
    stopSpeaking()
    setSpeaking(false)
    setLoading(false)
    if (listening) { mediaRecorderRef.current?.stop() }
  }, [listening])

  useEffect(() => {
    const tick = () => {
      const now = new Date()
      setClock(now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }))
      setDate(now.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).toUpperCase())
    }
    tick()
    const id = setInterval(tick, 1000)
    return () => clearInterval(id)
  }, [])

  useEffect(() => {
    if (window.speechSynthesis) {
      window.speechSynthesis.getVoices()
      window.speechSynthesis.onvoiceschanged = () => window.speechSynthesis.getVoices()
    }
  }, [])

  useEffect(() => {
    fetch(`${WORKER_URL}/memory`)
      .then(r => r.json())
      .then(data => setMemoryCount(Object.keys(data).length))
      .catch(() => {})
  }, [])

  async function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onloadend = () => resolve(reader.result.split(',')[1])
      reader.onerror = reject
      reader.readAsDataURL(blob)
    })
  }

  const sendMessage = useCallback(async (text) => {
    if (!text.trim() || loading) return
    const userMsg = { role: 'user', content: text.trim() }
    const history = [...messages, userMsg]
    setMessages(history)
    setLoading(true)

    try {
      const res = await fetch(`${WORKER_URL}/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: history }),
      })
      if (!res.ok) {
        const { error } = await res.json().catch(() => ({ error: `HTTP ${res.status}` }))
        throw new Error(error || `HTTP ${res.status}`)
      }
      const { reply, screenshot: shot, radar: radarPayload } = await res.json()
      const next = [...history, { role: 'assistant', content: reply, screenshot: shot }]
      setMessages(next)
      setLastReply(reply)
      if (shot) setScreenshot(shot)
      if (radarPayload) setRadarData(radarPayload)
      saveSession(sessionId.current, next.map(({ screenshot: _, ...m }) => m))
      speak(reply, () => setSpeaking(true), () => setSpeaking(false))
    } catch (err) {
      setLastReply(err.message || 'Something went wrong.')
    } finally {
      setLoading(false)
    }
  }, [messages, loading])

  const toggleListen = useCallback(async () => {
    if (speaking || loading) return

    if (listening) {
      mediaRecorderRef.current?.stop()
      return
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const mr = new MediaRecorder(stream)
      audioChunksRef.current = []
      mr.ondataavailable = e => { if (e.data.size > 0) audioChunksRef.current.push(e.data) }
      mr.onstop = async () => {
        stream.getTracks().forEach(t => t.stop())
        setListening(false)
        setLoading(true)
        try {
          const blob = new Blob(audioChunksRef.current, { type: 'audio/webm' })
          const b64 = await blobToBase64(blob)
          const res = await fetch(`${WORKER_URL}/stt`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ audio: b64, mimeType: 'audio/webm' }),
          })
          if (res.ok) {
            const { text } = await res.json()
            if (text?.trim()) { setLoading(false); sendMessage(text.trim()); return }
            setLastReply("Didn't catch that.")
          } else {
            const { error } = await res.json().catch(() => ({}))
            setLastReply(error || 'Voice recognition failed.')
          }
        } catch (e) {
          setLastReply('Could not reach backend.')
        }
        setLoading(false)
      }
      mediaRecorderRef.current = mr
      mr.start()
      setListening(true)
    } catch {
      setListening(false)
    }
  }, [listening, speaking, loading, sendMessage])

  const status = speaking ? 'TRANSMITTING' : listening ? 'LISTENING' : loading ? 'PROCESSING' : 'STANDBY'
  const statusColor = listening ? '#00ffaa' : speaking ? '#00e5ff' : loading ? 'rgba(255,170,0,0.7)' : 'rgba(0,229,255,0.35)'
  const ambientGlow = listening
    ? 'rgba(0,160,80,0.18)'
    : speaking
      ? 'rgba(0,160,200,0.22)'
      : 'rgba(0,80,160,0.18)'

  const leftPanel = [
    { label: 'NEURAL LINK', value: 'ACTIVE' },
    { label: 'MEMORY', value: `${memoryCount} NODES` },
    { label: 'SESSION', value: `#${sessionNum.current}` },
  ]
  const rightPanel = [
    { label: 'AI MODEL', value: 'HAIKU 4·5' },
    { label: 'VOICE', value: 'ELEVEN LABS' },
    { label: 'SIGNAL', value: 'OPTIMAL' },
  ]

  return (
    <div style={{
      width: '100vw', height: '100vh',
      background: 'radial-gradient(ellipse at 50% 40%, #0b1135 0%, #05091a 55%, #020408 100%)',
      display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
      fontFamily: "'Inter', 'Segoe UI', sans-serif",
      overflow: 'hidden', position: 'relative',
      userSelect: 'none',
    }}>
      {/* Scanline overlay */}
      <div style={{
        position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 0,
        background: 'repeating-linear-gradient(0deg, transparent, transparent 2px, rgba(0,229,255,0.018) 2px, rgba(0,229,255,0.018) 4px)',
      }} />

      {/* Side readout panels */}
      <ReadoutPanel items={leftPanel} align="left" />
      <ReadoutPanel items={rightPanel} align="right" />

      {/* Top bar */}
      <div style={{
        position: 'absolute', top: 0, left: 0, right: 0,
        padding: '14px 20px',
        display: 'flex', justifyContent: 'space-between', alignItems: 'center',
        zIndex: 1,
      }}>
        <span style={{ fontSize: 11, letterSpacing: 8, color: 'rgba(0,229,255,0.5)', fontWeight: 700, textShadow: '0 0 10px rgba(0,229,255,0.4)' }}>ATLAS</span>
        <div style={{ textAlign: 'right' }}>
          <div style={{ fontSize: 32, letterSpacing: 2, color: 'rgba(0,229,255,0.75)', fontVariantNumeric: 'tabular-nums', fontWeight: 300, lineHeight: 1, textShadow: '0 0 20px rgba(0,229,255,0.3)' }}>{clock}</div>
          <div style={{ fontSize: 10, letterSpacing: 3, color: 'rgba(0,229,255,0.35)', marginTop: 5 }}>{date}</div>
        </div>
      </div>

      {/* Particle ball with orbital rings + ambient glow */}
      <div style={{ position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1 }}>
        {/* Ambient glow — state-reactive colour */}
        <div style={{
          position: 'absolute', top: '50%', left: '50%',
          transform: 'translate(-50%, -50%)',
          width: '75%', height: '75%',
          borderRadius: '50%',
          background: ambientGlow,
          filter: 'blur(72px)',
          pointerEvents: 'none',
          transition: 'background 0.6s ease',
        }} />
        {/* Orbital ring 1 — steep tilt, clockwise */}
        <div style={{
          position: 'absolute', top: '50%', left: '50%',
          transform: 'translate(-50%, -50%) rotateX(75deg)',
          width: '110%', height: '110%',
          pointerEvents: 'none',
        }}>
          <div style={{ width: '100%', height: '100%', borderRadius: '50%', border: '1px solid rgba(0,229,255,0.2)', animation: 'orbit-cw 40s linear infinite' }} />
        </div>
        {/* Orbital ring 2 — flatter, counter-clockwise */}
        <div style={{
          position: 'absolute', top: '50%', left: '50%',
          transform: 'translate(-50%, -50%) rotateX(65deg)',
          width: '130%', height: '130%',
          pointerEvents: 'none',
        }}>
          <div style={{ width: '100%', height: '100%', borderRadius: '50%', border: '1px solid rgba(0,229,255,0.1)', animation: 'orbit-ccw 60s linear infinite' }} />
        </div>
        <ParticleBall speaking={speaking} listening={listening} loading={loading} onClick={toggleListen} />
      </div>

      {/* Status label */}
      <div style={{
        marginTop: 18, fontSize: 9, letterSpacing: 8,
        color: statusColor, transition: 'color 0.4s', fontWeight: 700,
        textShadow: (listening || speaking || loading) ? `0 0 12px ${statusColor}` : 'none',
        zIndex: 1,
      }}>{status}</div>

      {/* Stop button — visible while speaking or loading */}
      {(speaking || loading) && (
        <div
          onClick={handleStop}
          style={{
            marginTop: 14,
            width: 36, height: 36,
            borderRadius: '50%',
            border: '1px solid rgba(0,229,255,0.25)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            cursor: 'pointer',
            color: 'rgba(0,229,255,0.5)',
            fontSize: 12,
            letterSpacing: 1,
            transition: 'border-color 0.2s, color 0.2s',
            zIndex: 1,
          }}
          onMouseEnter={e => { e.currentTarget.style.borderColor = 'rgba(0,229,255,0.6)'; e.currentTarget.style.color = 'rgba(0,229,255,0.9)' }}
          onMouseLeave={e => { e.currentTarget.style.borderColor = 'rgba(0,229,255,0.25)'; e.currentTarget.style.color = 'rgba(0,229,255,0.5)' }}
        >
          ■
        </div>
      )}

      {/* Last reply */}
      <div style={{
        marginTop: 20, fontSize: 13, lineHeight: 1.65,
        color: 'rgba(150,200,255,0.65)', textAlign: 'center',
        maxWidth: 300, padding: '0 24px', minHeight: 48,
        zIndex: 1,
      }}>{lastReply}</div>

      {/* Bottom horizon line */}
      <div style={{
        position: 'absolute', bottom: 56, left: '10%', right: '10%',
        height: 1,
        background: 'linear-gradient(90deg, transparent, rgba(0,229,255,0.2) 50%, transparent)',
        animation: 'horizon-pulse 4s ease-in-out infinite',
        pointerEvents: 'none', zIndex: 1,
      }} />

      {/* Screenshot overlay — tap to dismiss */}
      {screenshot && (
        <div
          onClick={() => setScreenshot(null)}
          style={{
            position: 'absolute', inset: 0,
            background: 'rgba(0,0,0,0.88)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            cursor: 'pointer', padding: 24, zIndex: 10,
          }}
        >
          <img
            src={screenshot}
            alt=""
            style={{ maxWidth: '100%', maxHeight: '90vh', borderRadius: 8, border: '1px solid rgba(0,229,255,0.25)' }}
          />
        </div>
      )}

      {/* Radar overlay */}
      {radarData && (
        <RadarOverlay data={radarData} onClose={() => setRadarData(null)} />
      )}
    </div>
  )
}

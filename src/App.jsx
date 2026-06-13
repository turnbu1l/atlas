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

    // Fibonacci sphere — even particle distribution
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

      // Core glow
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
      style={{ cursor: 'pointer', display: 'block', maxWidth: '100%' }}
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

  const mediaRecorderRef = useRef(null)
  const audioChunksRef = useRef([])
  const sessionId = useRef(Date.now().toString())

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
      const { reply, screenshot: shot } = await res.json()
      const next = [...history, { role: 'assistant', content: reply, screenshot: shot }]
      setMessages(next)
      setLastReply(reply)
      if (shot) setScreenshot(shot)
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

  return (
    <div style={{
      width: '100vw', height: '100vh',
      background: '#05091a',
      display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
      fontFamily: "'Inter', 'Segoe UI', sans-serif",
      overflow: 'hidden', position: 'relative',
      userSelect: 'none',
    }}>
      {/* Top bar */}
      <div style={{
        position: 'absolute', top: 0, left: 0, right: 0,
        padding: '14px 20px',
        display: 'flex', justifyContent: 'space-between', alignItems: 'center',
      }}>
        <span style={{ fontSize: 10, letterSpacing: 5, color: 'rgba(0,229,255,0.5)', fontWeight: 700 }}>ATLAS</span>
        <div style={{ textAlign: 'right' }}>
          <div style={{ fontSize: 32, letterSpacing: 2, color: 'rgba(0,229,255,0.75)', fontVariantNumeric: 'tabular-nums', fontWeight: 300, lineHeight: 1 }}>{clock}</div>
          <div style={{ fontSize: 10, letterSpacing: 3, color: 'rgba(0,229,255,0.35)', marginTop: 5 }}>{date}</div>
        </div>
      </div>

      {/* Particle ball */}
      <ParticleBall speaking={speaking} listening={listening} loading={loading} onClick={toggleListen} />

      {/* Status label */}
      <div style={{
        marginTop: 18, fontSize: 9, letterSpacing: 5,
        color: statusColor, transition: 'color 0.4s', fontWeight: 700,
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
      }}>{lastReply}</div>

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
    </div>
  )
}

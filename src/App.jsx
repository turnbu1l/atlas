import { useState, useEffect, useRef, useCallback } from 'react'

const WORKER_URL = import.meta.env.VITE_WORKER_URL || 'http://127.0.0.1:3737'
const HISTORY_KEY = 'atlas_history'
const MAX_HISTORY = 30

// ── Amber phosphor palette ──────────────────────────────────────────────────────
const AMBER = '255,176,0'        // P3 amber phosphor base
const AMBER_HOT = '255,208,112'  // hot highlight (speaking / active)
const MONO = "'VT323', 'Courier New', monospace"
const SCREEN_BG = 'radial-gradient(ellipse at 50% 42%, #140d00 0%, #0a0600 55%, #050300 100%)'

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
          <div style={{ fontSize: 13, letterSpacing: 2, color: `rgba(${AMBER},0.62)`, fontFamily: MONO }}>{label}</div>
          <div style={{ fontSize: 16, letterSpacing: 1, color: `rgba(${AMBER},0.95)`, marginTop: 1, fontFamily: MONO, textShadow: `0 0 6px rgba(${AMBER},0.45)` }}>{value}</div>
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
          borderRadius: '50%', background: 'rgba(20,13,0,0.95)',
          border: '1px solid rgba(255,176,0,0.4)', display: 'flex',
          alignItems: 'center', justifyContent: 'center',
          cursor: 'pointer', color: '#ffb000', fontSize: 14, zIndex: 21,
        }}>×</div>
        <div style={{
          position: 'absolute', bottom: -26, left: '50%', transform: 'translateX(-50%)',
          fontSize: 9, letterSpacing: 3, color: 'rgba(255,176,0,0.4)',
          fontFamily: MONO, whiteSpace: 'nowrap',
        }}>RADAR — {timeLeft}s</div>
        <svg width="360" height="360" viewBox="0 0 320 320">
          <circle cx="160" cy="160" r="160" fill="rgba(20,13,0,0.96)" />
          {[40, 80, 120].map(r => (
            <circle key={r} cx="160" cy="160" r={r}
              fill="none" stroke="rgba(255,176,0,0.12)" strokeWidth="1" />
          ))}
          <line x1="160" y1="4" x2="160" y2="316" stroke="rgba(255,176,0,0.1)" strokeWidth="1" />
          <line x1="4" y1="160" x2="316" y2="160" stroke="rgba(255,176,0,0.1)" strokeWidth="1" />
          <g className="rsweep">
            <line x1="160" y1="160" x2="160" y2="4"
              stroke="rgba(255,176,0,0.6)" strokeWidth="1.5" />
          </g>
          <circle cx="160" cy="160" r={R}
            fill="none" stroke="#ffb000" strokeWidth="2"
            strokeDasharray={circ}
            strokeDashoffset={circ - (circ * timeLeft / 30)}
            strokeLinecap="round"
            transform="rotate(-90 160 160)"
            style={{ transition: 'stroke-dashoffset 1s linear' }}
            opacity="0.4" />
          <circle cx="160" cy="160" r="160"
            fill="none" stroke="rgba(255,176,0,0.15)" strokeWidth="1" />
          {[['N',160,13],['E',308,164],['S',160,312],['W',12,164]].map(([l,x,y]) => (
            <text key={l} x={x} y={y} textAnchor="middle"
              fill="rgba(255,176,0,0.25)" fontSize="9"
              fontFamily={MONO}>{l}</text>
          ))}
          <circle cx="160" cy="160" r="4" fill="#ffd070" />
          <circle cx="160" cy="160" r="9"
            fill="none" stroke="#ffd070" strokeWidth="1" opacity="0.4" />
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
                  fill={isSel ? '#ffd070' : 'rgba(255,176,0,0.85)'}
                  stroke={isSel ? '#ffd070' : '#ffb000'}
                  strokeWidth="0.4"
                  strokeLinejoin="round"
                />
              </g>
            )
          })}
          {aircraft.length === 0 && (
            <text x="160" y="168" textAnchor="middle"
              fill="rgba(255,176,0,0.3)" fontSize="11" letterSpacing="2"
              fontFamily={MONO}>NO CONTACTS</text>
          )}
        </svg>
        {selected && (
          <div style={{
            position: 'absolute', bottom: 32, left: '50%',
            transform: 'translateX(-50%)',
            background: 'rgba(20,13,0,0.97)',
            border: '1px solid rgba(255,176,0,0.3)',
            borderRadius: 6, padding: '10px 18px',
            minWidth: 180, textAlign: 'center',
            fontFamily: MONO, pointerEvents: 'none',
          }}>
            <div style={{ fontSize: 13, letterSpacing: 2, color: '#ffb000', marginBottom: 6 }}>
              {selected.callsign || selected.icao.toUpperCase()}
            </div>
            <div style={{ fontSize: 10, color: 'rgba(255,176,0,0.6)', lineHeight: 1.9 }}>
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

// ── HUD Button ───────────────────────────────────────────────────────────────
function HudButton({ label, onClick, accent, extraStyle }) {
  const [hovered, setHovered] = useState(false)
  const c = accent || AMBER
  return (
    <div
      onClick={onClick}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        padding: '6px 12px',
        border: `1px solid rgba(${c},${hovered ? 0.75 : 0.4})`,
        borderRadius: 1,
        cursor: 'pointer',
        fontSize: 15,
        letterSpacing: 2,
        color: `rgba(${c},${hovered ? 1 : 0.68})`,
        fontFamily: MONO,
        background: hovered ? `rgba(${c},0.09)` : 'transparent',
        textShadow: hovered ? `0 0 6px rgba(${c},0.5)` : 'none',
        transition: 'all 0.15s',
        whiteSpace: 'nowrap',
        userSelect: 'none',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        boxSizing: 'border-box',
        ...extraStyle,
      }}
    >
      {label}
    </div>
  )
}

// ── Quick Controls ────────────────────────────────────────────────────────────
function QuickControls({ remoteOpen, setRemoteOpen, setRadarData }) {
  async function pc(type) {
    try {
      await fetch(`${WORKER_URL}/action`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type }),
      })
    } catch {}
  }

  const groupLabel = text => (
    <div style={{
      fontSize: 12, letterSpacing: 3, color: `rgba(${AMBER},0.55)`,
      fontFamily: MONO,
      marginBottom: 5, textAlign: 'center',
    }}>{text}</div>
  )

  return (
    <div style={{
      position: 'absolute', bottom: 18, left: 0, right: 0,
      display: 'flex', justifyContent: 'center', alignItems: 'flex-end',
      gap: 28, zIndex: 1, pointerEvents: 'all',
    }}>
      <div>
        {groupLabel('SYSTEM')}
        <div style={{ display: 'flex', gap: 5 }}>
          <HudButton label="LOCK"  onClick={() => pc('lock')} />
          <HudButton label="SLEEP" onClick={() => pc('sleep')} />
          <HudButton label="VOL−"  onClick={() => pc('volume_down')} />
          <HudButton label="MUTE"  onClick={() => pc('volume_mute')} />
          <HudButton label="VOL+"  onClick={() => pc('volume_up')} />
          <HudButton label="RADAR" onClick={async () => {
            try {
              const r = await fetch(`${WORKER_URL}/radar`)
              if (r.ok) setRadarData(await r.json())
            } catch {}
          }} />
        </div>
      </div>

      <div style={{ width: 1, height: 28, background: `rgba(${AMBER},0.12)`, alignSelf: 'flex-end', marginBottom: 3 }} />

      <div>
        {groupLabel('PODCASTS')}
        <div style={{ display: 'flex', gap: 5 }}>
          <HudButton label="⏮" onClick={() => pc('itunes_prev')} />
          <HudButton label="▶ II" onClick={() => pc('itunes_playpause')} />
          <HudButton label="⏭" onClick={() => pc('itunes_next')} />
        </div>
      </div>

      <div style={{ width: 1, height: 28, background: `rgba(${AMBER},0.12)`, alignSelf: 'flex-end', marginBottom: 3 }} />

      <div>
        {groupLabel('ROKU')}
        <HudButton
          label={remoteOpen ? 'REMOTE ▾' : 'REMOTE ▸'}
          onClick={() => setRemoteOpen(o => !o)}
        />
      </div>
    </div>
  )
}

// ── Roku Remote Panel ────────────────────────────────────────────────────────
function RokuRemote({ open }) {
  async function roku(action, value) {
    try {
      await fetch(`${WORKER_URL}/roku`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, value }),
      })
    } catch {}
  }

  const key = v => roku('keypress', v)
  const launch = v => roku('launch', v)

  const label = text => (
    <div style={{
      fontSize: 12, letterSpacing: 3, color: `rgba(${AMBER},0.55)`,
      fontFamily: MONO,
      textAlign: 'center', marginBottom: 8,
    }}>{text}</div>
  )

  const divider = (
    <div style={{ height: 1, background: `rgba(${AMBER},0.1)`, margin: '10px 0' }} />
  )

  return (
    <div style={{
      position: 'absolute', top: 0, right: 0, height: '100%', width: 192,
      background: 'rgba(20,13,0,0.97)',
      borderLeft: `1px solid rgba(${AMBER},0.15)`,
      transform: open ? 'translateX(0)' : 'translateX(100%)',
      transition: 'transform 200ms ease',
      zIndex: 5,
      display: 'flex', flexDirection: 'column',
      padding: '20px 14px 20px',
      overflowY: 'auto',
      boxSizing: 'border-box',
    }}>
      {label('ROKU')}

      {/* Power */}
      <HudButton label="POWER" onClick={() => key('PowerOff')} accent="255,80,80"
        extraStyle={{ width: '100%', marginBottom: 10 }} />

      {divider}

      {/* Options · Home · Back */}
      <div style={{ display: 'flex', gap: 5, marginBottom: 10 }}>
        <HudButton label="*" onClick={() => key('Info')} extraStyle={{ flex: 1 }} />
        <HudButton label="HOME" onClick={() => key('Home')} extraStyle={{ flex: 1 }} />
        <HudButton label="BACK" onClick={() => key('Back')} extraStyle={{ flex: 1 }} />
      </div>

      {/* D-pad */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 5, marginBottom: 10 }}>
        <div />
        <HudButton label="▲" onClick={() => key('Up')} />
        <div />
        <HudButton label="◄" onClick={() => key('Left')} />
        <HudButton label="OK" onClick={() => key('Select')}
          extraStyle={{ borderRadius: '50%', padding: 0, width: '100%', aspectRatio: '1' }} />
        <HudButton label="►" onClick={() => key('Right')} />
        <div />
        <HudButton label="▼" onClick={() => key('Down')} />
        <div />
      </div>

      {/* Media */}
      <div style={{ display: 'flex', gap: 5, marginBottom: 10 }}>
        <HudButton label="⏮" onClick={() => key('Rev')} extraStyle={{ flex: 1 }} />
        <HudButton label="▶ II" onClick={() => key('Play')} extraStyle={{ flex: 1 }} />
        <HudButton label="⏭" onClick={() => key('Fwd')} extraStyle={{ flex: 1 }} />
      </div>

      {/* Volume */}
      <div style={{ display: 'flex', gap: 5 }}>
        <HudButton label="VOL−" onClick={() => key('VolumeDown')} extraStyle={{ flex: 1 }} />
        <HudButton label="MUTE" onClick={() => key('VolumeMute')} extraStyle={{ flex: 1 }} />
        <HudButton label="VOL+" onClick={() => key('VolumeUp')} extraStyle={{ flex: 1 }} />
      </div>

      {divider}

      {/* Channels */}
      {label('CHANNELS')}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 5 }}>
        <HudButton label="NFLX"  onClick={() => launch('12')} />
        <HudButton label="YT"    onClick={() => launch('2285')} />
        <HudButton label="D+"    onClick={() => launch('291097')} />
        <HudButton label="PRIME" onClick={() => launch('13')} />
      </div>
    </div>
  )
}

// ── Particle Ball ─────────────────────────────────────────────────────────────
function ParticleBall({ speaking, listening, loading, onClick, canvasRef: extCanvasRef }) {
  const internalRef = useRef(null)
  const canvasRef = extCanvasRef || internalRef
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
      const color = speaking ? AMBER_HOT : AMBER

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
        const s = Math.max(2, scale * (speaking ? 5 : listening ? 4 : 3.2))
        // square chunky bitmap pixels, snapped to whole-pixel grid
        ctx.fillStyle = `rgba(${color},${0.1 + alpha * 0.82})`
        ctx.fillRect(Math.round(px - s / 2), Math.round(py - s / 2), Math.round(s), Math.round(s))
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

// ── Cinematic intro: ATLAS text → explode → reform into the particle cloud ──────
function IntroSequence({ ballRef, onDone }) {
  const canvasRef = useRef(null)
  const [fading, setFading] = useState(false)

  useEffect(() => {
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches
    if (reduce) {
      const id = setTimeout(() => { setFading(true) }, 200)
      return () => clearTimeout(id)
    }

    const canvas = canvasRef.current
    const dpr = window.devicePixelRatio || 1
    const W = window.innerWidth, H = window.innerHeight
    canvas.width = W * dpr
    canvas.height = H * dpr
    canvas.style.width = W + 'px'
    canvas.style.height = H + 'px'
    const ctx = canvas.getContext('2d')
    ctx.scale(dpr, dpr)

    // ── Cloud geometry: read the live ParticleBall so the reform lands exactly on it
    let cx = W / 2, cy = H / 2, size = Math.min(W * 0.88, H * 0.62)
    const rect = ballRef?.current?.getBoundingClientRect?.()
    if (rect && rect.width > 0) {
      cx = rect.left + rect.width / 2
      cy = rect.top + rect.height / 2
      size = rect.width
    }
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
    const sinX = Math.sin(0.25), cosX = Math.cos(0.25)
    const spherePos = (i, rotY) => {
      const p = basePoints[i]
      const sinY = Math.sin(rotY), cosY = Math.cos(rotY)
      const x1 = p.ox * cosY - p.oz * sinY
      const z1 = p.ox * sinY + p.oz * cosY
      const y2 = p.oy * cosX - z1 * sinX
      const z2 = p.oy * sinX + z1 * cosX
      const scale = (z2 + 2.2) / 3.2
      return { px: cx + x1 * R * scale, py: cy + y2 * R * scale, z: z2, scale }
    }

    // ── Sample the word ATLAS into a pool of glowing pixel positions
    const off = document.createElement('canvas')
    off.width = W; off.height = H
    const octx = off.getContext('2d')
    const fontSize = Math.min(W * 0.16, 180)
    octx.fillStyle = '#fff'
    octx.textAlign = 'center'
    octx.textBaseline = 'middle'
    octx.font = `${fontSize}px 'VT323', monospace`
    // manual letter-spacing for wide cinematic look
    const word = 'ATLAS'
    const spacing = fontSize * 0.18
    const widths = [...word].map(ch => octx.measureText(ch).width)
    const totalW = widths.reduce((a, b) => a + b, 0) + spacing * (word.length - 1)
    let penX = cx - totalW / 2
    for (let k = 0; k < word.length; k++) {
      octx.fillText(word[k], penX + widths[k] / 2, cy)
      penX += widths[k] + spacing
    }
    const img = octx.getImageData(0, 0, W, H).data
    const pool = []
    const step = 3
    for (let y = 0; y < H; y += step) {
      for (let x = 0; x < W; x += step) {
        if (img[(y * W + x) * 4 + 3] > 128) pool.push([x, y])
      }
    }
    // shuffle pool
    for (let i = pool.length - 1; i > 0; i--) {
      const j = (Math.random() * (i + 1)) | 0
      ;[pool[i], pool[j]] = [pool[j], pool[i]]
    }

    // ── Build particles: text source → scatter target → sphere index
    const spread = Math.max(W, H) * 0.65
    const particles = Array.from({ length: N }, (_, i) => {
      const src = pool.length ? pool[i % pool.length] : [cx, cy]
      const tx = src[0], ty = src[1]
      const ang = Math.random() * Math.PI * 2
      const dist = (0.6 + Math.random() * 0.7) * spread
      return {
        tx, ty,
        sx: tx + Math.cos(ang) * dist,
        sy: ty + Math.sin(ang) * dist * 0.7,
        i,
      }
    })

    const easeOut = t => 1 - Math.pow(1 - t, 3)
    const easeInOut = t => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
    const clamp01 = t => t < 0 ? 0 : t > 1 ? 1 : t
    const lerp = (a, b, t) => a + (b - a) * t

    // Timeline (ms)
    const T_IN = 900, T_DISSOLVE = 1400, T_EXPLODE = 1800, T_REFORM = 2700, T_END = 3000
    const color = AMBER
    let start = null, rotY = 0, animId, skipped = false, done = false

    // chunky square pixel, snapped to whole-pixel grid (matches live ParticleBall)
    const sq = (x, y, s, a) => {
      ctx.fillStyle = `rgba(${color},${a})`
      const side = Math.max(2, Math.round(s))
      ctx.fillRect(Math.round(x - side / 2), Math.round(y - side / 2), side, side)
    }

    function finish() {
      if (done) return
      done = true
      cancelAnimationFrame(animId)
      setFading(true)
    }

    function frame(now) {
      if (start === null) start = now
      let t = now - start
      if (skipped) t = Math.max(t, T_REFORM) // jump to handoff
      ctx.clearRect(0, 0, W, H)
      rotY += 0.004

      if (t < T_DISSOLVE) {
        // Phase 1+2: glowing text in, then fade as particles ignite
        const inP = easeOut(clamp01(t / T_IN))
        const textAlpha = t < T_IN ? inP : 1 - clamp01((t - T_IN) / (T_DISSOLVE - T_IN))
        if (textAlpha > 0.01) {
          ctx.save()
          ctx.globalAlpha = textAlpha
          ctx.fillStyle = `rgba(${color},0.95)`
          ctx.shadowColor = `rgba(${color},0.9)`
          ctx.shadowBlur = 28 + 18 * inP
          ctx.textAlign = 'center'
          ctx.textBaseline = 'middle'
          ctx.font = `${fontSize}px 'VT323', monospace`
          let px = cx - totalW / 2
          for (let k = 0; k < word.length; k++) {
            ctx.fillText(word[k], px + widths[k] / 2, cy)
            px += widths[k] + spacing
          }
          ctx.restore()
        }
        // particles igniting at text positions
        const ign = clamp01((t - T_IN) / (T_DISSOLVE - T_IN))
        if (ign > 0) {
          for (const pt of particles) sq(pt.tx, pt.ty, 3, 0.9 * ign)
        }
      } else if (t < T_REFORM) {
        // Phase 3 explode, Phase 4 reform
        let drawn
        if (t < T_EXPLODE) {
          const p = easeOut((t - T_DISSOLVE) / (T_EXPLODE - T_DISSOLVE))
          drawn = particles.map(pt => ({
            px: lerp(pt.tx, pt.sx, p), py: lerp(pt.ty, pt.sy, p),
            r: 3, a: 0.9, z: 0,
          }))
        } else {
          const p = easeInOut((t - T_EXPLODE) / (T_REFORM - T_EXPLODE))
          drawn = particles.map(pt => {
            const sp = spherePos(pt.i, rotY)
            const alpha = (sp.z + 1) / 2
            return {
              px: lerp(pt.sx, sp.px, p), py: lerp(pt.sy, sp.py, p),
              r: lerp(3, sp.scale * 3.2, p),
              a: lerp(0.9, 0.1 + alpha * 0.82, p),
              z: sp.z,
            }
          })
          drawn.sort((a, b) => a.z - b.z)
        }
        for (const d of drawn) sq(d.px, d.py, d.r, d.a)
      } else {
        // Phase 5: settled cloud (matches idle), central glow, then hand off
        const drawn = particles.map(pt => {
          const sp = spherePos(pt.i, rotY)
          const alpha = (sp.z + 1) / 2
          return { px: sp.px, py: sp.py, r: sp.scale * 3.2, a: 0.1 + alpha * 0.82, z: sp.z }
        })
        drawn.sort((a, b) => a.z - b.z)
        for (const d of drawn) sq(d.px, d.py, d.r, d.a)
        const glowR = 36 * (size / 380)
        const grd = ctx.createRadialGradient(cx, cy, 0, cx, cy, glowR)
        grd.addColorStop(0, `rgba(${color},0.3)`)
        grd.addColorStop(1, 'rgba(0,0,0,0)')
        ctx.beginPath()
        ctx.arc(cx, cy, glowR, 0, Math.PI * 2)
        ctx.fillStyle = grd
        ctx.fill()
        if (t >= T_END) { finish(); return }
      }

      animId = requestAnimationFrame(frame)
    }
    animId = requestAnimationFrame(frame)

    const skip = () => { skipped = true }
    window.addEventListener('click', skip)
    window.addEventListener('keydown', skip)
    return () => {
      cancelAnimationFrame(animId)
      window.removeEventListener('click', skip)
      window.removeEventListener('keydown', skip)
    }
  }, [ballRef])

  return (
    <div
      onTransitionEnd={() => { if (fading) onDone() }}
      style={{
        position: 'fixed', inset: 0, zIndex: 100,
        background: SCREEN_BG,
        opacity: fading ? 0 : 1,
        transition: 'opacity 0.4s ease',
        pointerEvents: fading ? 'none' : 'auto',
      }}
    >
      <canvas ref={canvasRef} style={{ display: 'block' }} />
      <div style={{
        position: 'absolute', bottom: 36, left: 0, right: 0, textAlign: 'center',
        fontSize: 15, letterSpacing: 5, color: `rgba(${AMBER},0.35)`,
        fontFamily: MONO, pointerEvents: 'none',
      }}>TAP TO SKIP</div>
    </div>
  )
}

// ── CRT glass overlays (scanlines, vignette, curve, glare, flicker) ─────────────
function CrtOverlays() {
  return (
    <>
      {/* Scanlines — dark horizontal lines + faint amber tint, slow vertical drift */}
      <div style={{
        position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 40,
        backgroundImage:
          `repeating-linear-gradient(0deg, rgba(0,0,0,0) 0px, rgba(0,0,0,0) 1px, rgba(0,0,0,0.18) 1px, rgba(0,0,0,0.18) 2px),` +
          `repeating-linear-gradient(0deg, rgba(${AMBER},0.03) 0px, rgba(${AMBER},0.03) 1px, transparent 1px, transparent 3px)`,
        backgroundSize: '100% 3px, 100% 3px',
        animation: 'crt-scandrift 8s linear infinite',
        mixBlendMode: 'multiply',
      }} />
      {/* Shadow-mask — faint vertical RGB stripe phosphor texture */}
      <div style={{
        position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 41,
        backgroundImage:
          'repeating-linear-gradient(90deg, rgba(0,0,0,0.10) 0px, rgba(0,0,0,0.10) 1px, transparent 1px, transparent 3px)',
        opacity: 0.5,
      }} />
      {/* Glass glare — soft specular highlight top-left */}
      <div style={{
        position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 42,
        background: 'radial-gradient(ellipse at 30% 22%, rgba(255,220,150,0.06) 0%, transparent 42%)',
      }} />
      {/* Vignette + curved-tube edges */}
      <div style={{
        position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 43,
        borderRadius: '22px',
        background: 'radial-gradient(ellipse at 50% 50%, transparent 68%, rgba(0,0,0,0.28) 88%, rgba(0,0,0,0.7) 100%)',
        boxShadow: 'inset 0 0 110px 6px rgba(0,0,0,0.55)',
      }} />
      {/* Steady phosphor flicker — faint dark veil whose opacity jitters */}
      <div className="crt-flicker-layer" style={{
        position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 44,
        background: 'rgba(0,0,0,0.05)',
        animation: 'crt-flicker 0.16s steps(1) infinite',
      }} />
    </>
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
  const [remoteOpen, setRemoteOpen] = useState(false)
  const [introDone, setIntroDone] = useState(false)
  const [glitch, setGlitch] = useState(null) // { type:'roll'|'jitter'|'pop', id } | null

  const ballRef = useRef(null)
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

  // CRT distortion director — fires a brief, subtle glitch every 10–20s
  useEffect(() => {
    if (!introDone) return
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) return
    let timer, clearer
    const types = ['roll', 'jitter', 'pop', 'roll', 'jitter'] // roll/jitter weighted
    const schedule = () => {
      timer = setTimeout(() => {
        const type = types[(Math.random() * types.length) | 0]
        const id = Date.now()
        setGlitch({ type, id })
        clearer = setTimeout(() => setGlitch(null), type === 'pop' ? 160 : type === 'jitter' ? 300 : 460)
        schedule()
      }, 10000 + Math.random() * 10000)
    }
    schedule()
    return () => { clearTimeout(timer); clearTimeout(clearer) }
  }, [introDone])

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
  // Amber phosphor — states differ by brightness, not hue
  const statusColor = speaking ? `rgb(${AMBER_HOT})` : listening ? `rgb(${AMBER})` : loading ? `rgba(${AMBER},0.85)` : `rgba(${AMBER},0.65)`
  const ambientGlow = speaking
    ? `rgba(${AMBER_HOT},0.22)`
    : listening
      ? `rgba(${AMBER},0.20)`
      : `rgba(${AMBER},0.12)`

  return (
    <div style={{
      width: '100vw', height: '100vh',
      background: SCREEN_BG,
      overflow: 'hidden', position: 'relative',
      fontFamily: MONO,
      userSelect: 'none',
    }}>
      {/* CRT content — phosphor layer; jitter/pop distortion applied here */}
      <div className="crt-content" style={{
        position: 'absolute', inset: 0,
        display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
        animation: glitch?.type === 'jitter' ? 'crt-jitter 0.3s steps(5) 1' : 'none',
        filter: glitch?.type === 'pop' ? 'brightness(1.7) contrast(1.1)' : 'none',
      }}>

      {/* Top bar */}
      <div style={{
        position: 'absolute', top: 0, left: 0, right: 0,
        padding: '14px 20px',
        display: 'flex', justifyContent: 'space-between', alignItems: 'center',
        zIndex: 1,
      }}>
        <span style={{ fontSize: 22, letterSpacing: 6, color: `rgba(${AMBER},1)`, textShadow: `0 0 10px rgba(${AMBER},0.7)` }}>
          ATLAS<span style={{ animation: 'blink 1s steps(1) infinite' }}>█</span>
        </span>
        <div style={{ textAlign: 'right' }}>
          <div style={{ fontSize: 40, letterSpacing: 2, color: `rgba(${AMBER},1)`, fontVariantNumeric: 'tabular-nums', lineHeight: 1, textShadow: `0 0 16px rgba(${AMBER},0.6)` }}>{clock}</div>
          <div style={{ fontSize: 16, letterSpacing: 2, color: `rgba(${AMBER},0.65)`, marginTop: 2 }}>{date}</div>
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
          <div style={{ width: '100%', height: '100%', borderRadius: '50%', border: `1px solid rgba(${AMBER},0.18)`, animation: 'orbit-cw 40s linear infinite' }} />
        </div>
        {/* Orbital ring 2 — flatter, counter-clockwise */}
        <div style={{
          position: 'absolute', top: '50%', left: '50%',
          transform: 'translate(-50%, -50%) rotateX(65deg)',
          width: '130%', height: '130%',
          pointerEvents: 'none',
        }}>
          <div style={{ width: '100%', height: '100%', borderRadius: '50%', border: `1px solid rgba(${AMBER},0.09)`, animation: 'orbit-ccw 60s linear infinite' }} />
        </div>
        <ParticleBall canvasRef={ballRef} speaking={speaking} listening={listening} loading={loading} onClick={toggleListen} />
      </div>

      {/* Status label */}
      <div style={{
        marginTop: 18, fontSize: 16, letterSpacing: 6,
        color: statusColor, transition: 'color 0.4s',
        textShadow: (listening || speaking || loading) ? `0 0 12px ${statusColor}` : 'none',
        zIndex: 1,
      }}>{`> ${status}`}</div>

      {/* Stop button — visible while speaking or loading */}
      {(speaking || loading) && (
        <div
          onClick={handleStop}
          style={{
            marginTop: 14,
            width: 36, height: 36,
            borderRadius: 2,
            border: `1px solid rgba(${AMBER},0.3)`,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            cursor: 'pointer',
            color: `rgba(${AMBER},0.55)`,
            fontSize: 14,
            letterSpacing: 1,
            transition: 'border-color 0.2s, color 0.2s',
            zIndex: 1,
          }}
          onMouseEnter={e => { e.currentTarget.style.borderColor = `rgba(${AMBER},0.7)`; e.currentTarget.style.color = `rgba(${AMBER},0.95)` }}
          onMouseLeave={e => { e.currentTarget.style.borderColor = `rgba(${AMBER},0.3)`; e.currentTarget.style.color = `rgba(${AMBER},0.55)` }}
        >
          ■
        </div>
      )}

      {/* Last reply */}
      <div style={{
        marginTop: 20, fontSize: 19, lineHeight: 1.4,
        color: `rgba(${AMBER},0.98)`, textAlign: 'center',
        textShadow: `0 0 7px rgba(${AMBER},0.45)`,
        maxWidth: 360, padding: '0 24px', minHeight: 52,
        zIndex: 1,
      }}>{lastReply}</div>

      {/* Bottom horizon line */}
      <div style={{
        position: 'absolute', bottom: 56, left: '10%', right: '10%',
        height: 1,
        background: `linear-gradient(90deg, transparent, rgba(${AMBER},0.22) 50%, transparent)`,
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
            style={{ maxWidth: '100%', maxHeight: '90vh', borderRadius: 4, border: `1px solid rgba(${AMBER},0.3)` }}
          />
        </div>
      )}

      {/* Radar overlay */}
      {radarData && (
        <RadarOverlay data={radarData} onClose={() => setRadarData(null)} />
      )}

      <QuickControls remoteOpen={remoteOpen} setRemoteOpen={setRemoteOpen} setRadarData={setRadarData} />
      <RokuRemote open={remoteOpen} />

      </div>{/* /crt-content */}

      {/* CRT glass overlays — above content, below intro */}
      <CrtOverlays />

      {/* Occasional horizontal sync-roll band */}
      {glitch?.type === 'roll' && (
        <div key={glitch.id} className="crt-roll-band" style={{
          position: 'absolute', left: 0, right: 0, height: '13%', zIndex: 47,
          pointerEvents: 'none',
          background: `linear-gradient(180deg, transparent, rgba(${AMBER_HOT},0.10) 45%, rgba(${AMBER_HOT},0.14) 55%, transparent)`,
          animation: 'crt-roll 0.46s linear 1',
        }} />
      )}

      {!introDone && <IntroSequence ballRef={ballRef} onDone={() => setIntroDone(true)} />}
    </div>
  )
}

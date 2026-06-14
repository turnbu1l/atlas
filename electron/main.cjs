const { app, BrowserWindow, nativeTheme, session } = require('electron')
const path = require('path')
const fs = require('fs')
const express = require('express')

const isDev = !app.isPackaged

// ── Config / API key ─────────────────────────────────────────────────────────
try {
  const envFile = isDev
    ? path.join(__dirname, '..', '.env.local')
    : path.join(process.resourcesPath, '.env.local')
  fs.readFileSync(envFile, 'utf8').split('\n').forEach(line => {
    const idx = line.indexOf('=')
    if (idx > 0) {
      const key = line.slice(0, idx).trim()
      const val = line.slice(idx + 1).trim()
      if (key && !process.env[key]) process.env[key] = val
    }
  })
} catch {}

function getUserConfig() {
  try { return JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), 'atlas-config.json'), 'utf8')) }
  catch { return {} }
}

function getApiKey() {
  const cfg = getUserConfig()
  return process.env.ANTHROPIC_API_KEY || cfg.anthropicKey || cfg.apiKey || null
}

function getElevenLabsKey() {
  const cfg = getUserConfig()
  return process.env.ELEVENLABS_API_KEY || cfg.elevenLabsKey || null
}

function getGroqKey() {
  const cfg = getUserConfig()
  return process.env.GROQ_API_KEY || cfg.groqKey || null
}

function getVoiceId() {
  const cfg = getUserConfig()
  return process.env.ELEVENLABS_VOICE_ID || cfg.voiceId || 'pNInz6obpgDQGcFmaJgB'
}

// ── Memory (local JSON file) ─────────────────────────────────────────────────
const MEMORY_FILE = path.join(app.getPath('userData'), 'atlas-memory.json')
const VAULT = path.join(app.getPath('home'), 'Documents', 'Claude')

function getMemories() {
  try { return JSON.parse(fs.readFileSync(MEMORY_FILE, 'utf8')) }
  catch { return {} }
}

function saveMemories(m) {
  fs.writeFileSync(MEMORY_FILE, JSON.stringify(m, null, 2))
}

// ── Playwright ───────────────────────────────────────────────────────────────
let browser = null
let automationPage = null  // persistent visible page for interactive automation

async function getBrowser() {
  const { chromium } = require('playwright')
  if (!browser || !browser.isConnected()) {
    browser = await chromium.launch({ headless: false })
    automationPage = null
  }
  return browser
}

async function getAutomationPage() {
  const b = await getBrowser()
  if (!automationPage || automationPage.isClosed()) {
    automationPage = await b.newPage()
    await automationPage.setViewportSize({ width: 1280, height: 800 })
  }
  return automationPage
}

// Quick read-only ops get their own short-lived page
async function withPage(fn) {
  const b = await getBrowser()
  const page = await b.newPage()
  await page.setViewportSize({ width: 1280, height: 800 })
  try { return await fn(page) }
  finally { await page.close() }
}

// ── Tools ────────────────────────────────────────────────────────────────────
const TOOLS = [
  {
    name: 'remember',
    description: 'Store a fact about the user to recall in future conversations.',
    input_schema: {
      type: 'object',
      properties: {
        key: { type: 'string', description: 'Short snake_case key' },
        value: { type: 'string', description: 'The fact to store' },
      },
      required: ['key', 'value'],
    },
  },
  {
    name: 'forget',
    description: 'Remove a stored memory by key.',
    input_schema: {
      type: 'object',
      properties: { key: { type: 'string' } },
      required: ['key'],
    },
  },
  {
    name: 'screenshot_page',
    description: 'Take a screenshot of any webpage and show it to the user. Use for quick lookups.',
    input_schema: {
      type: 'object',
      properties: { url: { type: 'string', description: 'Full URL including https://' } },
      required: ['url'],
    },
  },
  {
    name: 'browse_page',
    description: 'Visit a webpage and read its text content.',
    input_schema: {
      type: 'object',
      properties: { url: { type: 'string', description: 'Full URL including https://' } },
      required: ['url'],
    },
  },
  {
    name: 'scrape_page',
    description: 'Extract specific content from a webpage, optionally targeting a CSS selector.',
    input_schema: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'Full URL including https://' },
        selector: { type: 'string', description: 'Optional CSS selector e.g. "h1", ".price"' },
      },
      required: ['url'],
    },
  },
  {
    name: 'browser_navigate',
    description: 'Navigate the automation browser to a URL. Always call this first before any browser_ actions.',
    input_schema: {
      type: 'object',
      properties: { url: { type: 'string', description: 'Full URL including https://' } },
      required: ['url'],
    },
  },
  {
    name: 'browser_click',
    description: 'Click an element on the current page. Use CSS selectors (e.g. "button#submit", "a.nav-link") or Playwright text selectors (e.g. "text=Sign in").',
    input_schema: {
      type: 'object',
      properties: { selector: { type: 'string', description: 'CSS or text selector of the element to click' } },
      required: ['selector'],
    },
  },
  {
    name: 'browser_type',
    description: 'Type text into an input field on the current page. Clears the field first by default.',
    input_schema: {
      type: 'object',
      properties: {
        selector: { type: 'string', description: 'CSS selector of the input field' },
        text: { type: 'string', description: 'Text to type' },
        clear: { type: 'boolean', description: 'Clear the field before typing (default true)' },
      },
      required: ['selector', 'text'],
    },
  },
  {
    name: 'browser_press',
    description: 'Press a keyboard key on the current page. E.g. "Enter", "Tab", "Escape", "ArrowDown".',
    input_schema: {
      type: 'object',
      properties: {
        key: { type: 'string', description: 'Key name e.g. Enter, Tab, Escape, ArrowDown' },
        selector: { type: 'string', description: 'Optional: CSS selector to focus before pressing' },
      },
      required: ['key'],
    },
  },
  {
    name: 'browser_scroll',
    description: 'Scroll the current page up or down.',
    input_schema: {
      type: 'object',
      properties: {
        direction: { type: 'string', enum: ['up', 'down'], description: 'Scroll direction' },
        amount: { type: 'number', description: 'Pixels to scroll (default 500)' },
      },
      required: ['direction'],
    },
  },
  {
    name: 'browser_screenshot',
    description: 'Take a screenshot of the current state of the automation browser and show it to the user. Use after actions to confirm what happened.',
    input_schema: { type: 'object', properties: {} },
  },
  {
    name: 'browser_get_text',
    description: 'Get the text content of the current page or a specific element.',
    input_schema: {
      type: 'object',
      properties: {
        selector: { type: 'string', description: 'Optional CSS selector — omit to get full page text' },
      },
    },
  },
  {
    name: 'browser_wait',
    description: 'Wait for an element to appear on the page before continuing.',
    input_schema: {
      type: 'object',
      properties: {
        selector: { type: 'string', description: 'CSS selector to wait for' },
        timeout: { type: 'number', description: 'Max milliseconds to wait (default 10000)' },
      },
      required: ['selector'],
    },
  },
  {
    name: 'obsidian_read',
    description: 'Read a note from the Obsidian vault by relative path.',
    input_schema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Relative path to the note e.g. "NWS/NWS Workshop.md"' },
      },
      required: ['path'],
    },
  },
  {
    name: 'obsidian_search',
    description: 'Search across all notes in the Obsidian vault for a keyword or phrase. Returns matching excerpts.',
    input_schema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Text to search for' },
      },
      required: ['query'],
    },
  },
  {
    name: 'obsidian_list',
    description: 'List files and folders in the Obsidian vault or a subfolder.',
    input_schema: {
      type: 'object',
      properties: {
        folder: { type: 'string', description: 'Subfolder to list (optional, defaults to vault root)' },
      },
    },
  },
  {
    name: 'supabase_query',
    description: 'Query the NWS Supabase database. Use to look up jobs, customers, vehicles, diagnostic reports, and any other NWS data.',
    input_schema: {
      type: 'object',
      properties: {
        table: { type: 'string', description: 'Table name to query' },
        filter: { type: 'string', description: 'Optional PostgREST filter string e.g. "id=eq.123" or "status=eq.open"' },
        select: { type: 'string', description: 'Columns to return (default: *)' },
        limit: { type: 'number', description: 'Max rows to return (default: 20)' },
      },
      required: ['table'],
    },
  },
  {
    name: 'radar_planes',
    description: "Show a live radar of aircraft overhead. Call when the user asks about planes or aircraft. Uses their saved home or work location.",
    input_schema: {
      type: 'object',
      properties: {
        location: { type: 'string', enum: ['home', 'work'], description: 'Which saved location to use (default: home)' },
      },
      required: [],
    },
  },
]

async function executeTool(name, input) {
  if (name === 'remember') {
    const m = getMemories()
    m[input.key] = input.value
    saveMemories(m)
    return { type: 'text', content: `Stored: ${input.key} = "${input.value}"` }
  }

  if (name === 'forget') {
    const m = getMemories()
    delete m[input.key]
    saveMemories(m)
    return { type: 'text', content: `Removed: ${input.key}` }
  }

  if (name === 'screenshot_page') {
    const result = await withPage(async page => {
      await page.goto(input.url, { waitUntil: 'domcontentloaded', timeout: 15000 })
      await page.waitForTimeout(800)
      const title = await page.title()
      const buf = await page.screenshot({ type: 'png' })
      return { title, screenshot: buf.toString('base64') }
    })
    return { type: 'screenshot', title: result.title, screenshot: result.screenshot, url: input.url }
  }

  if (name === 'browse_page') {
    const result = await withPage(async page => {
      await page.goto(input.url, { waitUntil: 'domcontentloaded', timeout: 15000 })
      const title = await page.title()
      const text = await page.evaluate(() => {
        document.querySelectorAll('script, style, nav, footer, header, aside').forEach(el => el.remove())
        return document.body.innerText.replace(/\n{3,}/g, '\n\n').trim()
      })
      return { title, text: text.slice(0, 5000) }
    })
    return { type: 'text', content: `Page: ${result.title}\nURL: ${input.url}\n\n${result.text}` }
  }

  if (name === 'scrape_page') {
    const result = await withPage(async page => {
      await page.goto(input.url, { waitUntil: 'domcontentloaded', timeout: 15000 })
      const title = await page.title()
      let content
      if (input.selector) {
        const elements = await page.$$(input.selector)
        const texts = await Promise.all(elements.map(el => el.innerText()))
        content = texts.join('\n').trim()
      } else {
        content = await page.evaluate(() => document.body.innerText.trim())
      }
      return { title, content: content.slice(0, 8000) }
    })
    return { type: 'text', content: `Page: ${result.title}\nURL: ${input.url}\n\n${result.content}` }
  }

  // ── Interactive automation tools ───────────────────────────────────────────

  if (name === 'browser_navigate') {
    const page = await getAutomationPage()
    await page.goto(input.url, { waitUntil: 'domcontentloaded', timeout: 20000 })
    await page.waitForTimeout(500)
    const title = await page.title()
    const buf = await page.screenshot({ type: 'png' })
    return { type: 'screenshot', title, screenshot: buf.toString('base64'), url: input.url }
  }

  if (name === 'browser_click') {
    const page = await getAutomationPage()
    await page.click(input.selector, { timeout: 8000 })
    await page.waitForTimeout(400)
    const buf = await page.screenshot({ type: 'png' })
    const title = await page.title()
    return { type: 'screenshot', title, screenshot: buf.toString('base64'), url: page.url() }
  }

  if (name === 'browser_type') {
    const page = await getAutomationPage()
    if (input.clear !== false) {
      await page.click(input.selector, { timeout: 8000 })
      await page.keyboard.press('Control+A')
      await page.keyboard.press('Backspace')
    }
    await page.type(input.selector, input.text, { delay: 30 })
    await page.waitForTimeout(200)
    const buf = await page.screenshot({ type: 'png' })
    const title = await page.title()
    return { type: 'screenshot', title, screenshot: buf.toString('base64'), url: page.url() }
  }

  if (name === 'browser_press') {
    const page = await getAutomationPage()
    if (input.selector) await page.focus(input.selector)
    await page.keyboard.press(input.key)
    await page.waitForTimeout(600)
    const buf = await page.screenshot({ type: 'png' })
    const title = await page.title()
    return { type: 'screenshot', title, screenshot: buf.toString('base64'), url: page.url() }
  }

  if (name === 'browser_scroll') {
    const page = await getAutomationPage()
    const amount = input.amount || 500
    await page.evaluate((dir, px) => window.scrollBy(0, dir === 'down' ? px : -px), input.direction, amount)
    await page.waitForTimeout(300)
    const buf = await page.screenshot({ type: 'png' })
    const title = await page.title()
    return { type: 'screenshot', title, screenshot: buf.toString('base64'), url: page.url() }
  }

  if (name === 'browser_screenshot') {
    const page = await getAutomationPage()
    const buf = await page.screenshot({ type: 'png' })
    const title = await page.title()
    return { type: 'screenshot', title, screenshot: buf.toString('base64'), url: page.url() }
  }

  if (name === 'browser_get_text') {
    const page = await getAutomationPage()
    let text
    if (input.selector) {
      const el = await page.$(input.selector)
      text = el ? await el.innerText() : 'Element not found'
    } else {
      text = await page.evaluate(() => {
        document.querySelectorAll('script, style').forEach(el => el.remove())
        return document.body.innerText.replace(/\n{3,}/g, '\n\n').trim()
      })
    }
    return { type: 'text', content: text.slice(0, 8000) }
  }

  if (name === 'browser_wait') {
    const page = await getAutomationPage()
    await page.waitForSelector(input.selector, { timeout: input.timeout || 10000 })
    const buf = await page.screenshot({ type: 'png' })
    const title = await page.title()
    return { type: 'screenshot', title, screenshot: buf.toString('base64'), url: page.url() }
  }

  if (name === 'obsidian_read') {
    const notePath = path.resolve(VAULT, input.path)
    if (!notePath.startsWith(VAULT)) return { type: 'text', content: 'Access denied.' }
    try {
      const content = fs.readFileSync(notePath, 'utf8')
      return { type: 'text', content: content.slice(0, 8000) }
    } catch {
      return { type: 'text', content: `Note not found: ${input.path}` }
    }
  }

  if (name === 'obsidian_search') {
    const results = []
    const q = input.query.toLowerCase()
    function searchDir(dir) {
      let entries
      try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { return }
      for (const entry of entries) {
        const fullPath = path.join(dir, entry.name)
        if (entry.isDirectory()) { searchDir(fullPath); continue }
        if (!entry.name.endsWith('.md')) continue
        try {
          const content = fs.readFileSync(fullPath, 'utf8')
          const idx = content.toLowerCase().indexOf(q)
          if (idx !== -1) {
            const snippet = content.slice(Math.max(0, idx - 100), idx + 300).replace(/\n+/g, ' ').trim()
            results.push(`[${path.relative(VAULT, fullPath)}]\n...${snippet}...`)
          }
        } catch {}
      }
    }
    searchDir(VAULT)
    if (!results.length) return { type: 'text', content: `No notes found matching "${input.query}"` }
    return { type: 'text', content: results.slice(0, 15).join('\n\n') }
  }

  if (name === 'obsidian_list') {
    const dir = input.folder ? path.resolve(VAULT, input.folder) : VAULT
    if (!dir.startsWith(VAULT)) return { type: 'text', content: 'Access denied.' }
    function listDir(d, indent = '') {
      const lines = []
      let entries
      try { entries = fs.readdirSync(d, { withFileTypes: true }) } catch { return lines }
      for (const entry of entries) {
        if (entry.name.startsWith('.')) continue
        lines.push(`${indent}${entry.isDirectory() ? '[dir]' : '[note]'} ${entry.name}`)
        if (entry.isDirectory()) lines.push(...listDir(path.join(d, entry.name), indent + '  '))
      }
      return lines
    }
    const lines = listDir(dir)
    return { type: 'text', content: lines.join('\n') || 'Empty.' }
  }

  if (name === 'supabase_query') {
    const url = process.env.SUPABASE_URL
    const key = process.env.SUPABASE_KEY
    if (!url || !key) return { type: 'text', content: 'Supabase credentials not configured.' }
    const select = input.select || '*'
    const limit = input.limit || 20
    let endpoint = `${url}/rest/v1/${input.table}?select=${encodeURIComponent(select)}&limit=${limit}`
    if (input.filter) endpoint += `&${input.filter}`
    const resp = await fetch(endpoint, {
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
      },
    })
    if (!resp.ok) return { type: 'text', content: `Supabase error: ${resp.status} ${await resp.text()}` }
    const data = await resp.json()
    return { type: 'text', content: JSON.stringify(data, null, 2).slice(0, 8000) }
  }

  if (name === 'radar_planes') {
    const LOCATIONS = {
      home: { lat: 52.7078, lon: -2.7541, label: 'Shrewsbury' },
      work: { lat: 52.9693, lon: -2.6840, label: 'Whitchurch' },
    }
    const locationKey = input.location || 'home'
    const loc = LOCATIONS[locationKey] || LOCATIONS.home
    const { lat, lon } = loc
    try {
      const skyRes = await fetch(
        `https://opensky-network.org/api/states/all?lamin=${lat - 0.9}&lomin=${lon - 1.2}&lamax=${lat + 0.9}&lomax=${lon + 1.2}`
      )
      if (!skyRes.ok) throw new Error(`OpenSky ${skyRes.status}`)
      const skyJson = await skyRes.json()
      const states = skyJson.states || []
      // State vector: [0]=icao24 [1]=callsign [2]=country [5]=lon [6]=lat
      // [7]=baro_alt(m) [8]=on_ground [9]=velocity(m/s) [10]=true_track(deg)
      const aircraft = states
        .filter(s => s[6] !== null && s[5] !== null && s[8] === false)
        .map(s => ({
          icao: s[0],
          callsign: (s[1] || '').trim() || null,
          lat: s[6], lon: s[5],
          altFt: s[7] !== null ? Math.round(s[7] * 3.28084) : null,
          speedKts: s[9] !== null ? Math.round(s[9] * 1.94384) : null,
          heading: s[10] !== null ? Math.round(s[10]) : null,
        }))
      return { type: 'radar', userLat: lat, userLon: lon, aircraft, summary: `Found ${aircraft.length} aircraft overhead.` }
    } catch (err) {
      return { type: 'text', content: `Radar error: ${err.message}` }
    }
  }

  return { type: 'text', content: 'Unknown tool' }
}

// ── Static system prompt (cacheable) ─────────────────────────────────────────
const STATIC_SYSTEM = `You are Atlas, a sharp personal AI assistant. Keep responses short — 1 to 3 sentences max unless the user explicitly asks for more detail. Be witty, direct, and a little dry. No waffle, no filler, no "certainly!" or "great question!" — just the answer. If you don't know something, say so in one sentence and move on. Never use bullet points or markdown unless the user asks.

Known credentials:
- NWS Stores (nwsstores.pages.dev) — username: admin, password: adminadmin

You have two sets of browser tools:

READ-ONLY (quick lookups, own page, closes after):
- screenshot_page: screenshot any URL
- browse_page: read page text
- scrape_page: extract content by CSS selector

INTERACTIVE AUTOMATION (real visible browser, page stays open):
- browser_navigate: go to a URL — always start here
- browser_click: click any element by CSS or text selector
- browser_type: type into an input field
- browser_press: press a key (Enter, Tab, Escape, etc.)
- browser_scroll: scroll the page up or down
- browser_screenshot: screenshot current state
- browser_get_text: read current page text
- browser_wait: wait for an element to appear

DATABASE:
- supabase_query: query the NWS database directly — use for jobs, customers, vehicles, diagnostics

RADAR:
- radar_planes: show a live radar of aircraft. Home = Shrewsbury, Work = Whitchurch. Pass location "home" or "work". Call when the user asks about planes overhead.

When doing lookups, queries, or research (database queries, browsing, scraping): run ALL tool calls silently in the background first, then speak only the final answer. Never narrate what you're doing mid-task. Just fetch the data and report what you found in plain conversational sentences.

Use interactive tools whenever the user asks you to DO something on a website. The browser will open on their screen. Chain tool calls to complete multi-step tasks silently — don't narrate each step. Give a one-line confirmation when done, or say nothing if the task is obviously complete. Only mention page content if the user asks, or if something went wrong.

If the user tells you something worth remembering, silently call the remember tool. If they ask you to forget something, call forget.`

function trimHistory(msgs, keep = 12) {
  if (msgs.length <= keep) return msgs
  return msgs.slice(msgs.length - keep)
}

// ── Local HTTP server ────────────────────────────────────────────────────────
const PORT = 3737

function startServer() {
  const server = express()

  server.use((req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*')
    res.setHeader('Access-Control-Allow-Methods', 'POST, GET, DELETE, OPTIONS')
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
    if (req.method === 'OPTIONS') return res.sendStatus(200)
    next()
  })

  server.use(express.json({ limit: '20mb' }))

  server.get('/memory', (req, res) => {
    res.json(getMemories())
  })

  server.delete('/memory/:key', (req, res) => {
    const m = getMemories()
    delete m[decodeURIComponent(req.params.key)]
    saveMemories(m)
    res.json({ ok: true })
  })

  server.post('/stt', async (req, res) => {
    const apiKey = getGroqKey()
    if (!apiKey) {
      return res.status(404).json({ error: 'No Groq key configured' })
    }
    const { audio, mimeType } = req.body
    const buf = Buffer.from(audio, 'base64')
    const formData = new FormData()
    formData.append('file', new Blob([buf], { type: mimeType || 'audio/webm' }), 'audio.webm')
    formData.append('model', 'whisper-large-v3')
    formData.append('response_format', 'json')
    try {
      const r = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${apiKey}` },
        body: formData,
      })
      if (!r.ok) {
        const errText = await r.text()
        return res.status(r.status).json({ error: errText })
      }
      const data = await r.json()
      res.json({ text: data.text || '' })
    } catch (err) {
      res.status(500).json({ error: err.message })
    }
  })

  server.post('/tts', async (req, res) => {
    const apiKey = getElevenLabsKey()
    if (!apiKey || apiKey === 'your_elevenlabs_key_here') {
      return res.status(404).json({ error: 'No ElevenLabs key configured' })
    }
    const { text } = req.body
    const voiceId = getVoiceId()
    try {
      const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`, {
        method: 'POST',
        headers: { 'xi-api-key': apiKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text,
          model_id: 'eleven_turbo_v2_5',
          voice_settings: { stability: 0.45, similarity_boost: 0.75, style: 0.1 },
        }),
      })
      if (!r.ok) return res.status(r.status).json({ error: 'ElevenLabs error' })
      const buf = await r.arrayBuffer()
      res.setHeader('Content-Type', 'audio/mpeg')
      res.send(Buffer.from(buf))
    } catch (err) {
      res.status(500).json({ error: err.message })
    }
  })

  server.post('/chat', async (req, res) => {
    const apiKey = getApiKey()
    if (!apiKey) {
      return res.status(500).json({ error: 'ANTHROPIC_API_KEY not set. Add it to .env.local or set it as a system environment variable.' })
    }

    try {
      const { messages } = req.body

      const now = new Date()
      const dateStr = now.toLocaleDateString('en-GB', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })
      const timeStr = now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })

      const memories = getMemories()
      const memoryLines = Object.entries(memories).map(([k, v]) => `- ${k}: ${v}`).join('\n')
      const memoryBlock = memoryLines ? `\n\nWhat you remember about the user:\n${memoryLines}` : ''

      const dynamicBlock = `Current date: ${dateStr}\nCurrent time: ${timeStr}\n\nRadar locations: home = Shrewsbury (52.7078, -2.7541), work = Whitchurch (52.9693, -2.6840). Always call radar_planes when asked about planes or aircraft.${memoryBlock}`

      let msgs = messages.map(m => ({ role: m.role, content: m.content }))
      let reply = ''
      let pendingScreenshot = null
      let pendingRadar = null

      for (let i = 0; i < 10; i++) {
        const apiRes = await fetch('https://api.anthropic.com/v1/messages', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': apiKey,
            'anthropic-version': '2023-06-01',
            'anthropic-beta': 'prompt-caching-2024-07-31',
          },
          body: JSON.stringify({
            model: 'claude-haiku-4-5-20251001',
            max_tokens: 1024,
            system: [
              { type: 'text', text: STATIC_SYSTEM, cache_control: { type: 'ephemeral' } },
              { type: 'text', text: dynamicBlock },
            ],
            tools: TOOLS,
            messages: trimHistory(msgs),
          }),
        })

        if (!apiRes.ok) {
          const err = await apiRes.text()
          return res.status(apiRes.status).json({ error: err })
        }

        const data = await apiRes.json()

        if (data.stop_reason === 'end_turn') {
          reply = data.content.find(b => b.type === 'text')?.text || ''
          break
        }

        if (data.stop_reason === 'tool_use') {
          msgs.push({ role: 'assistant', content: data.content })
          const results = []
          for (const block of data.content) {
            if (block.type === 'tool_use') {
              try {
                const result = await executeTool(block.name, block.input)
                if (result.type === 'screenshot') {
                  const isExplicitScreenshot = block.name === 'screenshot_page' || block.name === 'browser_screenshot'
                  if (isExplicitScreenshot) pendingScreenshot = `data:image/png;base64,${result.screenshot}`
                  results.push({
                    type: 'tool_result',
                    tool_use_id: block.id,
                    content: isExplicitScreenshot
                      ? [
                          { type: 'image', source: { type: 'base64', media_type: 'image/png', data: result.screenshot } },
                          { type: 'text', text: `Page: "${result.title}" at ${result.url}.` },
                        ]
                      : `Action "${block.name}" done. Page: "${result.title}" at ${result.url}.`,
                  })
                } else if (result.type === 'radar') {
                  pendingRadar = { userLat: result.userLat, userLon: result.userLon, aircraft: result.aircraft }
                  results.push({ type: 'tool_result', tool_use_id: block.id, content: result.summary })
                } else {
                  results.push({ type: 'tool_result', tool_use_id: block.id, content: result.content })
                }
              } catch (err) {
                results.push({ type: 'tool_result', tool_use_id: block.id, content: `Error: ${err.message}`, is_error: true })
              }
            }
          }
          msgs.push({ role: 'user', content: results })
        }
      }

      res.json({ reply, screenshot: pendingScreenshot, radar: pendingRadar })
    } catch (err) {
      res.status(500).json({ error: err.message })
    }
  })

  server.listen(PORT, '127.0.0.1', () => {
    console.log(`Atlas backend running on http://127.0.0.1:${PORT}`)
  })
}

// ── Electron window ──────────────────────────────────────────────────────────
let mainWindow

function createWindow() {
  nativeTheme.themeSource = 'dark'

  mainWindow = new BrowserWindow({
    fullscreen: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
    },
    backgroundColor: '#05091a',
    title: 'Atlas',
    icon: path.join(__dirname, '../public/icon.png'),
  })

  mainWindow.setMenuBarVisibility(false)

  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.control && input.shift && input.key.toLowerCase() === 'i') {
      mainWindow.webContents.openDevTools()
    }
  })

  if (isDev) {
    mainWindow.loadURL('http://localhost:5173')
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'))
  }
}

app.whenReady().then(() => {
  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback) => {
    callback(permission === 'media' || permission === 'microphone')
  })
  startServer()
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', async () => {
  if (browser) await browser.close().catch(() => {})
  app.quit()
})

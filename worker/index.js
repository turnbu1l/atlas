const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, GET, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
}

const TOOLS = [
  {
    name: 'remember',
    description: 'Store a fact about the user to recall in future conversations. Use when the user shares something personal or asks you to remember something.',
    input_schema: {
      type: 'object',
      properties: {
        key: { type: 'string', description: 'Short snake_case key e.g. "users_name", "favourite_food"' },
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
      properties: {
        key: { type: 'string', description: 'The memory key to delete' },
      },
      required: ['key'],
    },
  },
]

async function getMemories(kv) {
  const raw = await kv.get('user_memories')
  return raw ? JSON.parse(raw) : {}
}

async function setMemories(kv, memories) {
  await kv.put('user_memories', JSON.stringify(memories))
}

async function executeTool(name, input, kv) {
  if (name === 'remember') {
    const memories = await getMemories(kv)
    memories[input.key] = input.value
    await setMemories(kv, memories)
    return `Stored: ${input.key} = "${input.value}"`
  }
  if (name === 'forget') {
    const memories = await getMemories(kv)
    delete memories[input.key]
    await setMemories(kv, memories)
    return `Removed: ${input.key}`
  }
  return 'Unknown tool'
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', ...CORS },
  })
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { headers: CORS })
    }

    const url = new URL(request.url)

    if (url.pathname === '/memory' && request.method === 'GET') {
      const memories = await getMemories(env.ATLAS_MEMORY)
      return json(memories)
    }

    if (url.pathname.startsWith('/memory/') && request.method === 'DELETE') {
      const key = decodeURIComponent(url.pathname.slice('/memory/'.length))
      const memories = await getMemories(env.ATLAS_MEMORY)
      delete memories[key]
      await setMemories(env.ATLAS_MEMORY, memories)
      return json({ ok: true })
    }

    if (url.pathname === '/chat' && request.method === 'POST') {
      try {
        const { messages } = await request.json()

        const now = new Date()
        const dateStr = now.toLocaleDateString('en-GB', {
          weekday: 'long', year: 'numeric', month: 'long', day: 'numeric',
        })
        const timeStr = now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })

        const memories = await getMemories(env.ATLAS_MEMORY)
        const memoryLines = Object.entries(memories)
          .map(([k, v]) => `- ${k}: ${v}`)
          .join('\n')
        const memoryBlock = memoryLines
          ? `\n\nWhat you remember about the user:\n${memoryLines}`
          : ''

        const SYSTEM = `You are Atlas, a sharp and capable personal AI assistant. You are concise, direct, and useful. You speak naturally — no bullet points or markdown unless the user asks for formatted output. When you don't know something, say so briefly and move on.

Current date: ${dateStr}
Current time: ${timeStr}${memoryBlock}

If the user tells you something worth remembering (their name, preferences, important facts), silently call the remember tool without announcing it. If they ask you to forget something, call forget.`

        let msgs = messages.map(m => ({ role: m.role, content: m.content }))
        let reply = ''

        for (let i = 0; i < 6; i++) {
          const res = await fetch('https://api.anthropic.com/v1/messages', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-api-key': env.ANTHROPIC_API_KEY,
              'anthropic-version': '2023-06-01',
            },
            body: JSON.stringify({
              model: 'claude-sonnet-4-6',
              max_tokens: 1024,
              system: SYSTEM,
              tools: TOOLS,
              messages: msgs,
            }),
          })

          if (!res.ok) {
            const err = await res.text()
            return json({ error: err }, res.status)
          }

          const data = await res.json()

          if (data.stop_reason === 'end_turn') {
            reply = data.content.find(b => b.type === 'text')?.text || ''
            break
          }

          if (data.stop_reason === 'tool_use') {
            msgs.push({ role: 'assistant', content: data.content })
            const results = []
            for (const block of data.content) {
              if (block.type === 'tool_use') {
                const result = await executeTool(block.name, block.input, env.ATLAS_MEMORY)
                results.push({ type: 'tool_result', tool_use_id: block.id, content: result })
              }
            }
            msgs.push({ role: 'user', content: results })
          }
        }

        return json({ reply })
      } catch (err) {
        return json({ error: err.message }, 500)
      }
    }

    return new Response('Atlas worker', { headers: CORS })
  },
}

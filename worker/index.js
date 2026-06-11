const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
}

const SYSTEM = `You are Atlas, a sharp and capable personal AI assistant. You are concise, direct, and useful. You speak naturally — no bullet points or markdown unless the user asks for formatted output. You remember context within the conversation. When you don't know something, say so briefly and move on.`

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { headers: CORS })
    }

    const url = new URL(request.url)

    if (url.pathname === '/chat' && request.method === 'POST') {
      try {
        const { messages } = await request.json()

        const response = await fetch('https://api.anthropic.com/v1/messages', {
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
            messages: messages.map(m => ({ role: m.role, content: m.content })),
          }),
        })

        if (!response.ok) {
          const err = await response.text()
          return new Response(JSON.stringify({ error: err }), {
            status: response.status,
            headers: { 'Content-Type': 'application/json', ...CORS },
          })
        }

        const data = await response.json()
        const reply = data.content?.[0]?.text || ''

        return new Response(JSON.stringify({ reply }), {
          headers: { 'Content-Type': 'application/json', ...CORS },
        })
      } catch (err) {
        return new Response(JSON.stringify({ error: err.message }), {
          status: 500,
          headers: { 'Content-Type': 'application/json', ...CORS },
        })
      }
    }

    return new Response('Atlas worker', { headers: CORS })
  },
}

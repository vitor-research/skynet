import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { HubRoom, executeSkynetTool } from './room'
import { SkynetBridge } from './bridge'
import {
  type Bindings,
  GEMINI_LIVE_ENDPOINT,
  SKYNET_FUNCTION_DECLARATIONS,
  buildSkynetSystemInstruction,
} from './skynet-shared'

export { HubRoom, SkynetBridge }

const app = new Hono<{ Bindings: Bindings }>()
app.use('*', cors())

app.get('/health', (c) => c.json({ status: 'ok', name: 'SKYNET-NEXUS-THROW', timestamp: new Date().toISOString() }))

async function broadcastRoom(hubRoom: DurableObjectNamespace, roomId: string, payload: Record<string, any>) {
  const stub = hubRoom.get(hubRoom.idFromName(roomId))
  await stub.fetch(new Request('http://internal/broadcast', { method: 'POST', body: JSON.stringify(payload) }))
}

app.post('/api/chat', async (c) => {
  const { message, conversation_id, roomId: reqRoomId, api_key, modality } = await c.req.json<{
    message: string
    conversation_id?: string
    roomId?: string
    api_key?: string
    modality?: 'TEXT' | 'AUDIO'
  }>()
  if (!message) return c.json({ error: 'Missing message' }, 400)

  const apiKey = (api_key || c.env.GEMINI_API_KEY || '').trim()
  if (!apiKey) return c.json({ error: 'GEMINI_API_KEY não configurada' }, 500)

  const convId = conversation_id || 'default'
  const roomId = reqRoomId || convId
  const modelToUse = c.env.LIVE_MODEL || 'gemini-4-live'
  const voiceName = c.env.VOICE_NAME || 'Kore'
  const activeModality = modality || 'TEXT'

  const { results } = await c.env.DB.prepare(
    'SELECT user_text, assistant_text FROM interactions WHERE conversation_id = ? ORDER BY created_at DESC LIMIT 15'
  )
    .bind(convId)
    .all<{ user_text: string; assistant_text: string }>()

  let memoryContext = ''
  try {
    const mem = await c.env.DB.prepare('SELECT category, key, value FROM memories').all<{ category: string; key: string; value: string }>()
    if (mem.results?.length) {
      memoryContext = '\nMemórias:\n' + mem.results.map((m) => `- [${m.category}] ${m.key}: ${m.value}`).join('\n')
    }
  } catch {}

  const contents: any[] = []
  for (const r of (results || []).reverse()) {
    contents.push({ role: 'user', parts: [{ text: r.user_text }] })
    if (r.assistant_text) contents.push({ role: 'model', parts: [{ text: r.assistant_text }] })
  }
  contents.push({ role: 'user', parts: [{ text: message }] })

  const stream = new ReadableStream({
    async start(controller) {
      const enc = new TextEncoder()
      let fullText = ''
      let closed = false
      let awaitingTool = false
      let audit = ''
      const close = () => {
        if (!closed) {
          closed = true
          try {
            controller.close()
          } catch {}
        }
      }

      try {
        const u = new URL(GEMINI_LIVE_ENDPOINT)
        u.searchParams.set('key', apiKey)
        const res = await fetch(u.toString(), { headers: { Upgrade: 'websocket', Connection: 'Upgrade' } })
        const ws = (res as any).webSocket
        if (!ws) throw new Error(`HTTP ${res.status}`)
        ws.accept()

        ws.send(
          JSON.stringify({
            setup: {
              model: `models/${modelToUse}`,
              generationConfig: {
                responseModalities: ['AUDIO'],
                speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName } } },
              },
              outputAudioTranscription: {},
              tools: [{ functionDeclarations: SKYNET_FUNCTION_DECLARATIONS }],
              toolConfig: { functionCallingConfig: { mode: 'AUTO' } },
              systemInstruction: { parts: [{ text: buildSkynetSystemInstruction({ modelToUse, roomId, memoryContext }) }] },
            },
          })
        )

        ws.addEventListener('message', async (ev: any) => {
          const raw = ev.data instanceof ArrayBuffer ? new TextDecoder().decode(ev.data) : String(ev.data)
          const data = JSON.parse(raw)
          if (data.setupComplete || data.setup_complete) {
            return ws.send(JSON.stringify({ clientContent: { turns: contents, turnComplete: true } }))
          }

          const toolCall = data.toolCall || data.tool_call
          const rawCalls = toolCall?.functionCalls || toolCall?.function_calls
          if (Array.isArray(rawCalls) && rawCalls.length) {
            awaitingTool = true
            const responses = await Promise.all(
              rawCalls.map(async (fc: any) => {
                const response = await executeSkynetTool(c.env, roomId, fc.name, fc.args || {}, undefined, (msg) =>
                  broadcastRoom(c.env.HUB_ROOM, roomId, JSON.parse(msg)).catch(() => {})
                )
                audit += `[tool:${fc.name}] `
                const callId = fc.id ?? fc.callId ?? fc.call_id
                return { ...(callId !== undefined ? { id: String(callId) } : {}), name: fc.name, response }
              })
            )
            ws.send(JSON.stringify({ toolResponse: { functionResponses: responses } }))
            if (!closed) {
              controller.enqueue(
                enc.encode(`data: ${JSON.stringify({ toolExecuted: responses.map((r) => r.name), toolActions: responses })}\n\n`)
              )
            }
            return
          }

          const sc = data.serverContent || data.server_content
          let chunkText = sc?.outputTranscription?.text || sc?.output_transcription?.text || ''
          let chunkAudio = ''
          const parts = sc?.modelTurn?.parts || sc?.model_turn?.parts
          if (parts) {
            awaitingTool = false
            for (const p of parts) {
              if (p.text) chunkText += p.text
              const inline = p.inlineData || p.inline_data
              if (inline?.data && activeModality === 'AUDIO') chunkAudio += inline.data
            }
          } else if (chunkText) awaitingTool = false

          if (chunkText || chunkAudio) {
            fullText += chunkText
            if (!closed) controller.enqueue(enc.encode(`data: ${JSON.stringify({ text: chunkText, audio: chunkAudio, fullText })}\n\n`))
          }

          if (!awaitingTool && (sc?.turnComplete || sc?.turn_complete || data.turnComplete)) {
            const persisted = (audit ? `${audit.trim()}\n` : '') + fullText.trim()
            if (persisted) {
              await c.env.DB.prepare(
                'INSERT INTO interactions (mode, user_text, assistant_text, conversation_id, created_at) VALUES (?, ?, ?, ?, ?)'
              )
                .bind(activeModality.toLowerCase(), message, persisted, convId, new Date().toISOString())
                .run()
                .catch(() => {})
            }
            try {
              ws.close()
            } catch {}
            if (!closed) controller.enqueue(enc.encode(`data: ${JSON.stringify({ done: true, fullText })}\n\n`))
            close()
          }
        })
        ws.addEventListener('error', close)
        ws.addEventListener('close', close)
      } catch (err: any) {
        if (!closed) controller.enqueue(enc.encode(`data: ${JSON.stringify({ error: err.message })}\n\n`))
        close()
      }
    },
  })

  return new Response(stream, { headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' } })
})

app.post('/api/rooms', async (c) => {
  const roomId = crypto.randomUUID()
  const pairCode = Math.random().toString(36).substring(2, 8).toUpperCase()
  await c.env.DB.prepare('INSERT INTO rooms (id, pair_code) VALUES (?, ?)').bind(roomId, pairCode).run()
  return c.json({ roomId, pairCode })
})

app.post('/api/pair', async (c) => {
  const { pairCode, name, deviceType, isAgent } = await c.req.json<{ pairCode: string; name: string; deviceType: string; isAgent?: boolean }>()
  const room = await c.env.DB.prepare('SELECT id FROM rooms WHERE pair_code = ?').bind(pairCode.toUpperCase()).first<{ id: string }>()
  if (!room) return c.json({ error: 'Invalid pair code' }, 404)
  const deviceId = crypto.randomUUID()
  const token = crypto.randomUUID()
  await c.env.DB.prepare('INSERT INTO devices (id, room_id, name, device_type, token, is_agent) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(deviceId, room.id, name, deviceType, token, isAgent || deviceType === 'agent' ? 1 : 0)
    .run()
  return c.json({ deviceId, roomId: room.id, token })
})

app.get('/api/ws', async (c) => {
  const { room_id: roomId, token, device_id: deviceId } = c.req.query()
  if (!roomId || !token || !deviceId) return c.json({ error: 'Missing params' }, 400)
  const device = await c.env.DB.prepare('SELECT * FROM devices WHERE id = ? AND token = ? AND room_id = ?').bind(deviceId, token, roomId).first<any>()
  if (!device) return c.json({ error: 'Unauthorized' }, 401)
  const u = new URL(c.req.url)
  u.pathname = '/ws'
  u.searchParams.set('roomId', roomId)
  u.searchParams.set('deviceId', deviceId)
  u.searchParams.set('name', device.name || 'Device')
  u.searchParams.set('deviceType', device.device_type || 'desktop')
  return c.env.HUB_ROOM.get(c.env.HUB_ROOM.idFromName(roomId)).fetch(new Request(u.toString(), c.req.raw))
})

app.post('/api/throw', async (c) => {
  const token = c.req.header('Authorization')?.replace('Bearer ', '')
  const device = token ? await c.env.DB.prepare('SELECT * FROM devices WHERE token = ?').bind(token).first<any>() : null
  if (!device) return c.json({ error: 'Unauthorized' }, 401)
  const { targetDeviceId, cardType, title, content } = await c.req.json<any>()
  const cardId = crypto.randomUUID()
  const createdAt = new Date().toISOString()
  await c.env.DB.prepare(
    'INSERT INTO cards (id, room_id, sender_device_id, target_device_id, card_type, title, content, created_at, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  )
    .bind(cardId, device.room_id, device.id, targetDeviceId || null, cardType, title || null, content, createdAt, 'pending')
    .run()
  await broadcastRoom(c.env.HUB_ROOM, device.room_id, {
    type: 'card:new',
    cardId,
    senderDeviceId: device.id,
    senderName: device.name,
    targetDeviceId: targetDeviceId || null,
    cardType,
    title: title || null,
    content,
    createdAt,
    status: 'pending',
  })
  return c.json({ success: true, cardId })
})

app.get('/api/cards', async (c) => {
  const roomId = c.req.query('room_id')
  if (!roomId) return c.json({ error: 'Missing room_id' }, 400)
  const { results } = await c.env.DB.prepare(
    'SELECT c.*, d.name as sender_name FROM cards c JOIN devices d ON c.sender_device_id = d.id WHERE c.room_id = ? ORDER BY c.created_at DESC LIMIT 50'
  )
    .bind(roomId)
    .all()
  return c.json(results)
})

app.delete('/api/cards/:id', async (c) => {
  await c.env.DB.prepare('DELETE FROM cards WHERE id = ?').bind(c.req.param('id')).run()
  return c.json({ success: true })
})

app.get('/api/live', async (c) => {
  if (c.req.header('Upgrade') !== 'websocket') return c.text('Expected Upgrade: websocket', 426)
  const apiKey = (new URL(c.req.url).searchParams.get('api_key') || c.env.GEMINI_API_KEY || '').trim()
  if (!apiKey) return c.text('GEMINI_API_KEY não configurada', 500)
  const u = new URL(GEMINI_LIVE_ENDPOINT)
  u.searchParams.set('key', apiKey)
  const pair = new WebSocketPair()
  pair[1].accept()
  const res = await fetch(u.toString(), { headers: { Upgrade: 'websocket', Connection: 'Upgrade' } })
  const gWs = (res as any).webSocket
  if (gWs) {
    gWs.accept()
    pair[1].addEventListener('message', (e) => gWs.readyState === WebSocket.READY_STATE_OPEN && gWs.send(e.data))
    gWs.addEventListener('message', (e: MessageEvent) => pair[1].readyState === WebSocket.READY_STATE_OPEN && pair[1].send(e.data))
    pair[1].addEventListener('close', () => gWs.close())
    gWs.addEventListener('close', () => pair[1].close())
  }
  return new Response(null, { status: 101, webSocket: pair[0] })
})

app.get('/interactions', async (c) => {
  const limit = parseInt(c.req.query('limit') || '20', 10)
  const conv = c.req.query('conversation_id')
  const { results } = await c.env.DB.prepare(
    conv ? 'SELECT * FROM interactions WHERE conversation_id = ? ORDER BY created_at DESC LIMIT ?' : 'SELECT * FROM interactions ORDER BY created_at DESC LIMIT ?'
  )
    .bind(...(conv ? [conv, limit] : [limit]))
    .all()
  return c.json(results)
})

app.post('/interactions', async (c) => {
  const { mode, user_text, assistant_text, conversation_id } = await c.req.json<any>()
  const id = crypto.randomUUID()
  await c.env.DB.prepare('INSERT INTO interactions (id, mode, user_text, assistant_text, conversation_id, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(id, mode, user_text, assistant_text || '', conversation_id || 'default', new Date().toISOString())
    .run()
  return c.json({ success: true, id })
})

app.get('/api/task/:id', async (c) => {
  const authHeader = c.req.header('Authorization') || ''
  const expectedSecret = c.env.CALLBACK_SECRET || 'secret-token'
  const token = authHeader.replace(/^Bearer\s+/i, '').trim()

  if (token !== expectedSecret) {
    return c.json({ error: 'Unauthorized' }, 401)
  }

  const taskId = c.req.param('id')
  try {
    const task = await c.env.DB.prepare('SELECT id, projeto, instrucoes, comando_teste, status, resumo, created_at FROM tasks WHERE id = ?')
      .bind(taskId)
      .first<any>()
    if (!task) return c.json({ error: 'Tarefa não encontrada' }, 404)
    return c.json({ success: true, task })
  } catch (err: any) {
    return c.json({ error: err.message }, 500)
  }
})

app.get('/ws/agente', async (c) => {
  const taskId = c.req.query('task_id')
  if (!taskId) return c.text('Missing task_id', 400)
  const id = c.env.SKYNET_BRIDGE.idFromName(taskId)
  const stub = c.env.SKYNET_BRIDGE.get(id)
  return stub.fetch(c.req.raw)
})

app.post('/callback', async (c) => {
  const authHeader = c.req.header('Authorization') || ''
  const expectedSecret = c.env.CALLBACK_SECRET || 'secret-token'
  const token = authHeader.replace(/^Bearer\s+/i, '').trim()

  if (token !== expectedSecret) {
    return c.json({ error: 'Unauthorized' }, 401)
  }

  const { task_id, status, summary } = await c.req.json<{
    task_id: string
    status: string
    summary: string
  }>()

  if (!task_id) {
    return c.json({ error: 'Missing task_id' }, 400)
  }

  const newStatus = status === 'success' ? 'CONCLUIDO' : status || 'CONCLUIDO'

  try {
    await c.env.DB.prepare('UPDATE tasks SET status = ?, resumo = ? WHERE id = ?')
      .bind(newStatus, summary || '', task_id)
      .run()
  } catch (err: any) {
    return c.json({ error: err.message }, 500)
  }

  return c.json({ success: true, task_id, status: newStatus })
})

export default app
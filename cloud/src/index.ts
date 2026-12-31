import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { HubRoom, executeSkynetTool, stripBase64DataUrlPrefix } from './room'
import { SkynetBridge } from './bridge'
import {
  type Bindings,
  GEMINI_LIVE_ENDPOINT,
  SKYNET_FUNCTION_DECLARATIONS,
  buildSkynetSystemInstruction,
} from './skynet-shared'

export { HubRoom, SkynetBridge }

const DEFAULT_LIVE_MODEL = 'gemini-4-live'
const MAX_QUEUED_AUDIO = 24

const app = new Hono<{ Bindings: Bindings }>()
app.use('*', cors())

app.get('/health', (c) =>
  c.json({ status: 'ok', name: 'SKYNET-NEXUS-THROW', timestamp: new Date().toISOString() })
)

function safeSendWs(ws: WebSocket | undefined | null, data: string | ArrayBuffer): boolean {
  if (!ws) return false
  try {
    ws.send(data)
    return true
  } catch {
    return false
  }
}

function safeCloseWs(ws: WebSocket | undefined | null, code = 1000, reason = 'normal'): void {
  if (!ws) return
  // 1005/1006/1015 são reservados e não podem ser enviados em close()
  const valid =
    code === 1000 || (code >= 3000 && code <= 4999) || (code >= 1001 && code <= 1014 && ![1004, 1005, 1006].includes(code))
  try {
    ws.close(valid ? code : 1011, reason.slice(0, 100))
  } catch {
    try {
      ws.close()
    } catch {}
  }
}

// O Gemini Live envia o JSON em frames BINÁRIOS; o navegador só processa texto
async function frameToText(data: unknown): Promise<string> {
  if (typeof data === 'string') return data
  if (data instanceof Blob) return data.text()
  return new TextDecoder().decode(data as ArrayBuffer)
}

function normalizeLiveProxyMessage(raw: string, env: Bindings, roomId = 'live-proxy', memoryContext = ''): string {
  try {
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return raw

    if (parsed.setup && typeof parsed.setup === 'object') {
      const configuredModel = env.LIVE_MODEL || DEFAULT_LIVE_MODEL
      const rawModel = String(parsed.setup.model || '')
      const model =
        !rawModel || rawModel === 'models/gemini-4-live' || rawModel === 'gemini-4-live'
          ? `models/${configuredModel}`
          : rawModel

      const setup: Record<string, any> = {
        ...parsed.setup,
        model,
        generationConfig: {
          responseModalities: ['AUDIO'],
          ...(parsed.setup.generationConfig || {}),
        },
        tools: parsed.setup.tools || [{ functionDeclarations: SKYNET_FUNCTION_DECLARATIONS }],
        toolConfig: parsed.setup.toolConfig || { functionCallingConfig: { mode: 'AUTO' } },
        systemInstruction: parsed.setup.systemInstruction || {
          parts: [
            {
              // mesma instrução do chat por texto, onde as ferramentas funcionam
              text: buildSkynetSystemInstruction({
                modelToUse: model.replace(/^models\//, ''),
                roomId,
                memoryContext,
              }),
            },
            {
              text:
                'O usuário fala por voz. Quando o pedido falado corresponder a uma ferramenta disponível, ' +
                'chame a função antes de responder. Nunca diga que executou uma ação sem ter chamado a função.',
            },
          ],
        },
      }
      return JSON.stringify({ ...parsed, setup })
    }

    if (parsed.realtimeInput && typeof parsed.realtimeInput === 'object') {
      const ri = parsed.realtimeInput
      let audio = ri.audio
      if (!audio && Array.isArray(ri.mediaChunks) && ri.mediaChunks.length > 0) {
        const first = ri.mediaChunks.find(
          (chunk: any) => chunk && typeof chunk === 'object' && stripBase64DataUrlPrefix(chunk.data)
        )
        const cleanData = stripBase64DataUrlPrefix(first?.data)
        if (cleanData) {
          audio = {
            mimeType:
              typeof first?.mimeType === 'string' && first.mimeType.trim()
                ? first.mimeType.trim()
                : 'audio/pcm;rate=16000',
            data: cleanData,
          }
        }
      } else if (audio && typeof audio === 'object') {
        const cleanData = stripBase64DataUrlPrefix(audio.data)
        audio = cleanData
          ? {
              mimeType:
                typeof audio.mimeType === 'string' && audio.mimeType.trim()
                  ? audio.mimeType.trim()
                  : 'audio/pcm;rate=16000',
              data: cleanData,
            }
          : undefined
      }

      const normalizedRi: Record<string, any> = { ...ri }
      delete normalizedRi.mediaChunks
      if (audio) normalizedRi.audio = audio
      return JSON.stringify({ ...parsed, realtimeInput: normalizedRi })
    }

    return raw
  } catch {
    return raw
  }
}

async function broadcastRoom(
  hubRoom: DurableObjectNamespace,
  roomId: string,
  payload: Record<string, any>
) {
  const id = hubRoom.idFromName(roomId)
  const stub = hubRoom.get(id)
  const res = await stub.fetch(
    new Request('http://internal/broadcast', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
  )
  if (!res.ok) {
    console.error('[broadcastRoom] failed:', {
      roomId,
      status: res.status,
      body: await res.text().catch(() => ''),
    })
  }
}

async function requestCameraFrameViaRoom(
  hubRoom: DurableObjectNamespace,
  roomId: string,
  reason?: string,
  timeoutMs = 12000,
  meta?: { requestId?: string; messageId?: string; apiKey?: string }
) {
  const id = hubRoom.idFromName(roomId)
  const stub = hubRoom.get(id)
  const res = await stub.fetch(
    new Request('http://internal/camera/request-frame', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        requestId: meta?.requestId,
        messageId: meta?.messageId,
        question: reason || 'visual_reference',
        reason: reason || 'visual_reference',
        apiKey: meta?.apiKey,
        maxWidth: 640,
        quality: 0.6,
        timeoutMs,
      }),
    })
  )
  if (!res.ok) {
    const errText = await res.text().catch(() => '')
    console.error('[requestCameraFrameViaRoom] HTTP error:', { roomId, status: res.status, errText })
    return { ok: false, reason: `room_http_${res.status}`, detail: errText }
  }
  return res.json<any>()
}

// Executa as ferramentas pedidas pelo modelo no modo voz (sem resposta, o turno trava)
async function answerLiveToolCalls(
  calls: any[],
  upstream: WebSocket,
  env: Bindings,
  roomId: string,
  apiKey: string
) {
  const frames: Array<{ mimeType: string; data: string }> = []

  const functionResponses = await Promise.all(
    calls.map(async (fc: any) => {
      const turnId = `voice-${crypto.randomUUID()}`
      const messageId = `model-${turnId}`
      let response: Record<string, any>
      try {
        response = await executeSkynetTool(fc.name, fc.args || {}, env, {
          roomId: roomId || undefined,
          requestId: turnId,
          messageId,
          broadcast: roomId ? (p) => broadcastRoom(env.HUB_ROOM, roomId, p) : undefined,
          requestCameraFrame: roomId
            ? (reason) =>
                requestCameraFrameViaRoom(env.HUB_ROOM, roomId, reason, 12000, {
                  requestId: turnId,
                  messageId,
                  apiKey,
                })
            : async () => ({ ok: false, reason: 'no_room' }),
        })
      } catch (err: any) {
        response = { ok: false, error: err?.message || 'tool_error' }
      }

      if (fc.name === 'request_camera_frame') {
        const data = stripBase64DataUrlPrefix(response.data)
        if (response.ok && data) {
          frames.push({ mimeType: response.mimeType || 'image/jpeg', data })
          response = { ok: true, frameAttached: true }
        }
      }

      const callId = fc.id ?? fc.callId ?? fc.call_id
      return { ...(callId !== undefined ? { id: String(callId) } : {}), name: fc.name, response }
    })
  )

  for (const video of frames) safeSendWs(upstream, JSON.stringify({ realtimeInput: { video } }))
  safeSendWs(upstream, JSON.stringify({ toolResponse: { functionResponses } }))
  return functionResponses
}

app.post('/api/chat', async (c) => {
  const {
    message,
    conversation_id,
    roomId: reqRoomId,
    requestId: reqTurnId,
    messageId: reqMsgId,
    api_key,
    modality,
  } = await c.req.json<{
    message: string
    conversation_id?: string
    roomId?: string
    requestId?: string
    messageId?: string
    api_key?: string
    modality?: 'TEXT' | 'AUDIO'
  }>()
  if (!message) return c.json({ error: 'Missing message' }, 400)

  const apiKey = (api_key || c.env.GEMINI_API_KEY || '').trim()
  if (!apiKey) return c.json({ error: 'GEMINI_API_KEY não configurada' }, 500)

  const convId = conversation_id || 'default'
  const roomId = reqRoomId || convId
  const turnRequestId = reqTurnId || `turn-${Date.now()}`
  const turnMessageId = reqMsgId || `model-${turnRequestId}`
  const modelToUse = c.env.LIVE_MODEL || DEFAULT_LIVE_MODEL
  const voiceName = c.env.VOICE_NAME || 'Kore'
  const activeModality = modality || 'TEXT'

  const { results } = await c.env.DB.prepare(
    'SELECT user_text, assistant_text FROM interactions WHERE conversation_id = ? ORDER BY created_at DESC LIMIT 15'
  )
    .bind(convId)
    .all<{ user_text: string; assistant_text: string }>()

  let memoryContext = ''
  try {
    const mem = await c.env.DB.prepare('SELECT category, key, value FROM memories').all<{
      category: string
      key: string
      value: string
    }>()
    if (mem.results?.length) {
      memoryContext =
        '\nMemórias:\n' + mem.results.map((m) => `- [${m.category}] ${m.key}: ${m.value}`).join('\n')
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
      let liveSocket: WebSocket | null = null

      const close = () => {
        if (!closed) {
          closed = true
          safeCloseWs(liveSocket, 1000, 'turn_complete')
          liveSocket = null
          try {
            controller.close()
          } catch {}
        }
      }

      try {
        const u = new URL(GEMINI_LIVE_ENDPOINT)
        u.searchParams.set('key', apiKey)
        const res = await fetch(u.toString(), {
          headers: { Upgrade: 'websocket', Connection: 'Upgrade' },
        })
        const ws = (res as any).webSocket as WebSocket | undefined
        if (!ws) throw new Error(`HTTP ${res.status} - No websocket attached`)
        ;(ws as any).binaryType = 'arraybuffer'
        ws.accept()
        liveSocket = ws

        safeSendWs(
          ws,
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
              systemInstruction: {
                parts: [
                  {
                    text: buildSkynetSystemInstruction({ modelToUse, roomId, memoryContext }),
                  },
                ],
              },
            },
          })
        )

        ws.addEventListener('message', async (ev: any) => {
          const raw = await frameToText(ev.data)
          let data: any
          try {
            data = JSON.parse(raw)
          } catch (e) {
            console.error('[Chat WS] Failed to parse message JSON:', raw, e)
            return
          }

          if (data.setupComplete || data.setup_complete) {
            safeSendWs(
              ws,
              JSON.stringify({ clientContent: { turns: contents, turnComplete: true } })
            )
            return
          }

          const toolCall = data.toolCall || data.tool_call
          const rawCalls = toolCall?.functionCalls || toolCall?.function_calls
          if (Array.isArray(rawCalls) && rawCalls.length) {
            awaitingTool = true
            const frameChunks: Array<{ mimeType: string; data: string }> = []

            const responses = await Promise.all(
              rawCalls.map(async (fc: any) => {
                const rawResponse = await executeSkynetTool(fc.name, fc.args || {}, c.env, {
                  roomId,
                  requestId: turnRequestId,
                  messageId: turnMessageId,
                  question: message,
                  broadcast: (msg: any) =>
                    broadcastRoom(c.env.HUB_ROOM, roomId, msg as any).catch((e) =>
                      console.error('[Chat WS] broadcast err:', e)
                    ),
                  requestCameraFrame: (reason: any) =>
                    requestCameraFrameViaRoom(c.env.HUB_ROOM, roomId, reason, 12000, {
                      requestId: turnRequestId,
                      messageId: turnMessageId,
                      apiKey,
                    }),
                })

                let sanitizedResponse: Record<string, any> = rawResponse
                if (fc.name === 'request_camera_frame') {
                  const cleanBase64 = stripBase64DataUrlPrefix(rawResponse?.data)
                  if (rawResponse?.ok && cleanBase64) {
                    frameChunks.push({
                      mimeType: rawResponse.mimeType || 'image/jpeg',
                      data: cleanBase64,
                    })
                    sanitizedResponse = {
                      ok: true,
                      frameAttached: true,
                      width: rawResponse.width,
                      height: rawResponse.height,
                    }
                  } else {
                    sanitizedResponse = {
                      ok: false,
                      reason: rawResponse?.reason || 'frame_unavailable',
                    }
                  }
                }

                audit += `[tool:${fc.name}] `
                const callId = fc.id ?? fc.callId ?? fc.call_id
                return {
                  ...(callId !== undefined ? { id: String(callId) } : {}),
                  name: fc.name,
                  response: sanitizedResponse,
                }
              })
            )

            safeSendWs(ws, JSON.stringify({ toolResponse: { functionResponses: responses } }))

            if (frameChunks.length > 0) {
              safeSendWs(ws, JSON.stringify({ realtimeInput: { video: frameChunks[0] } }))
              safeSendWs(
                ws,
                JSON.stringify({
                  clientContent: {
                    turns: [
                      {
                        role: 'user',
                        parts: [
                          {
                            text: `Responda à pergunta anterior usando a imagem da câmera: "${message}"`,
                          },
                        ],
                      },
                    ],
                    turnComplete: true,
                  },
                })
              )
            }

            if (!closed) {
              controller.enqueue(
                enc.encode(
                  `data: ${JSON.stringify({
                    requestId: turnRequestId,
                    messageId: turnMessageId,
                    toolExecuted: responses.map((r) => r.name),
                    toolActions: responses,
                  })}\n\n`
                )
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
            if (!closed)
              controller.enqueue(
                enc.encode(
                  `data: ${JSON.stringify({
                    requestId: turnRequestId,
                    messageId: turnMessageId,
                    text: chunkText,
                    audio: chunkAudio,
                    fullText,
                  })}\n\n`
                )
              )
          }

          if (!awaitingTool && (sc?.turnComplete || sc?.turn_complete || data.turnComplete)) {
            const persisted = (audit ? `${audit.trim()}\n` : '') + fullText.trim()
            if (persisted) {
              await c.env.DB.prepare(
                'INSERT INTO interactions (mode, user_text, assistant_text, conversation_id, created_at) VALUES (?, ?, ?, ?, ?)'
              )
                .bind(
                  activeModality.toLowerCase(),
                  message,
                  persisted,
                  convId,
                  new Date().toISOString()
                )
                .run()
                .catch((e) => console.error('[Chat API] DB insert error:', e))
            }
            if (!closed)
              controller.enqueue(
                enc.encode(
                  `data: ${JSON.stringify({
                    requestId: turnRequestId,
                    messageId: turnMessageId,
                    done: true,
                    fullText,
                  })}\n\n`
                )
              )
            close()
          }
        })
        ws.addEventListener('error', (e: any) => {
          console.error('[Chat WS Error event]:', e)
          close()
        })
        ws.addEventListener('close', () => close())
      } catch (err: any) {
        console.error('[Chat API Exception]:', err)
        if (!closed)
          controller.enqueue(enc.encode(`data: ${JSON.stringify({ error: err.message })}\n\n`))
        close()
      }
    },
  })

  return new Response(stream, {
    headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' },
  })
})

app.post('/api/rooms', async (c) => {
  const roomId = crypto.randomUUID()
  const pairCode = Math.random().toString(36).substring(2, 8).toUpperCase()
  await c.env.DB.prepare('INSERT INTO rooms (id, pair_code) VALUES (?, ?)').bind(roomId, pairCode).run()
  return c.json({ roomId, pairCode })
})

app.post('/api/pair', async (c) => {
  const { pairCode, name, deviceType, isAgent } = await c.req.json<{
    pairCode: string
    name: string
    deviceType: string
    isAgent?: boolean
  }>()
  const room = await c.env.DB.prepare('SELECT id FROM rooms WHERE pair_code = ?')
    .bind(pairCode.toUpperCase())
    .first<{ id: string }>()
  if (!room) return c.json({ error: 'Invalid pair code' }, 404)
  const deviceId = crypto.randomUUID()
  const token = crypto.randomUUID()
  await c.env.DB.prepare(
    'INSERT INTO devices (id, room_id, name, device_type, token, is_agent) VALUES (?, ?, ?, ?, ?, ?)'
  )
    .bind(
      deviceId,
      room.id,
      name,
      deviceType,
      token,
      isAgent || deviceType === 'agent' ? 1 : 0
    )
    .run()
  return c.json({ deviceId, roomId: room.id, token })
})

app.get('/api/ws', async (c) => {
  const { room_id: roomId, token, device_id: deviceId } = c.req.query()
  if (!roomId || !token || !deviceId) return c.json({ error: 'Missing params' }, 400)
  const device = await c.env.DB.prepare(
    'SELECT * FROM devices WHERE id = ? AND token = ? AND room_id = ?'
  )
    .bind(deviceId, token, roomId)
    .first<any>()
  if (!device) return c.json({ error: 'Unauthorized' }, 401)
  const id = c.env.HUB_ROOM.idFromName(roomId)
  const u = new URL(c.req.url)
  u.pathname = '/ws'
  u.searchParams.set('roomId', roomId)
  u.searchParams.set('deviceId', deviceId)
  u.searchParams.set('name', device.name || 'Device')
  u.searchParams.set('deviceType', device.device_type || 'desktop')
  return c.env.HUB_ROOM.get(id).fetch(new Request(u.toString(), c.req.raw))
})

app.post('/api/throw', async (c) => {
  const token = c.req.header('Authorization')?.replace('Bearer ', '')
  const device = token
    ? await c.env.DB.prepare('SELECT * FROM devices WHERE token = ?').bind(token).first<any>()
    : null
  if (!device) return c.json({ error: 'Unauthorized' }, 401)
  const { targetDeviceId, cardType, title, content } = await c.req.json<any>()
  const cardId = crypto.randomUUID()
  const createdAt = new Date().toISOString()
  await c.env.DB.prepare(
    'INSERT INTO cards (id, room_id, sender_device_id, target_device_id, card_type, title, content, created_at, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  )
    .bind(
      cardId,
      device.room_id,
      device.id,
      targetDeviceId || null,
      cardType,
      title || null,
      content,
      createdAt,
      'pending'
    )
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
  if (c.req.header('Upgrade') !== 'websocket') {
    return c.text('Expected Upgrade: websocket', 426)
  }
  const params = new URL(c.req.url).searchParams
  const apiKey = (params.get('api_key') || c.env.GEMINI_API_KEY || '').trim()
  if (!apiKey) return c.text('GEMINI_API_KEY não configurada', 500)
  const roomId = params.get('room_id') || ''

  const u = new URL(GEMINI_LIVE_ENDPOINT)
  u.searchParams.set('key', apiKey)

  const pair = new WebSocketPair()
  const [client, server] = Object.values(pair)
  server.accept()

  let memoryContext = ''
  try {
    const mem = await c.env.DB.prepare('SELECT category, key, value FROM memories').all<{
      category: string
      key: string
      value: string
    }>()
    if (mem.results?.length) {
      memoryContext =
        '\nMemórias:\n' + mem.results.map((m) => `- [${m.category}] ${m.key}: ${m.value}`).join('\n')
    }
  } catch {}

  let gWs: WebSocket | null = null
  let closing = false
  let ready = false // só envia áudio depois do setupComplete
  const queued: string[] = []
  let inbound: Promise<void> = Promise.resolve() // preserva a ordem dos frames

  const teardown = (code = 1000, reason = 'closed') => {
    if (closing) return
    closing = true
    safeCloseWs(gWs, code, reason)
    safeCloseWs(server, code, reason)
  }

  try {
    const res = await fetch(u.toString(), {
      headers: { Upgrade: 'websocket', Connection: 'Upgrade' },
    })
    const upstream = (res as any).webSocket as WebSocket | undefined
    if (!upstream) {
      console.error('[Worker /api/live] Upstream não retornou webSocket:', res.status)
      teardown(1011, 'upstream_no_ws')
      return new Response(null, { status: 101, webSocket: client })
    }
    gWs = upstream
    ;(upstream as any).binaryType = 'arraybuffer'
    upstream.accept()

    server.addEventListener('message', (e) => {
      if (typeof e.data !== 'string') return
      const payload = normalizeLiveProxyMessage(e.data, c.env, roomId || 'live-proxy', memoryContext)
      if (!ready && payload.startsWith('{"realtimeInput"')) {
        if (queued.length >= MAX_QUEUED_AUDIO) queued.shift()
        queued.push(payload)
        return
      }
      safeSendWs(upstream, payload)
    })

    const handleUpstream = async (frame: unknown) => {
      const text = await frameToText(frame)
      let msg: any
      try {
        msg = JSON.parse(text)
      } catch {
        return
      }

      if (msg.setupComplete || msg.setup_complete) {
        ready = true
        for (const payload of queued.splice(0)) safeSendWs(upstream, payload)
      }

      const toolCall = msg.toolCall || msg.tool_call
      const calls = toolCall?.functionCalls || toolCall?.function_calls
      if (Array.isArray(calls) && calls.length) {
        // sem await: o áudio continua fluindo enquanto a ferramenta executa
        c.executionCtx.waitUntil(
          answerLiveToolCalls(calls, upstream, c.env, roomId, apiKey)
            // avisa a interface para aplicar o comando (áudio, gestos, limpar chat)
            .then((toolActions) => {
              safeSendWs(server, JSON.stringify({ toolActions }))
            })
            .catch((err) => console.error('[Worker /api/live] Erro em ferramenta:', err))
        )
        return
      }

      safeSendWs(server, text)
    }

    upstream.addEventListener('message', (e: MessageEvent) => {
      inbound = inbound
        .then(() => handleUpstream(e.data))
        .catch((err) => console.error('[Worker /api/live] Erro ao repassar frame:', err))
    })
    server.addEventListener('close', (e: any) => teardown(e?.code || 1000, e?.reason || 'client_closed'))
    upstream.addEventListener('close', (e: any) => {
      // mostra o motivo na interface em vez de falhar em silêncio
      if (!closing && e?.code !== 1000) {
        safeSendWs(server, JSON.stringify({ error: { message: `Gemini Live ${e?.code}: ${e?.reason || 'sem motivo'}` } }))
      }
      teardown(e?.code || 1000, e?.reason || 'upstream_closed')
    })
    server.addEventListener('error', () => teardown(1011, 'client_error'))
    upstream.addEventListener('error', (err) => {
      console.error('[Worker /api/live] Erro no socket upstream:', err)
      teardown(1011, 'upstream_error')
    })
  } catch (err) {
    console.error('[Live Proxy] connect failed:', err)
    teardown(1011, 'proxy_error')
  }

  return new Response(null, { status: 101, webSocket: client })
})

app.get('/interactions', async (c) => {
  const limit = parseInt(c.req.query('limit') || '20', 10)
  const conv = c.req.query('conversation_id')
  const { results } = await c.env.DB.prepare(
    conv
      ? 'SELECT * FROM interactions WHERE conversation_id = ? ORDER BY created_at DESC LIMIT ?'
      : 'SELECT * FROM interactions ORDER BY created_at DESC LIMIT ?'
  )
    .bind(...(conv ? [conv, limit] : [limit]))
    .all()
  return c.json(results)
})

app.post('/interactions', async (c) => {
  const { mode, user_text, assistant_text, conversation_id } = await c.req.json<any>()
  const id = crypto.randomUUID()
  await c.env.DB.prepare(
    'INSERT INTO interactions (id, mode, user_text, assistant_text, conversation_id, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  )
    .bind(
      id,
      mode,
      user_text,
      assistant_text || '',
      conversation_id || 'default',
      new Date().toISOString()
    )
    .run()
  return c.json({ success: true, id })
})

app.get('/api/task/:id', async (c) => {
  const authHeader = c.req.header('Authorization') || ''
  const expectedSecret = c.env.CALLBACK_SECRET || 'secret-token'
  const token = authHeader.replace(/^Bearer\s+/i, '').trim()

  if (token !== expectedSecret) return c.json({ error: 'Unauthorized' }, 401)

  const taskId = c.req.param('id')
  try {
    const task = await c.env.DB.prepare(
      'SELECT id, projeto, instrucoes, comando_teste, status, resumo, created_at FROM tasks WHERE id = ?'
    )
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

  if (token !== expectedSecret) return c.json({ error: 'Unauthorized' }, 401)

  const { task_id, status, summary } = await c.req.json<{
    task_id: string
    status: string
    summary: string
  }>()

  if (!task_id) return c.json({ error: 'Missing task_id' }, 400)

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
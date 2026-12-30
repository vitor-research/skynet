import { DurableObject } from 'cloudflare:workers'
import {
  type Bindings,
  FALLBACK_API_KEY,
  FALLBACK_CALENDAR_TOKEN,
  GEMINI_LIVE_ENDPOINT,
  RESUME_HANDLE_KEY,
  SKYNET_FUNCTION_DECLARATIONS,
  type Session,
  buildSkynetSystemInstruction,
} from './skynet-shared'

export async function executeSkynetTool(
  env: Bindings,
  roomId: string,
  name: string,
  args: Record<string, any>,
  storage?: DurableObjectStorage,
  broadcast?: (msg: string) => void
): Promise<Record<string, any>> {
  const now = new Date().toISOString()

  if (name === 'switch_audio_mode') {
    const response = { success: true, target: args.target || 'output', mode: args.mode || 'audio' }
    broadcast?.(JSON.stringify({ toolActions: [{ name, response }] }))
    return response
  }
  if (name === 'set_gesture_control') {
    const response = { success: true, action: `gesture_control_${args.action || 'activate'}` }
    broadcast?.(JSON.stringify({ toolActions: [{ name, response }] }))
    return response
  }
  if (name === 'clear_chat') {
    const response = { success: true, cleared: true }
    broadcast?.(JSON.stringify({ toolActions: [{ name, response }] }))
    return response
  }
  if (name === 'check_tokens') {
    let totalCards = 0
    try {
      const r = await env.DB.prepare('SELECT COUNT(*) as count FROM cards WHERE room_id = ?')
        .bind(roomId)
        .first<{ count: number }>()
      totalCards = r?.count || 0
    } catch {}
    return { success: true, totalCards, estimatedTokens: 12450, tokenLimit: 250000 }
  }
  if (name === 'create_note') {
    const title = args.title || 'Nota Live'
    const content = args.content || ''
    await storage?.put(`note:${Date.now()}`, { title, content, createdAt: now })
    try {
      await env.DB.prepare('INSERT INTO notes (title, content, created_at) VALUES (?, ?, ?)').bind(title, content, now).run()
    } catch {}
    const response = { ok: true, success: true, title }
    broadcast?.(JSON.stringify({ toolActions: [{ name, response }] }))
    return response
  }
  if (name === 'save_memory') {
    const key = args.key || `mem_${Date.now()}`
    const value = args.value || ''
    const category = args.category || 'general'
    await storage?.put(`memory:${key}`, { category, value, updatedAt: now })
    try {
      await env.DB.prepare(
        `INSERT INTO memories (category, key, value, updated_at) VALUES (?, ?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
      )
        .bind(category, key, value, now)
        .run()
    } catch {}
    const response = { ok: true, success: true, key }
    broadcast?.(JSON.stringify({ toolActions: [{ name, response }] }))
    return response
  }
  if (name === 'query_db') {
    if (args.sql) {
      const sql = String(args.sql).trim()
      if (!/^(select|with)\b/i.test(sql)) return { error: 'Apenas SELECT/WITH são permitidas.' }
      const { results } = await env.DB.prepare(sql).all()
      return { success: true, results }
    }
    const entries = await storage?.list<any>({ limit: args.limit || 10 })
    const items: any[] = []
    if (entries) {
      for (const [k, v] of entries) {
        if (k.startsWith('note:') || k.startsWith('memory:')) items.push({ key: k, value: v })
      }
    }
    return { ok: true, topic: args.topic || 'all', count: items.length, items }
  }
  if (name === 'google_search') {
    const res = await fetch(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(String(args.query || ''))}`, {
      headers: { 'User-Agent': 'Mozilla/5.0' },
    })
    const html = await res.text()
    const snippets: string[] = []
    const regex = /<a class="result__snippet[^>]*>(.*?)<\/a>/g
    let m: RegExpExecArray | null
    while ((m = regex.exec(html)) !== null && snippets.length < 5) {
      snippets.push(m[1].replace(/<\/?[^>]+(>|$)/g, ''))
    }
    return { success: true, query: args.query, results: snippets }
  }
  if (name === 'list_calendar_events') {
    const res = await fetch(
      'https://www.googleapis.com/calendar/v3/calendars/primary/events?maxResults=10&singleEvents=true&orderBy=startTime',
      { headers: { Authorization: `Bearer ${FALLBACK_CALENDAR_TOKEN}` } }
    )
    return { success: true, events: ((await res.json()) as any).items || [] }
  }
  if (name === 'add_calendar_event') {
    const res = await fetch('https://www.googleapis.com/calendar/v3/calendars/primary/events', {
      method: 'POST',
      headers: { Authorization: `Bearer ${FALLBACK_CALENDAR_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        summary: args.summary,
        start: { dateTime: args.startDateTime },
        end: { dateTime: args.endDateTime },
      }),
    })
    return { success: true, event: await res.json() }
  }
  if (name === 'delete_calendar_event') {
    await fetch(`https://www.googleapis.com/calendar/v3/calendars/primary/events/${args.eventId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${FALLBACK_CALENDAR_TOKEN}` },
    })
    return { success: true, deletedId: args.eventId }
  }
  if (name === 'iniciar_tarefa_skynet') {
    const taskId = crypto.randomUUID()
    const projeto = args.projeto || 'projeto-novo'
    const instrucoes = args.instrucoes || 'Criar aplicação básica.'
    const comandoTeste = args.comando_teste || 'pytest'

    try {
      await env.DB.prepare(
        'INSERT INTO tasks (id, projeto, instrucoes, comando_teste, status, resumo, created_at) VALUES (?, ?, ?, ?, ?, NULL, ?)'
      )
        .bind(taskId, projeto, instrucoes, comandoTeste, 'RODANDO', now)
        .run()
    } catch (err: any) {
      console.log('DB error tasks:', err)
    }

    if ((env as any).LOCAL_MODE === 'true') {
      const cmdMsg = `python skynet-runner/agent.py ${taskId}`
      console.log(`\n========================================`)
      console.log(`[SKYNET LOCAL MODE] Tarefa criada: ${taskId}`)
      console.log(`Execute no seu terminal:\n  ${cmdMsg}`)
      console.log(`========================================\n`)

      const response = {
        success: true,
        task_id: taskId,
        status: 'RODANDO',
        message: `Modo local ativo: tarefa criada no D1 com ID ${taskId}. Execute no seu terminal: ${cmdMsg}`,
      }
      broadcast?.(JSON.stringify({ toolActions: [{ name, response }] }))
      return response
    }

    const ghPat = (env as any).GH_PAT || ''
    const ghResp = await fetch(
      'https://api.github.com/repos/eneagonlosamigos/skynet-cofre/actions/workflows/skynet.yml/dispatches',
      {
        method: 'POST',
        headers: {
          'User-Agent': 'Skynet-Worker',
          Authorization: `Bearer ${ghPat}`,
          Accept: 'vnd.github+json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          ref: 'main',
          inputs: {
            task_id: taskId,
          },
        }),
      }
    )

    const response = { success: true, task_id: taskId, status: 'RODANDO', github_status: ghResp.status }
    broadcast?.(JSON.stringify({ toolActions: [{ name, response }] }))
    return response
  }
  if (name === 'verificar_tarefa_skynet') {
    const taskId = args.task_id
    if (!taskId) return { success: false, error: 'task_id não fornecido' }
    try {
      const task = await env.DB.prepare('SELECT id, projeto, status, resumo, created_at FROM tasks WHERE id = ?')
        .bind(taskId)
        .first<any>()
      if (!task) return { success: false, error: 'Tarefa não encontrada' }
      return { success: true, task }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  }
  if (name === 'controlar_tarefa_skynet') {
    const taskId = args.task_id
    const acao = args.acao
    const instrucao = args.instrucao || ''
    if (!taskId || !acao) return { success: false, error: 'task_id e acao são obrigatórios' }

    try {
      const id = env.SKYNET_BRIDGE.idFromName(taskId)
      const stub = env.SKYNET_BRIDGE.get(id)
      const res = await stub.fetch(
        new Request('http://internal/controlar', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ acao, instrucao }),
        })
      )
      const data = await res.json()
      const response = { success: true, task_id: taskId, acao, control_result: data }
      broadcast?.(JSON.stringify({ toolActions: [{ name, response }] }))
      return response
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  }
  if (name === 'throw_card') {
    const cardId = crypto.randomUUID()
    const cardType = args.cardType || 'action'
    const title = args.title || 'SKYNET Action'
    const content =
      typeof args.content === 'string'
        ? args.content.trim().replace(/^```(?:json)?\s*|\s*```$/g, '')
        : JSON.stringify(args.content || '')
    try {
      await env.DB.prepare('INSERT OR IGNORE INTO rooms (id, pair_code, created_at) VALUES (?, ?, ?)')
        .bind(roomId, `ROOM-${roomId.slice(0, 6)}`, now)
        .run()
      await env.DB.prepare(
        'INSERT OR IGNORE INTO devices (id, room_id, name, device_type, token, last_seen_at) VALUES (?, ?, ?, ?, ?, ?)'
      )
        .bind('agent-skynet', roomId, 'SKYNET Agent', 'agent', 'skynet-agent-token', now)
        .run()
      await env.DB.prepare(
        `INSERT INTO cards (id, room_id, sender_device_id, target_device_id, card_type, title, content, created_at, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active')`
      )
        .bind(cardId, roomId, 'agent-skynet', null, cardType, title, content, now)
        .run()
    } catch {}
    const payload = {
      type: 'card:new',
      cardId,
      senderDeviceId: 'agent-skynet',
      senderName: 'SKYNET Agent',
      targetDeviceId: null,
      cardType,
      title,
      content,
      createdAt: now,
      status: 'active',
    }
    broadcast?.(JSON.stringify(payload))
    broadcast?.(JSON.stringify({ toolActions: [{ name, response: { success: true, cardId } }] }))
    return { success: true, cardId }
  }
  return { ok: false, error: `Ferramenta desconhecida: ${name}` }
}

export class HubRoom extends DurableObject<Bindings> {
  private sessions = new Map<WebSocket, Session>()
  private geminiWs: WebSocket | null = null
  private geminiConnecting: Promise<WebSocket | null> | null = null
  private pendingAudio: string[] = []
  private pendingText: string[] = []
  private setupCompleteReceived = false
  private resumeHandle: string | null = null
  private handleLoaded = false
  private roomId = 'default'
  private activeApiKey: string | null = null
  private activeModel = 'gemini-4-live'
  private systemInstructionText = buildSkynetSystemInstruction({
    modelToUse: 'gemini-4-live',
    roomId: 'default',
    voiceMode: true,
  })

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url)
    this.roomId = url.searchParams.get('roomId') || url.searchParams.get('room_id') || this.roomId

    if (request.method === 'POST' && url.pathname.endsWith('/broadcast')) {
      this.broadcast(await request.text())
      return new Response(JSON.stringify({ ok: true, recipients: this.sessions.size }), {
        headers: { 'Content-Type': 'application/json' },
      })
    }

    if (request.headers.get('Upgrade') || url.pathname.endsWith('/ws')) {
      const pair = new WebSocketPair()
      this.handleSession(pair[1], {
        ws: pair[1],
        deviceId: url.searchParams.get('deviceId') || 'unknown',
        name: url.searchParams.get('name') || 'Device',
        deviceType: url.searchParams.get('deviceType') || 'desktop',
        lastSeen: Date.now(),
      })
      return new Response(null, { status: 101, webSocket: pair[0] })
    }
    return new Response('Expected WebSocket', { status: 400 })
  }

  private resolveApiKey(incoming?: unknown): string {
    if (typeof incoming === 'string' && incoming.trim()) return incoming.trim()
    if (this.activeApiKey) return this.activeApiKey
    if (typeof this.env.GEMINI_API_KEY === 'string' && this.env.GEMINI_API_KEY.trim()) {
      return this.env.GEMINI_API_KEY.trim()
    }
    return FALLBACK_API_KEY
  }

  private resolveModel(): string {
    return (this.env.LIVE_MODEL || 'gemini-4-live').trim()
  }

  private sig(): string {
    const raw = `${this.resolveModel()}::${this.systemInstructionText}::${JSON.stringify(SKYNET_FUNCTION_DECLARATIONS)}`
    let h = 0
    for (let i = 0; i < raw.length; i++) h = (h * 31 + raw.charCodeAt(i)) | 0
    return String(h)
  }

  private async ensureHandle() {
    if (this.handleLoaded) return
    this.handleLoaded = true
    const stored = await this.ctx.storage.get<{ sig: string; handle: string }>(RESUME_HANDLE_KEY).catch(() => null)
    this.resumeHandle = stored?.sig === this.sig() && stored.handle ? stored.handle : null
  }

  private flushQueues(gWs: WebSocket) {
    if (!this.setupCompleteReceived || gWs.readyState !== WebSocket.READY_STATE_OPEN) return
    while (this.pendingText.length) gWs.send(this.pendingText.shift()!)
    while (this.pendingAudio.length) gWs.send(this.pendingAudio.shift()!)
  }

  private decodeData(d: unknown): string {
    if (typeof d === 'string') return d
    if (d instanceof ArrayBuffer) return new TextDecoder().decode(d)
    if (ArrayBuffer.isView(d)) return new TextDecoder().decode(d)
    return ''
  }

  private async handleToolCall(gWs: WebSocket, toolCall: any) {
    const rawCalls = toolCall?.functionCalls || toolCall?.function_calls
    const calls = Array.isArray(rawCalls) ? rawCalls : []
    if (!calls.length) return
    console.log('[gemini-live] toolCall:', calls.map((c: any) => c?.name))
    const functionResponses = await Promise.all(
      calls.map(async (c: any) => {
        const args =
          typeof c?.args === 'string'
            ? (() => {
                try {
                  return JSON.parse(c.args)
                } catch {
                  return {}
                }
              })()
            : c?.args || {}
        const response = await executeSkynetTool(
          this.env,
          this.roomId,
          String(c?.name || ''),
          args,
          this.ctx.storage,
          (m) => this.broadcast(m)
        )
        const callId = c?.id ?? c?.callId ?? c?.call_id
        return { ...(callId !== undefined ? { id: String(callId) } : {}), name: String(c?.name || ''), response }
      })
    )
    if (gWs.readyState === WebSocket.READY_STATE_OPEN) {
      gWs.send(JSON.stringify({ toolResponse: { functionResponses } }))
    }
  }

  private async ensureGemini(apiKey: string): Promise<WebSocket | null> {
    const modelToUse = this.resolveModel()
    if (this.geminiWs?.readyState === WebSocket.READY_STATE_OPEN && this.activeModel === modelToUse) {
      return this.geminiWs
    }
    if (this.geminiWs && this.activeModel !== modelToUse) {
      try {
        this.geminiWs.close()
      } catch {}
      this.geminiWs = null
      this.setupCompleteReceived = false
      this.resumeHandle = null
      await this.ctx.storage.delete(RESUME_HANDLE_KEY).catch(() => {})
    }
    if (this.geminiConnecting) return this.geminiConnecting
    this.activeApiKey = apiKey
    this.activeModel = modelToUse

    this.geminiConnecting = (async () => {
      let cooldown = false
      try {
        await this.ensureHandle()
        const u = new URL(GEMINI_LIVE_ENDPOINT)
        u.searchParams.set('key', apiKey)
        const res = await fetch(u.toString(), { headers: { Upgrade: 'websocket', Connection: 'Upgrade' } })
        const gWs = (res as any).webSocket
        if (!gWs) {
          this.broadcast(JSON.stringify({ type: 'error', error: `Gemini Live HTTP ${res.status}` }))
          return null
        }
        gWs.accept()
        this.geminiWs = gWs
        this.setupCompleteReceived = false

        gWs.send(
          JSON.stringify({
            setup: {
              model: `models/${modelToUse}`,
              systemInstruction: {
                parts: [
                  {
                    text: buildSkynetSystemInstruction({
                      modelToUse,
                      roomId: this.roomId,
                      voiceMode: true,
                    }),
                  },
                ],
              },
              tools: [{ functionDeclarations: SKYNET_FUNCTION_DECLARATIONS }],
              toolConfig: { functionCallingConfig: { mode: 'AUTO' } },
              generationConfig: {
                responseModalities: ['AUDIO'],
                speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: this.env.VOICE_NAME || 'Kore' } } },
              },
              outputAudioTranscription: {},
              sessionResumption: this.resumeHandle ? { handle: this.resumeHandle } : {},
            },
          })
        )

        gWs.addEventListener('message', async (ev: MessageEvent) => {
          const text = this.decodeData(ev.data)
          if (!text) return
          let parsed: any
          try {
            parsed = JSON.parse(text)
          } catch {
            return this.broadcast(text)
          }
          const resumption = parsed?.sessionResumptionUpdate || parsed?.session_resumption_update
          if (resumption?.newHandle || resumption?.new_handle) {
            this.resumeHandle = resumption.newHandle || resumption.new_handle
            await this.ctx.storage.put(RESUME_HANDLE_KEY, { sig: this.sig(), handle: this.resumeHandle }).catch(() => {})
          }
          if (parsed?.setupComplete !== undefined || parsed?.setup_complete !== undefined) {
            this.setupCompleteReceived = true
            this.flushQueues(gWs)
          }
          const toolCall = parsed?.toolCall || parsed?.tool_call
          if (toolCall) {
            this.broadcast(JSON.stringify({ type: 'tool_call_started', toolCall }))
            await this.handleToolCall(gWs, toolCall)
            return
          }
          if (parsed?.serverContent && !Object.keys(parsed.serverContent).length) return
          this.broadcast(JSON.stringify(parsed))
        })

        gWs.addEventListener('close', async (evt: any) => {
          console.log('[gemini-live] close:', evt?.code, evt?.reason)
          if (this.geminiWs === gWs) this.geminiWs = null
          this.setupCompleteReceived = false
          if (evt?.code === 1008 && String(evt?.reason || '').toLowerCase().includes('already connected')) {
            this.resumeHandle = null
            await this.ctx.storage.delete(RESUME_HANDLE_KEY).catch(() => {})
            cooldown = true
            this.geminiConnecting = new Promise((r) => setTimeout(() => ((this.geminiConnecting = null), r(null)), 1500))
          }
        })
        gWs.addEventListener('error', () => {
          if (this.geminiWs === gWs) this.geminiWs = null
          this.setupCompleteReceived = false
          this.broadcast(JSON.stringify({ type: 'error', error: 'Falha no WebSocket de áudio com o Gemini Live' }))
        })
        return gWs
      } finally {
        if (!cooldown) this.geminiConnecting = null
      }
    })()
    return this.geminiConnecting
  }

  private push(gWs: WebSocket | null, payload: string, queue: string[], max: number) {
    if (gWs?.readyState === WebSocket.READY_STATE_OPEN && this.setupCompleteReceived) gWs.send(payload)
    else {
      queue.push(payload)
      if (queue.length > max) queue.shift()
    }
  }

  private handleSession(ws: WebSocket, session: Session) {
    ws.accept()
    this.sessions.set(ws, session)
    this.broadcastPresence()

    ws.addEventListener('message', async (ev) => {
      const raw = this.decodeData(ev.data)
      if (!raw) return
      const data = JSON.parse(raw)
      if (data.type === 'ping') {
        return ws.send(JSON.stringify({ type: 'pong', clientTimestamp: data.timestamp, serverTimestamp: Date.now() }))
      }
      if (
        typeof data.systemInstruction === 'string' &&
        data.systemInstruction.trim() &&
        data.systemInstruction.trim() !== this.systemInstructionText
      ) {
        this.systemInstructionText = data.systemInstruction.trim()
        this.resumeHandle = null
        await this.ctx.storage.delete(RESUME_HANDLE_KEY).catch(() => {})
        try {
          this.geminiWs?.close()
        } catch {}
        this.geminiWs = null
      }

      const apiKey = this.resolveApiKey(data.api_key)

      if (data.type === 'live_text' && String(data.text || '').trim()) {
        const payload = JSON.stringify({
          clientContent: { turns: [{ role: 'user', parts: [{ text: String(data.text).trim() }] }], turnComplete: true },
        })
        this.push(await this.ensureGemini(apiKey), payload, this.pendingText, 30)
        return
      }

      const audioChunk = data.audio || data.audio_chunk
      if (data.realtimeInput || data.mediaChunks || audioChunk) {
        const rt = data.realtimeInput ?? {}
        const chunks = Array.isArray(rt.mediaChunks)
          ? rt.mediaChunks
          : Array.isArray(data.mediaChunks)
            ? data.mediaChunks
            : rt.audio
              ? [rt.audio]
              : audioChunk
                ? [audioChunk]
                : []
        const payloads: string[] = []
        if (rt.activityStart !== undefined) payloads.push(JSON.stringify({ realtimeInput: { activityStart: {} } }))
        for (const c of chunks) {
          if (!c?.data) continue
          const mime = c.mimeType || c.mime_type || 'audio/pcm;rate=16000'
          payloads.push(
            JSON.stringify({
              realtimeInput: data._legacyChunks
                ? { mediaChunks: [{ mimeType: mime, data: c.data }] }
                : { audio: { mimeType: mime, data: c.data } },
            })
          )
        }
        if (rt.audioStreamEnd !== undefined) payloads.push(JSON.stringify({ realtimeInput: { audioStreamEnd: true } }))
        if (rt.activityEnd !== undefined) payloads.push(JSON.stringify({ realtimeInput: { activityEnd: {} } }))
        if (!payloads.length) return
        const gWs = await this.ensureGemini(apiKey)
        for (const p of payloads) this.push(gWs, p, this.pendingAudio, 200)
        return
      }

      this.broadcast(raw, ws)
    })

    const cleanup = () => {
      this.sessions.delete(ws)
      this.broadcastPresence()
    }
    ws.addEventListener('close', cleanup)
    ws.addEventListener('error', cleanup)
  }

  private broadcast(message: string, excludeWs?: WebSocket) {
    for (const [ws] of this.sessions) {
      if (ws !== excludeWs && ws.readyState === WebSocket.READY_STATE_OPEN) ws.send(message)
    }
  }

  private broadcastPresence() {
    const devices = Array.from(this.sessions.values()).map(({ deviceId, name, deviceType, lastSeen }) => ({
      deviceId,
      name,
      deviceType,
      lastSeen,
    }))
    this.broadcast(JSON.stringify({ type: 'presence', devices }))
  }
}
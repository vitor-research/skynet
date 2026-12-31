import { DurableObject } from 'cloudflare:workers'
import {
  GEMINI_LIVE_ENDPOINT,
  RESUME_HANDLE_KEY,
  SKYNET_FUNCTION_DECLARATIONS,
  buildSkynetSystemInstruction,
  validateSpawnHoloArgs,
  type Bindings,
  type SpawnHoloArgs,
} from './skynet-shared'

export type { Bindings }

export interface ExecuteSkynetToolContext {
  roomId?: string
  deviceId?: string
  requestId?: string
  messageId?: string
  question?: string
  broadcast?: (payload: Record<string, any>) => void | Promise<void>
  requestCameraFrame?: (reason?: string) => Promise<any>
}

interface PendingFrameWaiter {
  resolve: (value: any) => void
  timer: ReturnType<typeof setTimeout>
  messageId: string
  question: string
  apiKey?: string
  isWsOnly: boolean
}

interface SocketMeta {
  deviceId: string
  name: string
  deviceType: string
  lastSeen: number
}

const LIVE_VISION_MODEL = 'gemini-4-live'
const MAX_PENDING_AUDIO_PAYLOADS = 24
const RECONNECT_RETRY_DELAY_MS = 10_000
const RESUMPTION_CONFLICT_COOLDOWN_MS = 10_000

export function stripBase64DataUrlPrefix(input?: string | null): string {
  if (!input || typeof input !== 'string') return ''
  const trimmed = input.trim()
  const idx = trimmed.indexOf(',')
  if (trimmed.startsWith('data:') && idx !== -1) {
    return trimmed.slice(idx + 1).replace(/\s+/g, '')
  }
  return trimmed.replace(/\s+/g, '')
}

function sanitizeResumeHandle(handle: unknown): string {
  if (typeof handle !== 'string') return ''
  const clean = handle.trim()
  if (!clean || clean.length < 8 || /[\r\n\s]/.test(clean)) return ''
  return clean
}

interface WebSearchResult {
  title: string
  url: string
  snippet: string
}

async function fetchJsonWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = 8000
): Promise<{ ok: boolean; status: number; data: any }> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(url, { ...init, signal: controller.signal })
    const data = await res.json().catch(() => null)
    return { ok: res.ok, status: res.status, data }
  } finally {
    clearTimeout(timer)
  }
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

async function searchDuckDuckGoHtml(query: string, maxResults: number): Promise<WebSearchResult[]> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 8000)
  try {
    const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; SKYNET-NEXUS/1.0)',
        Accept: 'text/html',
      },
      signal: controller.signal,
    })
    if (!res.ok) return []
    const html = await res.text()
    const results: WebSearchResult[] = []
    const anchorRegex = /<a[^>]*class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi
    const snippetRegex = /<a[^>]*class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/a>|<div[^>]*class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/div>/gi

    const links: Array<{ href: string; title: string }> = []
    let match: RegExpExecArray | null
    while ((match = anchorRegex.exec(html)) && links.length < maxResults * 2) {
      let href = decodeHtmlEntities(match[1] || '')
      const uddg = href.match(/[?&]uddg=([^&]+)/)
      if (uddg?.[1]) {
        try {
          href = decodeURIComponent(uddg[1])
        } catch {}
      }
      const title = decodeHtmlEntities(match[2] || '')
      if (href && title) links.push({ href, title })
    }

    const snippets: string[] = []
    while ((match = snippetRegex.exec(html)) && snippets.length < maxResults * 2) {
      snippets.push(decodeHtmlEntities(match[1] || match[2] || ''))
    }

    for (let i = 0; i < links.length && results.length < maxResults; i++) {
      results.push({
        title: links[i].title,
        url: links[i].href,
        snippet: snippets[i] || '',
      })
    }
    return results
  } finally {
    clearTimeout(timer)
  }
}

async function runWebSearch(
  query: string,
  env: Bindings,
  opts?: { maxResults?: number; recencyDays?: number }
): Promise<{ ok: boolean; provider: string; query: string; results: WebSearchResult[]; error?: string }> {
  const maxResults = Math.min(Math.max(Number(opts?.maxResults) || 5, 1), 10)
  const apiKey = String(env?.SEARCH_API_KEY || (globalThis as any)?.process?.env?.SEARCH_API_KEY || '').trim()
  const preferred = String(env?.SEARCH_PROVIDER || '').trim().toLowerCase()

  try {
    if (apiKey && preferred === 'serper') {
      const r = await fetchJsonWithTimeout('https://google.serper.dev/search', {
        method: 'POST',
        headers: { 'X-API-KEY': apiKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ q: query, num: maxResults }),
      })
      if (r.ok && Array.isArray(r.data?.organic)) {
        return {
          ok: true,
          provider: 'serper',
          query,
          results: r.data.organic.slice(0, maxResults).map((item: any) => ({
            title: String(item.title || ''),
            url: String(item.link || ''),
            snippet: String(item.snippet || ''),
          })),
        }
      }
    }

    if (apiKey && preferred === 'brave') {
      const r = await fetchJsonWithTimeout(
        `https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(query)}&count=${maxResults}`,
        { headers: { 'X-Subscription-Token': apiKey, Accept: 'application/json' } }
      )
      const webResults = r.data?.web?.results
      if (r.ok && Array.isArray(webResults)) {
        return {
          ok: true,
          provider: 'brave',
          query,
          results: webResults.slice(0, maxResults).map((item: any) => ({
            title: String(item.title || ''),
            url: String(item.url || ''),
            snippet: String(item.description || ''),
          })),
        }
      }
    }

    if (apiKey) {
      const r = await fetchJsonWithTimeout('https://api.tavily.com/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          api_key: apiKey,
          query,
          max_results: maxResults,
          ...(typeof opts?.recencyDays === 'number' && opts.recencyDays > 0
            ? { days: Math.min(Math.round(opts.recencyDays), 365) }
            : {}),
        }),
      })
      if (r.ok && Array.isArray(r.data?.results)) {
        return {
          ok: true,
          provider: 'tavily',
          query,
          results: r.data.results.slice(0, maxResults).map((item: any) => ({
            title: String(item.title || ''),
            url: String(item.url || ''),
            snippet: String(item.content || ''),
          })),
        }
      }
    }

    const fallbackResults = await searchDuckDuckGoHtml(query, maxResults)
    return {
      ok: true,
      provider: 'duckduckgo_html',
      query,
      results: fallbackResults,
    }
  } catch (err: any) {
    return {
      ok: false,
      provider: preferred || (apiKey ? 'tavily' : 'duckduckgo_html'),
      query,
      results: [],
      error: err?.message || 'search_failed',
    }
  }
}

function normalizeRealtimeInput(rawInput: any): Record<string, any> | null {
  if (!rawInput || typeof rawInput !== 'object') return null

  if (rawInput.audio && typeof rawInput.audio === 'object') {
    const data = stripBase64DataUrlPrefix(rawInput.audio.data)
    if (!data) return null
    const mimeType =
      typeof rawInput.audio.mimeType === 'string' && rawInput.audio.mimeType.trim()
        ? rawInput.audio.mimeType.trim()
        : 'audio/pcm;rate=16000'
    const next = { ...rawInput, audio: { mimeType, data } }
    delete next.mediaChunks
    return next
  }

  if (Array.isArray(rawInput.mediaChunks) && rawInput.mediaChunks.length > 0) {
    const first = rawInput.mediaChunks.find(
      (chunk: any) => chunk && typeof chunk === 'object' && stripBase64DataUrlPrefix(chunk.data)
    )
    if (!first) return null
    const data = stripBase64DataUrlPrefix(first.data)
    const mimeType =
      typeof first.mimeType === 'string' && first.mimeType.trim()
        ? first.mimeType.trim()
        : 'audio/pcm;rate=16000'
    const next = { ...rawInput, audio: { mimeType, data } }
    delete next.mediaChunks
    return next
  }

  return rawInput
}

export async function executeSkynetTool(
  name: string,
  args: Record<string, any> = {},
  env: Bindings,
  ctx: ExecuteSkynetToolContext = {}
): Promise<Record<string, any>> {
  const nowIso = new Date().toISOString()

  switch (name) {
    case 'spawn_holo': {
      const holoArgs = args as SpawnHoloArgs
      const validation = validateSpawnHoloArgs(holoArgs)
      if (!validation.valid) {
        return { ok: false, errors: validation.errors }
      }
      const holoId = String((args as any).holoId || `holo-${Date.now()}`)
      const mode = holoArgs.mode
      const title = String(args.title || 'Holo Construct (3D)')
      const payload = {
        type: 'holo:new',
        holoId,
        mode,
        title,
        presetId: holoArgs.presetId ?? null,
        dsl: holoArgs.dsl ?? null,
        script: holoArgs.script ?? null,
        senderName: 'SKYNET Agent',
        createdAt: nowIso,
      }
      await ctx.broadcast?.(payload)

      if (env?.DB && ctx.roomId) {
        const sender = await env.DB.prepare('SELECT id FROM devices WHERE room_id = ? LIMIT 1')
          .bind(ctx.roomId)
          .first<{ id: string }>()
          .catch(() => null)
        if (sender?.id) {
          await env.DB.prepare(
            'INSERT INTO cards (id, room_id, sender_device_id, target_device_id, card_type, title, content, created_at, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
          )
            .bind(
              holoId,
              ctx.roomId,
              sender.id,
              null,
              `holo_${mode}`,
              title,
              JSON.stringify({
                holoId,
                mode,
                presetId: holoArgs.presetId ?? null,
                dsl: holoArgs.dsl ?? null,
                script: holoArgs.script ?? null,
              }),
              nowIso,
              'active'
            )
            .run()
            .catch((e) => console.error('[spawn_holo] DB insert error:', e))
        }
      }

      return { ok: true, holoId, mode, title, nodeCount: validation.nodeCount }
    }

    case 'throw_card': {
      const cardId = String(args.cardId || crypto.randomUUID())
      const cardType = String(args.cardType || 'text')
      const title = String(args.title || 'Card')
      const content = typeof args.content === 'string' ? args.content : JSON.stringify(args.content ?? '')
      await ctx.broadcast?.({
        type: 'card:new',
        cardId,
        senderName: 'SKYNET Agent',
        targetDeviceId: null,
        cardType,
        title,
        content,
        createdAt: nowIso,
        status: 'active',
      })

      if (env?.DB && ctx.roomId) {
        const sender = await env.DB.prepare('SELECT id FROM devices WHERE room_id = ? LIMIT 1')
          .bind(ctx.roomId)
          .first<{ id: string }>()
          .catch(() => null)
        if (sender?.id) {
          await env.DB.prepare(
            'INSERT INTO cards (id, room_id, sender_device_id, target_device_id, card_type, title, content, created_at, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
          )
            .bind(cardId, ctx.roomId, sender.id, null, cardType, title, content, nowIso, 'active')
            .run()
            .catch((e) => console.error('[throw_card] DB insert error:', e))
        }
      }

      return { ok: true, cardId, cardType, title }
    }

    case 'request_camera_frame': {
      const reason = String(args.reason || args.question || ctx.question || 'visual_reference')
      if (ctx.requestCameraFrame) {
        const frameRes = await ctx.requestCameraFrame(reason)
        return frameRes && typeof frameRes === 'object' ? frameRes : { ok: false, reason: 'invalid_frame_response' }
      }
      const requestId = String(args.requestId || ctx.requestId || `cam-${Date.now()}`)
      const messageId = String(args.messageId || ctx.messageId || `vision-${requestId}`)
      await ctx.broadcast?.({
        type: 'camera:frame_request',
        requestId,
        messageId,
        question: reason,
        reason,
        maxWidth: typeof args.maxWidth === 'number' ? args.maxWidth : 640,
        quality: typeof args.quality === 'number' ? args.quality : 0.6,
      })
      return { ok: false, reason: 'no_frame_waiter', requestId, messageId }
    }

    case 'switch_audio_mode': {
      return { ok: true, target: String(args.target || 'output'), mode: String(args.mode || 'text') }
    }

    case 'set_gesture_control': {
      return { ok: true, action: String(args.action || 'activate') }
    }

    case 'clear_chat': {
      return { ok: true }
    }

    case 'check_tokens': {
      return { ok: true, status: 'live_session_active' }
    }

    case 'save_memory': {
      const value = String(args.value || '').trim()
      if (!value) return { ok: false, error: 'Missing value' }
      const category = String(args.category || 'general')
      const key = String(args.key || `mem_${Date.now()}`)
      if (env?.DB) {
        await env.DB.prepare('INSERT INTO memories (category, key, value, created_at) VALUES (?, ?, ?, ?)')
          .bind(category, key, value, nowIso)
          .run()
          .catch((e) => console.error('[save_memory] DB error:', e))
      }
      return { ok: true, category, key }
    }

    case 'create_note': {
      const content = String(args.content || '').trim()
      if (!content) return { ok: false, error: 'Missing content' }
      const title = String(args.title || 'Nota')
      const id = crypto.randomUUID()
      if (env?.DB) {
        await env.DB.prepare('INSERT INTO notes (id, title, content, created_at) VALUES (?, ?, ?, ?)')
          .bind(id, title, content, nowIso)
          .run()
          .catch((e) => console.error('[create_note] DB error:', e))
      }
      await ctx.broadcast?.({
        type: 'card:new',
        cardId: id,
        senderName: 'SKYNET Agent',
        targetDeviceId: null,
        cardType: 'note',
        title,
        content,
        createdAt: nowIso,
        status: 'active',
      })
      return { ok: true, id, title }
    }

    case 'query_db': {
      const sql = String(args.sql || '').trim()
      if (!env?.DB) return { ok: false, error: 'DB unavailable' }
      if (/^\s*(select|with)\b/i.test(sql)) {
        const limit = typeof args.limit === 'number' && args.limit > 0 ? Math.min(args.limit, 50) : 20
        const safeSql = /\blimit\b/i.test(sql) ? sql : `${sql} LIMIT ${limit}`
        const res = await env.DB.prepare(safeSql).all().catch((e) => {
          console.error('[query_db] SQL error:', e)
          return null
        })
        return { ok: Boolean(res), rows: res?.results || [] }
      }
      const { results } = await env.DB.prepare('SELECT category, key, value FROM memories ORDER BY id DESC LIMIT 20').all()
      return { ok: true, memories: results || [] }
    }

    case 'google_search': {
      const query = String(args.query || '').trim()
      if (!query) return { ok: false, error: 'Missing query' }
      return runWebSearch(query, env, {
        maxResults: typeof args.maxResults === 'number' ? args.maxResults : 5,
        recencyDays: typeof args.recencyDays === 'number' ? args.recencyDays : undefined,
      })
    }

    case 'list_calendar_events':
    case 'add_calendar_event':
    case 'delete_calendar_event': {
      return { ok: false, error: 'Calendar tool requires CALENDAR_TOKEN integration' }
    }

    case 'iniciar_tarefa_skynet': {
      const taskId = `task-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
      const projeto = String(args.projeto || '')
      const instrucoes = String(args.instrucoes || '')
      const comandoTeste = String(args.comando_teste || '')
      if (!projeto || !instrucoes) return { ok: false, error: 'Missing projeto or instrucoes' }
      if (env?.DB) {
        await env.DB.prepare(
          'INSERT INTO tasks (id, projeto, instrucoes, comando_teste, status, created_at) VALUES (?, ?, ?, ?, ?, ?)'
        )
          .bind(taskId, projeto, instrucoes, comandoTeste, 'PENDENTE', nowIso)
          .run()
          .catch((e) => console.error('[iniciar_tarefa_skynet] DB error:', e))
      }
      return { ok: true, task_id: taskId, status: 'PENDENTE' }
    }

    case 'verificar_tarefa_skynet': {
      const taskId = String(args.task_id || '')
      if (!taskId || !env?.DB) return { ok: false, error: 'Missing task_id or DB' }
      const task = await env.DB.prepare(
        'SELECT id, projeto, status, resumo, created_at FROM tasks WHERE id = ?'
      )
        .bind(taskId)
        .first()
        .catch((e) => {
          console.error('[verificar_tarefa_skynet] DB error:', e)
          return null
        })
      return task ? { ok: true, task } : { ok: false, error: 'Tarefa não encontrada' }
    }

    case 'controlar_tarefa_skynet': {
      const taskId = String(args.task_id || '')
      const acao = String(args.acao || '')
      if (!taskId || !acao || !env?.SKYNET_BRIDGE) return { ok: false, error: 'Missing parameters' }
      const stub = env.SKYNET_BRIDGE.get(env.SKYNET_BRIDGE.idFromName(taskId))
      const res = await stub
        .fetch(
          new Request('http://internal/control', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ task_id: taskId, acao, instrucao: args.instrucao || '' }),
          })
        )
        .catch((e) => {
          console.error('[controlar_tarefa_skynet] bridge error:', e)
          return null
        })
      return { ok: Boolean(res?.ok), task_id: taskId, acao }
    }

    default: {
      return { ok: false, error: `Tool not handled in room.ts: ${name}` }
    }
  }
}

export class HubRoom extends DurableObject<Bindings> {
  private sockets = new Set<WebSocket>()
  private frameWaiters = new Map<string, PendingFrameWaiter>()

  private liveWs: WebSocket | null = null
  private liveConnectPromise: Promise<void> | null = null
  private liveConnecting = false
  private liveSetupDone = false
  private liveApiKey = ''
  private liveResumeHandle = ''
  private liveSessionEpoch = 0
  private lastResumptionFailedAt = 0
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null
  private reconnectDesired = false
  private immediateRetryUsed = false
  private pendingLivePayloads: string[] = []
  private audioChunksSent = 0

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url)
    const isUpgrade = request.headers.get('Upgrade') === 'websocket'

    if ((url.pathname === '/internal/broadcast' || url.pathname === '/broadcast') && request.method === 'POST') {
      const payload = await request.json<Record<string, any>>().catch(() => ({}))
      this.broadcast(payload)
      return new Response(JSON.stringify({ ok: true, sockets: this.ctx.getWebSockets().length }), {
        headers: { 'Content-Type': 'application/json' },
      })
    }

    if (
      (url.pathname === '/internal/camera/request-frame' || url.pathname === '/camera/request-frame') &&
      request.method === 'POST'
    ) {
      const body = (await request.json<any>().catch(() => ({}))) || {}
      const requestId = String(body.requestId || `cam-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`)
      const messageId = String(body.messageId || `vision-${requestId}`)
      const question = String(body.question || body.reason || 'visual_reference')
      const timeoutMs = typeof body.timeoutMs === 'number' ? body.timeoutMs : 12000
      const apiKey = typeof body.apiKey === 'string' ? body.apiKey : undefined

      const result = await this.requestFrameFromSockets(question, {
        requestId,
        messageId,
        apiKey,
        timeoutMs,
        maxWidth: typeof body.maxWidth === 'number' ? body.maxWidth : 640,
        quality: typeof body.quality === 'number' ? body.quality : 0.6,
      })

      return new Response(JSON.stringify(result), {
        headers: { 'Content-Type': 'application/json' },
      })
    }

    if (url.pathname === '/ws' || isUpgrade) {
      if (!isUpgrade) {
        return new Response('Expected Upgrade: websocket', { status: 426 })
      }
      const pair = new WebSocketPair()
      const [client, server] = Object.values(pair)
      const roomId = url.searchParams.get('roomId') || 'room'
      const deviceId = url.searchParams.get('deviceId') || crypto.randomUUID()
      const name = url.searchParams.get('name') || 'Device'
      const deviceType = url.searchParams.get('deviceType') || 'desktop'

      server.serializeAttachment({ deviceId, name, deviceType, lastSeen: Date.now() } satisfies SocketMeta)
      this.ctx.acceptWebSocket(server, [roomId, deviceId, deviceType])
      this.sockets.add(server)
      this.broadcastPresence()
      return new Response(null, { status: 101, webSocket: client })
    }

    return new Response('Not found', { status: 404 })
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (typeof message !== 'string') return

    let data: any
    try {
      data = JSON.parse(message)
    } catch {
      return
    }

    if (data?.type === 'ping') {
      try {
        const current = (ws.deserializeAttachment() as SocketMeta | null) || {
          deviceId: 'device',
          name: 'Device',
          deviceType: 'desktop',
          lastSeen: Date.now(),
        }
        ws.serializeAttachment({ ...current, lastSeen: Date.now() })
      } catch {}
      ws.send(JSON.stringify({ type: 'pong', clientTimestamp: data.timestamp ?? Date.now() }))
      return
    }

    if (data?.realtimeInput) {
      await this.forwardRealtimeInput(data, ws)
      return
    }

    if (data?.type === 'camera:frame_request' && data?.requestId) {
      const requestId = String(data.requestId)
      const messageId = String(data.messageId || `vision-${requestId}`)
      const question = String(data.question || data.reason || 'Responda à pergunta do usuário com base na imagem.')
      const apiKey = typeof data.apiKey === 'string' ? data.apiKey : undefined

      const prev = this.frameWaiters.get(requestId)
      if (!prev) {
        const timer = setTimeout(() => {
          this.frameWaiters.delete(requestId)
        }, 15000)
        this.frameWaiters.set(requestId, {
          resolve: () => {},
          timer,
          messageId,
          question,
          apiKey,
          isWsOnly: true,
        })
      } else if (data.question && data.question !== 'Análise da imagem da câmera solicitada pelo usuário.') {
        prev.question = String(data.question)
      }

      const totalSockets = new Set<WebSocket>([...this.ctx.getWebSockets(), ...this.sockets]).size
      this.broadcast({ ...data, messageId }, totalSockets > 1 ? ws : undefined)
      return
    }

    if (data?.type === 'camera:frame_response') {
      const requestId = String(data.requestId || '')
      const waiter = this.frameWaiters.get(requestId)
      if (waiter) {
        clearTimeout(waiter.timer)
        this.frameWaiters.delete(requestId)
      }

      const messageId = String(data.messageId || waiter?.messageId || `vision-${requestId}`)
      const cleanBase64 = stripBase64DataUrlPrefix(data.data)
      const mimeType = data.mimeType || 'image/jpeg'

      if (data.ok && cleanBase64) {
        const payload = {
          type: 'camera:frame_response',
          requestId,
          messageId,
          ok: true,
          mimeType,
          data: cleanBase64,
          width: data.width,
          height: data.height,
        }

        waiter?.resolve(payload)

        if (!waiter || waiter.isWsOnly) {
          const question = waiter?.question || 'Descreva o que está na imagem da câmera.'
          const apiKey = (waiter?.apiKey || this.liveApiKey || this.env.GEMINI_API_KEY || '').trim()
          await this.answerPendingVisionQuestion({
            requestId,
            messageId,
            question,
            mimeType,
            base64: cleanBase64,
            apiKey,
          })
        }
      } else {
        const failPayload = {
          type: 'camera:frame_response',
          requestId,
          messageId,
          ok: false,
          reason: data.reason || 'missing_frame',
        }
        waiter?.resolve(failPayload)
        this.broadcast({
          type: 'camera:vision_reply',
          requestId,
          messageId,
          ok: false,
          error: failPayload.reason,
          text: 'Frame da câmera não foi capturado ou enviado pelo cliente.',
          done: true,
        })
      }
      return
    }

    this.broadcast(data, ws)
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    this.sockets.delete(ws)
    this.broadcastPresence()
    if (this.ctx.getWebSockets().length === 0 && this.sockets.size === 0) {
      this.closeLiveVoiceSession(false)
    }
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    this.sockets.delete(ws)
    this.broadcastPresence()
    if (this.ctx.getWebSockets().length === 0 && this.sockets.size === 0) {
      this.closeLiveVoiceSession(false)
    }
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer)
      this.reconnectTimer = null
    }
  }

  private scheduleReconnect(delayMs: number, skipResumption: boolean, reason: string): void {
    if (!this.reconnectDesired) return
    if (this.ctx.getWebSockets().length === 0 && this.sockets.size === 0) return

    this.clearReconnectTimer()
    this.broadcast({
      type: 'live:status',
      state: 'reconnecting',
      delayMs,
      reason,
    })

    const scheduledEpoch = this.liveSessionEpoch
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null
      if (!this.reconnectDesired) return
      if (this.ctx.getWebSockets().length === 0 && this.sockets.size === 0) return
      if (this.liveConnecting || (this.liveWs && this.liveWs.readyState === WebSocket.OPEN && this.liveSetupDone)) {
        return
      }
      if (scheduledEpoch !== this.liveSessionEpoch && this.liveConnectPromise) return

      this.ensureLiveVoiceSession(this.liveApiKey, skipResumption).catch((err) => {
        console.error('[LiveVoice] scheduled reconnect failed:', err)
        this.scheduleReconnect(RECONNECT_RETRY_DELAY_MS, true, 'retry_error')
      })
    }, delayMs)
  }

  private closeLiveVoiceSession(keepPending = false): void {
    this.clearReconnectTimer()
    this.liveSessionEpoch += 1
    const ws = this.liveWs
    this.liveWs = null
    this.liveConnecting = false
    this.liveConnectPromise = null
    this.liveSetupDone = false
    if (ws) {
      try {
        ws.close(1000, 'client_reset')
      } catch {}
    }
    if (!keepPending) {
      this.reconnectDesired = false
      this.immediateRetryUsed = false
      this.pendingLivePayloads = []
    }
  }

  private async clearResumeHandle(): Promise<void> {
    this.liveResumeHandle = ''
    await this.ctx.storage.delete(RESUME_HANDLE_KEY).catch(() => {})
  }

  private async requestFrameFromSockets(
    reason?: string,
    opts?: {
      requestId?: string
      messageId?: string
      apiKey?: string
      timeoutMs?: number
      maxWidth?: number
      quality?: number
    }
  ): Promise<any> {
    const requestId = String(opts?.requestId || `cam-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`)
    const messageId = String(opts?.messageId || `vision-${requestId}`)
    const question = String(reason || 'visual_reference')
    const timeoutMs = typeof opts?.timeoutMs === 'number' ? opts.timeoutMs : 12000

    return new Promise<any>((resolve) => {
      const timer = setTimeout(() => {
        this.frameWaiters.delete(requestId)
        resolve({ ok: false, reason: 'timeout', requestId, messageId })
      }, timeoutMs)

      this.frameWaiters.set(requestId, {
        resolve,
        timer,
        messageId,
        question,
        apiKey: opts?.apiKey,
        isWsOnly: false,
      })

      this.broadcast({
        type: 'camera:frame_request',
        requestId,
        messageId,
        question,
        reason: question,
        maxWidth: typeof opts?.maxWidth === 'number' ? opts.maxWidth : 640,
        quality: typeof opts?.quality === 'number' ? opts.quality : 0.6,
      })
    })
  }

  private async ensureLiveVoiceSession(apiKey?: string, forceFresh = false): Promise<void> {
    const key = (apiKey || this.liveApiKey || this.env.GEMINI_API_KEY || '').trim()
    if (!key) {
      this.broadcast({
        type: 'live:error',
        code: 'missing_api_key',
        message: 'GEMINI_API_KEY não configurada para entrada de áudio.',
      })
      return
    }
    this.liveApiKey = key
    this.reconnectDesired = true
    this.clearReconnectTimer()

    if (!forceFresh && this.liveWs && this.liveWs.readyState === WebSocket.OPEN && this.liveSetupDone) {
      return
    }

    if (!forceFresh && this.liveConnectPromise) {
      await this.liveConnectPromise
      return
    }

    if (forceFresh) {
      const oldWs = this.liveWs
      this.liveWs = null
      this.liveConnecting = false
      this.liveSetupDone = false
      if (oldWs) {
        try {
          oldWs.close(1000, 'replacing_session')
        } catch {}
      }
    }

    this.liveConnectPromise = this.openLiveVoiceSocket(key, forceFresh).finally(() => {
      this.liveConnectPromise = null
    })

    await this.liveConnectPromise
  }

  private async openLiveVoiceSocket(key: string, skipResumption: boolean): Promise<void> {
    const epoch = ++this.liveSessionEpoch
    this.liveConnecting = true
    this.liveSetupDone = false

    const cooldownActive = Date.now() - this.lastResumptionFailedAt < RESUMPTION_CONFLICT_COOLDOWN_MS
    const canUseResumption = !skipResumption && !cooldownActive

    if (skipResumption || cooldownActive) {
      await this.clearResumeHandle()
    } else if (!this.liveResumeHandle) {
      const stored = await this.ctx.storage.get<string>(RESUME_HANDLE_KEY).catch(() => '')
      this.liveResumeHandle = sanitizeResumeHandle(stored)
    }

    const modelToUse = this.env.LIVE_MODEL || LIVE_VISION_MODEL
    const voiceName = this.env.VOICE_NAME || 'Kore'
    const roomId = this.ctx.id.toString()
    const u = new URL(GEMINI_LIVE_ENDPOINT)
    u.searchParams.set('key', key)

    try {
      const res = await fetch(u.toString(), { headers: { Upgrade: 'websocket', Connection: 'Upgrade' } })
      const ws = (res as any).webSocket as WebSocket | undefined
      if (!ws) {
        const bodyText = await res.text().catch(() => '')
        throw new Error(`Live WS upgrade failed: HTTP ${res.status} ${bodyText.slice(0, 200)}`)
      }
      ws.accept()
      this.liveWs = ws

      const usedResumption = Boolean(canUseResumption && this.liveResumeHandle)

      ws.addEventListener('message', async (ev: any) => {
        if (epoch !== this.liveSessionEpoch) return
        const raw = ev.data instanceof ArrayBuffer ? new TextDecoder().decode(ev.data) : String(ev.data)
        let msg: any
        try {
          msg = JSON.parse(raw)
        } catch {
          return
        }

        if (msg?.error) {
          console.error('[LiveVoice] server error:', JSON.stringify(msg.error))
          this.broadcast({
            type: 'live:error',
            code: msg.error?.code || 'gemini_error',
            message: msg.error?.message || 'Erro retornado pelo Gemini Live.',
          })
        }

        const resumptionHandle = sanitizeResumeHandle(
          msg?.sessionResumptionUpdate?.newHandle || msg?.session_resumption_update?.new_handle
        )
        if (resumptionHandle) {
          this.liveResumeHandle = resumptionHandle
          await this.ctx.storage.put(RESUME_HANDLE_KEY, resumptionHandle).catch(() => {})
        }

        if (msg.setupComplete || msg.setup_complete) {
          this.liveSetupDone = true
          this.liveConnecting = false
          this.immediateRetryUsed = false
          this.clearReconnectTimer()
          this.broadcast({ type: 'live:status', state: 'ready', model: modelToUse })
          while (this.pendingLivePayloads.length > 0) {
            const payload = this.pendingLivePayloads.shift()!
            try {
              ws.send(payload)
            } catch (err) {
              console.error('[LiveVoice] flush pending payload failed:', err)
              break
            }
          }
          return
        }

        const toolCall = msg.toolCall || msg.tool_call
        const rawCalls = toolCall?.functionCalls || toolCall?.function_calls
        if (Array.isArray(rawCalls) && rawCalls.length) {
          const responses = await Promise.all(
            rawCalls.map(async (fc: any) => {
              const turnId = `voice-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
              const response = await executeSkynetTool(fc.name, fc.args || {}, this.env, {
                roomId,
                requestId: turnId,
                messageId: `model-${turnId}`,
                broadcast: (p) => this.broadcast(p),
                requestCameraFrame: (reason) =>
                  this.requestFrameFromSockets(reason, {
                    requestId: turnId,
                    messageId: `model-${turnId}`,
                    apiKey: key,
                  }),
              })
              const callId = fc.id ?? fc.callId ?? fc.call_id
              return { ...(callId !== undefined ? { id: String(callId) } : {}), name: fc.name, response }
            })
          )
          try {
            ws.send(JSON.stringify({ toolResponse: { functionResponses: responses } }))
          } catch (err) {
            console.error('[LiveVoice] toolResponse send failed:', err)
          }
          return
        }

        if (msg.serverContent || msg.server_content || msg.goAway) {
          this.broadcast(msg)
        }
      })

      ws.addEventListener('close', async (ev: any) => {
        const code = ev?.code
        const reason = ev?.reason || ''
        const isCurrentEpoch = epoch === this.liveSessionEpoch
        console.error('[LiveVoice] WS closed:', code, reason, {
          usedResumption,
          setupDone: this.liveSetupDone,
          isCurrentEpoch,
        })

        if (this.liveWs === ws) {
          this.liveWs = null
          this.liveConnecting = false
          this.liveSetupDone = false
        }

        const isSessionConflict =
          code === 1008 && /already connected|session.*active|in use/i.test(reason)

        if (isSessionConflict && usedResumption) {
          this.lastResumptionFailedAt = Date.now()
          await this.clearResumeHandle()
        } else if ((code === 1007 || code === 1008) && usedResumption) {
          this.lastResumptionFailedAt = Date.now()
          await this.clearResumeHandle()
        }

        if (!isCurrentEpoch) return

        this.broadcast({
          type: 'live:status',
          state: 'closed',
          code,
          reason,
        })

        if (!this.reconnectDesired) return
        if (this.ctx.getWebSockets().length === 0 && this.sockets.size === 0) return

        // 1 retentativa imediata; se falhar, retentativas a cada 10s
        if (!this.immediateRetryUsed) {
          this.immediateRetryUsed = true
          this.scheduleReconnect(0, usedResumption && code !== 1007 && code !== 1008, 'immediate_retry')
        } else {
          this.scheduleReconnect(RECONNECT_RETRY_DELAY_MS, true, 'retry_10s')
        }
      })

      ws.addEventListener('error', (err: any) => {
        console.error('[LiveVoice] WS error:', err?.message || err)
      })

      const setupPayload: Record<string, any> = {
        model: `models/${modelToUse}`,
        generationConfig: {
          responseModalities: ['AUDIO'],
          speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName } } },
        },
        inputAudioTranscription: {},
        outputAudioTranscription: {},
        tools: [{ functionDeclarations: SKYNET_FUNCTION_DECLARATIONS }],
        toolConfig: { functionCallingConfig: { mode: 'AUTO' } },
        systemInstruction: {
          parts: [
            {
              text: buildSkynetSystemInstruction({
                modelToUse,
                roomId,
                voiceMode: true,
                envLiveModel: this.env.LIVE_MODEL,
              }),
            },
          ],
        },
      }

      if (usedResumption && this.liveResumeHandle) {
        setupPayload.sessionResumption = { handle: this.liveResumeHandle }
      }

      ws.send(JSON.stringify({ setup: setupPayload }))
    } catch (err: any) {
      console.error('[LiveVoice] connect failed:', err?.message || err)
      if (epoch === this.liveSessionEpoch) {
        this.liveWs = null
        this.liveConnecting = false
        this.liveSetupDone = false
        this.broadcast({
          type: 'live:error',
          code: 'connect_failed',
          message: err?.message || 'Falha ao conectar ao Gemini Live.',
        })
        if (this.reconnectDesired && (this.ctx.getWebSockets().length > 0 || this.sockets.size > 0)) {
          if (!this.immediateRetryUsed) {
            this.immediateRetryUsed = true
            this.scheduleReconnect(0, true, 'immediate_retry_after_error')
          } else {
            this.scheduleReconnect(RECONNECT_RETRY_DELAY_MS, true, 'retry_10s_after_error')
          }
        }
      }
    }
  }

  private async forwardRealtimeInput(data: any, sourceWs?: WebSocket): Promise<void> {
    const normalized = normalizeRealtimeInput(data?.realtimeInput)
    if (!normalized) {
      console.warn('[LiveVoice] ignored empty/malformed realtimeInput')
      return
    }

    const apiKey = typeof data?.api_key === 'string' ? data.api_key : undefined
    this.reconnectDesired = true

    const payload = JSON.stringify({ realtimeInput: normalized })

    if (this.liveWs && this.liveWs.readyState === WebSocket.OPEN && this.liveSetupDone) {
      try {
        this.liveWs.send(payload)
        this.audioChunksSent += 1
        return
      } catch (err) {
        console.error('[LiveVoice] send failed, re-queuing:', err)
        this.enqueuePendingPayload(payload)
        this.immediateRetryUsed = false
        await this.ensureLiveVoiceSession(apiKey, true).catch(() => {})
        return
      }
    }

    this.enqueuePendingPayload(payload)

    if (!this.liveConnecting && !this.reconnectTimer) {
      this.immediateRetryUsed = false
      await this.ensureLiveVoiceSession(apiKey, false).catch(() => {})
    }

    if (sourceWs) {
      try {
        sourceWs.send(
          JSON.stringify({
            type: 'live:status',
            state: 'queued',
            queuedChunks: this.pendingLivePayloads.length,
          })
        )
      } catch {}
    }
  }

  private enqueuePendingPayload(payload: string): void {
    if (this.pendingLivePayloads.length >= MAX_PENDING_AUDIO_PAYLOADS) {
      this.pendingLivePayloads.shift()
    }
    this.pendingLivePayloads.push(payload)
  }

  private broadcastPresence(): void {
    const now = Date.now()
    const byDevice = new Map<string, SocketMeta>()

    for (const sock of this.ctx.getWebSockets()) {
      let meta: SocketMeta | null = null
      try {
        meta = sock.deserializeAttachment() as SocketMeta | null
      } catch {}
      const tags = this.ctx.getTags(sock)
      const deviceId = String(meta?.deviceId || tags[1] || '')
      if (!deviceId) continue
      byDevice.set(deviceId, {
        deviceId,
        name: String(meta?.name || 'Device'),
        deviceType: String(meta?.deviceType || tags[2] || 'desktop'),
        lastSeen: Number(meta?.lastSeen || now),
      })
    }

    this.broadcast({ type: 'presence', devices: Array.from(byDevice.values()) })
  }

  private async answerPendingVisionQuestion(params: {
    requestId: string
    messageId: string
    question: string
    mimeType: string
    base64: string
    apiKey?: string
  }): Promise<void> {
    if (!params.base64) {
      this.broadcast({
        type: 'camera:vision_reply',
        requestId: params.requestId,
        messageId: params.messageId,
        ok: false,
        error: 'missing_frame',
        text: 'Nenhum frame válido foi recebido da câmera.',
        done: true,
      })
      return
    }

    if (!params.apiKey) {
      this.broadcast({
        type: 'camera:vision_reply',
        requestId: params.requestId,
        messageId: params.messageId,
        ok: false,
        error: 'missing_api_key',
        text: 'GEMINI_API_KEY não configurada para analisar a imagem.',
        done: true,
      })
      return
    }

    const modelToUse = this.env.LIVE_MODEL || LIVE_VISION_MODEL
    const u = new URL(GEMINI_LIVE_ENDPOINT)
    u.searchParams.set('key', params.apiKey)

    try {
      const res = await fetch(u.toString(), {
        headers: { Upgrade: 'websocket', Connection: 'Upgrade' },
      })
      const ws = (res as any).webSocket
      if (!ws) {
        throw new Error(`HTTP ${res.status} - No websocket attached`)
      }
      ws.accept()

      const replyText = await new Promise<string>((resolve, reject) => {
        let accText = ''
        let settled = false

        const finish = (err?: unknown) => {
          if (settled) return
          settled = true
          clearTimeout(timer)
          try {
            ws.close()
          } catch {}
          if (err) reject(err)
          else resolve(accText.trim())
        }

        const timer = setTimeout(() => {
          finish(new Error('Vision Live WS timeout'))
        }, 15000)

        ws.addEventListener('message', (ev: any) => {
          const raw = ev.data instanceof ArrayBuffer ? new TextDecoder().decode(ev.data) : String(ev.data)
          let msg: any
          try {
            msg = JSON.parse(raw)
          } catch {
            return
          }

          if (msg.setupComplete || msg.setup_complete) {
            ws.send(
              JSON.stringify({
                realtimeInput: {
                  audio: { mimeType: params.mimeType, data: params.base64 },
                },
              })
            )
            ws.send(
              JSON.stringify({
                clientContent: {
                  turns: [
                    {
                      role: 'user',
                      parts: [
                        {
                          text: `Analise a imagem enviada em realtimeInput e responda diretamente: "${params.question}"`,
                        },
                      ],
                    },
                  ],
                  turnComplete: true,
                },
              })
            )
            return
          }

          const sc = msg.serverContent || msg.server_content
          const tr = sc?.outputTranscription?.text || sc?.output_transcription?.text || ''
          if (tr) accText += tr

          const parts = sc?.modelTurn?.parts || sc?.model_turn?.parts
          if (Array.isArray(parts)) {
            for (const p of parts) {
              if (p?.text) accText += p.text
            }
          }

          if (sc?.turnComplete || sc?.turn_complete || msg.turnComplete) {
            finish()
          }
        })

        ws.addEventListener('error', (e: any) => {
          finish(e?.error || new Error('Vision Live WS error'))
        })

        ws.addEventListener('close', (e: any) => {
          if (!settled) {
            if (accText.trim()) finish()
            else finish(new Error(`Vision Live WS closed (${e?.code || 'no_code'})`))
          }
        })

        ws.send(
          JSON.stringify({
            setup: {
              model: `models/${modelToUse}`,
              generationConfig: {
                responseModalities: ['AUDIO'],
              },
              outputAudioTranscription: {},
            },
          })
        )
      })

      if (!replyText) {
        throw new Error('Empty vision response')
      }

      this.broadcast({
        type: 'camera:vision_reply',
        requestId: params.requestId,
        messageId: params.messageId,
        ok: true,
        text: replyText,
        done: true,
      })
    } catch (err: any) {
      console.error('[HubRoom] answerPendingVisionQuestion failed:', err?.message || err)
      this.broadcast({
        type: 'camera:vision_reply',
        requestId: params.requestId,
        messageId: params.messageId,
        ok: false,
        error: err?.message || 'vision_error',
        text: `Falha ao analisar a imagem: ${err?.message || 'erro desconhecido'}`,
        done: true,
      })
    }
  }

  private broadcast(payload: unknown, exclude?: WebSocket): void {
    const raw = JSON.stringify(payload)
    const hibernatedSockets = this.ctx.getWebSockets()

    const targets = new Set<WebSocket>(hibernatedSockets)
    for (const sock of this.sockets) {
      targets.add(sock)
    }

    for (const sock of targets) {
      if (sock === exclude) continue
      try {
        sock.send(raw)
      } catch {
        this.sockets.delete(sock)
      }
    }
  }
}
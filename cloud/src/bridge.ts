import { DurableObject } from 'cloudflare:workers'
import type { Bindings } from './skynet-shared'

export class SkynetBridge extends DurableObject<Bindings> {
  private agentSocket: WebSocket | null = null
  private taskId: string | null = null

  constructor(ctx: DurableObjectState, env: Bindings) {
    super(ctx, env)
    // Habilitar WebSocket Hibernation API recuperando conexões aceitas anteriormente
    this.ctx.getWebSockets().forEach((ws) => {
      const meta = ws.deserializeAttachment() as { taskId?: string }
      if (meta?.taskId) {
        this.taskId = meta.taskId
        this.agentSocket = ws
      }
    })
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url)
    const path = url.pathname

    if (path === '/ws/agente') {
      const upgradeHeader = request.headers.get('Upgrade')
      if (upgradeHeader !== 'websocket') {
        return new Response('Expected Upgrade: websocket', { status: 426 })
      }
      const taskId = url.searchParams.get('task_id')
      if (!taskId) {
        return new Response('Missing task_id', { status: 400 })
      }

      this.taskId = taskId
      const pair = new WebSocketPair()
      const clientWs = pair[0]
      const serverWs = pair[1]

      // Aceitar via WebSocket Hibernation API
      this.ctx.acceptWebSocket(serverWs)
      serverWs.serializeAttachment({ taskId })
      this.agentSocket = serverWs

      return new Response(null, {
        status: 101,
        webSocket: clientWs,
      })
    }

    if (path === '/controlar' && request.method === 'POST') {
      const body = await request.json<{ acao: string; instrucao?: string }>()
      if (!this.agentSocket || this.agentSocket.readyState !== WebSocket.READY_STATE_OPEN) {
        return Response.json({ success: false, error: 'Agente não conectado via WebSocket' }, { status: 404 })
      }
      this.agentSocket.send(JSON.stringify(body))
      return Response.json({ success: true, sent: body })
    }

    return new Response('Not found', { status: 404 })
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
    try {
      const data = JSON.parse(typeof message === 'string' ? message : new TextDecoder().decode(message))
      const meta = ws.deserializeAttachment() as { taskId?: string }
      const taskId = meta?.taskId || this.taskId

      if (!taskId) return

      // Mensagem do agente reportando progresso ou conclusão
      const { status, resumo } = data
      if (status) {
        const dbStatus = status === 'success' ? 'CONCLUIDO' : status === 'failed' ? 'FALHA' : status
        const now = new Date().toISOString()
        await this.env.DB.prepare(
          'UPDATE tasks SET status = ?, resumo = ? WHERE id = ?'
        )
          .bind(dbStatus, resumo || '', taskId)
          .run()
      }

      ws.send(JSON.stringify({ ack: true, received_at: new Date().toISOString() }))
    } catch (err) {
      console.error('Error handling WebSocket message from agent:', err)
    }
  }

  async webSocketClose(ws: WebSocket, code: number, reason: string, wasClean: boolean) {
    if (this.agentSocket === ws) {
      this.agentSocket = null
    }
  }

  async webSocketError(ws: WebSocket, error: unknown) {
    if (this.agentSocket === ws) {
      this.agentSocket = null
    }
  }
}

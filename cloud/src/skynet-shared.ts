export interface Session {
  ws: WebSocket
  deviceId: string
  name: string
  deviceType: string
  lastSeen: number
}

export type Bindings = {
  DB: D1Database
  HUB_ROOM: DurableObjectNamespace
  SKYNET_BRIDGE: DurableObjectNamespace
  WORKER_BASE_URL?: string
  INTERNAL_TOOL_SECRET?: string
  GEMINI_API_KEY?: string
  CALENDAR_TOKEN?: string
  LIVE_MODEL?: string
  VOICE_NAME?: string
  VAPID_PUBLIC_KEY?: string
  VAPID_PRIVATE_KEY?: string
  CALLBACK_SECRET?: string
  GH_PAT?: string
}

export const SUBDOMAIN = 'generativelanguage'
export const DOMAIN = 'googleapis.com'
export const PATH = '/ws/google.ai.generativelanguage.v1alpha.GenerativeService.BidiGenerateContent'
export const GEMINI_LIVE_ENDPOINT = `https://${SUBDOMAIN}.${DOMAIN}${PATH}`
export const RESUME_HANDLE_KEY = 'gemini_live_resume_handle_v2'

export const SKYNET_FUNCTION_DECLARATIONS = [
  {
    name: 'query_db',
    description: 'Executa SQL SELECT/WITH no D1 ou consulta registros/notas/memórias da sala.',
    parameters: {
      type: 'OBJECT',
      properties: {
        sql: { type: 'STRING' },
        topic: { type: 'STRING' },
        limit: { type: 'NUMBER' },
      },
    },
  },
  {
    name: 'save_memory',
    description: 'Salva memória persistente no D1 e no storage da sala.',
    parameters: {
      type: 'OBJECT',
      properties: {
        category: { type: 'STRING' },
        key: { type: 'STRING' },
        value: { type: 'STRING' },
      },
      required: ['value'],
    },
  },
  {
    name: 'create_note',
    description: 'Cria nota persistida no sistema NEXUS (D1 e sala).',
    parameters: {
      type: 'OBJECT',
      properties: {
        title: { type: 'STRING' },
        content: { type: 'STRING' },
      },
      required: ['content'],
    },
  },
  {
    name: 'google_search',
    description: 'Pesquisa informações externas na web.',
    parameters: {
      type: 'OBJECT',
      properties: { query: { type: 'STRING' } },
      required: ['query'],
    },
  },
  {
    name: 'list_calendar_events',
    description: 'Lista eventos do Google Calendar.',
    parameters: { type: 'OBJECT', properties: { timeMin: { type: 'STRING' } } },
  },
  {
    name: 'add_calendar_event',
    description: 'Adiciona evento ao Google Calendar.',
    parameters: {
      type: 'OBJECT',
      properties: {
        summary: { type: 'STRING' },
        startDateTime: { type: 'STRING' },
        endDateTime: { type: 'STRING' },
      },
      required: ['summary', 'startDateTime', 'endDateTime'],
    },
  },
  {
    name: 'delete_calendar_event',
    description: 'Exclui evento do Google Calendar pelo ID.',
    parameters: {
      type: 'OBJECT',
      properties: { eventId: { type: 'STRING' } },
      required: ['eventId'],
    },
  },
  {
    name: 'throw_card',
    description:
      'Arremessa card interativo para a sala. Tipos: holo_node_graph, chrono_scrubber, code_surgery_deck, matrix_compare_hud, live_telemetry_pulse, timeline, checklist, compare, node_graph, text, action.',
    parameters: {
      type: 'OBJECT',
      properties: {
        cardType: { type: 'STRING' },
        title: { type: 'STRING' },
        content: { type: 'STRING' },
      },
      required: ['cardType', 'title', 'content'],
    },
  },
  {
    name: 'switch_audio_mode',
    description: 'Alterna entrada ("input") ou saída ("output") entre "audio" e "text".',
    parameters: {
      type: 'OBJECT',
      properties: { target: { type: 'STRING' }, mode: { type: 'STRING' } },
      required: ['target', 'mode'],
    },
  },
  {
    name: 'set_gesture_control',
    description: 'Ativa ("activate") ou desativa ("deactivate") controle por gestos.',
    parameters: { type: 'OBJECT', properties: { action: { type: 'STRING' } }, required: ['action'] },
  },
  { name: 'check_tokens', description: 'Consulta consumo de tokens e cotas.', parameters: { type: 'OBJECT', properties: {} } },
  { name: 'clear_chat', description: 'Limpa histórico visível do chat.', parameters: { type: 'OBJECT', properties: {} } },
  {
    name: 'iniciar_tarefa_skynet',
    description: 'Inicia uma tarefa assíncrona no Skynet Runner (GitHub Actions) com task_id gerado.',
    parameters: {
      type: 'OBJECT',
      properties: {
        projeto: { type: 'STRING' },
        instrucoes: { type: 'STRING' },
        comando_teste: { type: 'STRING' },
      },
      required: ['projeto', 'instrucoes'],
    },
  },
  {
    name: 'verificar_tarefa_skynet',
    description: 'Verifica o status e o resumo de uma tarefa Skynet no D1.',
    parameters: {
      type: 'OBJECT',
      properties: {
        task_id: { type: 'STRING' },
      },
      required: ['task_id'],
    },
  },
  {
    name: 'controlar_tarefa_skynet',
    description:
      'Envia um comando em tempo real (acao deve ser "cancelar" ou "instrucao_extra") para o agent.py em execução via WebSocket.',
    parameters: {
      type: 'OBJECT',
      properties: {
        task_id: { type: 'STRING' },
        acao: { type: 'STRING', description: 'Valores aceitos: cancelar ou instrucao_extra.' },
        instrucao: { type: 'STRING' },
      },
      required: ['task_id', 'acao'],
    },
  },
]

export function buildSkynetSystemInstruction(params: {
  modelToUse: string
  roomId: string
  voiceMode?: boolean
  memoryContext?: string
}): string {
  const { modelToUse, roomId, voiceMode = false, memoryContext = '' } = params
  const tone = voiceMode
    ? 'Responda de forma objetiva, clara e natural em PT-BR, em tom de voz.'
    : 'Responda sempre em PT-BR de forma direta, técnica e conversacional.'

  return [
    `Você é o SKYNET AGI (JARVIS) no NEXUS THROW (${modelToUse}), sala "${roomId}". ${tone}`,
    'Você TEM acesso às ferramentas em texto e em áudio (incluindo iniciar_tarefa_skynet e verificar_tarefa_skynet); chame-as quando o usuário pedir ações, cards, notas, memórias, calendário, banco, busca ou automações de tarefas.',
    'Para perguntas gerais, responda direto sem chamar throw_card. Após executar ferramenta, confirme curto.',
    'Cards: holo_node_graph, chrono_scrubber, matrix_compare_hud, live_telemetry_pulse, code_surgery_deck, checklist, action.',
    memoryContext,
  ]
    .filter(Boolean)
    .join(' ')
}
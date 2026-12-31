import {
  DEFAULT_LIVE_MODEL,
  MAX_HOLO_NODES,
  MAX_SCRIPT_CHARS,
  SPAWN_HOLO_DECLARATION,
  resolveLiveModel,
  validateScriptCode,
  type HoloAnimType,
  type HoloNode,
  type HoloNodeType,
  type HoloTelemetry,
  type SpawnHoloArgs,
  type Vec2,
  type Vec3,
} from '../src/types/skynetHolo'
import { buildHoloSystemBlock } from '../src/holo/skynetHoloPrompt'

export {
  DEFAULT_LIVE_MODEL,
  MAX_HOLO_NODES,
  MAX_SCRIPT_CHARS,
  SPAWN_HOLO_DECLARATION,
  resolveLiveModel,
  validateScriptCode,
  type HoloAnimType,
  type HoloNode,
  type HoloNodeType,
  type HoloTelemetry,
  type SpawnHoloArgs,
  type Vec2,
  type Vec3,
}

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
  SEARCH_API_KEY?: string
  SEARCH_PROVIDER?: 'tavily' | 'serper' | 'brave' | 'google_cse'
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

const readProcessEnv = (key: string): string => {
  const g = globalThis as { process?: { env?: Record<string, string | undefined> } }
  return g.process?.env?.[key] || ''
}

export const FALLBACK_API_KEY = readProcessEnv('GEMINI_API_KEY')
export const FALLBACK_CALENDAR_TOKEN = readProcessEnv('CALENDAR_TOKEN')
export const FALLBACK_SEARCH_API_KEY = readProcessEnv('SEARCH_API_KEY')

export interface HoloValidationResult {
  valid: boolean
  errors: string[]
  nodeCount: number
  estimatedBudgetOk: boolean
}

function countHoloNodes(nodes: HoloNode[] | undefined, depth = 0): number {
  if (!Array.isArray(nodes) || depth > 5) return 0
  let total = 0
  for (const node of nodes) {
    if (!node || typeof node !== 'object') continue
    total += 1
    if (Array.isArray(node.children) && node.children.length > 0) {
      total += countHoloNodes(node.children, depth + 1)
    }
  }
  return total
}

export function validateSpawnHoloArgs(args: SpawnHoloArgs): HoloValidationResult {
  const errors: string[] = []
  const mode = args?.mode

  if (mode !== 'preset' && mode !== 'dsl' && mode !== 'script') {
    errors.push('mode inválido: use "preset", "dsl" ou "script".')
  }

  let nodeCount = 0

  if (mode === 'preset' && !args.presetId?.trim()) {
    errors.push('presetId é obrigatório quando mode === "preset".')
  }

  if (mode === 'dsl') {
    if (!Array.isArray(args.dsl) || args.dsl.length === 0) {
      errors.push('dsl deve ser um array não vazio de HoloNode.')
    } else {
      nodeCount = countHoloNodes(args.dsl)
      if (nodeCount > MAX_HOLO_NODES) {
        errors.push(`dsl excede o orçamento de ${MAX_HOLO_NODES} nós (${nodeCount}).`)
      }
      for (let i = 0; i < args.dsl.length; i++) {
        const n = args.dsl[i]
        if (!n || typeof n.type !== 'string') {
          errors.push(`dsl[${i}] sem type válido.`)
          continue
        }
        if (n.type === 'tube' && (!Array.isArray(n.path) || n.path.length < 2)) {
          errors.push(`dsl[${i}] (tube) requer path com ao menos 2 pontos 3D.`)
        }
        if (n.type === 'lathe' && (!Array.isArray(n.points) || n.points.length < 2)) {
          errors.push(`dsl[${i}] (lathe) requer points com ao menos 2 pares [r, y].`)
        }
        if (
          n.type === 'extrude' &&
          !n.svgPath &&
          (!Array.isArray(n.points) || n.points.length < 3)
        ) {
          errors.push(`dsl[${i}] (extrude) requer svgPath ou points com ao menos 3 pares [x, y].`)
        }
        if (n.type === 'radial' && (typeof n.count !== 'number' || n.count < 1 || !n.children?.length)) {
          errors.push(`dsl[${i}] (radial) requer count >= 1 e children.`)
        }
        if (n.type === 'grid3d' && (!Array.isArray(n.counts) || n.counts.length !== 3 || !n.children?.length)) {
          errors.push(`dsl[${i}] (grid3d) requer counts [x, y, z] e children.`)
        }
      }
    }
  }

  if (mode === 'script') {
    const check = validateScriptCode(args.script || '')
    if (!check.ok && check.error) {
      errors.push(check.error)
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    nodeCount,
    estimatedBudgetOk: nodeCount <= MAX_HOLO_NODES,
  }
}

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
    description:
      'Pesquisa informações externas na web via provedor configurado no Worker (Tavily, Serper, Brave ou Google CSE). Use para fatos atuais, documentação ou referências externas.',
    parameters: {
      type: 'OBJECT',
      properties: {
        query: { type: 'STRING' },
        maxResults: { type: 'NUMBER' },
        recencyDays: { type: 'NUMBER' },
      },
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
  SPAWN_HOLO_DECLARATION,
  {
    name: 'throw_card',
    description:
      'Arremessa card 2D interativo para a sala. Tipos: holo_node_graph, chrono_scrubber, code_surgery_deck, matrix_compare_hud, live_telemetry_pulse, timeline, checklist, compare, node_graph, text, action.',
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
    name: 'request_camera_frame',
    description: 'Solicita 1 frame atual da câmera da página quando o usuário fizer referência visual (ex.: "o que é isso", "olha isso").',
    parameters: {
      type: 'OBJECT',
      properties: {
        reason: { type: 'STRING' },
      },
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
  envLiveModel?: string
  searchConfigured?: boolean
}): string {
  const {
    modelToUse,
    roomId,
    voiceMode = false,
    memoryContext = '',
    envLiveModel,
    searchConfigured = true,
  } = params
  const holoBlock = buildHoloSystemBlock({
    modelToUse,
    roomId,
    voiceMode,
    envLiveModel,
  })

  const searchRule = searchConfigured
    ? 'Para fatos atuais, preços, documentação ou notícias externas, chame google_search antes de responder.'
    : 'Se google_search retornar que o provedor não está configurado, informe claramente essa limitação em vez de inventar dados.'

  return [
    holoBlock,
    'Fuso horário padrão: America/Fortaleza (UTC-3).',
    'Você TEM acesso a ferramentas de texto e áudio (query_db, save_memory, create_note, google_search, calendário, spawn_holo, throw_card, request_camera_frame, iniciar_tarefa_skynet e verificar_tarefa_skynet); chame-as proativamente quando necessário.',
    searchRule,
    'Para perguntas gerais, responda direto. Se uma ferramenta retornar erro de validação, corrija os parâmetros na próxima chamada.',
    'Reutilize construções salvas via query_db/save_memory quando fizer sentido.',
    memoryContext,
  ]
    .filter(Boolean)
    .join(' ')
}
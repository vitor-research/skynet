export type Vec3 = [number, number, number]
export type Vec2 = [number, number]
export type HoloAnimType = 'spin' | 'float' | 'pulse' | 'orbit'

export type HoloNodeType =
  | 'sphere'
  | 'cyl'
  | 'box'
  | 'torus'
  | 'ring'
  | 'extrude'
  | 'tube'
  | 'lathe'
  | 'grid3d'
  | 'radial'
  | 'group'

export interface HoloNode {
  type: HoloNodeType
  radius?: number
  radiusTop?: number
  radiusBottom?: number
  height?: number
  depth?: number
  tube?: number
  innerRadius?: number
  outerRadius?: number
  segments?: number
  size?: Vec3
  pos?: Vec3
  rot?: Vec3
  color?: string
  opacity?: number
  anim?: HoloAnimType
  speed?: number
  count?: number
  axis?: 'x' | 'y' | 'z'
  counts?: [number, number, number]
  spacing?: Vec3
  origin?: Vec3
  points?: Vec2[]
  path?: Vec3[]
  svgPath?: string
  children?: HoloNode[]
}

export interface SpawnHoloArgs {
  mode: 'preset' | 'dsl' | 'script'
  presetId?: string
  dsl?: HoloNode[]
  script?: string
  title?: string
  saveAsMemory?: boolean
  memoryKey?: string
}

export interface HoloTelemetry {
  meshes: number
  triangles: number
  boxSize: Vec3
  status: 'ok' | 'empty' | 'error'
  error?: string
}

export const DEFAULT_LIVE_MODEL = 'models/gemini-4-live'
export const MAX_HOLO_NODES = 180
export const MAX_SCRIPT_CHARS = 12000

export function resolveLiveModel(modelToUse?: string, envLiveModel?: string): string {
  const raw = (modelToUse || envLiveModel || DEFAULT_LIVE_MODEL).trim()
  if (!raw) return DEFAULT_LIVE_MODEL
  return raw.startsWith('models/') ? raw : `models/${raw}`
}

const FORBIDDEN_SCRIPT_PATTERNS = [
  /\bwindow\b/,
  /\bdocument\b/,
  /\bglobalThis\b/,
  /\bfetch\b/,
  /\bXMLHttpRequest\b/,
  /\bWebSocket\b/,
  /\blocalStorage\b/,
  /\bsessionStorage\b/,
  /\bindexedDB\b/,
  /\bimportScripts\b/,
  /\beval\b/,
  /\bFunction\s*\(/,
  /\bimport\s+/,
  /\bexport\s+/,
  /<\/script/i,
]

export function validateScriptCode(code: string): { ok: boolean; error?: string } {
  if (!code.trim()) return { ok: false, error: 'Script vazio.' }
  if (code.length > MAX_SCRIPT_CHARS) {
    return { ok: false, error: `Script excede ${MAX_SCRIPT_CHARS} caracteres.` }
  }
  for (const re of FORBIDDEN_SCRIPT_PATTERNS) {
    if (re.test(code)) {
      return { ok: false, error: `Identificador proibido na sandbox: ${re.source}` }
    }
  }
  return { ok: true }
}

const HOLO_NODE_SCHEMA: Record<string, unknown> = {
  type: 'OBJECT',
  properties: {
    type: {
      type: 'STRING',
      description: 'sphere, cyl, box, torus, ring, extrude, tube, lathe, grid3d, radial, group',
    },
    radius: { type: 'NUMBER' },
    radiusTop: { type: 'NUMBER' },
    radiusBottom: { type: 'NUMBER' },
    height: { type: 'NUMBER' },
    depth: { type: 'NUMBER' },
    tube: { type: 'NUMBER' },
    innerRadius: { type: 'NUMBER' },
    outerRadius: { type: 'NUMBER' },
    segments: { type: 'NUMBER' },
    size: { type: 'ARRAY', items: { type: 'NUMBER' } },
    pos: { type: 'ARRAY', items: { type: 'NUMBER' } },
    rot: { type: 'ARRAY', items: { type: 'NUMBER' } },
    color: { type: 'STRING' },
    opacity: { type: 'NUMBER' },
    anim: { type: 'STRING', description: 'spin, float, pulse, orbit' },
    speed: { type: 'NUMBER' },
    count: { type: 'NUMBER' },
    axis: { type: 'STRING', description: 'x, y, z' },
    counts: { type: 'ARRAY', items: { type: 'NUMBER' } },
    spacing: { type: 'ARRAY', items: { type: 'NUMBER' } },
    origin: { type: 'ARRAY', items: { type: 'NUMBER' } },
    svgPath: { type: 'STRING' },
    points: { type: 'ARRAY', items: { type: 'ARRAY', items: { type: 'NUMBER' } } },
    path: { type: 'ARRAY', items: { type: 'ARRAY', items: { type: 'NUMBER' } } },
    children: { type: 'ARRAY', items: { type: 'OBJECT' } },
  },
  required: ['type'],
}

export const SPAWN_HOLO_DECLARATION = {
  name: 'spawn_holo',
  description:
    'Projeta constructo 3D holográfico interativo. Modos: "preset", "dsl" (até 180 nós) ou "script" (Three.js em sandbox com THREE, root, holoMat, cadMat, parts, fitCamera, onTick).',
  parameters: {
    type: 'OBJECT',
    properties: {
      mode: { type: 'STRING', description: 'preset, dsl, or script' },
      presetId: { type: 'STRING' },
      dsl: { type: 'ARRAY', items: HOLO_NODE_SCHEMA },
      script: { type: 'STRING' },
      title: { type: 'STRING' },
      saveAsMemory: { type: 'BOOLEAN' },
      memoryKey: { type: 'STRING' },
    },
    required: ['mode'],
  },
}
/**
 * SKYNET Declarative Card Types & Contracts
 * Compatible with WebSocket / Durable Object HubRoom and nexus_throw_card payloads.
 */

export type LODLevel = 1 | 2 | 3; // 1 = Compact, 2 = Tactical, 3 = Full-HUD

export type CardArchetype = 
  | 'holo_node_graph'
  | 'chrono_scrubber'
  | 'code_surgery_deck'
  | 'matrix_compare_hud'
  | 'live_telemetry_pulse';

export interface HUDMetadata {
  idHex: string;
  coordinates?: string;
  accentColor?: string;
  lod?: LODLevel;
  level?: number;
  timestamp?: number;
  title: string;
  tags?: string[];
}

// 1. Holo Node Graph Archetype
export interface NodeItem {
  id: string;
  label: string;
  type: 'service' | 'database' | 'worker' | 'gateway' | 'agent';
  status: 'active' | 'degraded' | 'offline' | 'syncing';
  x: number;
  y: number;
}

export interface EdgeItem {
  source: string;
  target: string;
  label?: string;
  throughputKbps?: number;
}

export interface HoloNodeGraphPayload {
  nodes: NodeItem[];
  edges: EdgeItem[];
  activeFlow?: string;
  minimapZoom?: number;
}

// 2. Chrono Scrubber Archetype
export interface ChronoEvent {
  id: string;
  timestamp: number;
  label: string;
  severity: 'info' | 'warn' | 'critical' | 'success';
  payloadSummary?: string;
}

export interface ChronoScrubberPayload {
  events: ChronoEvent[];
  currentTimestamp: number;
  playbackState: 'playing' | 'paused' | 'scrubbing';
  speedMultiplier?: number;
}

// 3. Code Surgery Deck Archetype
export interface DiffHunk {
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  lines: string[];
}

export interface CodeSurgeryDeckPayload {
  filePath: string;
  language: string;
  hunks: DiffHunk[];
  sandboxPreviewUrl?: string;
  status: 'pending_review' | 'applied' | 'rejected';
}

// 4. Matrix Compare HUD Archetype
export interface CompareColumn {
  id: string;
  name: string;
  score: number;
  weight?: number;
}

export interface CompareCriterion {
  name: string;
  weight: number; // 0 to 1
  scores: Record<string, number>; // columnId -> score
}

export interface MatrixCompareHudPayload {
  columns: CompareColumn[];
  criteria: CompareCriterion[];
  rows?: any[];
  flipRankingAnimation?: boolean;
}

// 5. Live Telemetry Pulse Archetype
export interface TelemetryMetric {
  label: string;
  value: number | string;
  unit?: string;
  trend?: 'up' | 'down' | 'stable';
}

export type MatrixComparePayload = MatrixCompareHudPayload;

export interface LiveTelemetryPulsePayload {
  metrics: TelemetryMetric[];
  queueDepth: number;
  activeWebsockets: number;
  p0ActionsAllowed: boolean;
  isPaused: boolean;
  streamState?: 'playing' | 'paused';
  fps?: number;
  latencyMs?: number;
  queueSize?: number;
  errorRate?: string;
}

export type SkynetCardPayload = CardPayload;

// Union of all card payloads
export type CardPayload =
  | { archetype: 'holo_node_graph'; data: HoloNodeGraphPayload }
  | { archetype: 'chrono_scrubber'; data: ChronoScrubberPayload }
  | { archetype: 'code_surgery_deck'; data: CodeSurgeryDeckPayload }
  | { archetype: 'matrix_compare_hud'; data: MatrixCompareHudPayload }
  | { archetype: 'live_telemetry_pulse'; data: LiveTelemetryPulsePayload };

export interface SkynetCardMessage {
  hud: HUDMetadata;
  content: CardPayload;
  signature?: string;
}

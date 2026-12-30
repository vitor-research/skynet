/**
 * SKYNET Card Schema & Safe XSS Sanitization Validators
 * Ensures LLM-generated payloads are fully validated against archetypes and free of injection vectors.
 */

import { SkynetCardMessage, CardArchetype, LODLevel } from '../types/skynetCards';

/**
 * Strips dangerous HTML/Script injection patterns from strings.
 */
export function sanitizeString(input: string): string {
  if (typeof input !== 'string') return '';
  return input
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
    .replace(/javascript:/gi, '')
    .replace(/on\w+\s*=/gi, '')
    .replace(/[<>]/g, (tag) => (tag === '<' ? '&lt;' : '&gt;'));
}

/**
 * Deep sanitizes object properties against XSS.
 */
export function sanitizePayloadData<T>(data: T): T {
  if (!data || typeof data !== 'object') {
    if (typeof data === 'string') {
      return sanitizeString(data) as unknown as T;
    }
    return data;
  }

  if (Array.isArray(data)) {
    return data.map((item) => sanitizePayloadData(item)) as unknown as T;
  }

  const sanitized: Record<string, any> = {};
  for (const [key, val] of Object.entries(data)) {
    if (typeof val === 'string') {
      sanitized[key] = sanitizeString(val);
    } else if (typeof val === 'object' && val !== null) {
      sanitized[key] = sanitizePayloadData(val);
    } else {
      sanitized[key] = val;
    }
  }
  return sanitized as T;
}

/**
 * Validates HUD Metadata contract and sanitizes fields.
 */
function validateAndSanitizeHud(hud: any): any {
  if (!hud || typeof hud !== 'object') {
    throw new Error('Invalid HUD metadata object');
  }

  const idHex = typeof hud.idHex === 'string' ? sanitizeString(hud.idHex) : '0x0000';
  const coordinates = typeof hud.coordinates === 'string' ? sanitizeString(hud.coordinates) : '0.0, 0.0';
  const accentColor = typeof hud.accentColor === 'string' ? sanitizeString(hud.accentColor) : '#06b6d4';
  const lod: LODLevel = [1, 2, 3].includes(Number(hud.lod)) ? (Number(hud.lod) as LODLevel) : 2;
  const timestamp = typeof hud.timestamp === 'number' ? hud.timestamp : Date.now();
  const title = typeof hud.title === 'string' ? sanitizeString(hud.title) : 'SKYNET Card';
  const tags = Array.isArray(hud.tags) ? hud.tags.map((t: any) => sanitizeString(String(t))) : [];

  return { idHex, coordinates, accentColor, lod, timestamp, title, tags };
}

/**
 * Validates and sanitizes a complete SkynetCardMessage received from LLM or WebSocket.
 */
export function validateAndSanitizeCardMessage(rawMessage: any): SkynetCardMessage {
  if (!rawMessage || typeof rawMessage !== 'object') {
    throw new Error('Invalid card message payload');
  }

  const hud = validateAndSanitizeHud(rawMessage.hud);
  const content = rawMessage.content;

  if (!content || typeof content !== 'object') {
    throw new Error('Missing card content payload');
  }

  const archetype: CardArchetype = content.archetype;
  const validArchetypes: CardArchetype[] = [
    'holo_node_graph',
    'chrono_scrubber',
    'code_surgery_deck',
    'matrix_compare_hud',
    'live_telemetry_pulse'
  ];

  if (!validArchetypes.includes(archetype)) {
    throw new Error(`Unsupported card archetype: ${archetype}`);
  }

  const sanitizedData = sanitizePayloadData(content.data || {});

  return {
    hud,
    content: {
      archetype,
      data: sanitizedData
    } as any,
    signature: typeof rawMessage.signature === 'string' ? sanitizeString(rawMessage.signature) : undefined
  };
}

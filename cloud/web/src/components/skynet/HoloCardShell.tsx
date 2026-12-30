import React, { useState, useRef, useEffect } from 'react';
import { HUDMetadata, CardPayload } from '../../../../src/types/skynetCards';
import { ExternalLink, RotateCw, Maximize2, Shield, Zap, Send } from 'lucide-react';

interface HoloCardShellProps {
  hud: HUDMetadata;
  content: CardPayload;
  index: number;
  onThrowToDevice?: (cardIndex: number, targetDevice?: string) => void;
  onAction?: (actionName: string, payload?: any) => void;
}

export function HoloCardShell({ hud, content, index, onThrowToDevice, onAction }: HoloCardShellProps) {
  const [isFlipped, setIsFlipped] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [currentLod, setCurrentLod] = useState<number>(hud.lod || 2);
  const [mousePos, setMousePos] = useState({ x: 0, y: 0 });
  const [isHovered, setIsHovered] = useState(false);
  const cardRef = useRef<HTMLDivElement | null>(null);

  // Ouvir eventos globais de gestos para interatividade completa
  useEffect(() => {
    const handleGestureEvent = (e: Event) => {
      const customEvent = e as CustomEvent;
      const detail = customEvent.detail;
      if (!detail) return;

      // Se o gesto for voltado especificamente para este card ou geral
      if (detail.cardIndex === undefined || detail.cardIndex === index) {
        if (detail.type === 'pinch_hold_start') {
          setIsFlipped((prev) => !prev);
        } else if (detail.type === 'palm_spread') {
          setIsExpanded((prev) => !prev);
        } else if (detail.type === 'swipe_left') {
          setCurrentLod((prev) => Math.max(1, prev - 1) as any);
        } else if (detail.type === 'swipe_right') {
          setCurrentLod((prev) => Math.min(3, prev + 1) as any);
        } else if (detail.type === 'edge_throw') {
          handleThrow();
        }
      }
    };

    window.addEventListener('skynet:gesture', handleGestureEvent as EventListener);
    return () => {
      window.removeEventListener('skynet:gesture', handleGestureEvent as EventListener);
    };
  }, [index]);

  // Disparar evento global quando o estado de expansão mudar para o assistente saber o card ativo
  useEffect(() => {
    if (isExpanded) {
      const event = new CustomEvent('skynet:card-expanded', {
        detail: { index, hud, content }
      });
      window.dispatchEvent(event);
      (window as any).__SKYNET_ACTIVE_CARD__ = { index, hud, content };
    } else {
      if ((window as any).__SKYNET_ACTIVE_CARD__?.index === index) {
        delete (window as any).__SKYNET_ACTIVE_CARD__;
        window.dispatchEvent(new CustomEvent('skynet:card-collapsed', { detail: { index } }));
      }
    }
  }, [isExpanded, index, hud, content]);
  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!cardRef.current) return;
    const rect = cardRef.current.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    setMousePos({ x, y });
  };

  const handleThrow = () => {
    if (onThrowToDevice) {
      onThrowToDevice(index, 'default-receiver');
    }
    if (onAction) {
      onAction('edge_throw', { index, hud });
    }
  };

  // Render specific archetype body based on LOD
  const renderArchetypeContent = () => {
    const { archetype, data } = content;

    switch (archetype) {
      case 'holo_node_graph':
        return (
          <div className="space-y-2 font-mono text-xs">
            <div className="flex justify-between text-cyan-300 text-[10px]">
              <span>NODES: {(data as any).nodes?.length || 0}</span>
              <span>EDGES: {(data as any).edges?.length || 0}</span>
            </div>
            {currentLod >= 2 && (
              <div className="p-2 rounded bg-black/40 border border-cyan-500/20 text-[11px] text-slate-300">
                Active Flow: <span className="text-cyan-400 font-bold">{(data as any).activeFlow || 'Autonomous Mesh'}</span>
              </div>
            )}
            {currentLod === 3 && (
              <div className="grid grid-cols-2 gap-1 text-[10px] text-slate-400 pt-1">
                {(data as any).nodes?.map((n: any) => (
                  <div key={n.id} className="p-1 rounded bg-slate-900/60 border border-slate-800 flex justify-between">
                    <span>{n.label}</span>
                    <span className={n.status === 'active' ? 'text-emerald-400' : 'text-amber-400'}>● {n.status}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        );

      case 'chrono_scrubber':
        return (
          <div className="space-y-2 font-mono text-xs">
            <div className="flex justify-between text-cyan-300 text-[10px]">
              <span>TIME: {new Date((data as any).currentTimestamp || Date.now()).toLocaleTimeString()}</span>
              <span className="uppercase text-amber-400 font-bold">{(data as any).playbackState}</span>
            </div>
            {currentLod >= 2 && (
              <div className="w-full h-1.5 bg-slate-900 rounded-full overflow-hidden border border-cyan-500/30">
                <div className="h-full bg-cyan-400 w-3/4 animate-pulse"></div>
              </div>
            )}
            {currentLod === 3 && (
              <div className="max-h-24 overflow-y-auto space-y-1 text-[10px]">
                {(data as any).events?.map((ev: any) => (
                  <div key={ev.id} className="p-1 bg-black/30 border border-cyan-500/15 rounded flex justify-between">
                    <span className="text-slate-300">{ev.label}</span>
                    <span className={ev.severity === 'critical' ? 'text-rose-400' : 'text-cyan-400'}>{ev.severity}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        );

      case 'code_surgery_deck':
        return (
          <div className="space-y-2 font-mono text-xs">
            <div className="flex justify-between text-cyan-300 text-[10px]">
              <span className="truncate max-w-[180px]">FILE: {(data as any).filePath}</span>
              <span className="uppercase text-purple-400">{(data as any).language}</span>
            </div>
            {currentLod >= 2 && (
              <div className="bg-black/60 p-2 rounded border border-cyan-500/20 text-[10px] text-slate-300 overflow-x-auto">
                <code>{`// Hunks: ${(data as any).hunks?.length || 0} modified blocks`}</code>
              </div>
            )}
          </div>
        );

      case 'matrix_compare_hud':
        return (
          <div className="space-y-2 font-mono text-xs">
            <div className="grid grid-cols-2 gap-2 text-[10px]">
              {(data as any).columns?.map((col: any) => (
                <div key={col.id} className="p-1.5 rounded bg-black/40 border border-cyan-500/20">
                  <div className="text-cyan-300 font-bold">{col.name}</div>
                  <div className="text-emerald-400 font-tabular">Score: {col.score}</div>
                </div>
              ))}
            </div>
          </div>
        );

      case 'live_telemetry_pulse':
        return (
          <div className="space-y-2 font-mono text-xs">
            <div className="grid grid-cols-2 gap-2 text-[10px]">
              <div className="p-1.5 bg-black/40 border border-cyan-500/20 rounded">
                <div className="text-slate-400">Queue Depth</div>
                <div className="text-cyan-300 font-bold text-sm font-tabular">{(data as any).queueDepth}</div>
              </div>
              <div className="p-1.5 bg-black/40 border border-cyan-500/20 rounded">
                <div className="text-slate-400">WebSockets</div>
                <div className="text-emerald-400 font-bold text-sm font-tabular">{(data as any).activeWebsockets}</div>
              </div>
            </div>
          </div>
        );

      default:
        return <div className="text-xs text-slate-400">Unknown Archetype Payload</div>;
    }
  };

  return (
    <div
      ref={cardRef}
      onMouseMove={handleMouseMove}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      className={`nexus-grid-card relative group transition-all duration-300 ease-out select-none ${
        isExpanded ? 'fixed inset-4 z-50 md:inset-12 flex items-center justify-center bg-black/80 backdrop-blur-xl p-4 md:p-8 rounded-3xl border border-cyan-500/60 shadow-[0_0_50px_rgba(6,182,212,0.3)]' : ''
      }`}
      style={{
        perspective: '1000px',
        transformStyle: 'preserve-3d',
      }}
    >
      {/* Backdrop blur layer for full screen mode */}
      {isExpanded && (
        <div 
          className="absolute inset-0 -z-10 bg-black/90 backdrop-blur-3xl rounded-3xl"
          onClick={() => setIsExpanded(false)}
        />
      )}

      {/* Radial Glow Cursor Follower & Optical Glass Container */}
      <div
        className={`relative rounded-2xl bg-[#030712]/95 backdrop-blur-2xl border border-cyan-500/40 p-6 shadow-2xl transition-all duration-300 overflow-hidden ${
          isExpanded ? 'w-full max-w-5xl max-h-[90vh] overflow-y-auto border-cyan-400 shadow-[0_0_40px_rgba(6,182,212,0.4)]' : 'w-full'
        }`}
        style={{
          boxShadow: isHovered
            ? `0 0 30px rgba(6, 182, 212, 0.25), inset 0 0 20px rgba(6, 182, 212, 0.1)`
            : '0 10px 30px rgba(0, 0, 0, 0.5)',
          transform: isFlipped ? 'rotateY(180deg)' : 'rotateY(0deg)',
          transformStyle: 'preserve-3d',
        }}
      >
        {/* Radial Glow Follower Background Overlay */}
        {isHovered && (
          <div
            className="absolute pointer-events-none -inset-px transition-opacity duration-300 rounded-2xl"
            style={{
              background: `radial-gradient(200px circle at ${mousePos.x}px ${mousePos.y}px, rgba(6, 182, 212, 0.25), transparent 80%)`,
            }}
          />
        )}

        {/* Retículas nos cantos (Optical Glass HUD Corners) */}
        <div className="absolute top-1 left-1 w-2 h-2 border-t-2 border-l-2 border-cyan-400/70 pointer-events-none" />
        <div className="absolute top-1 right-1 w-2 h-2 border-t-2 border-r-2 border-cyan-400/70 pointer-events-none" />
        <div className="absolute bottom-1 left-1 w-2 h-2 border-b-2 border-l-2 border-cyan-400/70 pointer-events-none" />
        <div className="absolute bottom-1 right-1 w-2 h-2 border-b-2 border-r-2 border-cyan-400/70 pointer-events-none" />

        {/* Front Face */}
        <div className="relative z-10 space-y-4">
          {/* Header */}
          <div className="flex items-center justify-between border-b border-cyan-500/20 pb-3">
            <div className="flex items-center gap-2">
              <span
                className="w-3 h-3 rounded-full animate-pulse"
                style={{ backgroundColor: hud.accentColor || '#06b6d4' }}
              />
              <span className="font-mono text-sm md:text-base font-bold text-white tracking-wider font-hud">
                {hud.title}
              </span>
            </div>
            <div className="flex items-center gap-2 font-mono text-xs text-cyan-400">
              <span className="px-2 py-0.5 rounded bg-cyan-950/60 border border-cyan-500/30 font-tabular">
                {hud.idHex}
              </span>
              <span className="text-slate-400 font-tabular">{hud.coordinates}</span>
            </div>
          </div>

          {/* Body Content */}
          <div className={`py-2 ${isExpanded ? 'text-sm md:text-base space-y-4' : ''}`}>
            {renderArchetypeContent()}
          </div>

          {/* Footer / Toolbar */}
          <div className="flex items-center justify-between pt-3 border-t border-cyan-500/15 text-xs">
            <div className="flex items-center gap-2">
              <button
                onClick={() => setCurrentLod((prev) => (prev === 3 ? 1 : (prev + 1) as any))}
                className="px-2.5 py-1.5 rounded bg-cyan-950/40 hover:bg-cyan-900/60 border border-cyan-500/30 text-cyan-300 transition font-mono"
                title="Alternar Nível de LOD"
              >
                LOD: {currentLod}
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={() => setIsExpanded(!isExpanded)}
                className="p-1.5 rounded bg-cyan-950/40 hover:bg-cyan-900/60 border border-cyan-500/30 text-cyan-300 transition"
                title={isExpanded ? "Minimizar Card" : "Expandir em Tela Cheia"}
              >
                <Maximize2 className="w-4 h-4" />
              </button>
              <button
                onClick={() => setIsFlipped(!isFlipped)}
                className="p-1.5 rounded bg-cyan-950/40 hover:bg-cyan-900/60 border border-cyan-500/30 text-cyan-300 transition"
                title="Girar para Sandbox / Verso (3D Flip)"
              >
                <RotateCw className="w-4 h-4" />
              </button>
              <button
                onClick={handleThrow}
                className="px-3 py-1.5 rounded bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-white shadow-md shadow-cyan-500/25 transition flex items-center gap-1.5 font-mono"
                title="Arremessar para Dispositivo (NEXUS-THROW)"
              >
                <Send className="w-4 h-4" />
                <span>Throw</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

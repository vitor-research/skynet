import React, { useState } from 'react';
import { LiveTelemetryPulsePayload, HUDMetadata } from '../../../../../src/types/skynetCards';
import { Activity, Pause, Play, AlertOctagon, RotateCw, Send } from 'lucide-react';

interface LiveTelemetryPulseCardProps {
  hud: HUDMetadata;
  data: LiveTelemetryPulsePayload;
  index: number;
  onThrowToDevice?: (cardIndex: number, targetDevice?: string) => void;
  onAction?: (actionName: string, payload?: any) => void;
}

export function LiveTelemetryPulseCard({ hud, data, index, onThrowToDevice, onAction }: LiveTelemetryPulseCardProps) {
  const [isPaused, setIsPaused] = useState(data.streamState === 'paused');
  const [isFlipped, setIsFlipped] = useState(false);

  const handleTogglePause = () => {
    const next = !isPaused;
    setIsPaused(next);
    if (onAction) {
      onAction('telemetry_pause', { paused: next, cardIndex: index });
    }
  };

  const handleTriggerP0 = () => {
    if (onAction) {
      onAction('telemetry_p0', { cardIndex: index, hud });
    }
  };

  const handleThrow = () => {
    if (onThrowToDevice) onThrowToDevice(index, 'telemetry-device');
    if (onAction) onAction('edge_throw', { index, hud });
  };

  return (
    <div
      className="nexus-grid-card relative group transition-all duration-300 ease-out select-none"
      style={{ perspective: '1000px' }}
    >
      <div
        className="relative w-full rounded-2xl bg-[#030712]/90 backdrop-blur-2xl border border-cyan-500/40 p-4 shadow-2xl transition-all duration-300 overflow-hidden"
        style={{
          transform: isFlipped ? 'rotateY(180deg)' : 'rotateY(0deg)',
          transformStyle: 'preserve-3d',
        }}
      >
        {/* HUD Corners */}
        <div className="absolute top-1 left-1 w-2 h-2 border-t-2 border-l-2 border-cyan-400/70 pointer-events-none" />
        <div className="absolute top-1 right-1 w-2 h-2 border-t-2 border-r-2 border-cyan-400/70 pointer-events-none" />
        <div className="absolute bottom-1 left-1 w-2 h-2 border-b-2 border-l-2 border-cyan-400/70 pointer-events-none" />
        <div className="absolute bottom-1 right-1 w-2 h-2 border-b-2 border-r-2 border-cyan-400/70 pointer-events-none" />

        {/* Front Face */}
        <div className="relative z-10 space-y-3">
          <div className="flex items-center justify-between border-b border-cyan-500/20 pb-2">
            <div className="flex items-center gap-2">
              <span className={`w-2.5 h-2.5 rounded-full ${isPaused ? 'bg-amber-400' : 'bg-rose-500 animate-ping'}`} />
              <span className="font-mono text-xs font-bold text-white tracking-wider font-hud">
                {hud.title} (Live Pulse)
              </span>
            </div>
            <div className="flex items-center gap-1 font-mono text-[10px] text-cyan-400">
              <span className="px-1.5 py-0.5 rounded bg-cyan-950/60 border border-cyan-500/30 font-tabular">
                {data.fps || 60} FPS
              </span>
            </div>
          </div>

          {/* Pulse Spectrum / Rings simulation */}
          <div className="relative w-full h-32 bg-black/60 rounded-xl border border-cyan-500/30 flex items-center justify-center overflow-hidden">
            <div className="absolute inset-0 flex items-center justify-center">
              <div className="w-20 h-20 rounded-full border border-cyan-500/30 animate-ping opacity-25" />
              <div className="absolute w-14 h-14 rounded-full border border-cyan-400/50 animate-pulse" />
              <div className="absolute font-mono text-cyan-300 font-bold text-lg font-tabular">
                {data.latencyMs || 14}ms
              </div>
            </div>
          </div>

          {/* Metrics summary */}
          <div className="grid grid-cols-2 gap-2 text-[10px] font-mono">
            <div className="bg-black/50 p-2 rounded-lg border border-cyan-500/20">
              <span className="text-slate-400 block">Queue Size</span>
              <span className="text-cyan-300 text-sm font-bold font-tabular">{data.queueSize || 0}</span>
            </div>
            <div className="bg-black/50 p-2 rounded-lg border border-cyan-500/20">
              <span className="text-slate-400 block">Error Rate</span>
              <span className="text-rose-400 text-sm font-bold font-tabular">{data.errorRate || '0.00%'}</span>
            </div>
          </div>

          {/* Footer */}
          <div className="flex items-center justify-between pt-2 border-t border-cyan-500/15 text-[10px]">
            <div className="flex items-center gap-1.5">
              <button
                onClick={handleTogglePause}
                className="flex items-center gap-1 px-2 py-1 rounded bg-cyan-950/40 hover:bg-cyan-900/60 border border-cyan-500/30 text-cyan-300 font-mono transition"
              >
                {isPaused ? <Play className="w-3 h-3" /> : <Pause className="w-3 h-3" />}
                <span>{isPaused ? 'Retomar' : 'Pausar'}</span>
              </button>
              <button
                onClick={handleTriggerP0}
                className="flex items-center gap-1 px-2 py-1 rounded bg-rose-950/50 hover:bg-rose-900/60 border border-rose-500/30 text-rose-300 font-mono transition"
              >
                <AlertOctagon className="w-3 h-3" />
                <span>P0 Alerta</span>
              </button>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => setIsFlipped(!isFlipped)}
                className="p-1.5 rounded bg-cyan-950/40 hover:bg-cyan-900/60 border border-cyan-500/30 text-cyan-300 transition"
              >
                <RotateCw className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={handleThrow}
                className="p-1.5 rounded bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-white shadow-md shadow-cyan-500/25 transition"
              >
                <Send className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

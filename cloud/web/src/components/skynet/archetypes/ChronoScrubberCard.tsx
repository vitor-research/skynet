import React, { useState } from 'react';
import { ChronoScrubberPayload, HUDMetadata } from '../../../../../src/types/skynetCards';
import { Clock, Play, Pause, RotateCw, Send, Copy, Check } from 'lucide-react';

interface ChronoScrubberCardProps {
  hud: HUDMetadata;
  data: ChronoScrubberPayload;
  index: number;
  onThrowToDevice?: (cardIndex: number, targetDevice?: string) => void;
  onAction?: (actionName: string, payload?: any) => void;
}

export function ChronoScrubberCard({ hud, data, index, onThrowToDevice, onAction }: ChronoScrubberCardProps) {
  const [isPlaying, setIsPlaying] = useState(data.playbackState === 'playing');
  const [currentTime, setCurrentTime] = useState(data.currentTimestamp || Date.now());
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [isFlipped, setIsFlipped] = useState(false);

  const handleSliderChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = Number(e.target.value);
    setCurrentTime(val);
    if (onAction) {
      onAction('scrub_time', { timestamp: val, cardIndex: index });
    }
  };

  const handleCopySummary = () => {
    navigator.clipboard.writeText(JSON.stringify(data.events || [], null, 2));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleThrow = () => {
    if (onThrowToDevice) onThrowToDevice(index, 'timeline-device');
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
              <span className="w-2.5 h-2.5 rounded-full bg-amber-400 animate-pulse" />
              <span className="font-mono text-xs font-bold text-white tracking-wider font-hud">
                {hud.title} (Chrono Scrubber)
              </span>
            </div>
            <div className="flex items-center gap-1 font-mono text-[10px] text-cyan-400">
              <span className="px-1.5 py-0.5 rounded bg-cyan-950/60 border border-cyan-500/30 font-tabular">
                {new Date(currentTime).toLocaleTimeString()}
              </span>
            </div>
          </div>

          {/* Scrubber Control & Magnetic Slider */}
          <div className="space-y-2 bg-black/50 p-3 rounded-xl border border-cyan-500/20">
            <div className="flex items-center justify-between text-[10px]">
              <span className="text-slate-400">Timeline Magnetic Scrubber</span>
              <button
                onClick={() => setIsPlaying(!isPlaying)}
                className="flex items-center gap-1 px-2 py-0.5 rounded bg-cyan-950/60 border border-cyan-500/30 text-cyan-300 hover:bg-cyan-900/60"
              >
                {isPlaying ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                <span>{isPlaying ? 'PAUSE' : 'PLAY'}</span>
              </button>
            </div>
            <input
              type="range"
              min={data.events?.[0]?.timestamp || Date.now() - 3600000}
              max={data.events?.[data.events.length - 1]?.timestamp || Date.now()}
              value={currentTime}
              onChange={handleSliderChange}
              className="w-full accent-cyan-400 cursor-pointer"
            />
          </div>

          {/* Events List */}
          <div className="max-h-32 overflow-y-auto space-y-1.5 pr-1">
            {data.events?.map((ev) => (
              <div
                key={ev.id}
                onClick={() => {
                  setSelectedEventId(ev.id);
                  setCurrentTime(ev.timestamp);
                  if (onAction) onAction('widget_focus', { eventId: ev.id, cardIndex: index });
                }}
                className={`p-2 rounded-lg border text-xs font-mono flex items-center justify-between cursor-pointer transition ${
                  selectedEventId === ev.id
                    ? 'bg-yellow-500/20 border-yellow-400 text-yellow-200'
                    : 'bg-cyan-950/30 border-cyan-500/20 text-slate-300 hover:border-cyan-400/50'
                }`}
              >
                <div>
                  <div className="font-bold">{ev.label}</div>
                  <div className="text-[10px] text-slate-400 font-tabular">
                    {new Date(ev.timestamp).toLocaleTimeString()}
                  </div>
                </div>
                <span
                  className={`px-1.5 py-0.5 rounded text-[10px] uppercase font-bold ${
                    ev.severity === 'critical'
                      ? 'bg-rose-950 text-rose-300 border border-rose-500/30'
                      : 'bg-cyan-950 text-cyan-300 border border-cyan-500/30'
                  }`}
                >
                  {ev.severity}
                </span>
              </div>
            ))}
          </div>

          {/* Footer */}
          <div className="flex items-center justify-between pt-2 border-t border-cyan-500/15 text-[10px]">
            <button
              onClick={handleCopySummary}
              className="flex items-center gap-1 px-2 py-1 rounded bg-cyan-950/40 hover:bg-cyan-900/60 border border-cyan-500/30 text-cyan-300 font-mono transition"
            >
              {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
              <span>{copied ? 'Copiado!' : 'Copiar Log'}</span>
            </button>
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

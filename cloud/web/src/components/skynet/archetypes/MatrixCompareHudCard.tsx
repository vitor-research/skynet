import React, { useState } from 'react';
import { MatrixComparePayload, HUDMetadata } from '../../../../../src/types/skynetCards';
import { Columns, Sliders, RotateCw, Send, GitMerge } from 'lucide-react';

interface MatrixCompareHudCardProps {
  hud: HUDMetadata;
  data: MatrixComparePayload;
  index: number;
  onThrowToDevice?: (cardIndex: number, targetDevice?: string) => void;
  onAction?: (actionName: string, payload?: any) => void;
}

export function MatrixCompareHudCard({ hud, data, index, onThrowToDevice, onAction }: MatrixCompareHudCardProps) {
  const [weights, setWeights] = useState<Record<string, number>>(() => {
    const initial: Record<string, number> = {};
    data.columns?.forEach((col) => {
      initial[col.id] = col.weight ?? 0.5;
    });
    return initial;
  });
  const [isFlipped, setIsFlipped] = useState(false);

  const handleWeightChange = (colId: string, val: number) => {
    const updated = { ...weights, [colId]: val };
    setWeights(updated);
    if (onAction) {
      onAction('matrix_weight_change', { colId, weight: val, cardIndex: index });
    }
  };

  const handleMergeColumns = () => {
    if (onAction) {
      onAction('matrix_merge', { cardIndex: index, weights });
    }
  };

  const handleThrow = () => {
    if (onThrowToDevice) onThrowToDevice(index, 'compare-device');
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
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse" />
              <span className="font-mono text-xs font-bold text-white tracking-wider font-hud">
                {hud.title} (Matrix Compare)
              </span>
            </div>
            <div className="flex items-center gap-1 font-mono text-[10px] text-cyan-400">
              <span className="px-1.5 py-0.5 rounded bg-cyan-950/60 border border-cyan-500/30 font-tabular">
                {hud.idHex}
              </span>
            </div>
          </div>

          {/* Columns & Sliders */}
          <div className="grid grid-cols-2 gap-2">
            {data.columns?.map((col) => (
              <div key={col.id} className="bg-black/50 p-2.5 rounded-xl border border-cyan-500/20 space-y-1.5">
                <div className="flex items-center justify-between text-[10px] font-mono">
                  <span className="text-cyan-300 font-bold">{col.name}</span>
                  <span className="text-slate-400 font-tabular">{(weights[col.id] ?? 0.5).toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  min="0"
                  max="1"
                  step="0.05"
                  value={weights[col.id] ?? 0.5}
                  onChange={(e) => handleWeightChange(col.id, Number(e.target.value))}
                  className="w-full accent-cyan-400 cursor-pointer"
                />
              </div>
            ))}
          </div>

          {/* Matrix Rows Preview */}
          <div className="max-h-28 overflow-y-auto space-y-1 pr-1 font-mono text-[10px]">
            {data.rows?.map((row, i) => (
              <div key={i} className="flex items-center justify-between p-1.5 rounded bg-cyan-950/20 border border-cyan-500/10">
                <span className="text-slate-300">{row.metric}</span>
                <div className="flex items-center gap-2 font-tabular">
                  <span className="text-cyan-400">{row.valueA}</span>
                  <span className="text-slate-500">vs</span>
                  <span className="text-emerald-400">{row.valueB}</span>
                </div>
              </div>
            ))}
          </div>

          {/* Footer */}
          <div className="flex items-center justify-between pt-2 border-t border-cyan-500/15 text-[10px]">
            <button
              onClick={handleMergeColumns}
              className="flex items-center gap-1 px-2 py-1 rounded bg-cyan-950/40 hover:bg-cyan-900/60 border border-cyan-500/30 text-cyan-300 font-mono transition"
            >
              <GitMerge className="w-3 h-3" />
              <span>Fusão Colunas</span>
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

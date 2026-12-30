import React, { useState, useRef } from 'react';
import { HoloNodeGraphPayload, HUDMetadata } from '../../../../../src/types/skynetCards';
import { Network, ZoomIn, ZoomOut, Compass, Send, RotateCw } from 'lucide-react';

interface HoloNodeGraphCardProps {
  hud: HUDMetadata;
  data: HoloNodeGraphPayload;
  index: number;
  onThrowToDevice?: (cardIndex: number, targetDevice?: string) => void;
  onAction?: (actionName: string, payload?: any) => void;
}

export function HoloNodeGraphCard({ hud, data, index, onThrowToDevice, onAction }: HoloNodeGraphCardProps) {
  const [zoom, setZoom] = useState(data.minimapZoom || 1);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [isFlipped, setIsFlipped] = useState(false);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const dragStartRef = useRef({ x: 0, y: 0 });

  const handleMouseDown = (e: React.MouseEvent) => {
    setIsDragging(true);
    dragStartRef.current = { x: e.clientX - pan.x, y: e.clientY - pan.y };
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!isDragging) return;
    setPan({
      x: e.clientX - dragStartRef.current.x,
      y: e.clientY - dragStartRef.current.y
    });
  };

  const handleMouseUp = () => {
    setIsDragging(false);
  };

  const handleNodeClick = (nodeId: string) => {
    setSelectedNodeId(nodeId);
    if (onAction) {
      onAction('node_focus', { nodeId, cardIndex: index });
    }
  };

  const handleThrow = () => {
    if (onThrowToDevice) onThrowToDevice(index, 'mesh-device');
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
              <span className="w-2.5 h-2.5 rounded-full bg-cyan-400 animate-pulse" />
              <span className="font-mono text-xs font-bold text-white tracking-wider font-hud">
                {hud.title} (Holo Node Graph)
              </span>
            </div>
            <div className="flex items-center gap-1 font-mono text-[10px] text-cyan-400">
              <span className="px-1.5 py-0.5 rounded bg-cyan-950/60 border border-cyan-500/30 font-tabular">
                {hud.idHex}
              </span>
            </div>
          </div>

          {/* Interactive Graph Canvas / Viewport */}
          <div
            onMouseDown={handleMouseDown}
            onMouseMove={handleMouseMove}
            onMouseUp={handleMouseUp}
            className="relative w-full h-48 rounded-xl bg-black/60 border border-cyan-500/30 overflow-hidden cursor-grab active:cursor-grabbing flex items-center justify-center"
          >
            <div
              className="absolute inset-0 transition-transform duration-75"
              style={{
                transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                transformOrigin: 'center center'
              }}
            >
              {/* SVG Edges */}
              <svg className="absolute inset-0 w-full h-full pointer-events-none">
                {data.edges?.map((edge, i) => {
                  const src = data.nodes?.find((n) => n.id === edge.source);
                  const tgt = data.nodes?.find((n) => n.id === edge.target);
                  if (!src || !tgt) return null;
                  const isHighlighted = selectedNodeId === src.id || selectedNodeId === tgt.id;
                  return (
                    <line
                      key={i}
                      x1={src.x}
                      y1={src.y}
                      x2={tgt.x}
                      y2={tgt.y}
                      stroke={isHighlighted ? '#facc15' : 'rgba(6, 182, 212, 0.4)'}
                      strokeWidth={isHighlighted ? 2.5 : 1.5}
                    />
                  );
                })}
              </svg>

              {/* Nodes */}
              {data.nodes?.map((node) => {
                const isSelected = selectedNodeId === node.id;
                return (
                  <div
                    key={node.id}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleNodeClick(node.id);
                    }}
                    className={`absolute -ml-4 -mt-4 px-3 py-1.5 rounded-lg border font-mono text-[10px] flex items-center gap-1.5 shadow-lg transition cursor-pointer ${
                      isSelected
                        ? 'bg-yellow-500/20 border-yellow-400 text-yellow-300 shadow-[0_0_15px_rgba(250,204,21,0.5)] scale-110'
                        : 'bg-cyan-950/80 border-cyan-500/50 text-cyan-200 hover:border-cyan-400'
                    }`}
                    style={{ left: `${node.x}px`, top: `${node.y}px` }}
                  >
                    <span className={`w-2 h-2 rounded-full ${node.status === 'active' ? 'bg-emerald-400' : 'bg-amber-400'}`} />
                    <span>{node.label}</span>
                  </div>
                );
              })}
            </div>

            {/* Minimap / Controls Overlay */}
            <div className="absolute bottom-2 right-2 flex items-center gap-1 bg-black/80 p-1 rounded-lg border border-cyan-500/30 z-20">
              <button
                onClick={() => setZoom((z) => Math.min(2, z + 0.2))}
                className="p-1 rounded hover:bg-cyan-950 text-cyan-300"
                title="Zoom In"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => setZoom((z) => Math.max(0.5, z - 0.2))}
                className="p-1 rounded hover:bg-cyan-950 text-cyan-300"
                title="Zoom Out"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Footer */}
          <div className="flex items-center justify-between pt-2 border-t border-cyan-500/15 text-[10px]">
            <span className="text-slate-400 font-mono">Flow: <span className="text-cyan-300">{data.activeFlow || 'Mesh'}</span></span>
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

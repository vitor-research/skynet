import React, { useState, useEffect } from 'react';
import { SkynetCardPayload, HUDMetadata } from '../../../../src/types/skynetCards';
import { HoloNodeGraphCard } from './archetypes/HoloNodeGraphCard';
import { ChronoScrubberCard } from './archetypes/ChronoScrubberCard';
import { MatrixCompareHudCard } from './archetypes/MatrixCompareHudCard';
import { LiveTelemetryPulseCard } from './archetypes/LiveTelemetryPulseCard';

interface SkynetCardDeckProps {
  wsUrl?: string;
  onThrowCard?: (cardIndex: number, targetDevice?: string) => void;
  onWidgetAction?: (actionName: string, payload: any) => void;
  onCardStateChange?: (cards: Array<{ hud: HUDMetadata; archetype: string; payload: any }>) => void;
}

export function SkynetCardDeck({ wsUrl, onThrowCard, onWidgetAction, onCardStateChange }: SkynetCardDeckProps) {
  const [cards, setCards] = useState<Array<{ hud: HUDMetadata; archetype: string; payload: any }>>([
    {
      hud: { idHex: '0x01A', title: 'MESH TOPOLOGY', level: 2 },
      archetype: 'holo_node_graph',
      payload: {
        nodes: [
          { id: 'n1', label: 'Node Alpha', x: 50, y: 40, status: 'active' },
          { id: 'n2', label: 'Node Beta', x: 180, y: 90, status: 'active' },
          { id: 'n3', label: 'Node Gamma', x: 120, y: 150, status: 'warning' }
        ],
        edges: [
          { source: 'n1', target: 'n2' },
          { source: 'n2', target: 'n3' }
        ],
        activeFlow: 'Mesh-Live'
      }
    },
    {
      hud: { idHex: '0x02B', title: 'CHRONO STREAM', level: 2 },
      archetype: 'chrono_scrubber',
      payload: {
        currentTimestamp: Date.now(),
        playbackState: 'playing',
        events: [
          { id: 'e1', timestamp: Date.now() - 1800000, label: 'Init Sequence', severity: 'info' },
          { id: 'e2', timestamp: Date.now() - 600000, label: 'Memory Spike', severity: 'critical' }
        ]
      }
    },
    {
      hud: { idHex: '0x03C', title: 'MATRIX COMPARE', level: 2 },
      archetype: 'matrix_compare_hud',
      payload: {
        columns: [
          { id: 'c1', name: 'Baseline', weight: 0.5 },
          { id: 'c2', name: 'Candidate', weight: 0.8 }
        ],
        rows: [
          { metric: 'Latency', valueA: '45ms', valueB: '12ms' },
          { metric: 'Throughput', valueA: '1.2k', valueB: '3.4k' }
        ]
      }
    },
    {
      hud: { idHex: '0x04D', title: 'LIVE PULSE', level: 2 },
      archetype: 'live_telemetry_pulse',
      payload: {
        fps: 60,
        latencyMs: 12,
        queueSize: 3,
        errorRate: '0.01%',
        streamState: 'streaming'
      }
    }
  ]);

  useEffect(() => {
    if (onCardStateChange) {
      onCardStateChange(cards);
    }
  }, [cards]);

  useEffect(() => {
    if (!wsUrl) return;
    const ws = new WebSocket(wsUrl);
    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === 'nexus_throw_card' && msg.card) {
          setCards((prev) => [msg.card, ...prev]);
        }
      } catch (err) {
        console.error('Failed to parse WebSocket message', err);
      }
    };
    return () => ws.close();
  }, [wsUrl]);

  const handleAction = (actionName: string, payload: any) => {
    if (onWidgetAction) {
      onWidgetAction(actionName, payload);
    }
  };

  const handleThrow = (cardIndex: number, targetDevice?: string) => {
    if (onThrowCard) {
      onThrowCard(cardIndex, targetDevice);
    }
  };

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-4 w-full max-w-7xl mx-auto">
      {cards.map((card, index) => {
        switch (card.archetype) {
          case 'holo_node_graph':
            return (
              <HoloNodeGraphCard
                key={index}
                hud={card.hud}
                data={card.payload}
                index={index}
                onThrowToDevice={handleThrow}
                onAction={handleAction}
              />
            );
          case 'chrono_scrubber':
            return (
              <ChronoScrubberCard
                key={index}
                hud={card.hud}
                data={card.payload}
                index={index}
                onThrowToDevice={handleThrow}
                onAction={handleAction}
              />
            );
          case 'matrix_compare_hud':
            return (
              <MatrixCompareHudCard
                key={index}
                hud={card.hud}
                data={card.payload}
                index={index}
                onThrowToDevice={handleThrow}
                onAction={handleAction}
              />
            );
          case 'live_telemetry_pulse':
            return (
              <LiveTelemetryPulseCard
                key={index}
                hud={card.hud}
                data={card.payload}
                index={index}
                onThrowToDevice={handleThrow}
                onAction={handleAction}
              />
            );
          default:
            return null;
        }
      })}
    </div>
  );
}

import React, { useState, useEffect, useRef } from 'react'
import { Cpu, Terminal, Sparkles, Activity, Shield, Wifi, Zap, Layers, Radio, CheckCircle2 } from 'lucide-react'

interface Device {
  deviceId: string
  name: string
  deviceType: string
  lastSeen: number
}

interface Card {
  id: string
  sender_name: string
  card_type: string
  title: string | null
  content: string
  created_at: string
}

interface SynapseCoreTabProps {
  roomId: string | null
  deviceId: string | null
  onlineDevices: Device[]
  cards: Card[]
  wsConnected: boolean
  latency: number
  isSpeaking?: boolean
}

const MODES: Record<string, {
  name: string
  primary: string
  secondary: string
  speed: number
  pulseAmp: number
  temp: string
  statusText: string
  greeting: string
}> = {
  analitico: {
    name: 'ANALÍTICO',
    primary: '#00f0ff',
    secondary: '#0077ff',
    speed: 0.004,
    pulseAmp: 0.05,
    temp: '2.4 K',
    statusText: 'ESTADO: ESTÁVEL • CLOUD WORKER SINC',
    greeting: 'Modo Analítico ativado. Vetores de inferência Cloud D1 otimizados.'
  },
  criativo: {
    name: 'CRIATIVO',
    primary: '#c084fc',
    secondary: '#f472b6',
    speed: 0.007,
    pulseAmp: 0.12,
    temp: '4.8 K',
    statusText: 'ESTADO: DIVERGENTE • NEXUS THROW ACTIVE',
    greeting: 'Modo Criativo engajado. Permitiu associações neurais e arremessos holográficos.'
  },
  alerta: {
    name: 'ALERTA / HAL',
    primary: '#ff2a2a',
    secondary: '#ff8c00',
    speed: 0.012,
    pulseAmp: 0.18,
    temp: '89.1 K',
    statusText: 'AVISO: ANOMALIA DE REDE DETECTADA',
    greeting: 'Sistemas de contenção Cloud em alerta máximo. Verifique logs do D1.'
  },
  autonomo: {
    name: 'AUTÔNOMO',
    primary: '#00ff9d',
    secondary: '#00b8ff',
    speed: 0.006,
    pulseAmp: 0.09,
    temp: '1.1 K',
    statusText: 'ESTADO: EDGE WORKER AUTO-EVOLUÇÃO',
    greeting: 'Protocolo Autônomo iniciado. Sincronização em tempo real via WebSocket.'
  }
}

export function SynapseCoreTab({ roomId, deviceId, onlineDevices, cards, wsConnected, latency, isSpeaking: propIsSpeaking }: SynapseCoreTabProps) {
  const [currentMode, setCurrentMode] = useState<string>('analitico')
  const [internalIsSpeaking, setInternalIsSpeaking] = useState<boolean>(false)
  const isSpeaking = propIsSpeaking !== undefined ? propIsSpeaking : internalIsSpeaking
  const [uptimeSeconds, setUptimeSeconds] = useState<number>(0)
  const [pulseTriggered, setPulseTriggered] = useState<boolean>(false)

  const canvasRef = useRef<HTMLCanvasElement | null>(null)

  useEffect(() => {
    const timer = setInterval(() => {
      setUptimeSeconds(prev => prev + 1)
    }, 1000)
    return () => clearInterval(timer)
  }, [])

  // Canvas Neural Animation Loop
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    let animationFrameId: number
    let width = canvas.parentElement?.clientWidth || 600
    let height = canvas.parentElement?.clientHeight || 450

    const handleResize = () => {
      if (!canvas.parentElement) return
      width = canvas.parentElement.clientWidth
      height = canvas.parentElement.clientHeight
      const dpr = window.devicePixelRatio || 1
      canvas.width = width * dpr
      canvas.height = height * dpr
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }
    handleResize()
    window.addEventListener('resize', handleResize)

    // Nodes setup
    const NUM_NODES = Math.min(130, 80 + cards.length * 5)
    const nodes: Array<{ x: number; y: number; z: number; size: number; phase: number }> = []
    const phi = Math.PI * (3 - Math.sqrt(5))
    for (let i = 0; i < NUM_NODES; i++) {
      const y = 1 - (i / (NUM_NODES - 1)) * 2
      const radius = Math.sqrt(1 - y * y)
      const theta = phi * i
      nodes.push({
        x: Math.cos(theta) * radius,
        y,
        z: Math.sin(theta) * radius,
        size: Math.random() * 1.8 + 1.2,
        phase: Math.random() * Math.PI * 2
      })
    }

    let rotationX = 0
    let rotationY = 0
    let mouseX = 0
    let mouseY = 0
    let targetMouseX = 0
    let targetMouseY = 0
    let time = 0
    let currentSpeakBoost = 1.0
    let currentPulseIntensity = cfg.pulseAmp
    let currentAlphaBoost = 0.2

    const onMouseMove = (e: MouseEvent) => {
      const rect = canvas.getBoundingClientRect()
      targetMouseX = ((e.clientX - rect.left) / rect.width - 0.5) * 2
      targetMouseY = ((e.clientY - rect.top) / rect.height - 0.5) * 2
    }
    canvas.addEventListener('mousemove', onMouseMove)

    const hexToRgba = (hex: string, alpha: number) => {
      const r = parseInt(hex.slice(1, 3), 16)
      const g = parseInt(hex.slice(3, 5), 16)
      const b = parseInt(hex.slice(5, 7), 16)
      return `rgba(${r}, ${g}, ${b}, ${alpha})`
    }

    const render = () => {
      const cfg = MODES[currentMode] || MODES.analitico
      time += 0.025

      mouseX += (targetMouseX - mouseX) * 0.05
      mouseY += (targetMouseY - mouseY) * 0.05

      // Target values for lerp transition
      const targetBoost = (isSpeaking || pulseTriggered) ? 2.8 : 1.0
      const targetPulse = (isSpeaking || pulseTriggered) ? 0.22 : cfg.pulseAmp
      const targetAlpha = (isSpeaking || pulseTriggered) ? 0.48 : 0.2

      // Smooth interpolation (lerp)
      currentSpeakBoost += (targetBoost - currentSpeakBoost) * 0.08
      currentPulseIntensity += (targetPulse - currentPulseIntensity) * 0.08
      currentAlphaBoost += (targetAlpha - currentAlphaBoost) * 0.08

      rotationY += cfg.speed * currentSpeakBoost + mouseX * 0.015
      rotationX = mouseY * 0.4 + Math.sin(time * 0.2) * 0.1

      ctx.clearRect(0, 0, width, height)

      const cx = width / 2
      const cy = height / 2
      const baseRadius = Math.min(width, height) * 0.32
      const pulseSpeed = (isSpeaking || pulseTriggered) ? 9 : 2
      const pulse = 1 + Math.sin(time * pulseSpeed) * currentPulseIntensity
      const sphereRadius = baseRadius * pulse

      // Aura
      const coreGrad = ctx.createRadialGradient(cx, cy, 0, cx, cy, sphereRadius * 1.5)
      coreGrad.addColorStop(0, hexToRgba(cfg.primary, currentAlphaBoost))
      coreGrad.addColorStop(0.5, hexToRgba(cfg.secondary, 0.08))
      coreGrad.addColorStop(1, 'transparent')
      ctx.fillStyle = coreGrad
      ctx.beginPath()
      ctx.arc(cx, cy, sphereRadius * 1.5, 0, Math.PI * 2)
      ctx.fill()

      // Rings
      ctx.save()
      ctx.translate(cx, cy)
      ctx.rotate(time * 0.15)
      ctx.strokeStyle = hexToRgba(cfg.primary, 0.3)
      ctx.lineWidth = 1
      ctx.setLineDash([8, 12, 2, 12])
      ctx.beginPath()
      ctx.arc(0, 0, baseRadius * 1.35, 0, Math.PI * 2)
      ctx.stroke()

      ctx.rotate(-time * 0.35)
      ctx.setLineDash([])
      ctx.strokeStyle = hexToRgba(cfg.primary, 0.5)
      ctx.lineWidth = 2
      for (let i = 0; i < 3; i++) {
        ctx.beginPath()
        ctx.arc(0, 0, baseRadius * 1.2, i * ((Math.PI * 2) / 3), i * ((Math.PI * 2) / 3) + 0.9)
        ctx.stroke()
      }
      ctx.restore()

      // Nodes projection
      const cosY = Math.cos(rotationY)
      const sinY = Math.sin(rotationY)
      const cosX = Math.cos(rotationX)
      const sinX = Math.sin(rotationX)

      const projected = nodes.map(n => {
        const x1 = n.x * cosY - n.z * sinY
        const z1 = n.z * cosY + n.x * sinY
        const y2 = n.y * cosX - z1 * sinX
        const z2 = z1 * cosX + n.y * sinX
        const fov = 3.2
        const scale = fov / (fov + z2)
        return {
          x: cx + x1 * sphereRadius * scale,
          y: cy + y2 * sphereRadius * scale,
          z: z2,
          scale,
          size: n.size,
          phase: n.phase
        }
      })

      // Synapse connections
      const maxDist = baseRadius * 0.45
      ctx.lineWidth = 0.9
      for (let i = 0; i < projected.length; i++) {
        const a = projected[i]
        for (let j = i + 1; j < projected.length; j++) {
          const b = projected[j]
          const dx = a.x - b.x
          const dy = a.y - b.y
          const dist = Math.sqrt(dx * dx + dy * dy)
          if (dist < maxDist) {
            const depthAlpha = Math.max(0.05, 1 - (a.z + b.z + 2) / 4)
            const distAlpha = 1 - dist / maxDist
            const alpha = depthAlpha * distAlpha * 0.6
            ctx.strokeStyle = hexToRgba(cfg.primary, alpha)
            ctx.beginPath()
            ctx.moveTo(a.x, a.y)
            ctx.lineTo(b.x, b.y)
            ctx.stroke()
          }
        }
      }

      // Draw nodes
      projected.sort((a, b) => b.z - a.z)
      for (const p of projected) {
        const alpha = Math.max(0.2, 1 - (p.z + 1) / 2.2)
        const r = p.size * p.scale * (1 + Math.sin(time * 3 + p.phase) * 0.2)
        ctx.fillStyle = hexToRgba(cfg.primary, alpha)
        ctx.beginPath()
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2)
        ctx.fill()
      }

      // Core center iris
      ctx.fillStyle = hexToRgba(cfg.primary, (isSpeaking || pulseTriggered) ? 0.95 : 0.8)
      ctx.shadowColor = cfg.primary
      ctx.shadowBlur = 25
      ctx.beginPath()
      ctx.arc(cx, cy, (isSpeaking || pulseTriggered) ? 10 + Math.sin(time * 15) * 4 : 7, 0, Math.PI * 2)
      ctx.fill()
      ctx.shadowBlur = 0

      animationFrameId = requestAnimationFrame(render)
    }

    render()

    return () => {
      window.removeEventListener('resize', handleResize)
      canvas.removeEventListener('mousemove', onMouseMove)
      cancelAnimationFrame(animationFrameId)
    }
  }, [currentMode, isSpeaking, pulseTriggered, cards.length])

  const formatUptime = (secs: number) => {
    const hrs = String(Math.floor(secs / 3600)).padStart(2, '0')
    const mins = String(Math.floor((secs % 3600) / 60)).padStart(2, '0')
    const s = String(secs % 60).padStart(2, '0')
    return `${hrs}:${mins}:${s}`
  }

  const cfg = MODES[currentMode] || MODES.analitico

  return (
    <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-5 p-4 max-w-[1800px] w-full mx-auto relative z-10 font-mono">
      {/* LEFT COLUMN: Real Telemetry & Active Devices */}
      <aside className="lg:col-span-3 flex flex-col gap-4">
        {/* Cloud & WS Status */}
        <div className="hud-panel rounded-2xl p-5 flex flex-col gap-3 border border-cyan-500/30 shadow-[0_0_20px_rgba(6,182,212,0.08)]">
          <div className="flex items-center justify-between border-b border-cyan-500/20 pb-3">
            <div className="flex items-center gap-2">
              <Shield className="w-4 h-4 text-cyan-400" />
              <h2 className="text-xs font-bold uppercase tracking-widest text-cyan-400 font-hud">Status Cloud &amp; Edge</h2>
            </div>
            <span className={`text-[10px] font-bold px-2 py-0.5 rounded border ${wsConnected ? 'text-emerald-400 bg-emerald-950/60 border-emerald-500/30' : 'text-rose-400 bg-rose-950/60 border-rose-500/30'}`}>
              {wsConnected ? 'CONECTADO' : 'OFFLINE'}
            </span>
          </div>

          <div className="space-y-3 text-xs">
            <div className="flex justify-between items-center bg-cyan-950/20 p-2.5 rounded-xl border border-cyan-500/10">
              <span className="text-slate-400">Latência WebSocket (Ping)</span>
              <span className="text-cyan-300 font-bold">{latency} ms</span>
            </div>
            <div className="flex justify-between items-center bg-cyan-950/20 p-2.5 rounded-xl border border-cyan-500/10">
              <span className="text-slate-400">Dispositivos Na Sala</span>
              <span className="text-cyan-300 font-bold">{onlineDevices.length} Online</span>
            </div>
            <div className="flex justify-between items-center bg-cyan-950/20 p-2.5 rounded-xl border border-cyan-500/10">
              <span className="text-slate-400">Cards Sincronizados (D1)</span>
              <span className="text-cyan-300 font-bold">{cards.length} Artefatos</span>
            </div>
            <div className="flex justify-between items-center bg-cyan-950/20 p-2.5 rounded-xl border border-cyan-500/10">
              <span className="text-slate-400">Sala ID (UUID)</span>
              <span className="text-cyan-300 font-bold">{roomId ? roomId.slice(0, 8) + '...' : 'N/A'}</span>
            </div>
          </div>
        </div>

        {/* Cognitive Modes Selector */}
        <div className="hud-panel rounded-2xl p-5 flex flex-col gap-3 border border-cyan-500/30 shadow-[0_0_20px_rgba(6,182,212,0.08)]">
          <div className="flex items-center justify-between border-b border-cyan-500/20 pb-3">
            <h2 className="text-xs font-bold uppercase tracking-widest text-cyan-400 font-hud">Modo Cognitivo AGI</h2>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {Object.keys(MODES).map((modeKey) => {
              const active = currentMode === modeKey
              return (
                <button
                  key={modeKey}
                  onClick={() => setCurrentMode(modeKey)}
                  className={`px-3 py-2.5 rounded-xl text-[10px] font-bold uppercase tracking-wider transition-all border font-hud ${
                    active
                      ? 'bg-gradient-to-r from-cyan-500 to-blue-600 border-cyan-400 text-white shadow-lg shadow-cyan-500/25'
                      : 'bg-[#050c14] border-cyan-500/20 text-slate-400 hover:text-white hover:border-cyan-500/40'
                  }`}
                >
                  {MODES[modeKey].name}
                </button>
              )
            })}
          </div>
        </div>
      </aside>

      {/* CENTER COLUMN: Interactive 3D Neural Core & Metrics */}
      <section className="lg:col-span-6 flex flex-col gap-4">
        <div className="hud-panel rounded-2xl relative flex-1 min-h-[420px] sm:min-h-[480px] lg:min-h-[540px] overflow-hidden flex flex-col items-center justify-center border border-cyan-500/30 shadow-[0_0_30px_rgba(6,182,212,0.1)]">
          {/* Canvas HUD Header */}
          <div className="absolute top-4 left-4 right-4 flex justify-between items-start pointer-events-none z-10 text-[11px]">
            <div>
              <div className="text-cyan-400 font-bold tracking-wider font-hud flex items-center gap-2">
                <Sparkles className="w-4 h-4" /> NÚCLEO SINÁPTICO 3D // CLOUD AETHER
              </div>
              <div className="text-slate-300 font-mono mt-0.5">{cfg.statusText}</div>
            </div>
            <div className="text-right font-mono">
              <div>NÓS QUÂNTICOS: <span className="text-white font-bold">{80 + cards.length * 5}</span></div>
              <div>TEMP NÚCLEO: <span className="text-white font-bold">{cfg.temp}</span></div>
            </div>
          </div>

          <canvas ref={canvasRef} className="w-full h-full block cursor-crosshair"></canvas>

          {/* Voice Spectrogram footer */}
          <div className="absolute bottom-4 left-1/2 -translate-x-1/2 flex flex-col items-center gap-1.5 pointer-events-none z-10 w-full px-6">
            <div className="flex items-center justify-center gap-1 h-10 w-full max-w-xs">
              {Array.from({ length: 28 }).map((_, i) => {
                const heightVal = (isSpeaking || pulseTriggered) ? Math.floor(6 + Math.random() * 32) : Math.floor(3 + Math.sin(Date.now() * 0.005 + i * 0.4) * 3)
                return (
                  <div
                    key={i}
                    className="w-1 bg-cyan-400 rounded-full shadow-[0_0_8px_#22d3ee] transition-all duration-75"
                    style={{ height: `${heightVal}px` }}
                  ></div>
                )
              })}
            </div>
            <div className="font-mono text-[9px] tracking-[0.25em] text-cyan-300 uppercase">
              {(isSpeaking || pulseTriggered) ? 'Pulso Sináptico Ativo • Sincronizando D1 & WebSocket...' : 'Canal de Áudio Neural • Standby Cloud'}
            </div>
          </div>
        </div>

        {/* Bottom Metrics Bar */}
        <div className="grid grid-cols-3 gap-3">
          <div className="hud-panel rounded-2xl p-4 text-center border border-cyan-500/30">
            <div className="text-[10px] text-slate-400 uppercase tracking-wider font-hud">Sala Ativa Nexus</div>
            <div className="text-sm font-bold text-cyan-300 font-mono truncate mt-1">{roomId || 'N/A'}</div>
          </div>
          <div className="hud-panel rounded-2xl p-4 text-center border border-cyan-500/30">
            <div className="text-[10px] text-slate-400 uppercase tracking-wider font-hud">Device ID Local</div>
            <div className="text-sm font-bold text-cyan-300 font-mono truncate mt-1">{deviceId || 'N/A'}</div>
          </div>
          <div className="hud-panel rounded-2xl p-4 text-center border border-cyan-500/30">
            <div className="text-[10px] text-slate-400 uppercase tracking-wider font-hud">Uptime do Núcleo</div>
            <div className="text-sm font-bold text-cyan-300 font-mono mt-1">{formatUptime(uptimeSeconds)}</div>
          </div>
        </div>
      </section>

      {/* RIGHT COLUMN: Real Online Devices & Cards Feed */}
      <aside className="lg:col-span-3 flex flex-col gap-4">
        <div className="hud-panel rounded-2xl flex flex-col h-[480px] lg:h-full lg:min-h-[620px] overflow-hidden border border-cyan-500/30 shadow-[0_0_20px_rgba(6,182,212,0.08)]">
          <div className="px-4 py-3.5 border-b border-cyan-500/20 flex items-center justify-between bg-black/30">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-cyan-400 animate-ping"></span>
              <h2 className="text-xs font-bold uppercase tracking-widest text-cyan-400 font-hud">Núcleo Sináptico 3D</h2>
            </div>
            {isSpeaking && (
              <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-cyan-500/20 border border-cyan-400/40 text-[10px] text-cyan-300 font-bold animate-pulse">
                <Sparkles className="w-3 h-3 text-cyan-400" /> VOZ ATIVA // FALANDO
              </div>
            )}
            <span className="text-[10px] text-cyan-300 font-mono">{onlineDevices.length} Online</span>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-3 text-xs font-mono">
            <div className="text-[10px] text-cyan-400 uppercase font-bold tracking-wider mb-1">Dispositivos Pareados:</div>
            {onlineDevices.map((dev, idx) => (
              <div key={`${dev.deviceId}-${idx}`} className="bg-cyan-950/30 border border-cyan-500/20 rounded-xl p-3 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-white">{dev.name}</span>
                  <span className="text-[10px] px-2 py-0.5 rounded bg-cyan-500/20 text-cyan-300">{dev.deviceType}</span>
                </div>
                <div className="text-[10px] text-slate-400 truncate">ID: {dev.deviceId}</div>
              </div>
            ))}

            <div className="text-[10px] text-cyan-400 uppercase font-bold tracking-wider mt-4 mb-1">Últimos Cards no Deck D1:</div>
            {cards.slice(0, 3).map((c, idx) => (
              <div key={`${c.id}-${idx}`} className="bg-cyan-950/20 border border-cyan-500/20 rounded-xl p-3 space-y-1">
                <div className="font-bold text-white truncate">{c.title || c.card_type}</div>
                <div className="text-[10px] text-slate-400 truncate">Por: {c.sender_name}</div>
              </div>
            ))}
          </div>

          <div className="p-4 border-t border-cyan-500/20 bg-black/40 text-center">
            <button
              onClick={() => {
                setPulseTriggered(true)
                setTimeout(() => setPulseTriggered(false), 2500)
              }}
              className="w-full py-2.5 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-white text-xs font-semibold font-hud tracking-wider shadow-lg shadow-cyan-500/25 transition flex items-center justify-center gap-2"
            >
              <Zap className="w-4 h-4" /> DISPARAR PULSO SINÁPTICO
            </button>
          </div>
        </div>
      </aside>
    </div>
  )
}

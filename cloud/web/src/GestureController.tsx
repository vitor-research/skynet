import React, { useState, useEffect, useRef } from 'react'
import { Camera, CameraOff, Volume2, VolumeX, Sliders, Hand, X, HelpCircle, AlertTriangle, Target, Minimize2, Maximize2 } from 'lucide-react'

declare global {
  interface Window {
    Hands: any;
    Tone: any;
  }
}

export type GestureActionType = 
  | 'hover'
  | 'pinch_hold_start'
  | 'pinch_hold_end'
  | 'swap'
  | 'swipe_left'
  | 'swipe_right'
  | 'palm_spread'
  | 'edge_throw';

export interface GestureActionEvent {
  type: GestureActionType;
  x: number;
  y: number;
  cardIndex?: number | null;
  targetCardIndex?: number | null;
  distance?: number;
}

interface GestureControllerProps {
  cards: any[];
  onSwapCards: (idxA: number, idxB: number) => void;
  isOpen: boolean;
  onClose: () => void;
  onGestureAction?: (event: GestureActionEvent) => void;
  forceActive?: boolean;
}

const HAND_CONNECTIONS = [
  [0,1],[1,2],[2,3],[3,4],
  [0,5],[5,6],[6,7],[7,8],
  [5,9],[9,10],[10,11],[11,12],
  [9,13],[13,14],[14,15],[15,16],
  [13,17],[17,18],[18,19],[19,20],
  [0,17]
]

export function GestureController({ cards, onSwapCards, isOpen, onClose, onGestureAction, forceActive }: GestureControllerProps) {
  const [cameraActive, setCameraActive] = useState(false)

  // Sincroniza forceActive (ativado/desativado pelo modelo) com a câmera e reconhecimento
  useEffect(() => {
    if (forceActive !== undefined) {
      if (forceActive && !cameraActive) {
        startCamera()
      } else if (!forceActive && cameraActive) {
        stopCamera()
      }
    }
  }, [forceActive])
  const [soundEnabled, setSoundEnabled] = useState(true)
  const [fps, setFps] = useState(0)
  const [statusText, setStatusText] = useState('Aguardando ativação')
  const [statusColor, setStatusColor] = useState('bg-slate-500')
  const [statusPulse, setStatusPulse] = useState(false)
  const [handCoords, setHandCoords] = useState({ x: 0, y: 0 })
  const [isMinimized, setIsMinimized] = useState(false)

  // Configurações requisitadas: holdDurationMs = 150, pinchThreshold = 0.300
  const [emaAlpha, setEmaAlpha] = useState(0.25)
  const [pinchThreshold, setPinchThreshold] = useState(0.350)
  const [holdDurationMs, setHoldDurationMs] = useState(150)
  const [pinchValue, setPinchValue] = useState(0)
  const [swipeDeltaX, setSwipeDeltaX] = useState(0)
  const [spreadRatio, setSpreadRatio] = useState(0)
  const [isNearEdgeState, setIsNearEdgeState] = useState(false)
  const [isHolding, setIsHolding] = useState(false)
  const [selectedCardIdx, setSelectedCardIdx] = useState<number | null>(null)
  const [permissionError, setPermissionError] = useState<{ title: string; message: string } | null>(null)
  const [activeMockButton, setActiveMockButton] = useState<string | null>(null)

  const triggerMock = (type: string, sound: 'click' | 'lock' | 'throw', statusMsg: string, color: string, actionType: any) => {
    setActiveMockButton(type)
    playTone(sound === 'lock' ? 'E5' : sound === 'throw' ? 'G5' : 'C5', '16n', sound)
    emitGestureAction({ type: actionType, x: 200, y: 200, cardIndex: 0 })
    setStatus(statusMsg, color, true, 4000)

    setTimeout(() => {
      setActiveMockButton((current) => (current === type ? null : current))
    }, 1000)
  }

  const videoRef = useRef<HTMLVideoElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const videoStreamRef = useRef<MediaStream | null>(null)
  const handsModelRef = useRef<any>(null)
  const rafIdRef = useRef<number | null>(null)
  const synthRef = useRef<any>(null)
  const audioCtxRef = useRef<AudioContext | null>(null)

  const smoothXRef = useRef(window.innerWidth / 2)
  const smoothYRef = useRef(window.innerHeight / 2)
  const hasInitPointRef = useRef(false)
  const pinchStartRef = useRef<number | null>(null)
  const releaseStartRef = useRef<number | null>(null)
  const isHoldingRef = useRef<boolean>(false)
  const frameCountRef = useRef(0)
  const fpsTimeRef = useRef(performance.now())

  // Detecção de gestos adicionais (Swipe e Palm Spread)
  const lastPalmPositionsRef = useRef<{ x: number; time: number }[]>([])
  const lastSpreadCheckRef = useRef(0)
  const lastHandDetectedTimeRef = useRef<number>(0)
  const lastSwipeTimeRef = useRef<number>(0)
  const statusTimeoutRef = useRef<any>(null)

  // Cursor virtual global no viewport inteiro
  const cursorRingRef = useRef<HTMLDivElement | null>(null)
  const cursorProgressRef = useRef<SVGCircleElement | null>(null)
  const cursorDotRef = useRef<HTMLDivElement | null>(null)
  const CIRCUMFERENCE = 2 * Math.PI * 24

  // Web Audio API Procedural Synth (Fallback robusto ao Tone.js)
  const playProceduralSound = (type: 'click' | 'lock' | 'throw' | 'confirm') => {
    if (!soundEnabled) return
    try {
      if (!audioCtxRef.current) {
        const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext
        if (AudioContextClass) {
          audioCtxRef.current = new AudioContextClass()
        }
      }
      const ctx = audioCtxRef.current
      if (!ctx) return
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {})
      }

      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.connect(gain)
      gain.connect(ctx.destination)

      const now = ctx.currentTime

      if (type === 'click') {
        osc.type = 'sine'
        osc.frequency.setValueAtTime(600, now)
        osc.frequency.exponentialRampToValueAtTime(300, now + 0.05)
        gain.gain.setValueAtTime(0.64, now)
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05)
        osc.start(now)
        osc.stop(now + 0.05)
      } else if (type === 'lock') {
        osc.type = 'triangle'
        osc.frequency.setValueAtTime(440, now)
        osc.frequency.setValueAtTime(880, now + 0.08)
        gain.gain.setValueAtTime(0.96, now)
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2)
        osc.start(now)
        osc.stop(now + 0.2)
      } else if (type === 'confirm') {
        osc.type = 'sine'
        osc.frequency.setValueAtTime(523.25, now) // C5
        osc.frequency.setValueAtTime(659.25, now + 0.08) // E5
        osc.frequency.setValueAtTime(783.99, now + 0.16) // G5
        gain.gain.setValueAtTime(0.8, now)
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3)
        osc.start(now)
        osc.stop(now + 0.3)
      } else if (type === 'throw') {
        osc.type = 'sawtooth'
        osc.frequency.setValueAtTime(300, now)
        osc.frequency.exponentialRampToValueAtTime(150, now + 0.25)
        gain.gain.setValueAtTime(0.15, now)
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25)
        osc.start(now)
        osc.stop(now + 0.25)
      }
    } catch (e) {
      // Ignore audio failure
    }
  }

  const playTone = (note = 'C5', duration = '16n', soundType: 'click' | 'lock' | 'throw' | 'confirm' = 'click') => {
    playProceduralSound(soundType)
    if (!soundEnabled || typeof window.Tone === 'undefined') return
    try {
      if (!synthRef.current) {
        synthRef.current = new window.Tone.Synth({
          oscillator: { type: 'sine' },
          envelope: { attack: 0.01, decay: 0.12, sustain: 0, release: 0.1 }
        }).toDestination()
        synthRef.current.volume.value = 6
      }
      if (window.Tone.context.state !== 'running') {
        window.Tone.start()
      }
      synthRef.current.triggerAttackRelease(note, duration)
    } catch (e) {
      // Ignora erro de áudio Tone
    }
  }

  const emitGestureAction = (eventData: GestureActionEvent) => {
    if (onGestureAction) {
      onGestureAction(eventData)
    }
    try {
      const customEvt = new CustomEvent('skynet_gesture_action', { detail: eventData })
      window.dispatchEvent(customEvt)
      const shellEvt = new CustomEvent('skynet:gesture', { detail: eventData })
      window.dispatchEvent(shellEvt)
    } catch (e) {
      // Ignore dispatch errors
    }
  }

  const setStatus = (text: string, color: string, pulse = false, persistMs = 0) => {
    if (statusTimeoutRef.current) {
      clearTimeout(statusTimeoutRef.current)
      statusTimeoutRef.current = null
    }

    setStatusText(text)
    setStatusColor(color)
    setStatusPulse(pulse)

    if (persistMs > 0) {
      statusTimeoutRef.current = setTimeout(() => {
        setStatusText('Câmera Ativa')
        setStatusColor('bg-emerald-400')
        setStatusPulse(false)
      }, persistMs)
    }
  }

  const findCardAtPoint = (x: number, y: number) => {
    const cardEls = document.querySelectorAll('.nexus-grid-card')
    for (let i = 0; i < cardEls.length; i++) {
      const rect = cardEls[i].getBoundingClientRect()
      if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) {
        return i
      }
    }
    return null
  }

  const updateCardHighlights = (hoveredIdx: number | null, heldIdx: number | null) => {
    const cardEls = document.querySelectorAll('.nexus-grid-card')
    cardEls.forEach((el, idx) => {
      const htmlEl = el as HTMLElement
      if (idx === heldIdx) {
        htmlEl.style.borderColor = '#facc15'
        htmlEl.style.boxShadow = '0 0 25px rgba(250, 204, 21, 0.6)'
        htmlEl.style.transform = 'scale(1.03)'
      } else if (idx === hoveredIdx) {
        htmlEl.style.borderColor = '#06b6d4'
        htmlEl.style.boxShadow = '0 0 18px rgba(6, 182, 212, 0.4)'
        htmlEl.style.transform = 'scale(1.01)'
      } else {
        htmlEl.style.borderColor = ''
        htmlEl.style.boxShadow = ''
        htmlEl.style.transform = ''
      }
    })
  }

  const drawHandLandmarks = (ctx: CanvasRenderingContext2D, landmarks: any[], isHoldingActive: boolean, isPinchingActive: boolean) => {
    const w = canvasRef.current?.width || 640
    const h = canvasRef.current?.height || 480

    ctx.clearRect(0, 0, w, h)
    ctx.strokeStyle = 'rgba(6, 182, 212, 0.85)'
    ctx.lineWidth = 2.5
    for (const [start, end] of HAND_CONNECTIONS) {
      const p1 = landmarks[start]
      const p2 = landmarks[end]
      ctx.beginPath()
      ctx.moveTo((1 - p1.x) * w, p1.y * h)
      ctx.lineTo((1 - p2.x) * w, p2.y * h)
      ctx.stroke()
    }

    landmarks.forEach((pt: any, idx: number) => {
      const isPinchTip = idx === 4 || idx === 8
      ctx.beginPath()
      ctx.arc((1 - pt.x) * w, pt.y * h, isPinchTip ? 6.5 : 3.5, 0, 2 * Math.PI)
      ctx.fillStyle = isPinchTip ? (isHoldingActive ? '#facc15' : '#06b6d4') : '#e2e8f0'
      ctx.fill()
      ctx.strokeStyle = '#030712'
      ctx.lineWidth = 1.5
      ctx.stroke()
    })

    const thumb = landmarks[4]
    const index = landmarks[8]
    ctx.beginPath()
    ctx.moveTo((1 - thumb.x) * w, thumb.y * h)
    ctx.lineTo((1 - index.x) * w, index.y * h)
    ctx.strokeStyle = isHoldingActive ? '#facc15' : (isPinchingActive ? '#22d3ee' : 'rgba(255,255,255,0.4)')
    ctx.lineWidth = isHoldingActive ? 3.5 : 2
    ctx.stroke()
  }

  // Referências para tolerância a falhas de rastreamento (Grace Period)
  const lastHandSeenTimeRef = useRef(performance.now())
  const GRACE_PERIOD_MS = 1000 // Mantém estado por 1 segundo caso a mão suma brevemente
  const missingFramesCountRef = useRef(0)
  const smoothPinchRef = useRef<number | null>(null)

  const handleHandResults = (results: any) => {
    const video = videoRef.current
    const canvas = canvasRef.current
    if (!video || !canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
      canvas.width = video.videoWidth || 640
      canvas.height = video.videoHeight || 480
    }

    // Desenho no canvas offscreen ou no painel visível
    ctx.save()
    ctx.scale(-1, 1)
    ctx.drawImage(video, -canvas.width, 0, canvas.width, canvas.height)
    ctx.restore()

    const now = performance.now()
    frameCountRef.current++
    if (now - fpsTimeRef.current >= 500) {
      setFps(Math.round((frameCountRef.current * 1000) / (now - fpsTimeRef.current)))
      frameCountRef.current = 0
      fpsTimeRef.current = now
    }

    if (!results.multiHandLandmarks || results.multiHandLandmarks.length === 0) {
      missingFramesCountRef.current++
      // Tolerância a falhas (Grace Period): ignora até 30 frames perdidos consecutivos (ou 1000ms) mantendo o último estado
      if (now - lastHandSeenTimeRef.current < GRACE_PERIOD_MS && missingFramesCountRef.current < 30) {
        return
      }

      if (cursorRingRef.current) cursorRingRef.current.style.opacity = '0'
      setPinchValue(0)
      pinchStartRef.current = null
      setIsHolding(false)
      setSelectedCardIdx(null)
      updateCardHighlights(null, null)
      setStatus('Câmera Ativa • Mostre sua mão', 'bg-emerald-400', true)
      return
    }

    missingFramesCountRef.current = 0
    lastHandSeenTimeRef.current = now
    if (cursorRingRef.current) cursorRingRef.current.style.opacity = '1'

    const landmarks = results.multiHandLandmarks[0]
    const thumb = landmarks[4]
    const index = landmarks[8]
    const wrist = landmarks[0]
    const middleMcp = landmarks[9]

    const palmSize = Math.hypot(middleMcp.x - wrist.x, middleMcp.y - wrist.y) || 0.2
    const absoluteDist = Math.hypot(thumb.x - index.x, thumb.y - index.y)
    const rawNormalizedDist = absoluteDist / palmSize

    // Suavização EMA na distância da pinça (alpha = 0.5 para maior agilidade)
    if (smoothPinchRef.current === null) {
      smoothPinchRef.current = rawNormalizedDist
    } else {
      smoothPinchRef.current = smoothPinchRef.current + 0.5 * (rawNormalizedDist - smoothPinchRef.current)
    }
    const normalizedDist = smoothPinchRef.current

    setPinchValue(normalizedDist)

    const isHolding = isHoldingRef.current
    const isPinchRaw = normalizedDist < pinchThreshold
    const pinchElapsed = pinchStartRef.current !== null ? (now - pinchStartRef.current) : 0

    const rawX = (1 - (thumb.x + index.x) / 2) * window.innerWidth
    const rawY = ((thumb.y + index.y) / 2) * window.innerHeight

    if (!hasInitPointRef.current) {
      smoothXRef.current = rawX
      smoothYRef.current = rawY
      hasInitPointRef.current = true
    } else {
      smoothXRef.current = smoothXRef.current + 0.5 * (rawX - smoothXRef.current)
      smoothYRef.current = smoothYRef.current + 0.5 * (rawY - smoothYRef.current)
    }

    const curX = Math.round(smoothXRef.current)
    const curY = Math.round(smoothYRef.current)
    setHandCoords({ x: curX, y: curY })

    if (cursorRingRef.current) {
      cursorRingRef.current.style.transform = `translate3d(${curX}px, ${curY}px, 0)`
    }

    // Detecção de gestos adicionais: Swipe & Palm Spread (requer estabilização de 1.2s após a mão ser detectada pela primeira vez)
    const timeSinceFirstDetect = now - lastHandDetectedTimeRef.current
    if (timeSinceFirstDetect < 1200) {
      // Mão recém detectada, ignorar gestos complexos (swipe e palm spread) até estabilizar
      lastHandDetectedTimeRef.current = lastHandDetectedTimeRef.current || now
      return
    }

    const palmPositions = lastPalmPositionsRef.current
    palmPositions.push({ x: curX, time: now })
    if (palmPositions.length > 8) palmPositions.shift()

    let currentDeltaX = 0
    if (palmPositions.length >= 3 && now - lastSwipeTimeRef.current > 500) {
      currentDeltaX = palmPositions[palmPositions.length - 1].x - palmPositions[0].x
      setSwipeDeltaX(currentDeltaX)
      if (currentDeltaX > 500) {
        lastSwipeTimeRef.current = now
        playProceduralSound('confirm')
        playTone('E5', '16n', 'confirm')
        emitGestureAction({ type: 'swipe_right', x: curX, y: curY })
        setStatus('Gesto: Swipe Right', 'bg-cyan-400', true, 4000)
        lastPalmPositionsRef.current = []
      } else if (currentDeltaX < -500) {
        lastSwipeTimeRef.current = now
        playProceduralSound('confirm')
        playTone('E5', '16n', 'confirm')
        emitGestureAction({ type: 'swipe_left', x: curX, y: curY })
        setStatus('Gesto: Swipe Left', 'bg-cyan-400', true, 4000)
        lastPalmPositionsRef.current = []
      }
    }

    // Palm Spread (abertura de mão - ativado quando spreadRatio > 11)
    if (now - lastSpreadCheckRef.current > 1200) {
      const fingerTips = [4, 8, 12, 16, 20]
      let spreadSum = 0
      for (let i = 0; i < fingerTips.length; i++) {
        for (let j = i + 1; j < fingerTips.length; j++) {
          const ptA = landmarks[fingerTips[i]]
          const ptB = landmarks[fingerTips[j]]
          spreadSum += Math.hypot(ptA.x - ptB.x, ptA.y - ptB.y)
        }
      }
      const currentSpreadRatio = spreadSum / palmSize
      setSpreadRatio(currentSpreadRatio)
      if (currentSpreadRatio > 11) {
        const hoveredCard = findCardAtPoint(curX, curY)
        playProceduralSound('confirm')
        playTone('E5', '16n', 'confirm')
        emitGestureAction({ type: 'palm_spread', x: curX, y: curY, cardIndex: hoveredCard })
        setStatus('Gesto: Palm Spread (Mão Aberta)', 'bg-emerald-400', true, 4000)
        lastSpreadCheckRef.current = now
      }
    }

    // Navegação / Rolagem nas bordas e detecção de Edge Throw (Nexus-Throw - margem ampliada)
    const margin = 120
    const scrollSpeed = 16
    let isNearEdge = false
    if (curY < margin || curY > window.innerHeight - margin || curX < margin || curX > window.innerWidth - margin) {
      isNearEdge = true
    }
    setIsNearEdgeState(isNearEdge)

    const thresholdVal = pinchThreshold
    const hysteresisOffset = 0.08
    // Histerese robusta baseada no estado anterior (isHolding ou se já estava pinçando)
    const wasPinched = isHolding || pinchStartRef.current !== null
    const effectiveThreshold = wasPinched ? (thresholdVal + hysteresisOffset) : thresholdVal
    const isPinchStable = normalizedDist < effectiveThreshold

    const hovered = findCardAtPoint(curX, curY)
    updateCardHighlights(hovered, selectedCardIdx)
    drawHandLandmarks(ctx, landmarks, isHolding, isPinchStable)

    emitGestureAction({ type: 'hover', x: curX, y: curY, cardIndex: hovered })

    if (isPinchStable) {
      releaseStartRef.current = null
      if (!isHolding) {
        if (pinchStartRef.current === null) pinchStartRef.current = now
        const elapsed = now - pinchStartRef.current
        const progress = Math.min(1, elapsed / holdDurationMs)

        if (cursorProgressRef.current) {
          cursorProgressRef.current.style.strokeDashoffset = (CIRCUMFERENCE * (1 - progress)).toFixed(2)
          cursorProgressRef.current.setAttribute('stroke', '#06b6d4')
        }
        if (cursorDotRef.current) {
          cursorDotRef.current.className = 'w-3.5 h-3.5 rounded-full bg-cyan-400 shadow-[0_0_14px_#06b6d4] scale-125 transition-all'
        }

        if (elapsed >= holdDurationMs && !isHolding) {
          isHoldingRef.current = true
          setIsHolding(true)
          pinchStartRef.current = null
          playTone('E5', '16n', 'lock')
          emitGestureAction({ type: 'pinch_hold_start', x: curX, y: curY, cardIndex: hovered })

          if (hovered !== null && hovered < cards.length) {
            setSelectedCardIdx(hovered)
            setStatus(`Segurando: #${hovered + 1}`, 'bg-yellow-400', true)
            if (cursorProgressRef.current) cursorProgressRef.current.setAttribute('stroke', '#facc15')
            if (cursorDotRef.current) cursorDotRef.current.className = 'w-4 h-4 rounded-full bg-yellow-400 shadow-[0_0_16px_#facc15]'
          } else {
            setStatus('Pinça ativa', 'bg-cyan-400', true)
          }
        } else if (!isHolding) {
          setStatus('Confirmando pinça...', 'bg-cyan-400', true)
        }
      } else {
        if (cursorProgressRef.current) cursorProgressRef.current.style.strokeDashoffset = '0'
      }
    } else {
      pinchStartRef.current = null
      if (isHolding) {
        if (releaseStartRef.current === null) releaseStartRef.current = now
        if (now - releaseStartRef.current >= 120) {
          emitGestureAction({ type: 'pinch_hold_end', x: curX, y: curY, cardIndex: selectedCardIdx })

          // Edge Throw para o NEXUS-THROW se soltou perto da borda segurando um card
          if (isNearEdge && selectedCardIdx !== null) {
            playTone('G5', '12n', 'throw')
            emitGestureAction({ type: 'edge_throw', x: curX, y: curY, cardIndex: selectedCardIdx })
            setStatus(`Card Arremessado para o Nexus!`, 'bg-purple-500', true)
          } else if (selectedCardIdx !== null && hovered !== null && selectedCardIdx !== hovered) {
            onSwapCards(selectedCardIdx, hovered)
            playTone('G5', '12n', 'confirm')
            emitGestureAction({ type: 'swap', x: curX, y: curY, cardIndex: selectedCardIdx, targetCardIndex: hovered })
          }

          isHoldingRef.current = false
          setIsHolding(false)
          setSelectedCardIdx(null)
          releaseStartRef.current = null
          if (cursorProgressRef.current) cursorProgressRef.current.style.strokeDashoffset = CIRCUMFERENCE.toString()
          if (cursorDotRef.current) cursorDotRef.current.className = 'w-3.5 h-3.5 rounded-full bg-cyan-400 shadow-[0_0_14px_#06b6d4] transition-all'
          setStatus('Câmera Ativa', 'bg-emerald-400', false)
        }
      } else {
        if (cursorProgressRef.current) cursorProgressRef.current.style.strokeDashoffset = CIRCUMFERENCE.toString()
        if (cursorDotRef.current) cursorDotRef.current.className = 'w-3.5 h-3.5 rounded-full bg-cyan-400 shadow-[0_0_14px_#06b6d4] transition-all'
        setStatus('Câmera Ativa', 'bg-emerald-400', false)
      }
    }
  }

  // Loop principal de renderização e tracking da câmera com limpeza rigorosa no unmount
  useEffect(() => {
    if (!cameraActive) return

    let animationId: number
    const video = videoRef.current
    const canvas = canvasRef.current

    const renderLoop = async () => {
      if (video && canvas && video.readyState >= 2) {
        const ctx = canvas.getContext('2d')
        if (ctx) {
          if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
            canvas.width = video.videoWidth || 640
            canvas.height = video.videoHeight || 480
          }
          ctx.save()
          ctx.scale(-1, 1)
          ctx.drawImage(video, -canvas.width, 0, canvas.width, canvas.height)
          ctx.restore()
        }

        if (handsModelRef.current) {
          try {
            await handsModelRef.current.send({ image: video })
          } catch (e) {
            // Ignora erro momentâneo
          }
        }
      }
      animationId = requestAnimationFrame(renderLoop)
    }

    animationId = requestAnimationFrame(renderLoop)
    rafIdRef.current = animationId

    return () => {
      if (animationId) {
        cancelAnimationFrame(animationId)
      }
    }
  }, [cameraActive])

  const startCamera = async () => {
    setPermissionError(null)
    if (!window.isSecureContext && window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1') {
      setPermissionError({
        title: 'Contexto Inseguro (HTTPS necessário)',
        message: 'O navegador bloqueia a câmera em HTTP. Use localhost ou HTTPS.'
      })
      return
    }

    try {
      setStatus('Solicitando permissão...', 'bg-cyan-400', true)
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
        audio: false
      })

      videoStreamRef.current = stream
      if (videoRef.current) {
        videoRef.current.srcObject = stream
        await videoRef.current.play()
      }

      setStatus('Carregando IA...', 'bg-indigo-400', true)

      if (!handsModelRef.current && typeof window.Hands !== 'undefined') {
        const hands = new window.Hands({
          locateFile: (file: string) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`
        })
        hands.setOptions({
          maxNumHands: 1,
          modelComplexity: 1,
          minDetectionConfidence: 0.55,
          minTrackingConfidence: 0.55
        })
        hands.onResults(handleHandResults)
        handsModelRef.current = hands
      }

      setCameraActive(true)
      hasInitPointRef.current = false
      setStatus('Câmera Ativa', 'bg-emerald-400', false)
    } catch (err: any) {
      console.error('Camera error:', err)
      stopCamera()
      setPermissionError({
        title: 'Erro ao acessar a câmera',
        message: err.message || 'Verifique se outra aplicação está usando a webcam ou se há permissões negadas.'
      })
    }
  }

  const stopCamera = () => {
    setCameraActive(false)
    if (rafIdRef.current) {
      cancelAnimationFrame(rafIdRef.current)
      rafIdRef.current = null
    }
    if (videoStreamRef.current) {
      videoStreamRef.current.getTracks().forEach((t) => t.stop())
      videoStreamRef.current = null
    }
    if (cursorRingRef.current) cursorRingRef.current.style.opacity = '0'
    setIsHolding(false)
    setSelectedCardIdx(null)
    updateCardHighlights(null, null)
    setStatus('Câmera Desativada', 'bg-slate-500', false)
  }

  // Cleanup absoluto no unmount para evitar vazamentos de listeners, streams e loops
  useEffect(() => {
    return () => {
      stopCamera()
      if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
        audioCtxRef.current.close().catch(() => {})
      }
    }
  }, [])

  return (
    <>
      {/* Requisito: <video> e <canvas> fora do cursorRingRef (para não dependerem da opacidade do cursor) */}
      <video
        ref={videoRef}
        style={{ position: 'fixed', left: '-9999px', top: '-9999px', width: '640px', height: '480px', opacity: 0, pointerEvents: 'none' }}
        playsInline
        autoPlay
        muted
      ></video>

      {/* Canvas offscreen principal para tracking quando o painel estiver fechado */}
      <canvas
        ref={canvasRef}
        style={{ position: 'fixed', left: '-9999px', top: '-9999px', width: '640px', height: '480px', opacity: 0, pointerEvents: 'none' }}
      ></canvas>

      {/* Global Viewport Virtual Cursor Ring */}
      {cameraActive && (
        <div
          ref={cursorRingRef}
          aria-hidden="true"
          style={{ position: 'fixed', top: 0, left: 0, willChange: 'transform' }}
          className="w-[60px] h-[60px] -ml-[30px] -mt-[30px] pointer-events-none z-[99999] opacity-0 transition-opacity duration-150"
        >
          <svg className="w-[60px] h-[60px] -rotate-90 drop-shadow-[0_0_16px_rgba(6,182,212,0.9)]" viewBox="0 0 60 60">
            <circle cx="30" cy="30" r="24" fill="rgba(3,7,18,0.65)" stroke="rgba(6,182,212,0.3)" strokeWidth="3.5" />
            <circle
              ref={cursorProgressRef}
              cx="30"
              cy="30"
              r="24"
              fill="none"
              stroke="#06b6d4"
              strokeWidth="4"
              strokeLinecap="round"
              strokeDasharray={CIRCUMFERENCE}
              strokeDashoffset={CIRCUMFERENCE}
            />
          </svg>
          <div className="absolute inset-0 flex items-center justify-center">
            <div ref={cursorDotRef} className="w-3.5 h-3.5 rounded-full bg-cyan-400 shadow-[0_0_14px_#06b6d4] transition-all duration-150"></div>
          </div>
        </div>
      )}

      {/* Floating Gesture Controller Panel */}
      {isOpen && (
        <div className="fixed bottom-3 right-3 z-50 w-full sm:w-[340px] max-h-[92vh] overflow-y-auto bg-[#030712]/95 backdrop-blur-2xl border border-cyan-500/40 p-3.5 shadow-2xl flex flex-col gap-3 rounded-xl font-mono text-xs animate-fadeIn">
          {/* Top Header */}
          <div className="flex items-center justify-between border-b border-cyan-500/20 pb-2">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-cyan-500 to-blue-600 flex items-center justify-center shadow-lg shadow-cyan-500/25 text-white">
                <Hand className="w-3.5 h-3.5" />
              </div>
              <div>
                <h2 className="text-[11px] font-bold text-white tracking-wider font-hud">GESTURE GRID AGI</h2>
                <p className="text-[9px] text-cyan-400">Rastreamento Global Contínuo</p>
              </div>
            </div>
            <div className="flex items-center gap-1">
              <button
                onClick={() => setIsMinimized(!isMinimized)}
                className="p-1 rounded-lg bg-cyan-950/40 hover:bg-cyan-900/60 border border-cyan-500/30 text-cyan-400 transition"
                title={isMinimized ? "Expandir" : "Minimizar"}
              >
                {isMinimized ? <Maximize2 className="w-3 h-3" /> : <Minimize2 className="w-3 h-3" />}
              </button>
              <button onClick={onClose} className="p-1 rounded-lg bg-cyan-950/40 hover:bg-cyan-900/60 border border-cyan-500/30 text-cyan-400 transition" title="Fechar Painel">
                <X className="w-3 h-3" />
              </button>
            </div>
          </div>

          {!isMinimized && (
            <>
              {/* Status & Sound */}
              <div className="bg-cyan-950/25 px-2.5 py-2 rounded-lg border border-cyan-500/20 space-y-1">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <span className={`w-2 h-2 rounded-full ${statusColor} ${statusPulse ? 'animate-pulse' : ''}`}></span>
                    <span className="text-cyan-200 text-[11px]">{statusText}</span>
                  </div>
                  <button
                    onClick={() => setSoundEnabled(!soundEnabled)}
                    className="p-1 rounded-lg bg-cyan-950/40 hover:bg-cyan-900/60 border border-cyan-500/30 text-cyan-300 transition"
                  >
                    {soundEnabled ? <Volume2 className="w-3 h-3 text-cyan-400" /> : <VolumeX className="w-3 h-3 text-slate-500" />}
                  </button>
                </div>

                <div className="flex items-center justify-between pt-1 border-t border-cyan-500/15 text-[9px] text-slate-300 font-mono">
                  <span className="flex items-center gap-1 text-cyan-400">
                    <Target className="w-3 h-3" /> Cursor (X, Y):
                  </span>
                  <span className="bg-black/50 px-1.5 py-0.5 rounded border border-cyan-500/30 text-cyan-300 font-bold">
                    {handCoords.x}px, {handCoords.y}px
                  </span>
                </div>
              </div>

              {permissionError && (
                <div className="rounded-lg bg-rose-950/80 border border-rose-500/50 p-2.5 space-y-1 text-rose-100 text-[10px]">
                  <div className="flex items-center gap-1.5 font-bold text-rose-300">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>{permissionError.title}</span>
                  </div>
                  <p className="opacity-90">{permissionError.message}</p>
                </div>
              )}

              {/* Bloco de Ativação / Autorização e Preview da Câmera (Com Altura Adequada e Sem Cortes) */}
              <div className="relative w-full rounded-xl overflow-hidden bg-gradient-to-b from-[#081827] to-[#030712] border-2 border-cyan-400/60 p-4 shadow-[0_0_20px_rgba(6,182,212,0.25)] flex flex-col items-center justify-center text-center space-y-3">
                {!cameraActive ? (
                  <div className="flex flex-col items-center justify-center w-full space-y-2.5">
                    <div className="flex items-center gap-2">
                      <div className="w-9 h-9 rounded-xl bg-cyan-500/20 border border-cyan-400/50 flex items-center justify-center text-cyan-300 shadow-inner">
                        <Camera className="w-5 h-5 animate-pulse" />
                      </div>
                      <div className="text-left">
                        <p className="text-xs font-bold text-white font-hud tracking-wide">CÂMERA DESATIVADA</p>
                        <p className="text-[10px] text-cyan-200/80">Autorize o acesso para iniciar</p>
                      </div>
                    </div>
                    <button
                      onClick={startCamera}
                      className="w-full py-2.5 px-3 rounded-xl bg-gradient-to-r from-cyan-500 via-blue-600 to-indigo-600 hover:from-cyan-400 hover:to-indigo-500 text-white font-extrabold shadow-xl shadow-cyan-500/40 transition-all transform hover:scale-[1.02] font-hud text-[11px] flex items-center justify-center gap-2 border border-cyan-300/40"
                    >
                      <Camera className="w-4 h-4" /> ATIVAR CÂMERA &amp; GESTOS
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center w-full py-1 space-y-1.5">
                    <div className="flex items-center gap-1.5 text-emerald-400 font-bold font-hud text-[11px] bg-emerald-950/60 px-2.5 py-1 rounded-full border border-emerald-500/40">
                      <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping"></span>
                      Rastreamento Ativo
                    </div>
                    <p className="text-[9px] text-cyan-200">Cursor global e gestos em segundo plano</p>
                    <button
                      onClick={stopCamera}
                      className="mt-1 px-3 py-1 rounded-lg bg-rose-950/80 hover:bg-rose-900 border border-rose-500/50 text-rose-200 font-semibold transition text-[10px]"
                    >
                      Desativar Câmera
                    </button>
                  </div>
                )}

                <div className="absolute top-2 right-2 px-2 py-0.5 rounded bg-black/80 border border-cyan-500/40 text-[9px] text-cyan-300 font-mono z-20 shadow">
                  {fps} FPS
                </div>
              </div>

              {/* Pinch Bar */}
              <div className="bg-cyan-950/20 rounded-lg p-2 border border-cyan-500/20 space-y-1">
                <div className="flex items-center justify-between text-[9px]">
                  <span className="text-slate-400">Distância da Pinça</span>
                  <span className="font-mono text-cyan-300">{pinchValue.toFixed(3)} (limiar: {pinchThreshold.toFixed(3)})</span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-slate-900 overflow-hidden relative border border-cyan-500/20">
                  <div
                    className="h-full bg-gradient-to-r from-emerald-400 via-cyan-400 to-blue-600 transition-all duration-75"
                    style={{ width: `${Math.max(0, Math.min(100, (1 - pinchValue / 0.5) * 100))}%` }}
                  ></div>
                </div>
              </div>

              {/* Requisito: Telemetria de Todos os Movimentos no Menu */}
              <div className="bg-cyan-950/20 rounded-lg p-2.5 border border-cyan-500/20 space-y-2 text-[10px]">
                <div className="flex items-center justify-between font-bold text-cyan-300">
                  <span>TELEMETRIA DE MOVIMENTOS</span>
                  <span className="text-[8px] text-slate-400">Tempo Real</span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="bg-black/40 p-1.5 rounded border border-cyan-500/20 space-y-0.5">
                    <div className="text-[9px] text-slate-400">Swipe (ΔX)</div>
                    <div className="font-mono font-bold text-cyan-300">{swipeDeltaX.toFixed(1)} <span className="text-[8px] text-slate-500">(lim: 500)</span></div>
                  </div>
                  <div className="bg-black/40 p-1.5 rounded border border-cyan-500/20 space-y-0.5">
                    <div className="text-[9px] text-slate-400">Palm Spread</div>
                    <div className="font-mono font-bold text-emerald-300">{spreadRatio.toFixed(2)} <span className="text-[8px] text-slate-500">(lim: 11)</span></div>
                  </div>
                  <div className="bg-black/40 p-1.5 rounded border border-cyan-500/20 space-y-0.5">
                    <div className="text-[9px] text-slate-400">Edge Throw</div>
                    <div className={`font-mono font-bold ${isNearEdgeState ? 'text-purple-400 animate-pulse' : 'text-slate-500'}`}>
                      {isNearEdgeState ? 'NA BORDA' : 'CENTRO'} <span className="text-[8px] text-slate-500">(lim: 120px)</span>
                    </div>
                  </div>
                  <div className="bg-black/40 p-1.5 rounded border border-cyan-500/20 space-y-0.5">
                    <div className="text-[9px] text-slate-400">Hold State</div>
                    <div className={`font-mono font-bold ${isHolding ? 'text-yellow-400 animate-pulse' : 'text-slate-400'}`}>
                      {isHolding ? 'SEGURANDO' : 'LIVRE'} <span className="text-[8px] text-slate-500">({holdDurationMs}ms)</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Requisito: Slider de calibração com max de pelo menos 0.500 (ex: 0.05 a 0.60) */}
              <div className="bg-cyan-950/20 rounded-lg p-2.5 border border-cyan-500/20 space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-300 font-bold">Limiar da Pinça</span>
                  <span className="font-mono text-cyan-400">{pinchThreshold.toFixed(3)}</span>
                </div>
                <input
                  type="range"
                  min="0.05"
                  max="0.60"
                  step="0.01"
                  value={pinchThreshold}
                  onChange={(e) => setPinchThreshold(parseFloat(e.target.value))}
                  className="w-full accent-cyan-400 cursor-pointer h-1.5"
                />
              </div>

              {/* Requisito: Simulador de Gestos Mock (sem câmera) */}
              <div className="bg-cyan-950/30 rounded-lg p-2.5 border border-cyan-500/30 space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-cyan-300 font-bold font-hud">SIMULADOR MOCK</span>
                  <span className="text-[9px] text-slate-400">Teste sem Câmera</span>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    onClick={() => triggerMock('swipe_left', 'click', 'Mock: Swipe Left', 'bg-cyan-400', 'swipe_left')}
                    className={`px-2 py-1.5 rounded border text-[10px] transition ${
                      activeMockButton === 'swipe_left'
                        ? 'bg-yellow-400 text-black border-yellow-300 shadow-[0_0_15px_rgba(250,204,21,0.7)] font-bold'
                        : 'bg-cyan-950/60 hover:bg-cyan-900/80 border-cyan-500/30 text-cyan-200'
                    }`}
                  >
                    Swipe Left
                  </button>
                  <button
                    onClick={() => triggerMock('swipe_right', 'click', 'Mock: Swipe Right', 'bg-cyan-400', 'swipe_right')}
                    className={`px-2 py-1.5 rounded border text-[10px] transition ${
                      activeMockButton === 'swipe_right'
                        ? 'bg-yellow-400 text-black border-yellow-300 shadow-[0_0_15px_rgba(250,204,21,0.7)] font-bold'
                        : 'bg-cyan-950/60 hover:bg-cyan-900/80 border-cyan-500/30 text-cyan-200'
                    }`}
                  >
                    Swipe Right
                  </button>
                  <button
                    onClick={() => triggerMock('palm_spread', 'lock', 'Mock: Palm Spread (LOD)', 'bg-emerald-400', 'palm_spread')}
                    className={`px-2 py-1.5 rounded border text-[10px] transition ${
                      activeMockButton === 'palm_spread'
                        ? 'bg-yellow-400 text-black border-yellow-300 shadow-[0_0_15px_rgba(250,204,21,0.7)] font-bold'
                        : 'bg-emerald-950/60 hover:bg-emerald-900/80 border-emerald-500/30 text-emerald-200'
                    }`}
                  >
                    Palm Spread
                  </button>
                  <button
                    onClick={() => triggerMock('edge_throw', 'throw', 'Mock: Edge Throw (Nexus)', 'bg-purple-500', 'edge_throw')}
                    className={`px-2 py-1.5 rounded border text-[10px] transition ${
                      activeMockButton === 'edge_throw'
                        ? 'bg-yellow-400 text-black border-yellow-300 shadow-[0_0_15px_rgba(250,204,21,0.7)] font-bold'
                        : 'bg-purple-950/60 hover:bg-purple-900/80 border-purple-500/30 text-purple-200'
                    }`}
                  >
                    Edge Throw
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </>
  )
}

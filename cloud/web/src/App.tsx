import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react'
import { Send, Copy, Trash2, Wifi, WifiOff, Shield, Mic, Volume2, VolumeX, MessageSquare, Sparkles, Hand, Settings, Maximize2, X, Terminal, Cpu, Search, Layers, Download, CheckSquare, Activity } from 'lucide-react'
import { GestureController, type GestureActionEvent } from './GestureController'
import { HoloNodeGraphCard } from './components/skynet/archetypes/HoloNodeGraphCard'
import { ChronoScrubberCard } from './components/skynet/archetypes/ChronoScrubberCard'
import { MatrixCompareHudCard } from './components/skynet/archetypes/MatrixCompareHudCard'
import { LiveTelemetryPulseCard } from './components/skynet/archetypes/LiveTelemetryPulseCard'
import { HoloCardShell } from './components/skynet/holo/HoloCardShell'
import { SynapseCoreTab } from './components/skynet/SynapseCoreTab'
import { useCameraFrameBridge } from './hooks/useCameraFrameBridge'

interface Device {
  deviceId: string
  name: string
  deviceType: string
  lastSeen: number
}

interface Card {
  id: string
  sender_name: string
  target_device_id: string | null
  card_type: 'text' | 'code' | 'link' | 'note' | 'image_data_url' | 'action' | 'interactive' | 'timeline' | 'checklist' | 'compare' | 'node_graph' | `holo_${string}`
  title: string | null
  content: string
  created_at: string
  status?: string
}

interface ChatMessage {
  id: string
  role: 'user' | 'model'
  text: string
  timestamp: string
  requestId?: string
}

const getApiBase = () => {
  if (typeof window !== 'undefined') {
    const host = window.location.hostname
    const isLocal =
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host.startsWith('192.168.') ||
      host.startsWith('10.') ||
      host.startsWith('172.')
    if (isLocal) return ''
  }
  return 'https://skynet-nexus-throw.eneagonlosamigos.workers.dev'
}

const getWsBase = () => {
  if (typeof window !== 'undefined') {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
    const host = window.location.hostname
    const isLocal =
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host.startsWith('192.168.') ||
      host.startsWith('10.') ||
      host.startsWith('172.')
    if (isLocal) return `${protocol}//${host}:8787`
  }
  return 'wss://skynet-nexus-throw.eneagonlosamigos.workers.dev'
}

const API_BASE = getApiBase()
const WS_BASE = getWsBase()
const LIVE_RECONNECT_DELAY_MS = 10_000
const NEW_CARD_BATCH_WINDOW_MS = 350

export default function App() {
  const [roomId, setRoomId] = useState<string | null>(() => localStorage.getItem('nexus_room_id'))
  const [deviceId, setDeviceId] = useState<string | null>(() => localStorage.getItem('nexus_device_id'))
  const [token, setToken] = useState<string | null>(() => localStorage.getItem('nexus_token'))
  const [deviceName, setDeviceName] = useState<string>(() => localStorage.getItem('nexus_name') || 'PC')
  const [deviceType] = useState<string>(() => localStorage.getItem('nexus_type') || 'desktop')

  const [pairCodeInput, setPairCodeInput] = useState('')
  const [createdPairCode, setCreatedPairCode] = useState<string | null>(null)

  const [onlineDevices, setOnlineDevices] = useState<Device[]>([])
  const [cards, setCards] = useState<Card[]>([])
  const [latency, setLatency] = useState<number>(160)
  const [wsConnected, setWsConnected] = useState<boolean>(false)
  const [wsSocket, setWsSocket] = useState<WebSocket | null>(null)
  const [liveConnected, setLiveConnected] = useState<boolean>(false)

  const [activeTab, setActiveTab] = useState<'chat' | 'synapse' | 'cards'>('chat')

  const [gestureModalOpen, setGestureModalOpen] = useState(false)
  const [gestureForceActive, setGestureForceActive] = useState<boolean | undefined>(undefined)
  const [visionPermissionEnabled] = useState(true)
  const gestureVideoRef = useRef<HTMLVideoElement | null>(null)
  const [cameraStreamReady, setCameraStreamReady] = useState(false)

  const [settingsModalOpen, setSettingsModalOpen] = useState(false)
  const [focusedArtifact, setFocusedArtifact] = useState<Card | null>(null)
  const focusedArtifactRef = useRef<Card | null>(null)
  const [focusedHoloTelemetry, setFocusedHoloTelemetry] = useState<{ meshes: number; triangles: number; status?: string } | null>(null)

  const pendingNewCardsRef = useRef<Card[]>([])
  const newCardBatchTimerRef = useRef<number | null>(null)

  const queueIncomingCard = useCallback((card: Card) => {
    if (pendingNewCardsRef.current.some((c) => c.id === card.id)) return
    pendingNewCardsRef.current.push(card)

    if (newCardBatchTimerRef.current) clearTimeout(newCardBatchTimerRef.current)
    newCardBatchTimerRef.current = window.setTimeout(() => {
      const batch = pendingNewCardsRef.current
      pendingNewCardsRef.current = []
      newCardBatchTimerRef.current = null

      if (batch.length === 1) {
        setActiveTab('cards')
        setFocusedArtifact(batch[0])
      } else if (batch.length > 1) {
        setActiveTab('cards')
      }
    }, NEW_CARD_BATCH_WINDOW_MS)
  }, [])

  useEffect(() => {
    return () => {
      if (newCardBatchTimerRef.current) {
        clearTimeout(newCardBatchTimerRef.current)
        newCardBatchTimerRef.current = null
      }
    }
  }, [])

  useEffect(() => {
    setFocusedHoloTelemetry(null)
  }, [focusedArtifact?.id])

  useEffect(() => {
    focusedArtifactRef.current = focusedArtifact
  }, [focusedArtifact])

  useCameraFrameBridge({
    ws: wsSocket,
    videoRef: gestureVideoRef,
    cameraActive: gestureModalOpen || cameraStreamReady,
    visionPermissionEnabled,
  })

  const getHoloMeta = (card: Card) => {
    let mode = 'dsl'
    try {
      const parsed = JSON.parse(card.content)
      mode = parsed?.mode || parsed?.data?.mode || (card.card_type.replace(/^holo_/, '') || 'dsl')
    } catch {
      mode = card.card_type.replace(/^holo_/, '') || 'dsl'
    }
    const idHex = card.id ? card.id.slice(0, 6) : '0x0000'
    return { mode, idHex }
  }

  const [cardSearch, setCardSearch] = useState('')
  const [cardTypeFilter, setCardTypeFilter] = useState<string>('all')
  const [copiedCardId, setCopiedCardId] = useState<string | null>(null)

  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([
    {
      id: '1',
      role: 'model',
      text: 'SKYNET AGI online // Neural core connected. Como posso auxiliar sua engenharia hoje?',
      timestamp: new Date().toLocaleTimeString(),
    },
  ])
  const [chatInput, setChatInput] = useState('')
  const [apiKeyInput, setApiKeyInput] = useState(() => localStorage.getItem('skynet_gemini_api_key') || '')
  const [ttsEnabled, setTtsEnabled] = useState(true)
  const [audioModeActive, setAudioModeActive] = useState<boolean>(false)
  const [inputMode, setInputMode] = useState<'text' | 'voice'>('text')
  const [isRecordingVoice, setIsRecordingVoice] = useState<boolean>(false)
  const [isSpeaking, setIsSpeaking] = useState<boolean>(false)
  const [isThinking, setIsThinking] = useState(false)
  const [micError, setMicError] = useState<string | null>(null)

  const wsRef = useRef<WebSocket | null>(null)
  const pingIntervalRef = useRef<number | null>(null)
  const reconnectTimeoutRef = useRef<number | null>(null)
  const shouldReconnectRef = useRef<boolean>(true)

  const liveWsRef = useRef<WebSocket | null>(null)
  const liveReconnectTimerRef = useRef<number | null>(null)
  const liveRetryStageRef = useRef<'idle' | 'immediate_done' | 'backing_off'>('idle')
  const liveClosingRef = useRef<boolean>(false)

  const chatBottomRef = useRef<HTMLDivElement | null>(null)
  const audioCtxRef = useRef<AudioContext | null>(null)
  const nextAudioTimeRef = useRef<number>(0)

  const mediaStreamRef = useRef<MediaStream | null>(null)
  const audioProcessorRef = useRef<ScriptProcessorNode | null>(null)
  const audioSourceNodeRef = useRef<MediaStreamAudioSourceNode | null>(null)
  const micAudioCtxRef = useRef<AudioContext | null>(null)
  const isRecordingVoiceRef = useRef<boolean>(false)
  const ttsEnabledRef = useRef<boolean>(ttsEnabled)

  useEffect(() => {
    isRecordingVoiceRef.current = isRecordingVoice
  }, [isRecordingVoice])

  const resetAudioPlaybackQueue = useCallback(() => {
    nextAudioTimeRef.current = 0
    setIsSpeaking(false)
  }, [])

  useEffect(() => {
    ttsEnabledRef.current = ttsEnabled
    if (!ttsEnabled) resetAudioPlaybackQueue()
  }, [ttsEnabled, resetAudioPlaybackQueue])

  const pcmToWav = (pcmData: Uint8Array, sampleRate = 24000) => {
    const numChannels = 1
    const bitsPerSample = 16
    const byteRate = (sampleRate * numChannels * bitsPerSample) / 8
    const blockAlign = (numChannels * bitsPerSample) / 8
    const dataSize = pcmData.length
    const buffer = new ArrayBuffer(44 + dataSize)
    const view = new DataView(buffer)

    view.setUint32(0, 0x52494646, false)
    view.setUint32(4, 36 + dataSize, true)
    view.setUint32(8, 0x57415645, false)
    view.setUint32(12, 0x666d7420, false)
    view.setUint32(16, 16, true)
    view.setUint16(20, 1, true)
    view.setUint16(22, numChannels, true)
    view.setUint32(24, sampleRate, true)
    view.setUint32(28, byteRate, true)
    view.setUint16(32, blockAlign, true)
    view.setUint16(34, bitsPerSample, true)
    view.setUint32(36, 0x64617461, false)
    view.setUint32(40, dataSize, true)

    new Uint8Array(buffer, 44, dataSize).set(pcmData)
    return buffer
  }

  const playPcm16Direct = useCallback((ctx: AudioContext, bytes: Uint8Array, sampleRate = 24000) => {
    const usableLen = bytes.byteLength - (bytes.byteLength % 2)
    if (usableLen <= 0) return
    const view = new DataView(bytes.buffer, bytes.byteOffset, usableLen)
    const samples = usableLen / 2
    const audioBuffer = ctx.createBuffer(1, samples, sampleRate)
    const channel = audioBuffer.getChannelData(0)
    for (let i = 0; i < samples; i++) channel[i] = view.getInt16(i * 2, true) / 32768
    const source = ctx.createBufferSource()
    source.buffer = audioBuffer
    source.connect(ctx.destination)
    const startTime = Math.max(ctx.currentTime, nextAudioTimeRef.current)
    setIsSpeaking(true)
    source.start(startTime)
    nextAudioTimeRef.current = startTime + audioBuffer.duration
    source.onended = () => {
      if (ctx.currentTime >= nextAudioTimeRef.current - 0.05) setIsSpeaking(false)
    }
  }, [])

  const playAudioChunk = useCallback(
    async (base64Audio: string) => {
      if (!ttsEnabledRef.current || !base64Audio) return
      let bytes: Uint8Array | null = null
      let ctx: AudioContext | null = null

      try {
        if (!audioCtxRef.current) {
          const AudioCtxClass = window.AudioContext || (window as any).webkitAudioContext
          if (AudioCtxClass) audioCtxRef.current = new AudioCtxClass({ sampleRate: 24000 })
        }
        ctx = audioCtxRef.current
        if (!ctx) return
        if (ctx.state === 'suspended') await ctx.resume()

        const cleanBase64 = base64Audio.replace(/^data:[^,]+,/, '').replace(/\s+/g, '')
        const binaryString = atob(cleanBase64)
        bytes = new Uint8Array(binaryString.length)
        for (let i = 0; i < binaryString.length; i++) bytes[i] = binaryString.charCodeAt(i)

        const pcmBytes = bytes
        const activeCtx = ctx
        const wavBuffer = pcmToWav(pcmBytes, 24000)

        activeCtx.decodeAudioData(
          wavBuffer,
          (decodedBuffer) => {
            if (!ttsEnabledRef.current) return
            const source = activeCtx.createBufferSource()
            source.buffer = decodedBuffer
            source.connect(activeCtx.destination)
            const startTime = Math.max(activeCtx.currentTime, nextAudioTimeRef.current)
            setIsSpeaking(true)
            source.start(startTime)
            nextAudioTimeRef.current = startTime + decodedBuffer.duration
            source.onended = () => {
              if (activeCtx.currentTime >= nextAudioTimeRef.current - 0.05) setIsSpeaking(false)
            }
          },
          () => {
            if (ttsEnabledRef.current) playPcm16Direct(activeCtx, pcmBytes, 24000)
          }
        )
      } catch (e) {
        if (ctx && bytes && ttsEnabledRef.current) playPcm16Direct(ctx, bytes, 24000)
        else console.error('[Audio Playback Error]', e)
      }
    },
    [playPcm16Direct]
  )

  const appendLiveTranscript = useCallback((text: string) => {
    if (!text) return
    setChatMessages((prev) => {
      const last = prev[prev.length - 1]
      if (last && last.role === 'model' && last.id.startsWith('live-')) {
        return prev.map((m, idx) => (idx === prev.length - 1 ? { ...m, text: m.text + text } : m))
      }
      return [...prev, { id: `live-${Date.now()}`, role: 'model', text, timestamp: new Date().toLocaleTimeString() }]
    })
  }, [])

  const closeLiveEndpoint = useCallback(() => {
    liveClosingRef.current = true
    if (liveReconnectTimerRef.current) {
      clearTimeout(liveReconnectTimerRef.current)
      liveReconnectTimerRef.current = null
    }
    liveRetryStageRef.current = 'idle'
    setLiveConnected(false)
    if (liveWsRef.current) {
      const ws = liveWsRef.current
      liveWsRef.current = null
      ws.onopen = null
      ws.onmessage = null
      ws.onerror = null
      ws.onclose = null
      try {
        ws.close(1000, 'mic_stopped')
      } catch {}
    }
    resetAudioPlaybackQueue()
  }, [resetAudioPlaybackQueue])

  const cleanupMic = useCallback(async () => {
    if (audioProcessorRef.current) {
      try {
        audioProcessorRef.current.onaudioprocess = null
        audioProcessorRef.current.disconnect()
      } catch {}
      audioProcessorRef.current = null
    }
    if (audioSourceNodeRef.current) {
      try {
        audioSourceNodeRef.current.disconnect()
      } catch {}
      audioSourceNodeRef.current = null
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop())
      mediaStreamRef.current = null
    }
    if (micAudioCtxRef.current) {
      try {
        await micAudioCtxRef.current.close()
      } catch {}
      micAudioCtxRef.current = null
    }
    closeLiveEndpoint()
  }, [closeLiveEndpoint])

  const fetchCards = useCallback(async () => {
    if (!roomId) return
    try {
      const res = await fetch(`${API_BASE}/api/cards?room_id=${roomId}`)
      if (res.ok) setCards(await res.json())
    } catch (err) {
      console.error('Failed to fetch cards:', err)
    }
  }, [roomId])

  const fetchCardsRef = useRef(fetchCards)
  useEffect(() => {
    fetchCardsRef.current = fetchCards
  }, [fetchCards])

  const applyToolActions = useCallback(
    (actions: any[]) => {
      let shouldRefreshCards = false
      for (const act of actions) {
        const name = act?.name
        const resp = act?.response || {}
        if (name === 'spawn_holo' || name === 'throw_card') {
          shouldRefreshCards = true
        } else if (name === 'switch_audio_mode') {
          if (resp.target === 'input') {
            const voiceOn = resp.mode === 'audio'
            setInputMode(voiceOn ? 'voice' : 'text')
            setIsRecordingVoice(voiceOn)
          } else {
            const audioOutOn = resp.mode === 'audio'
            setTtsEnabled(audioOutOn)
            setAudioModeActive(audioOutOn)
            if (!audioOutOn) resetAudioPlaybackQueue()
          }
        } else if (name === 'set_gesture_control') {
          const active = !String(resp.action || '').includes('deactivate')
          setGestureModalOpen(active)
          setGestureForceActive(active)
        } else if (name === 'clear_chat') {
          setChatMessages([
            {
              id: '1',
              role: 'model',
              text: 'SKYNET AGI // Histórico limpo por comando de controle.',
              timestamp: new Date().toLocaleTimeString(),
            },
          ])
        }
      }
      if (shouldRefreshCards) void fetchCardsRef.current()
    },
    [resetAudioPlaybackQueue]
  )

  useEffect(() => {
    let cancelled = false
    liveClosingRef.current = false

    const scheduleLiveReconnect = (delayMs: number) => {
      if (cancelled || liveClosingRef.current || !isRecordingVoiceRef.current) return
      if (liveReconnectTimerRef.current) {
        clearTimeout(liveReconnectTimerRef.current)
        liveReconnectTimerRef.current = null
      }
      liveReconnectTimerRef.current = window.setTimeout(() => {
        liveReconnectTimerRef.current = null
        connectLiveEndpoint()
      }, delayMs)
    }

    const connectLiveEndpoint = () => {
      if (cancelled || liveClosingRef.current || !isRecordingVoiceRef.current) return
      if (
        liveWsRef.current &&
        (liveWsRef.current.readyState === WebSocket.OPEN || liveWsRef.current.readyState === WebSocket.CONNECTING)
      ) {
        return
      }

      const searchParams = new URLSearchParams()
      if (apiKeyInput.trim()) searchParams.set('api_key', apiKeyInput.trim())
      if (roomId) searchParams.set('room_id', roomId)
      const query = searchParams.toString() ? `?${searchParams.toString()}` : ''
      const liveWs = new WebSocket(`${WS_BASE}/api/live${query}`)
      liveWsRef.current = liveWs

      liveWs.onopen = () => {
        if (cancelled || liveClosingRef.current || !isRecordingVoiceRef.current) {
          try {
            liveWs.close(1000, 'cancelled')
          } catch {}
          return
        }
        setLiveConnected(true)
        liveRetryStageRef.current = 'idle'
        try {
          liveWs.send(
            JSON.stringify({
              setup: {
                model: 'models/gemini-4-live',
                generationConfig: {
                  responseModalities: ['AUDIO'],
                  speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Kore' } } },
                },
                inputAudioTranscription: {},
                outputAudioTranscription: {},
              },
            })
          )
        } catch (err) {
          console.error('[Live WS setup error]', err)
        }
      }

      liveWs.onmessage = (event) => {
        if (typeof event.data !== 'string') return
        try {
          const msg = JSON.parse(event.data)
          if (msg?.error) {
            setMicError(msg.error?.message || 'Erro no Gemini Live')
            return
          }
          if (msg?.goAway) {
            resetAudioPlaybackQueue()
            return
          }
          if (Array.isArray(msg?.toolActions)) {
            applyToolActions(msg.toolActions)
            return
          }
          const sc = msg?.serverContent || msg?.server_content
          if (sc) {
            if (sc.interrupted) resetAudioPlaybackQueue()
            const inTranscript = sc?.inputTranscription?.text || sc?.input_transcription?.text
            if (inTranscript) {
              setChatMessages((prev) => [
                ...prev,
                {
                  id: `in-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                  role: 'user',
                  text: `🎤 ${inTranscript}`,
                  timestamp: new Date().toLocaleTimeString(),
                },
              ])
            }
            const parts = sc?.modelTurn?.parts || sc?.model_turn?.parts || []
            for (const part of parts) {
              const inline = part?.inlineData || part?.inline_data
              if (inline?.mimeType?.startsWith('audio/') && inline?.data) playAudioChunk(inline.data)
              if (part?.text) appendLiveTranscript(part.text)
            }
            const outTranscript = sc?.outputTranscription?.text || sc?.output_transcription?.text
            if (outTranscript) appendLiveTranscript(outTranscript)
            if (sc?.turnComplete || sc?.turn_complete) {
              setChatMessages((prev) =>
                prev.map((m, i) =>
                  i === prev.length - 1 && m.id.startsWith('live-') ? { ...m, id: `live-done-${Date.now()}` } : m
                )
              )
            }
          }
        } catch (err) {
          console.error('[Live WS parse error]', err)
        }
      }

      liveWs.onerror = (err) => {
        console.error('[Live WS Error]', err)
      }

      liveWs.onclose = (ev) => {
        setLiveConnected(false)
        if (liveWsRef.current === liveWs) liveWsRef.current = null
        if (cancelled || liveClosingRef.current || !isRecordingVoiceRef.current) return
        if (ev?.code === 1000 && ev?.reason === 'mic_stopped') return

        if (liveRetryStageRef.current === 'idle') {
          liveRetryStageRef.current = 'immediate_done'
          scheduleLiveReconnect(0)
        } else {
          liveRetryStageRef.current = 'backing_off'
          scheduleLiveReconnect(LIVE_RECONNECT_DELAY_MS)
        }
      }
    }

    const startMic = async () => {
      if (!isRecordingVoice) {
        await cleanupMic()
        return
      }

      setMicError(null)
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error('getUserMedia indisponível (verifique HTTPS ou localhost)')
        }

        const stream = await navigator.mediaDevices.getUserMedia({
          audio: { channelCount: 1, sampleRate: 16000, echoCancellation: true, noiseSuppression: true },
          video: false,
        })

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop())
          return
        }

        mediaStreamRef.current = stream
        liveRetryStageRef.current = 'idle'
        connectLiveEndpoint()

        const AudioCtxClass = window.AudioContext || (window as any).webkitAudioContext
        const micCtx = new AudioCtxClass({ sampleRate: 16000 })
        if (micCtx.state === 'suspended') await micCtx.resume()
        micAudioCtxRef.current = micCtx

        const source = micCtx.createMediaStreamSource(stream)
        audioSourceNodeRef.current = source

        const processor = micCtx.createScriptProcessor(4096, 1, 1)
        audioProcessorRef.current = processor

        processor.onaudioprocess = (e) => {
          if (!isRecordingVoiceRef.current || liveClosingRef.current) return
          const liveWs = liveWsRef.current
          if (!liveWs || liveWs.readyState !== WebSocket.OPEN) return

          const inputData = e.inputBuffer.getChannelData(0)
          const pcm16 = new Int16Array(inputData.length)
          for (let i = 0; i < inputData.length; i++) {
            const s = Math.max(-1, Math.min(1, inputData[i]))
            pcm16[i] = s < 0 ? s * 0x8000 : s * 0x7fff
          }

          const uint8 = new Uint8Array(pcm16.buffer)
          let binary = ''
          for (let i = 0; i < uint8.length; i += 8192) {
            const sub = uint8.subarray(i, i + 8192)
            binary += String.fromCharCode.apply(null, sub as unknown as number[])
          }

          try {
            liveWs.send(
              JSON.stringify({
                realtimeInput: {
                  audio: { mimeType: 'audio/pcm;rate=16000', data: btoa(binary) },
                },
              })
            )
          } catch (sendErr) {
            console.error('[Mic Send Error]', sendErr)
          }
        }

        source.connect(processor)
        processor.connect(micCtx.destination)
      } catch (micErr: any) {
        console.error('[Microphone Access Error]', micErr)
        setMicError(micErr?.message || 'Falha ao acessar o microfone')
        setIsRecordingVoice(false)
      }
    }

    startMic()
    return () => {
      cancelled = true
      cleanupMic()
    }
  }, [isRecordingVoice, apiKeyInput, roomId, cleanupMic, playAudioChunk, appendLiveTranscript, resetAudioPlaybackQueue, applyToolActions])

  useEffect(() => {
    if (!roomId || !token || !deviceId) return
    shouldReconnectRef.current = true
    fetchCards()

    const connectWebSocket = () => {
      if (pingIntervalRef.current) {
        clearInterval(pingIntervalRef.current)
        pingIntervalRef.current = null
      }
      if (wsRef.current) {
        wsRef.current.onclose = null
        wsRef.current.close()
        wsRef.current = null
      }

      const query = `room_id=${encodeURIComponent(roomId)}&token=${encodeURIComponent(token)}&device_id=${encodeURIComponent(deviceId)}&deviceId=${encodeURIComponent(deviceId)}`
      const ws = new WebSocket(`${WS_BASE}/api/ws?${query}`)
      wsRef.current = ws
      setWsSocket(ws)

      ws.onopen = () => {
        setWsConnected(true)
        setWsSocket(ws)
        pingIntervalRef.current = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'ping', timestamp: Date.now() }))
        }, 5000)
      }

      ws.onmessage = (event) => {
        try {
          if (typeof event.data !== 'string') return
          const data = JSON.parse(event.data)

          if (data.type === 'presence') setOnlineDevices(data.devices)
          else if (data.type === 'pong') setLatency(Date.now() - data.clientTimestamp)
          else if (data.type === 'camera:vision_reply') {
            const targetId = String(data.messageId || data.requestId || '')
            setChatMessages((prev) => {
              const idx = prev.findIndex((m) => m.id === targetId || (data.requestId && m.requestId === data.requestId))
              if (idx >= 0) {
                return prev.map((m, i) =>
                  i === idx
                    ? {
                        ...m,
                        text: m.text ? `${m.text}\n\n${String(data.text || '')}` : String(data.text || ''),
                      }
                    : m
                )
              }
              return [
                ...prev,
                {
                  id: targetId || `vision-${Date.now()}`,
                  role: 'model',
                  text: String(data.text || ''),
                  timestamp: new Date().toLocaleTimeString(),
                  requestId: data.requestId,
                },
              ]
            })
          } else if (data.type === 'card:new') {
            const newCard: Card = {
              id: data.cardId,
              sender_name: data.senderName || 'SKYNET Agent',
              target_device_id: data.targetDeviceId ?? null,
              card_type: data.cardType || 'text',
              title: data.title ?? null,
              content: typeof data.content === 'string' ? data.content : JSON.stringify(data.content ?? ''),
              created_at: data.createdAt || new Date().toISOString(),
              status: data.status || 'active',
            }
            setCards((prev) => {
              if (prev.some((c) => c.id === newCard.id)) return prev
              queueIncomingCard(newCard)
              return [newCard, ...prev]
            })
          } else if (data.type === 'holo:new') {
            const holoId = String(data.holoId || `holo-${Date.now()}`)
            const holoCard: Card = {
              id: holoId,
              sender_name: data.senderName || 'SKYNET Agent',
              target_device_id: null,
              card_type: (`holo_${data.mode || 'dsl'}` as Card['card_type']),
              title: data.title || 'Holo Construct (3D)',
              content: JSON.stringify({
                holoId,
                mode: data.mode || 'dsl',
                presetId: data.presetId ?? null,
                dsl: data.dsl ?? null,
                script: data.script ?? null,
              }),
              created_at: data.createdAt || new Date().toISOString(),
              status: data.status || 'active',
            }
            setCards((prev) => {
              if (prev.some((c) => c.id === holoCard.id)) return prev
              queueIncomingCard(holoCard)
              return [holoCard, ...prev]
            })
          } else if (data.type === 'card:delete') {
            setCards((prev) => prev.filter((c) => c.id !== data.cardId))
          } else if (data.type === 'throw_card' || data.type === 'nexus_throw_card') {
            if (data.card) {
              setCards((prev) => {
                if (prev.some((c) => c.id === data.card.id)) return prev
                queueIncomingCard(data.card)
                return [data.card, ...prev]
              })
              setChatMessages((prev) => [
                ...prev,
                {
                  id: Date.now().toString(),
                  role: 'model',
                  text: `[NEXUS RECEIVE] Card recebido via Edge Throw: "${data.card.title || 'Sem Título'}"!`,
                  timestamp: new Date().toLocaleTimeString(),
                },
              ])
            }
          }
        } catch (err) {
          console.error('WS parse error:', err)
        }
      }

      ws.onclose = () => {
        setWsConnected(false)
        setWsSocket(null)
        if (pingIntervalRef.current) {
          clearInterval(pingIntervalRef.current)
          pingIntervalRef.current = null
        }
        if (shouldReconnectRef.current) reconnectTimeoutRef.current = window.setTimeout(connectWebSocket, 3000)
      }
    }

    connectWebSocket()

    return () => {
      shouldReconnectRef.current = false
      if (pingIntervalRef.current) clearInterval(pingIntervalRef.current)
      if (reconnectTimeoutRef.current) clearTimeout(reconnectTimeoutRef.current)
      if (wsRef.current) wsRef.current.close()
      wsRef.current = null
      setWsSocket(null)
    }
  }, [roomId, token, deviceId, fetchCards, queueIncomingCard])

  useEffect(() => {
    if (!roomId || wsConnected) return
    const interval = setInterval(fetchCards, 12000)
    return () => clearInterval(interval)
  }, [roomId, wsConnected, fetchCards])

  useEffect(() => {
    if (activeTab === 'chat') chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [chatMessages, activeTab])

  const createRoom = async () => {
    try {
      const res = await fetch(`${API_BASE}/api/rooms`, { method: 'POST' })
      const data = await res.json()
      setCreatedPairCode(data.pairCode)
      setPairCodeInput(data.pairCode)
    } catch (err) {
      console.error(err)
    }
  }

  const pairDevice = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      const res = await fetch(`${API_BASE}/api/pair`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pairCode: pairCodeInput, name: deviceName, deviceType }),
      })
      const data = await res.json()
      if (res.ok) {
        localStorage.setItem('nexus_room_id', data.roomId)
        localStorage.setItem('nexus_device_id', data.deviceId)
        localStorage.setItem('nexus_token', data.token)
        localStorage.setItem('nexus_name', deviceName)
        localStorage.setItem('nexus_type', deviceType)
        setRoomId(data.roomId)
        setDeviceId(data.deviceId)
        setToken(data.token)
        window.location.reload()
      } else {
        alert(data.error || 'Erro ao parear')
      }
    } catch (err) {
      console.error(err)
    }
  }

  const deleteCard = useCallback(
    async (cardId: string) => {
      try {
        await fetch(`${API_BASE}/api/cards/${cardId}?room_id=${roomId}`, { method: 'DELETE' })
        setCards((prev) => prev.filter((c) => c.id !== cardId))
      } catch (err) {
        console.error(err)
      }
    },
    [roomId]
  )

  const handleSwapCards = useCallback((idxA: number, idxB: number) => {
    setCards((prev) => {
      if (idxA < 0 || idxB < 0 || idxA >= prev.length || idxB >= prev.length) return prev
      const updated = [...prev]
      const temp = updated[idxA]
      updated[idxA] = updated[idxB]
      updated[idxB] = temp
      return updated
    })
  }, [])

  const handleGestureAction = useCallback(
    (event: GestureActionEvent) => {
      if (event.type === 'swipe_left' || event.type === 'swipe_right') {
        if (!focusedArtifactRef.current) {
          setActiveTab((prevTab) => {
            if (prevTab === 'chat') return event.type === 'swipe_right' ? 'synapse' : 'chat'
            if (prevTab === 'synapse') return event.type === 'swipe_right' ? 'cards' : 'chat'
            return event.type === 'swipe_right' ? 'cards' : 'synapse'
          })
        }
        return
      }

      if (event.type === 'edge_throw' && cards.length > 0) {
        const targetIdx = event.cardIndex != null && event.cardIndex >= 0 ? event.cardIndex : 0
        const card = cards[targetIdx] || cards[0]
        const targetDev = onlineDevices.find((d) => d.deviceId !== deviceId) || onlineDevices[0]
        if (card && targetDev && wsRef.current?.readyState === WebSocket.OPEN) {
          wsRef.current.send(JSON.stringify({ type: 'throw_card', cardId: card.id, targetDeviceId: targetDev.deviceId, card }))
          setChatMessages((prev) => [
            ...prev,
            {
              id: Date.now().toString(),
              role: 'model',
              text: `[EDGE THROW] Card "${card.title || 'Sem Título'}" arremessado para ${targetDev.name} (${targetDev.deviceType})!`,
              timestamp: new Date().toLocaleTimeString(),
            },
          ])
        }
        return
      }

      if (event.type === 'orbit_3d' || event.type === 'reset_3d' || event.type === 'dual_pinch_zoom') {
        document.querySelectorAll('iframe').forEach((frame) => {
          frame.contentWindow?.postMessage(
            {
              source: 'skynet-holo-host',
              type:
                event.type === 'reset_3d'
                  ? 'gesture_reset'
                  : event.type === 'dual_pinch_zoom'
                    ? 'gesture_zoom'
                    : 'gesture_orbit',
              dx: event.dx || 0,
              dy: event.dy || 0,
              factor: event.zoomFactor || 1,
            },
            '*'
          )
        })
        return
      }

      if (event.type === 'dual_throw_locked') {
        const idx = event.cardIndex ?? 0
        const card = cards[idx] || cards[0]
        const targetDev = onlineDevices.find((d) => d.deviceId !== deviceId) || onlineDevices[0]
        if (card && targetDev && wsRef.current?.readyState === WebSocket.OPEN) {
          wsRef.current.send(JSON.stringify({ type: 'throw_card', cardId: card.id, targetDeviceId: targetDev.deviceId, card }))
        }
        return
      }

      if (event.type === 'dual_close_modal') {
        setFocusedArtifact(null)
        return
      }

      if (event.type === 'palm_spread') {
        if (event.hand === 'left' && focusedArtifactRef.current) {
          document.querySelectorAll('iframe').forEach((frame) => {
            frame.contentWindow?.postMessage({ source: 'skynet-holo-host', type: 'gesture_reset' }, '*')
          })
        } else if (focusedArtifactRef.current) {
          setFocusedArtifact(null)
        } else if (event.cardIndex != null && cards[event.cardIndex]) {
          setFocusedArtifact({ ...cards[event.cardIndex], title: `[PALM SPREAD] ${cards[event.cardIndex].title}` })
        }
      }
    },
    [cards, deviceId, onlineDevices]
  )

  const copyCardContent = useCallback((card: Card) => {
    navigator.clipboard.writeText(card.content)
    setCopiedCardId(card.id)
    setTimeout(() => setCopiedCardId(null), 2000)
  }, [])

  const exportCardsJSON = () => {
    const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(cards, null, 2))
    const dlAnchor = document.createElement('a')
    dlAnchor.setAttribute('href', dataStr)
    dlAnchor.setAttribute('download', `skynet_nexus_cards_${roomId?.slice(0, 6)}.json`)
    document.body.appendChild(dlAnchor)
    dlAnchor.click()
    dlAnchor.remove()
  }

  const sendChatMessage = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!chatInput.trim() || isThinking) return

    const userText = chatInput.trim()
    setChatInput('')

    const isAudioCommand = userText.startsWith('/audio')
    const isTextCommand = userText.startsWith('/text') || userText.startsWith('/chat')

    if (isAudioCommand) setAudioModeActive(true)
    else if (isTextCommand) setAudioModeActive(false)

    const actualMessage =
      isAudioCommand || isTextCommand
        ? userText.replace(/^\/(audio|text|chat)/, '').trim() ||
          (audioModeActive || isAudioCommand ? 'Olá, fale comigo em voz.' : 'Olá.')
        : userText

    const currentModality = (audioModeActive || isAudioCommand) && !isTextCommand ? 'AUDIO' : 'TEXT'
    const turnId = `turn-${Date.now()}`
    const modelMsgId = `model-${turnId}`

    setChatMessages((prev) => [
      ...prev,
      { id: `user-${turnId}`, role: 'user', text: userText, timestamp: new Date().toLocaleTimeString(), requestId: turnId },
    ])
    setIsThinking(true)

    try {
      const res = await fetch(`${API_BASE}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: actualMessage,
          roomId,
          requestId: turnId,
          messageId: modelMsgId,
          api_key: apiKeyInput || undefined,
          modality: currentModality,
          history: chatMessages.slice(-10),
        }),
      })

      if (!res.ok) {
        const errJson = await res.json().catch(() => ({ error: res.statusText }))
        throw new Error(errJson.error || `Erro HTTP ${res.status}`)
      }

      const reader = res.body?.getReader()
      if (!reader) throw new Error('ReadableStream não suportado no navegador')

      const decoder = new TextDecoder()
      let buffer = ''
      let accumulatedText = ''

      setChatMessages((prev) => [
        ...prev,
        { id: modelMsgId, role: 'model', text: '', timestamp: new Date().toLocaleTimeString(), requestId: turnId },
      ])

      while (true) {
        const { value, done } = await reader.read()
        if (done) break

        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split('\n\n')
        buffer = lines.pop() || ''

        for (const line of lines) {
          if (line.startsWith('data: ')) {
            const data = JSON.parse(line.substring(6))
            if (data.error) throw new Error(data.error)
            if (data.audio) playAudioChunk(data.audio)
            if (data.text) {
              accumulatedText += data.text
              setChatMessages((prev) => prev.map((msg) => (msg.id === modelMsgId ? { ...msg, text: accumulatedText } : msg)))
            }
            if (data.fullText && !accumulatedText) {
              accumulatedText = data.fullText
              setChatMessages((prev) => prev.map((msg) => (msg.id === modelMsgId ? { ...msg, text: accumulatedText } : msg)))
            }
            if (Array.isArray(data.toolActions)) applyToolActions(data.toolActions)
          }
        }
      }
    } catch (err: any) {
      setChatMessages((prev) => [
        ...prev,
        { id: (Date.now() + 1).toString(), role: 'model', text: `Erro de rede ao conectar ao SKYNET Cloud Worker: ${err.message}`, timestamp: new Date().toLocaleTimeString() },
      ])
    } finally {
      setIsThinking(false)
    }
  }

  const cardTypes = useMemo(() => Array.from(new Set(cards.map((c) => c.card_type))), [cards])

  const filteredCards = useMemo(() => {
    const q = cardSearch.trim().toLowerCase()
    return cards.filter((card) => {
      const matchesSearch =
        !q ||
        (card.title && card.title.toLowerCase().includes(q)) ||
        card.content.toLowerCase().includes(q) ||
        card.card_type.toLowerCase().includes(q)
      const matchesType = cardTypeFilter === 'all' || card.card_type === cardTypeFilter
      return matchesSearch && matchesType
    })
  }, [cards, cardSearch, cardTypeFilter])

  const renderArtifactContent = useCallback(
    (card: Card, index: number = 0, isMaximized: boolean = false) => {
      let parsed: any = null
      try {
        parsed = JSON.parse(card.content)
      } catch {}

      const hud = {
        idHex: card.id ? card.id.slice(0, 6) : '0x0000',
        title: card.title || card.card_type,
        lod: 2 as const,
        timestamp: new Date(card.created_at).getTime(),
      }

      const type = card.card_type ? card.card_type.toLowerCase() : 'text'

      if (type.includes('holo') || type.includes('construct') || type.includes('preset') || type.includes('3d')) {
        return (
          <HoloCardShell
            hud={hud}
            content={parsed || { mode: 'construct', dsl: card.content, title: card.title }}
            index={index}
            isMaximized={isMaximized}
            hideHeader={isMaximized}
            onTelemetryChange={isMaximized ? (t) => setFocusedHoloTelemetry(t ? { meshes: t.meshes, triangles: t.triangles, status: t.status } : null) : undefined}
            onThrowToDevice={(idx) => {
              const targetDev = onlineDevices.find((d) => d.deviceId !== deviceId) || onlineDevices[0]
              if (targetDev && wsRef.current?.readyState === WebSocket.OPEN) {
                wsRef.current.send(JSON.stringify({ type: 'throw_card', cardId: card.id, targetDeviceId: targetDev.deviceId, card }))
              }
              void idx
            }}
            onAction={(act, payload) => {
              if (act === 'holo_verify_failed' && wsRef.current?.readyState === WebSocket.OPEN) {
                wsRef.current.send(JSON.stringify({ type: 'holo_verify_failed', ...(payload as object) }))
              }
            }}
          />
        )
      }

      if (type.includes('node_graph') || type.includes('holo_node')) {
        return <HoloNodeGraphCard hud={hud} data={parsed || { content: card.content }} index={index} />
      }
      if (type.includes('chrono') || type.includes('timeline')) {
        return <ChronoScrubberCard hud={hud} data={parsed || { events: [] }} index={index} />
      }
      if (type.includes('compare') || type.includes('matrix')) {
        return <MatrixCompareHudCard hud={hud} data={parsed || { columns: [] }} index={index} />
      }
      if (type.includes('telemetry') || type.includes('pulse')) {
        return <LiveTelemetryPulseCard hud={hud} data={parsed || { fps: 60 }} index={index} />
      }
      if (type.includes('code') || type.includes('surgery')) {
        return (
          <div className="space-y-2">
            <div className="text-[11px] text-cyan-400 font-mono uppercase tracking-wider">CODE SURGERY DECK</div>
            <pre className="p-4 rounded-xl bg-[#030712] border border-cyan-500/30 text-xs text-cyan-200 overflow-x-auto font-mono leading-relaxed">
              {typeof parsed === 'object' && parsed !== null ? parsed.code || parsed.content || JSON.stringify(parsed, null, 2) : card.content}
            </pre>
          </div>
        )
      }
      if (type.includes('checklist')) {
        const items = Array.isArray(parsed) ? parsed : parsed?.items || [{ task: card.content }]
        return (
          <div className="space-y-2 py-1">
            <div className="text-[11px] text-cyan-400 font-mono uppercase tracking-wider">CHECKLIST LIVE</div>
            {items.map((item: any, i: number) => (
              <div key={i} className="flex items-center gap-2.5 text-xs text-slate-200 bg-cyan-950/20 p-2.5 rounded-xl border border-cyan-500/20">
                <CheckSquare className="w-4 h-4 text-cyan-400 shrink-0" />
                <span>{item.task || item.text || item.title || String(item)}</span>
              </div>
            ))}
          </div>
        )
      }
      if (type.includes('action') || type.includes('note')) {
        return (
          <div className="space-y-3 py-1">
            <div className="text-[11px] text-cyan-400 font-mono uppercase tracking-wider">NEXUS {card.card_type.toUpperCase()}</div>
            <div className="bg-[#030712] border border-cyan-500/30 rounded-xl p-3 text-xs text-slate-200 font-mono whitespace-pre-wrap">
              {typeof parsed === 'object' && parsed !== null ? JSON.stringify(parsed, null, 2) : card.content}
            </div>
          </div>
        )
      }

      if (parsed && typeof parsed === 'object') {
        return (
          <div className="space-y-2 py-1">
            <div className="text-[11px] text-cyan-400 font-mono uppercase tracking-wider mb-2">[{card.card_type}] PROJECTION OBJECT</div>
            <div className="bg-[#030712] border border-cyan-500/30 rounded-xl p-3 space-y-1.5 font-mono text-xs">
              {Object.entries(parsed).map(([k, v]) => (
                <div key={k} className="flex justify-between border-b border-slate-800/60 pb-1">
                  <span className="text-cyan-300 font-semibold">{k}:</span>
                  <span className="text-slate-300 text-right truncate max-w-[240px]">{typeof v === 'object' ? JSON.stringify(v) : String(v)}</span>
                </div>
              ))}
            </div>
          </div>
        )
      }

      return <div className="text-xs text-slate-200 whitespace-pre-wrap leading-relaxed font-mono">{card.content}</div>
    },
    [deviceId, onlineDevices]
  )

  if (!roomId || !token) {
    return (
      <div className="min-h-screen bg-[#030712] text-slate-100 flex items-center justify-center p-4 font-mono">
        <div className="max-w-md w-full hud-panel p-6 space-y-6">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-cyan-500 to-blue-600 flex items-center justify-center text-white">
              <Shield className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-white">SKYNET AGI • NEXUS THROW</h1>
              <p className="text-[11px] text-cyan-400">Autenticação Neural Cloud &amp; Web</p>
            </div>
          </div>

          <form onSubmit={pairDevice} className="space-y-4">
            <input
              type="text"
              placeholder="Código de Pareamento"
              value={pairCodeInput}
              onChange={(e) => setPairCodeInput(e.target.value.toUpperCase())}
              className="w-full bg-[#050c14] border border-cyan-500/30 rounded-xl px-3.5 py-2.5 text-sm text-white"
              required
            />
            <input
              type="text"
              value={deviceName}
              onChange={(e) => setDeviceName(e.target.value)}
              className="w-full bg-[#050c14] border border-cyan-500/30 rounded-xl px-3.5 py-2.5 text-sm text-white"
              required
            />
            <button type="submit" className="w-full py-3 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 text-white font-semibold text-sm">
              INICIALIZAR CONEXÃO NEURAL
            </button>
          </form>

          <div className="border-t border-cyan-500/20 pt-4 text-center">
            <button onClick={createRoom} className="text-xs text-cyan-400 hover:underline">
              Gerar Nova Sala / Código de Pareamento
            </button>
            {createdPairCode && <div className="mt-3 text-cyan-200 text-xs">{createdPairCode}</div>}
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-[#030712] text-slate-100 font-mono p-4 flex flex-col">
      <header className="hud-panel px-4 py-3 mb-4 flex items-center justify-between gap-3 overflow-x-auto whitespace-nowrap">
        <div className="flex items-center gap-3">
          <Sparkles className="w-5 h-5 text-cyan-400" />
          <div className="text-xs">
            <div className="font-bold text-white">SKYNET AGI // HUD</div>
            <div className="text-cyan-400">NODES ONLINE: {onlineDevices.length}</div>
          </div>
          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-cyan-950/40 border border-cyan-500/30 text-xs">
            {wsConnected ? <Wifi className="w-3.5 h-3.5 text-cyan-400" /> : <WifiOff className="w-3.5 h-3.5 text-rose-500" />}
            <span>{wsConnected ? 'ONLINE' : 'OFFLINE'}</span>
          </div>
        </div>

        <div className="flex items-center bg-[#050c14] border border-cyan-500/30 rounded-xl p-1 gap-1">
          <button
            onClick={() => setActiveTab('chat')}
            className={`px-4 py-2 rounded-lg text-xs font-semibold flex items-center gap-2 ${
              activeTab === 'chat' ? 'bg-cyan-500 text-black' : 'text-slate-400 hover:text-white'
            }`}
          >
            <Terminal className="w-4 h-4" /> CHAT NEURAL AGI
          </button>
          <button
            onClick={() => setActiveTab('synapse')}
            className={`px-4 py-2 rounded-lg text-xs font-semibold flex items-center gap-2 ${
              activeTab === 'synapse' ? 'bg-cyan-500 text-black' : 'text-slate-400 hover:text-white'
            }`}
          >
            <Activity className="w-4 h-4" /> NÚCLEO SINAPSE
          </button>
          <button
            onClick={() => setActiveTab('cards')}
            className={`px-4 py-2 rounded-lg text-xs font-semibold flex items-center gap-2 ${
              activeTab === 'cards' ? 'bg-cyan-500 text-black' : 'text-slate-400 hover:text-white'
            }`}
          >
            <Layers className="w-4 h-4" /> DECK DE CARDS ({cards.length})
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setGestureModalOpen(true)}
            className="px-3.5 py-1.5 rounded-xl bg-cyan-500 text-black font-semibold text-xs flex items-center gap-1.5"
          >
            <Hand className="w-3.5 h-3.5" /> Gestos AGI
          </button>
          <button onClick={() => setSettingsModalOpen(true)} className="p-2 rounded-xl border border-cyan-500/30 text-cyan-400">
            <Settings className="w-4 h-4" />
          </button>
          <button
            onClick={() => {
              setTtsEnabled((prev) => {
                const next = !prev
                if (!next) resetAudioPlaybackQueue()
                return next
              })
            }}
            className="p-2 rounded-xl border border-cyan-500/30 text-cyan-400"
          >
            {ttsEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
          </button>
          <button
            onClick={() => {
              localStorage.clear()
              setRoomId(null)
              setToken(null)
            }}
            className="px-3 py-1.5 rounded-xl border border-rose-500/40 text-rose-400 text-xs"
          >
            Sair
          </button>
        </div>
      </header>

      <div className="flex-1 flex flex-col">
        {activeTab === 'chat' ? (
          <div className="flex-1 hud-panel p-6 flex flex-col h-[82vh]">
            <div className="flex-1 overflow-y-auto space-y-5 pr-3">
              {chatMessages.map((msg) => (
                <div key={msg.id} className="flex flex-col items-start">
                  <div className="text-xs text-cyan-400 mb-1">
                    {msg.role === 'user' ? deviceName.toUpperCase() : 'SKYNET AGI'} // {msg.timestamp}
                  </div>
                  <div
                    className={`pl-4 border-l-2 text-sm whitespace-pre-wrap py-2.5 pr-4 rounded-r-xl w-full ${
                      msg.role === 'user' ? 'border-amber-400 bg-amber-500/5' : 'border-cyan-400 bg-cyan-950/20'
                    }`}
                  >
                    {msg.text}
                  </div>
                </div>
              ))}
              {isThinking && (
                <div className="flex items-center gap-3 text-xs text-cyan-400 animate-pulse">
                  <Cpu className="w-5 h-5 animate-spin" /> Processando...
                </div>
              )}
              <div ref={chatBottomRef} />
            </div>

            <form onSubmit={sendChatMessage} className="mt-4 flex flex-col gap-3 pt-3 border-t border-cyan-500/25">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      setInputMode('text')
                      setIsRecordingVoice(false)
                      await cleanupMic()
                    }}
                    className={`px-3 py-1 rounded-lg text-xs flex items-center gap-1.5 ${
                      inputMode === 'text' && !isRecordingVoice ? 'bg-cyan-500 text-black font-bold' : 'bg-cyan-950/40 border border-cyan-500/30 text-cyan-300'
                    }`}
                  >
                    <MessageSquare className="w-3.5 h-3.5" /> Texto
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const nextState = !isRecordingVoice
                      setInputMode('voice')
                      setIsRecordingVoice(nextState)
                      if (nextState) setTtsEnabled(false)
                    }}
                    className={`px-3 py-1 rounded-lg text-xs flex items-center gap-1.5 ${
                      isRecordingVoice ? 'bg-emerald-500 text-black font-bold animate-pulse' : 'bg-cyan-950/40 border border-cyan-500/30 text-cyan-300'
                    }`}
                  >
                    <Mic className="w-3.5 h-3.5" /> {isRecordingVoice ? 'Voz Ativa (Parar)' : 'Voz (Live AGI)'}
                  </button>
                </div>

                {micError && <span className="text-xs text-rose-400">{micError}</span>}
                {isRecordingVoice && !micError && (
                  <span className={`text-xs ${liveConnected ? 'text-emerald-400 animate-pulse' : 'text-amber-400'}`}>
                    {liveConnected ? '● /api/live PCM 16kHz Conectado' : '○ Conectando /api/live...'}
                  </span>
                )}
              </div>

              <div className="flex gap-3">
                <input
                  type="text"
                  placeholder={isRecordingVoice ? '🎤 Microfone ativo...' : 'Digite seu comando...'}
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  className="flex-1 bg-[#050c14] border border-cyan-500/40 rounded-xl px-4 py-3 text-sm text-white"
                />
                <button type="submit" disabled={isThinking} className="px-6 py-3 rounded-xl bg-cyan-500 text-black font-bold text-xs flex items-center gap-2">
                  <Send className="w-4 h-4" /> EXECUTAR
                </button>
              </div>
            </form>
          </div>
        ) : activeTab === 'synapse' ? (
          <SynapseCoreTab
            roomId={roomId}
            deviceId={deviceId}
            onlineDevices={onlineDevices}
            cards={cards}
            wsConnected={wsConnected}
            latency={latency}
            isSpeaking={isSpeaking}
          />
        ) : (
          <div className="flex-1 hud-panel p-6 flex flex-col h-[82vh]">
            <div className="flex items-center justify-between gap-4 border-b border-cyan-500/20 pb-4 mb-4 flex-wrap">
              <div className="flex items-center gap-2">
                <Search className="w-4 h-4 text-cyan-400" />
                <input
                  type="text"
                  placeholder="Pesquisar..."
                  value={cardSearch}
                  onChange={(e) => setCardSearch(e.target.value)}
                  className="bg-[#050c14] border border-cyan-500/30 rounded-xl px-3 py-2 text-xs text-white"
                />
                <select
                  value={cardTypeFilter}
                  onChange={(e) => setCardTypeFilter(e.target.value)}
                  className="bg-[#050c14] border border-cyan-500/30 rounded-xl px-3 py-2 text-xs text-cyan-300"
                >
                  <option value="all">Todos os Tipos ({cards.length})</option>
                  {cardTypes.map((type) => (
                    <option key={type} value={type}>
                      {type}
                    </option>
                  ))}
                </select>
              </div>
              <button onClick={exportCardsJSON} className="px-3.5 py-2 rounded-xl bg-cyan-950/60 border border-cyan-500/30 text-cyan-300 text-xs flex items-center gap-1.5">
                <Download className="w-3.5 h-3.5" /> Exportar
              </button>
            </div>

            <div className="flex-1 overflow-y-auto grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {filteredCards.map((card, idx) => (
                <div key={card.id} className="nexus-grid-card hud-panel rounded-2xl p-5 flex flex-col justify-between bg-[#050c14]/90">
                  <div>
                    <div className="flex items-center justify-between border-b border-cyan-500/20 pb-3 mb-3">
                      <span className="text-xs text-cyan-400 font-bold">
                        #{idx + 1} // {card.title || card.card_type}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button onClick={() => copyCardContent(card)} className="p-1.5 text-cyan-400">
                          <Copy className="w-4 h-4" />
                        </button>
                        <button onClick={() => setFocusedArtifact(card)} className="p-1.5 text-cyan-400">
                          <Maximize2 className="w-4 h-4" />
                        </button>
                        <button onClick={() => deleteCard(card.id)} className="p-1.5 text-rose-400">
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                    <div className="max-h-72 overflow-y-auto">{renderArtifactContent(card, idx, false)}</div>
                  </div>
                  {copiedCardId === card.id && <div className="mt-2 text-xs text-cyan-300">Copiado!</div>}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {settingsModalOpen && (
        <div className="fixed inset-0 bg-black/80 flex items-center justify-center p-4 z-50">
          <div className="hud-panel max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-cyan-500/20 pb-3">
              <h3 className="text-sm font-bold text-white">Configurações</h3>
              <button onClick={() => setSettingsModalOpen(false)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              type="password"
              placeholder="Gemini API Key"
              value={apiKeyInput}
              onChange={(e) => {
                setApiKeyInput(e.target.value)
                localStorage.setItem('skynet_gemini_api_key', e.target.value)
              }}
              className="w-full bg-[#050c14] border border-cyan-500/30 rounded-xl px-3.5 py-2.5 text-xs text-white"
            />
            <div className="flex justify-end">
              <button onClick={() => setSettingsModalOpen(false)} className="px-4 py-2 rounded-xl bg-cyan-500 text-black text-xs font-bold">
                SALVAR
              </button>
            </div>
          </div>
        </div>
      )}

      {focusedArtifact && (() => {
        const isHolo3D = /holo|construct|preset|3d/i.test(focusedArtifact.card_type || '')
        const holoMeta = isHolo3D ? getHoloMeta(focusedArtifact) : null

        return (
          <div
            className="fixed inset-0 bg-black/85 flex items-center justify-center p-2 md:p-4 z-50"
            onClick={() => setFocusedArtifact(null)}
          >
            <div
              className={`hud-panel flex flex-col overflow-hidden ${
                isHolo3D
                  ? 'w-[98vw] h-[95vh] max-w-[98vw] max-h-[95vh] p-3 md:p-4'
                  : 'max-w-4xl w-full max-h-[85vh] p-6 space-y-4 overflow-y-auto'
              }`}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between gap-3 border-b border-cyan-500/30 pb-2.5 shrink-0 font-mono">
                <h3 className="text-sm md:text-base font-bold text-white truncate">
                  {focusedArtifact.title || focusedArtifact.card_type}
                </h3>
                <div className="flex items-center gap-2 text-xs text-cyan-400 shrink-0">
                  {holoMeta && (
                    <>
                      <span className="px-2 py-0.5 rounded bg-cyan-950/60 border border-cyan-500/30 uppercase">
                        {holoMeta.mode}
                      </span>
                      {focusedHoloTelemetry && (
                        <span
                          className={`px-2 py-0.5 rounded border ${
                            focusedHoloTelemetry.status === 'error'
                              ? 'bg-rose-950/70 border-rose-500/40 text-rose-300'
                              : focusedHoloTelemetry.status === 'warn'
                                ? 'bg-amber-950/70 border-amber-500/40 text-amber-300'
                                : 'bg-slate-900 border-cyan-500/30'
                          }`}
                        >
                          {focusedHoloTelemetry.meshes}m / {focusedHoloTelemetry.triangles}t
                        </span>
                      )}
                      <span className="px-2 py-0.5 rounded bg-cyan-950/60 border border-cyan-500/30">
                        {holoMeta.idHex}
                      </span>
                    </>
                  )}
                  <button onClick={() => setFocusedArtifact(null)} className="p-1 text-cyan-300 hover:text-white">
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
              <div className={isHolo3D ? 'flex-1 min-h-0 pt-2 flex flex-col' : ''}>
                {renderArtifactContent(focusedArtifact, 0, true)}
              </div>
            </div>
          </div>
        )
      })()}

      <GestureController
        isOpen={gestureModalOpen}
        onClose={() => setGestureModalOpen(false)}
        cards={cards}
        onSwapCards={handleSwapCards}
        onGestureAction={handleGestureAction}
        forceActive={gestureForceActive}
        onVideoReady={(el) => {
          gestureVideoRef.current = el
          setCameraStreamReady(Boolean(el && el.readyState >= 2 && el.videoWidth > 0 && el.videoHeight > 0))
        }}
      />
    </div>
  )
}
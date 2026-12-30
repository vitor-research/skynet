import React, { useState, useEffect, useRef } from 'react'
import { Send, Copy, Trash2, Wifi, WifiOff, Shield, Smartphone, Mic, Volume2, VolumeX, MessageSquare, Sparkles, Hand, Settings, Maximize2, X, Terminal, Cpu, Search, Layers, Download, CheckSquare, Activity } from 'lucide-react'
import { GestureController } from './GestureController'
import { HoloNodeGraphCard } from './components/skynet/archetypes/HoloNodeGraphCard'
import { ChronoScrubberCard } from './components/skynet/archetypes/ChronoScrubberCard'
import { MatrixCompareHudCard } from './components/skynet/archetypes/MatrixCompareHudCard'
import { LiveTelemetryPulseCard } from './components/skynet/archetypes/LiveTelemetryPulseCard'
import { SynapseCoreTab } from './components/skynet/SynapseCoreTab'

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
  card_type: 'text' | 'code' | 'link' | 'note' | 'image_data_url' | 'action' | 'interactive' | 'timeline' | 'checklist' | 'compare' | 'node_graph'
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
}

interface TimelineItem {
  id?: string
  date: string
  title?: string
  label?: string
  description?: string
  summary?: string
  details?: string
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
    if (isLocal) {
      return ''
    }
  }
  return 'https://skynet-nexus-throw.eneagonlosamigos.workers.dev'
}

const API_BASE = getApiBase()

export default function App() {
  const [roomId, setRoomId] = useState<string | null>(localStorage.getItem('nexus_room_id'))
  const [deviceId, setDeviceId] = useState<string | null>(localStorage.getItem('nexus_device_id'))
  const [token, setToken] = useState<string | null>(localStorage.getItem('nexus_token'))
  const [deviceName, setDeviceName] = useState<string>(localStorage.getItem('nexus_name') || 'PC')
  const [deviceType] = useState<string>(localStorage.getItem('nexus_type') || 'desktop')

  const [pairCodeInput, setPairCodeInput] = useState('')
  const [createdPairCode, setCreatedPairCode] = useState<string | null>(null)

  const [onlineDevices, setOnlineDevices] = useState<Device[]>([])
  const [cards, setCards] = useState<Card[]>([])
  const [latency, setLatency] = useState<number>(160)
  const [wsConnected, setWsConnected] = useState<boolean>(false)

  const [activeTab, setActiveTab] = useState<'chat' | 'synapse' | 'cards'>('chat')

  const [gestureModalOpen, setGestureModalOpen] = useState(false)
  const [gestureForceActive, setGestureForceActive] = useState<boolean | undefined>(undefined)
  const [settingsModalOpen, setSettingsModalOpen] = useState(false)
  const [focusedArtifact, setFocusedArtifact] = useState<Card | null>(null)
  const focusedArtifactRef = useRef<Card | null>(null)

  useEffect(() => {
    focusedArtifactRef.current = focusedArtifact
  }, [focusedArtifact])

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
  const [apiKeyInput, setApiKeyInput] = useState(localStorage.getItem('skynet_gemini_api_key') || '')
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

  const chatBottomRef = useRef<HTMLDivElement | null>(null)
  const audioCtxRef = useRef<AudioContext | null>(null)
  const nextAudioTimeRef = useRef<number>(0)

  const mediaStreamRef = useRef<MediaStream | null>(null)
  const audioProcessorRef = useRef<ScriptProcessorNode | null>(null)
  const audioSourceNodeRef = useRef<MediaStreamAudioSourceNode | null>(null)
  const micAudioCtxRef = useRef<AudioContext | null>(null)
  const isRecordingVoiceRef = useRef<boolean>(false)

  useEffect(() => {
    isRecordingVoiceRef.current = isRecordingVoice
  }, [isRecordingVoice])

  const cleanupMic = async () => {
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
  }

  useEffect(() => {
    let cancelled = false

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

        const AudioCtxClass = window.AudioContext || (window as any).webkitAudioContext
        const micCtx = new AudioCtxClass({ sampleRate: 16000 })
        if (micCtx.state === 'suspended') {
          await micCtx.resume()
        }
        micAudioCtxRef.current = micCtx

        const source = micCtx.createMediaStreamSource(stream)
        audioSourceNodeRef.current = source

        const processor = micCtx.createScriptProcessor(4096, 1, 1)
        audioProcessorRef.current = processor

        processor.onaudioprocess = (e) => {
          if (!isRecordingVoiceRef.current) return
          const ws = wsRef.current
          if (!ws || ws.readyState !== WebSocket.OPEN) return

          const inputData = e.inputBuffer.getChannelData(0)
          const pcm16 = new Int16Array(inputData.length)
          for (let i = 0; i < inputData.length; i++) {
            const s = Math.max(-1, Math.min(1, inputData[i]))
            pcm16[i] = s < 0 ? s * 0x8000 : s * 0x7fff
          }

          const uint8 = new Uint8Array(pcm16.buffer)
          let binary = ''
          const chunkLen = 8192
          for (let i = 0; i < uint8.length; i += chunkLen) {
            const sub = uint8.subarray(i, i + chunkLen)
            binary += String.fromCharCode.apply(null, sub as unknown as number[])
          }
          const base64Audio = btoa(binary)

          try {
            ws.send(
              JSON.stringify({
                api_key: apiKeyInput || undefined,
                realtimeInput: {
                  mediaChunks: [{ mimeType: 'audio/pcm;rate=16000', data: base64Audio }],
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
  }, [isRecordingVoice, apiKeyInput])

  const pcmToWav = (pcmData: Uint8Array, sampleRate = 24000) => {
    const numChannels = 1
    const bitsPerSample = 16
    const byteRate = (sampleRate * numChannels * bitsPerSample) / 8
    const blockAlign = (numChannels * bitsPerSample) / 8
    const dataSize = pcmData.length
    const headerSize = 44
    const totalSize = headerSize + dataSize

    const buffer = new ArrayBuffer(totalSize)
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

    const pcmView = new Uint8Array(buffer, headerSize, dataSize)
    pcmView.set(pcmData)

    return buffer
  }

  const playPcm16Direct = (ctx: AudioContext, bytes: Uint8Array, sampleRate = 24000) => {
    const usableLen = bytes.byteLength - (bytes.byteLength % 2)
    if (usableLen <= 0) return
    const view = new DataView(bytes.buffer, bytes.byteOffset, usableLen)
    const samples = usableLen / 2
    const audioBuffer = ctx.createBuffer(1, samples, sampleRate)
    const channel = audioBuffer.getChannelData(0)
    for (let i = 0; i < samples; i++) {
      channel[i] = view.getInt16(i * 2, true) / 32768
    }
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
  }

  const playAudioChunk = async (base64Audio: string) => {
    if (!ttsEnabled || !base64Audio) return
    let bytes: Uint8Array | null = null
    let ctx: AudioContext | null = null

    try {
      if (!audioCtxRef.current) {
        const AudioCtxClass = window.AudioContext || (window as any).webkitAudioContext
        if (AudioCtxClass) {
          audioCtxRef.current = new AudioCtxClass({ sampleRate: 24000 })
        }
      }
      ctx = audioCtxRef.current
      if (!ctx) return
      if (ctx.state === 'suspended') {
        await ctx.resume()
      }

      const binaryString = atob(base64Audio)
      bytes = new Uint8Array(binaryString.length)
      for (let i = 0; i < binaryString.length; i++) {
        bytes[i] = binaryString.charCodeAt(i)
      }

      const pcmBytes = bytes
      const activeCtx = ctx
      const wavBuffer = pcmToWav(pcmBytes, 24000)

      activeCtx.decodeAudioData(
        wavBuffer,
        (decodedBuffer) => {
          const source = activeCtx.createBufferSource()
          source.buffer = decodedBuffer
          source.connect(activeCtx.destination)

          const startTime = Math.max(activeCtx.currentTime, nextAudioTimeRef.current)
          setIsSpeaking(true)
          source.start(startTime)
          nextAudioTimeRef.current = startTime + decodedBuffer.duration

          source.onended = () => {
            if (activeCtx.currentTime >= nextAudioTimeRef.current - 0.05) {
              setIsSpeaking(false)
            }
          }
        },
        () => {
          playPcm16Direct(activeCtx, pcmBytes, 24000)
        }
      )
    } catch (e) {
      if (ctx && bytes) {
        playPcm16Direct(ctx, bytes, 24000)
      } else {
        console.error('[Audio Playback Error]', e)
      }
    }
  }

  const appendLiveTranscript = (text: string) => {
    if (!text) return
    setChatMessages((prev) => {
      const last = prev[prev.length - 1]
      if (last && last.role === 'model' && last.id.startsWith('live-')) {
        return prev.map((m, idx) => (idx === prev.length - 1 ? { ...m, text: m.text + text } : m))
      }
      return [
        ...prev,
        {
          id: `live-${Date.now()}`,
          role: 'model',
          text,
          timestamp: new Date().toLocaleTimeString(),
        },
      ]
    })
  }

  useEffect(() => {
    if (!roomId || !token || !deviceId) return
    shouldReconnectRef.current = true
    connectWebSocket()
    fetchCards()

    const pollInterval = setInterval(() => {
      fetchCards()
    }, 4000)

    return () => {
      shouldReconnectRef.current = false
      clearInterval(pollInterval)
      if (pingIntervalRef.current) {
        clearInterval(pingIntervalRef.current)
        pingIntervalRef.current = null
      }
      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current)
        reconnectTimeoutRef.current = null
      }
      if (wsRef.current) {
        wsRef.current.close()
        wsRef.current = null
      }
    }
  }, [roomId, token, deviceId])

  useEffect(() => {
    if (activeTab === 'chat') {
      chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' })
    }
  }, [chatMessages, activeTab])

  const connectWebSocket = () => {
    if (!roomId || !token || !deviceId) return

    if (pingIntervalRef.current) {
      clearInterval(pingIntervalRef.current)
      pingIntervalRef.current = null
    }
    if (wsRef.current) {
      wsRef.current.onclose = null
      wsRef.current.close()
      wsRef.current = null
    }

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
    const isLocal =
      window.location.hostname === 'localhost' ||
      window.location.hostname === '127.0.0.1' ||
      window.location.hostname.startsWith('192.168.') ||
      window.location.hostname.startsWith('10.') ||
      window.location.hostname.startsWith('172.')

    const query = `room_id=${encodeURIComponent(roomId)}&token=${encodeURIComponent(token)}&device_id=${encodeURIComponent(deviceId)}&deviceId=${encodeURIComponent(deviceId)}`
    const wsUrl = isLocal
      ? `${protocol}//${window.location.hostname}:8787/api/ws?${query}`
      : `wss://skynet-nexus-throw.eneagonlosamigos.workers.dev/api/ws?${query}`

    const ws = new WebSocket(wsUrl)
    wsRef.current = ws

    ws.onopen = () => {
      setWsConnected(true)
      pingIntervalRef.current = window.setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'ping', timestamp: Date.now() }))
        }
      }, 5000)
    }

    ws.onmessage = (event) => {
      try {
        if (typeof event.data !== 'string') return
        const data = JSON.parse(event.data)

        if (data.type === 'presence') {
          setOnlineDevices(data.devices)
        } else if (data.type === 'pong') {
          setLatency(Date.now() - data.clientTimestamp)
        } else if (data.type === 'card:new') {
          setCards((prev) => [
            {
              id: data.cardId,
              sender_name: data.senderName,
              target_device_id: data.targetDeviceId,
              card_type: data.cardType,
              title: data.title,
              content: data.content,
              created_at: data.createdAt,
              status: data.status,
            },
            ...prev,
          ])
        } else if (data.type === 'card:delete') {
          setCards((prev) => prev.filter((c) => c.id !== data.cardId))
        } else if (data.type === 'throw_card' || data.type === 'nexus_throw_card') {
          if (data.card) {
            setCards((prev) => {
              if (prev.some((c) => c.id === data.card.id)) return prev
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
        } else if (data.serverContent) {
          const inTranscript = data.serverContent?.inputTranscription?.text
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

          const parts = data.serverContent?.modelTurn?.parts || []
          for (const part of parts) {
            if (part?.inlineData?.mimeType?.startsWith('audio/') && part?.inlineData?.data) {
              playAudioChunk(part.inlineData.data)
            }
            if (part?.text) {
              appendLiveTranscript(part.text)
            }
          }

          const outTranscript = data.serverContent?.outputTranscription?.text
          if (outTranscript) {
            appendLiveTranscript(outTranscript)
          }

          if (data.serverContent?.turnComplete) {
            setChatMessages((prev) =>
              prev.map((m, i) =>
                i === prev.length - 1 && m.id.startsWith('live-')
                  ? { ...m, id: `live-done-${Date.now()}` }
                  : m
              )
            )
          }
        }
      } catch (err) {
        console.error('WS parse error:', err)
      }
    }

    ws.onclose = () => {
      setWsConnected(false)
      if (pingIntervalRef.current) {
        clearInterval(pingIntervalRef.current)
        pingIntervalRef.current = null
      }
      if (shouldReconnectRef.current) {
        reconnectTimeoutRef.current = window.setTimeout(connectWebSocket, 3000)
      }
    }
  }

  const fetchCards = async () => {
    if (!roomId) return
    try {
      const res = await fetch(`${API_BASE}/api/cards?room_id=${roomId}`)
      if (res.ok) {
        const data = await res.json()
        setCards(data)
      }
    } catch (err) {
      console.error('Failed to fetch cards:', err)
    }
  }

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

  const deleteCard = async (cardId: string) => {
    try {
      await fetch(`${API_BASE}/api/cards/${cardId}?room_id=${roomId}`, { method: 'DELETE' })
      setCards((prev) => prev.filter((c) => c.id !== cardId))
    } catch (err) {
      console.error(err)
    }
  }

  const handleSwapCards = (idxA: number, idxB: number) => {
    const updated = [...cards]
    const temp = updated[idxA]
    updated[idxA] = updated[idxB]
    updated[idxB] = temp
    setCards(updated)
  }

  const handleGestureAction = (event: { type: string; x: number; y: number; cardIndex?: number }) => {
    if (event.type === 'palm_spread') {
      if (focusedArtifactRef.current) {
        setFocusedArtifact(null)
      } else if (cards.length > 0 && event.cardIndex !== undefined && event.cardIndex >= 0 && event.cardIndex < cards.length) {
        const card = cards[event.cardIndex]
        if (card) {
          setFocusedArtifact({
            ...card,
            title: `[PALM SPREAD] ${card.title}`,
          })
        }
      }
    } else if (event.type === 'swipe_left' || event.type === 'swipe_right') {
      if (!focusedArtifactRef.current) {
        setActiveTab((prevTab) => {
          if (prevTab === 'chat') return event.type === 'swipe_right' ? 'synapse' : 'chat'
          if (prevTab === 'synapse') return event.type === 'swipe_right' ? 'cards' : 'chat'
          return event.type === 'swipe_right' ? 'cards' : 'synapse'
        })
      }
    } else if (event.type === 'edge_throw') {
      if (cards.length > 0) {
        const targetIdx = event.cardIndex !== undefined && event.cardIndex >= 0 ? event.cardIndex : 0
        const card = cards[targetIdx] || cards[0]
        const targetDev = onlineDevices.find((d) => d.deviceId !== deviceId) || onlineDevices[0]
        if (card && targetDev && wsRef.current?.readyState === WebSocket.OPEN) {
          wsRef.current.send(
            JSON.stringify({
              type: 'throw_card',
              cardId: card.id,
              targetDeviceId: targetDev.deviceId,
              card,
            })
          )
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
      }
    }
  }

  const copyCardContent = (card: Card) => {
    navigator.clipboard.writeText(card.content)
    setCopiedCardId(card.id)
    setTimeout(() => setCopiedCardId(null), 2000)
  }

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

    const newUserMsg: ChatMessage = {
      id: Date.now().toString(),
      role: 'user',
      text: userText,
      timestamp: new Date().toLocaleTimeString(),
    }

    setChatMessages((prev) => [...prev, newUserMsg])
    setIsThinking(true)

    try {
      const res = await fetch(`${API_BASE}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: actualMessage,
          roomId,
          apiKey: apiKeyInput || undefined,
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

      const modelMsgId = (Date.now() + 1).toString()
      setChatMessages((prev) => [
        ...prev,
        { id: modelMsgId, role: 'model', text: '', timestamp: new Date().toLocaleTimeString() },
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
              setChatMessages((prev) =>
                prev.map((msg) => (msg.id === modelMsgId ? { ...msg, text: accumulatedText } : msg))
              )
            }
            if (data.fullText && !accumulatedText) {
              accumulatedText = data.fullText
              setChatMessages((prev) =>
                prev.map((msg) => (msg.id === modelMsgId ? { ...msg, text: accumulatedText } : msg))
              )
            }
            if (data.toolActions && Array.isArray(data.toolActions)) {
              for (const act of data.toolActions) {
                const name = act.name
                const resp = act.response || {}
                if (name === 'switch_audio_mode') {
                  if (resp.target === 'input') {
                    const voiceOn = resp.mode === 'audio'
                    setInputMode(voiceOn ? 'voice' : 'text')
                    setIsRecordingVoice(voiceOn)
                  } else {
                    setTtsEnabled(resp.mode === 'audio')
                    setAudioModeActive(resp.mode === 'audio')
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
            }
          }
        }
      }
    } catch (err: any) {
      setChatMessages((prev) => [
        ...prev,
        {
          id: (Date.now() + 1).toString(),
          role: 'model',
          text: `Erro de rede ao conectar ao SKYNET Cloud Worker: ${err.message}`,
          timestamp: new Date().toLocaleTimeString(),
        },
      ])
    } finally {
      setIsThinking(false)
    }
  }

  const filteredCards = cards.filter((card) => {
    const matchesSearch =
      (card.title && card.title.toLowerCase().includes(cardSearch.toLowerCase())) ||
      card.content.toLowerCase().includes(cardSearch.toLowerCase()) ||
      card.card_type.toLowerCase().includes(cardSearch.toLowerCase())
    const matchesType = cardTypeFilter === 'all' || card.card_type === cardTypeFilter
    return matchesSearch && matchesType
  })

  const renderArtifactContent = (card: Card, index: number = 0) => {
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

    if (parsed && typeof parsed === 'object') {
      const archetype = card.card_type || parsed.archetype
      if (archetype === 'holo_node_graph' || archetype === 'node_graph' || parsed.nodes) {
        return <HoloNodeGraphCard hud={hud} data={parsed} index={index} />
      }
      if (archetype === 'chrono_scrubber' || archetype === 'timeline' || parsed.events) {
        return <ChronoScrubberCard hud={hud} data={parsed} index={index} />
      }
      if (archetype === 'matrix_compare_hud' || archetype === 'compare' || parsed.columns) {
        return <MatrixCompareHudCard hud={hud} data={parsed} index={index} />
      }
      if (archetype === 'live_telemetry_pulse' || parsed.fps !== undefined || parsed.metrics) {
        return <LiveTelemetryPulseCard hud={hud} data={parsed} index={index} />
      }
    }

    if (Array.isArray(parsed) && parsed.length > 0 && (parsed[0].date || parsed[0].label || parsed[0].title)) {
      return (
        <div className="space-y-3 py-1">
          <div className="relative border-l border-cyan-500/40 ml-2 space-y-4 pl-3">
            {parsed.map((item: TimelineItem, i: number) => (
              <div key={item.date ? `${item.date}-${i}` : i}>
                <div className="text-[11px] text-cyan-300 font-mono">{item.date || `Nodo 0${i + 1}`}</div>
                <div className="text-xs font-bold text-white mt-0.5">{item.title || item.label}</div>
                <div className="text-[11px] text-slate-300 mt-1">{item.description || item.summary || item.details}</div>
              </div>
            ))}
          </div>
        </div>
      )
    }

    if (Array.isArray(parsed) && parsed.length > 0 && (parsed[0].task || parsed[0].text)) {
      return (
        <div className="space-y-2 py-1">
          {parsed.map((item: any, i: number) => (
            <div key={i} className="flex items-center gap-2.5 text-xs text-slate-200 bg-cyan-950/20 p-2.5 rounded-xl border border-cyan-500/20">
              <CheckSquare className="w-4 h-4 text-cyan-400 shrink-0" />
              <span>{item.task || item.text}</span>
            </div>
          ))}
        </div>
      )
    }

    if (card.card_type === 'code') {
      return (
        <pre className="p-4 rounded-xl bg-[#030712] border border-cyan-500/30 text-xs text-cyan-200 overflow-x-auto font-mono leading-relaxed">
          {card.content}
        </pre>
      )
    }

    return <div className="text-xs text-slate-200 whitespace-pre-wrap leading-relaxed font-mono">{card.content}</div>
  }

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
          <button onClick={() => setTtsEnabled(!ttsEnabled)} className="p-2 rounded-xl border border-cyan-500/30 text-cyan-400">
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
                      setAudioModeActive(false)
                      setIsRecordingVoice(false)
                      await cleanupMic()
                    }}
                    className={`px-3 py-1 rounded-lg text-xs flex items-center gap-1.5 ${
                      inputMode === 'text' ? 'bg-cyan-500 text-black font-bold' : 'bg-cyan-950/40 border border-cyan-500/30 text-cyan-300'
                    }`}
                  >
                    <MessageSquare className="w-3.5 h-3.5" /> Texto
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const nextState = !isRecordingVoice
                      setInputMode('voice')
                      setAudioModeActive(nextState)
                      setIsRecordingVoice(nextState)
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
                  <span className="text-xs text-emerald-400 animate-pulse">● Canal PCM 16kHz Enviando</span>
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
                  <option value="all">Todos</option>
                  <option value="timeline">Timeline</option>
                  <option value="code">Código</option>
                  <option value="checklist">Checklist</option>
                  <option value="note">Nota</option>
                  <option value="action">Ação</option>
                </select>
              </div>
              <button onClick={exportCardsJSON} className="px-3.5 py-2 rounded-xl bg-cyan-950/60 border border-cyan-500/30 text-cyan-300 text-xs flex items-center gap-1.5">
                <Download className="w-3.5 h-3.5" /> Exportar
              </button>
            </div>

            <div className="flex-1 overflow-y-auto grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {filteredCards.map((card, idx) => (
                <div key={card.id} className="hud-panel rounded-2xl p-5 flex flex-col justify-between bg-[#050c14]/90">
                  <div>
                    <div className="flex items-center justify-between border-b border-cyan-500/20 pb-3 mb-3">
                      <span className="text-xs text-cyan-400 font-bold">#{idx + 1} // {card.title || card.card_type}</span>
                      <div className="flex items-center gap-1.5">
                        <button onClick={() => copyCardContent(card)} className="p-1.5 text-cyan-400"><Copy className="w-4 h-4" /></button>
                        <button onClick={() => setFocusedArtifact(card)} className="p-1.5 text-cyan-400"><Maximize2 className="w-4 h-4" /></button>
                        <button onClick={() => deleteCard(card.id)} className="p-1.5 text-rose-400"><Trash2 className="w-4 h-4" /></button>
                      </div>
                    </div>
                    <div className="max-h-72 overflow-y-auto">{renderArtifactContent(card, idx)}</div>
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
              <button onClick={() => setSettingsModalOpen(false)}><X className="w-4 h-4" /></button>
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

      {focusedArtifact && (
        <div className="fixed inset-0 bg-black/85 flex items-center justify-center p-6 z-50" onClick={() => setFocusedArtifact(null)}>
          <div className="hud-panel max-w-4xl w-full max-h-[85vh] p-6 space-y-4 overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-cyan-500/30 pb-3">
              <h3 className="text-base font-bold text-white">{focusedArtifact.title || focusedArtifact.card_type}</h3>
              <button onClick={() => setFocusedArtifact(null)}><X className="w-4 h-4" /></button>
            </div>
            <div>{renderArtifactContent(focusedArtifact)}</div>
          </div>
        </div>
      )}

      <GestureController
        isOpen={gestureModalOpen}
        onClose={() => setGestureModalOpen(false)}
        cards={cards}
        onSwapCards={handleSwapCards}
        onGestureAction={handleGestureAction}
        forceActive={gestureForceActive}
      />
    </div>
  )
}
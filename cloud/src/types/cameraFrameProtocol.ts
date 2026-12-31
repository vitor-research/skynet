export interface CameraFrameRequestMessage {
  type: 'camera:frame_request'
  requestId: string
  reason?: string
  maxWidth?: number
  quality?: number
}

export interface CameraFrameResponseMessage {
  type: 'camera:frame_response'
  requestId: string
  ok: boolean
  reason?: string
  mimeType?: 'image/jpeg'
  data?: string // base64 sem prefixo data:image/jpeg;base64,
  width?: number
  height?: number
}

export function captureVideoFrameJpeg(
  video: HTMLVideoElement | null,
  maxWidth = 640,
  quality = 0.6
): { base64: string; width: number; height: number } | null {
  console.log('[CameraCapture] Iniciando captura de frame do vídeo...', { maxWidth, quality, readyState: video?.readyState, videoWidth: video?.videoWidth, videoHeight: video?.videoHeight })
  if (!video || video.readyState < 2 || !video.videoWidth || !video.videoHeight) {
    console.warn('[CameraCapture] Vídeo inválido ou não pronto para captura', { hasVideo: Boolean(video), readyState: video?.readyState, videoWidth: video?.videoWidth, videoHeight: video?.videoHeight })
    return null
  }
  const scale = Math.min(1, maxWidth / video.videoWidth)
  const width = Math.max(1, Math.round(video.videoWidth * scale))
  const height = Math.max(1, Math.round(video.videoHeight * scale))
  console.log('[CameraCapture] Dimensões calculadas:', { originalWidth: video.videoWidth, originalHeight: video.videoHeight, width, height, scale })

  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    console.error('[CameraCapture] Falha ao obter contexto 2d do canvas')
    return null
  }

  console.log('[CameraCapture] Desenhando frame no canvas...')
  ctx.drawImage(video, 0, 0, width, height)
  
  console.log('[CameraCapture] Convertendo canvas para JPEG base64...')
  const dataUrl = canvas.toDataURL('image/jpeg', quality)
  const commaIdx = dataUrl.indexOf(',')
  if (commaIdx === -1) {
    console.error('[CameraCapture] DataURL inválida gerada pelo canvas')
    return null
  }

  const base64 = dataUrl.slice(commaIdx + 1)
  console.log('[CameraCapture] Frame capturado com sucesso!', { base64Length: base64.length, width, height })

  return {
    base64,
    width,
    height,
  }
}
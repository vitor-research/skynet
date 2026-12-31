import { useEffect, useRef } from 'react'
import type {
  CameraFrameRequestMessage,
  CameraFrameResponseMessage,
} from '../../../src/types/cameraFrameProtocol'

interface UseCameraFrameBridgeOptions {
  ws: WebSocket | null
  videoRef: React.RefObject<HTMLVideoElement | null>
  cameraActive: boolean
  visionPermissionEnabled: boolean
  onFrameRequested?: (reason?: string) => void
}

function captureVideoElementJpeg(video: HTMLVideoElement | null, maxWidth = 640, quality = 0.6) {
  if (!video || video.readyState < 2 || !video.videoWidth || !video.videoHeight) return null
  const scale = Math.min(1, maxWidth / video.videoWidth)
  const width = Math.max(1, Math.round(video.videoWidth * scale))
  const height = Math.max(1, Math.round(video.videoHeight * scale))
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.drawImage(video, 0, 0, width, height)
  const dataUrl = canvas.toDataURL('image/jpeg', quality)
  const idx = dataUrl.indexOf(',')
  if (idx === -1) return null
  return { base64: dataUrl.slice(idx + 1), width, height }
}

export function useCameraFrameBridge({
  ws,
  videoRef,
  cameraActive,
  visionPermissionEnabled,
  onFrameRequested,
}: UseCameraFrameBridgeOptions) {
  const lastCaptureAtRef = useRef(0)

  useEffect(() => {
    if (!ws) return

    const onMessage = (event: MessageEvent) => {
      if (typeof event.data !== 'string') return
      let msg: any
      try {
        msg = JSON.parse(event.data)
      } catch {
        return
      }

      if (msg?.type !== 'camera:frame_request') return
      const req = msg as CameraFrameRequestMessage
      onFrameRequested?.(req.reason)

      const sendResponse = (payload: CameraFrameResponseMessage) => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify(payload))
        } else {
          console.warn('[CameraBridge] WebSocket não está aberto (readyState =', ws.readyState, ')')
        }
      }

      if (!visionPermissionEnabled) {
        sendResponse({ type: 'camera:frame_response', requestId: req.requestId, ok: false, reason: 'vision_permission_disabled' })
        return
      }

      const video = videoRef.current
      const videoReady = Boolean(video && video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0)
      if (!cameraActive && !videoReady) {
        sendResponse({ type: 'camera:frame_response', requestId: req.requestId, ok: false, reason: 'camera_inactive' })
        return
      }

      const now = Date.now()
      if (now - lastCaptureAtRef.current < 1500) {
        sendResponse({ type: 'camera:frame_response', requestId: req.requestId, ok: false, reason: 'rate_limited' })
        return
      }

      const captured = captureVideoElementJpeg(video, req.maxWidth ?? 640, req.quality ?? 0.6)
      if (!captured) {
        sendResponse({ type: 'camera:frame_response', requestId: req.requestId, ok: false, reason: 'capture_failed' })
        return
      }

      lastCaptureAtRef.current = now
      sendResponse({
        type: 'camera:frame_response',
        requestId: req.requestId,
        ok: true,
        mimeType: 'image/jpeg',
        data: captured.base64,
        width: captured.width,
        height: captured.height,
      })
    }

    ws.addEventListener('message', onMessage)
    return () => ws.removeEventListener('message', onMessage)
  }, [ws, videoRef, cameraActive, visionPermissionEnabled, onFrameRequested])
}
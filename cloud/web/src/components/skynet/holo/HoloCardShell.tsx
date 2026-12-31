import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react'
import { Maximize2, Send } from 'lucide-react'
import { HUDMetadata, CardPayload } from '../../../../../src/types/skynetCards'
import { HoloNode, HoloTelemetry, MAX_HOLO_NODES, validateScriptCode } from '../../../../../src/types/skynetHolo'
import { buildSandboxSrcDoc } from './sandboxRuntime'

interface HoloCardShellProps {
  hud: HUDMetadata
  content: CardPayload
  index: number
  isMaximized?: boolean
  hideHeader?: boolean
  onTelemetryChange?: (telemetry: HoloTelemetry | null) => void
  onThrowToDevice?: (cardIndex: number, targetDevice?: string) => void
  onAction?: (actionName: string, payload?: unknown) => void
}

function createHoloMaterial(colorHex = '#00f0ff', opacity = 0.78, timeUniform: { value: number }) {
  const THREE = (window as any).THREE
  if (!THREE) return null
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uOpacity: { value: opacity },
      uTime: timeUniform,
    },
    vertexShader: `varying vec3 vN; varying vec3 vV; varying vec3 vW; void main(){ vec4 wp = modelMatrix*vec4(position,1.0); vW = wp.xyz; vec4 mv = viewMatrix*wp; vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix*mv; }`,
    fragmentShader: `uniform vec3 uColor; uniform float uOpacity; uniform float uTime; varying vec3 vN; varying vec3 vV; varying vec3 vW; void main(){ float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.0); float scan = 0.88 + 0.12 * sin(vW.y*16.0 - uTime*2.4); float a = clamp((0.28 + f*0.72)*scan*uOpacity, 0.0, 1.0); gl_FragColor = vec4(mix(uColor, vec3(0.9,0.99,1.0), f*0.45), a); }`,
  })
}

function parseSvgShapes(svgPath: string, THREE: any) {
  const shape = new THREE.Shape()
  const cmds = svgPath.match(/[a-zA-Z][^a-zA-Z]*/g) || []
  let cx = 0, cy = 0
  for (const cmd of cmds) {
    const t = cmd[0]
    const nums = (cmd.slice(1).match(/-?\d*\.?\d+/g) || []).map(Number)
    if ((t === 'M' || t === 'm') && nums.length >= 2) {
      cx = t === 'm' ? cx + nums[0] : nums[0]
      cy = t === 'm' ? cy + nums[1] : nums[1]
      shape.moveTo(cx, cy)
    } else if ((t === 'L' || t === 'l') && nums.length >= 2) {
      cx = t === 'l' ? cx + nums[0] : nums[0]
      cy = t === 'l' ? cy + nums[1] : nums[1]
      shape.lineTo(cx, cy)
    } else if (t === 'Z' || t === 'z') {
      shape.closePath()
    }
  }
  return [shape]
}

function buildObjectFromNode(
  node: HoloNode,
  timeUniform: { value: number },
  animatedRefs: any[],
  lod: number,
  budget: { count: number }
): any {
  const THREE = (window as any).THREE
  if (!THREE || budget.count >= MAX_HOLO_NODES) return new THREE.Group()
  budget.count += 1
  const segScale = lod === 1 ? 0.5 : lod === 3 ? 1.35 : 1

  if (node.type === 'group') {
    const g = new THREE.Group()
    if (node.pos) g.position.set(...node.pos)
    if (node.rot) g.rotation.set(...node.rot)
    for (const child of node.children || []) {
      if (budget.count >= MAX_HOLO_NODES) break
      g.add(buildObjectFromNode(child, timeUniform, animatedRefs, lod, budget))
    }
    if (node.anim) animatedRefs.push({ obj: g, anim: node.anim, speed: node.speed ?? 1, basePos: g.position.clone(), radius: Math.hypot(g.position.x, g.position.z) || 1.5 })
    return g
  }

  if (node.type === 'radial') {
    const g = new THREE.Group()
    g.position.set(...(node.origin ?? [0, 0, 0]))
    const count = node.count ?? 6
    const radius = node.radius ?? 2
    const axis = node.axis ?? 'y'
    const childTemplate = node.children?.[0]
    if (childTemplate) {
      for (let i = 0; i < count && budget.count < MAX_HOLO_NODES; i++) {
        const a = (i / count) * Math.PI * 2
        const child = buildObjectFromNode(childTemplate, timeUniform, animatedRefs, lod, budget)
        if (axis === 'x') { child.position.set(0, Math.cos(a) * radius, Math.sin(a) * radius); child.rotation.x = a }
        else if (axis === 'z') { child.position.set(Math.cos(a) * radius, Math.sin(a) * radius, 0); child.rotation.z = a }
        else { child.position.set(Math.cos(a) * radius, 0, Math.sin(a) * radius); child.rotation.y = -a }
        g.add(child)
      }
    }
    return g
  }

  if (node.type === 'grid3d') {
    const g = new THREE.Group()
    const [cx, cy, cz] = node.counts ?? [3, 1, 3]
    const [sx, sy, sz] = node.spacing ?? [1.5, 1.5, 1.5]
    const [ox, oy, oz] = node.origin ?? [0, 0, 0]
    const tpl = node.children?.[0]
    if (tpl) {
      for (let ix = 0; ix < cx && budget.count < MAX_HOLO_NODES; ix++) {
        for (let iy = 0; iy < cy && budget.count < MAX_HOLO_NODES; iy++) {
          for (let iz = 0; iz < cz && budget.count < MAX_HOLO_NODES; iz++) {
            const child = buildObjectFromNode({ ...tpl, pos: [0, 0, 0] }, timeUniform, animatedRefs, lod, budget)
            child.position.set(ox + ix * sx, oy + iy * sy, oz + iz * sz)
            g.add(child)
          }
        }
      }
    }
    return g
  }

  let geom: any
  if (node.type === 'box') {
    const [w, h, d] = node.size ?? [1, 1, 1]
    geom = new THREE.BoxGeometry(w, h, d)
  } else if (node.type === 'cyl') {
    geom = new THREE.CylinderGeometry(node.radiusTop ?? 0.5, node.radiusBottom ?? 0.5, node.height ?? 1.5, Math.max(8, Math.round((node.segments ?? 24) * segScale)))
  } else if (node.type === 'sphere') {
    geom = new THREE.SphereGeometry(node.radius ?? 0.7, Math.max(10, Math.round(24 * segScale)), Math.max(8, Math.round(18 * segScale)))
  } else if (node.type === 'torus') {
    geom = new THREE.TorusGeometry(node.radius ?? 1.5, node.tube ?? 0.08, 12, Math.max(24, Math.round(64 * segScale)))
  } else if (node.type === 'ring') {
    geom = new THREE.RingGeometry(node.innerRadius ?? 0.8, node.outerRadius ?? 1.1, Math.max(20, Math.round(48 * segScale)))
  } else if (node.type === 'extrude') {
    const shapes = node.svgPath
      ? parseSvgShapes(node.svgPath, THREE)
      : (() => {
          const s = new THREE.Shape()
          const pts = node.points && node.points.length >= 3 ? node.points : [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]]
          s.moveTo(pts[0][0], pts[0][1])
          for (let i = 1; i < pts.length; i++) s.lineTo(pts[i][0], pts[i][1])
          s.closePath()
          return [s]
        })()
    geom = new THREE.ExtrudeGeometry(shapes, { depth: node.depth ?? 0.5, bevelEnabled: true, bevelSegments: lod === 1 ? 1 : 2, bevelSize: 0.04, bevelThickness: 0.04 })
    geom.center()
  } else if (node.type === 'tube') {
    const pts = (node.path && node.path.length >= 2 ? node.path : [[0, 0, 0], [0, 1, 0], [0, 2, 1]]).map((p) => new THREE.Vector3(p[0], p[1], p[2]))
    geom = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), Math.max(24, Math.round(64 * segScale)), node.radius ?? 0.1, 12, false)
  } else if (node.type === 'lathe') {
    const pts = (node.points && node.points.length >= 2 ? node.points : [[0, 0], [0.8, 0.2], [0.5, 1.0], [0.2, 1.8]]).map((p) => new THREE.Vector2(p[0], p[1]))
    geom = new THREE.LatheGeometry(pts, Math.max(12, Math.round((node.segments ?? 32) * segScale)))
  } else {
    geom = new THREE.BoxGeometry(1, 1, 1)
  }

  const mesh = new THREE.Mesh(geom, createHoloMaterial(node.color, node.opacity, timeUniform))
  if (node.pos) mesh.position.set(...node.pos)
  if (node.rot) mesh.rotation.set(...node.rot)
  if (node.anim) animatedRefs.push({ obj: mesh, anim: node.anim, speed: node.speed ?? 1, basePos: mesh.position.clone(), radius: Math.hypot(mesh.position.x, mesh.position.z) || 1.5 })
  return mesh
}

function HoloLabViewer({
  presetId,
  dsl,
  mode,
  script,
  lod,
  onTelemetry,
}: {
  presetId?: string
  dsl?: HoloNode[]
  mode: string
  script?: string
  lod: number
  onTelemetry: (t: HoloTelemetry) => void
}) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const iframeRef = useRef<HTMLIFrameElement | null>(null)
  const rendererRef = useRef<any>(null)
  const onTelemetryRef = useRef(onTelemetry)
  onTelemetryRef.current = onTelemetry

  const instanceId = useMemo(() => `holo-${Math.random().toString(36).slice(2, 9)}`, [])

  const parsedNodes = useMemo<HoloNode[]>(() => {
    if (mode === 'script') return []
    if (Array.isArray(dsl) && dsl.length > 0) return dsl
    if (presetId === 'station') return [{ type: 'radial', count: 6, radius: 2.3, children: [{ type: 'box', size: [0.35, 0.35, 1.4], color: '#38bdf8' }] }]
    return [{ type: 'box', size: [1.5, 1.5, 1.5], color: '#00f0ff', anim: 'spin' }]
  }, [dsl, presetId, mode])

  useEffect(() => {
    const onMessage = (ev: MessageEvent) => {
      const data = ev.data
      if (data?.source === 'skynet-holo-sandbox' && data.instanceId === instanceId && data.type === 'telemetry') {
        onTelemetryRef.current(data.telemetry)
      }
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [instanceId])

  useEffect(() => {
    const dprCap = lod === 1 ? 1 : lod === 3 ? 2 : 1.5
    if (mode === 'script' && iframeRef.current?.contentWindow) {
      iframeRef.current.contentWindow.postMessage({ source: 'skynet-holo-host', type: 'set_dpr', dprCap }, '*')
    } else if (rendererRef.current && containerRef.current) {
      rendererRef.current.setPixelRatio(Math.min(window.devicePixelRatio || 1, dprCap))
      rendererRef.current.setSize(containerRef.current.clientWidth, containerRef.current.clientHeight)
    }
  }, [lod, mode])

  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    const dprCap = lod === 1 ? 1 : lod === 3 ? 2 : 1.5

    if (mode === 'script') {
      const check = validateScriptCode(script || '')
      if (!check.ok) {
        container.innerHTML = `<div class="flex items-center justify-center h-full text-xs text-rose-400 font-mono p-4">${check.error}</div>`
        onTelemetryRef.current({ meshes: 0, triangles: 0, boxSize: [0, 0, 0], status: 'error', error: check.error })
        return
      }
      const iframe = document.createElement('iframe')
      iframe.setAttribute('sandbox', 'allow-scripts')
      iframe.className = 'w-full h-full border-0'
      iframe.srcdoc = buildSandboxSrcDoc({ script: script || '', dprCap, instanceId })
      container.innerHTML = ''
      container.appendChild(iframe)
      iframeRef.current = iframe
      return () => {
        iframeRef.current = null
        iframe.src = 'about:blank'
        iframe.remove()
      }
    }

    const THREE = (window as any).THREE
    const OrbitCtrl = THREE?.OrbitControls || (window as any).OrbitControls
    if (!THREE || !OrbitCtrl) {
      container.innerHTML = '<div class="flex items-center justify-center h-full text-xs text-cyan-400 font-mono">Three.js indisponível</div>'
      return
    }

    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(46, container.clientWidth / Math.max(1, container.clientHeight), 0.1, 300)
    camera.position.set(6, 4.5, 7)
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, dprCap))
    renderer.setSize(container.clientWidth, container.clientHeight)
    renderer.domElement.addEventListener('webglcontextlost', (e: Event) => e.preventDefault(), false)
    rendererRef.current = renderer
    container.innerHTML = ''
    container.appendChild(renderer.domElement)

    const controls = new OrbitCtrl(camera, renderer.domElement)
    controls.enableDamping = true
    const grid = new THREE.GridHelper(16, 16, 0x0ea5e9, 0x1e293b)
    grid.position.y = -2.2
    scene.add(grid)

    const timeUniform = { value: 0 }
    const root = new THREE.Group()
    const animatedRefs: any[] = []
    const budget = { count: 0 }
    for (const n of parsedNodes) root.add(buildObjectFromNode(n, timeUniform, animatedRefs, lod, budget))
    scene.add(root)

    let meshes = 0, triangles = 0
    root.traverse((o: any) => {
      if (o.isMesh && o.geometry) {
        meshes += 1
        const idx = o.geometry.index
        const pos = o.geometry.attributes?.position
        triangles += idx ? Math.floor(idx.count / 3) : pos ? Math.floor(pos.count / 3) : 0
      }
    })
    const box = new THREE.Box3().setFromObject(root)
    const sz = box.isEmpty() ? new THREE.Vector3() : box.getSize(new THREE.Vector3())
    onTelemetryRef.current({
      meshes,
      triangles,
      boxSize: [Number(sz.x.toFixed(2)), Number(sz.y.toFixed(2)), Number(sz.z.toFixed(2))],
      status: meshes ? 'ok' : 'empty',
      error: meshes ? undefined : 'Nenhuma malha válida no DSL.',
    })

    let rafId = 0
    const clock = new THREE.Clock()
    const animate = () => {
      rafId = requestAnimationFrame(animate)
      const t = clock.getElapsedTime()
      timeUniform.value = t
      for (const item of animatedRefs) {
        if (item.anim === 'spin') item.obj.rotation.y += 0.012 * item.speed
        if (item.anim === 'float') item.obj.position.y = item.basePos.y + Math.sin(t * item.speed) * 0.18
        if (item.anim === 'pulse') item.obj.scale.setScalar(1 + Math.sin(t * item.speed * 2) * 0.08)
        if (item.anim === 'orbit') { item.obj.position.x = Math.cos(t * item.speed) * item.radius; item.obj.position.z = Math.sin(t * item.speed) * item.radius }
      }
      controls.update()
      renderer.render(scene, camera)
    }
    animate()

    return () => {
      cancelAnimationFrame(rafId)
      controls.dispose()
      rendererRef.current = null
      scene.traverse((o: any) => {
        if (o.geometry) o.geometry.dispose()
        if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m: any) => m.dispose())
      })
      renderer.dispose()
    }
  }, [parsedNodes, mode, script, instanceId])

  return (
    <div
      ref={containerRef}
      className="relative w-full flex-1 min-h-[68vh] sm:min-h-[76vh] h-full rounded-xl bg-[#030712] border border-cyan-500/40 overflow-hidden cursor-grab active:cursor-grabbing"
    />
  )
}

export function HoloCardShell({
  hud,
  content,
  index,
  isMaximized,
  hideHeader,
  onTelemetryChange,
  onThrowToDevice,
  onAction,
}: HoloCardShellProps) {
  const [isExpanded, setIsExpanded] = useState(Boolean(isMaximized))
  const [currentLod, setCurrentLod] = useState<number>(hud.lod || 2)
  const [telemetry, setTelemetry] = useState<HoloTelemetry | null>(null)
  const reportedKeyRef = useRef<string>('')

  useEffect(() => {
    if (isMaximized) setIsExpanded(true)
  }, [isMaximized])

  const parsed = useMemo(() => {
    let base: any = content
    if (typeof base?.content === 'string') {
      try { base = JSON.parse(base.content) } catch {}
    } else if (base?.content && typeof base.content === 'object') {
      base = base.content
    }
    const contentAny = content as any
    const hudAny = hud as any
    const holoId = contentAny?.holoId || base?.holoId || hudAny.idHex || String(index)
    const mode = contentAny?.mode || base?.mode || hudAny.mode || 'dsl'
    const dsl = contentAny?.dsl || base?.dsl || base?.data?.dsl || base?.nodes
    const presetId = contentAny?.presetId || base?.presetId || base?.data?.presetId
    const script = contentAny?.script || base?.script || base?.data?.script
    const nodeCount = Array.isArray(dsl) ? dsl.length : 0
    const scriptLines = typeof script === 'string' ? script.split('\n').length : 0
    return { holoId, mode, dsl: Array.isArray(dsl) ? dsl : undefined, presetId, script, nodeCount, scriptLines }
  }, [content, hud, index])

  const handleTelemetry = useCallback((t: HoloTelemetry) => {
    setTelemetry(t)
    onTelemetryChange?.(t)
    if (t.status === 'error') {
      const tAny = t as any
      const reportKey = `${parsed.holoId}:${t.status}:${t.error || (tAny.warnings || []).join('|')}`
      if (reportedKeyRef.current !== reportKey) {
        reportedKeyRef.current = reportKey
        onAction?.('holo_verify_failed', {
          holoId: parsed.holoId,
          title: hud.title,
          mode: parsed.mode,
          telemetry: t,
        })
      }
    }
  }, [parsed.holoId, parsed.mode, hud.title, onAction, onTelemetryChange])

  const show3D = isExpanded || Boolean(isMaximized)

  return (
    <div
      className={`nexus-grid-card relative ${
        show3D ? 'w-full h-full flex flex-col' : ''
      } ${
        isExpanded && !isMaximized
          ? 'fixed inset-2 z-50 md:inset-4 flex items-center justify-center bg-black/85 p-2 rounded-3xl border border-cyan-500/60'
          : ''
      }`}
    >
      <div
        className={`relative rounded-2xl bg-[#030712]/95 border border-cyan-500/40 shadow-2xl flex flex-col ${
          show3D ? 'w-full h-full p-3 md:p-4 overflow-hidden' : 'w-full p-5'
        }`}
      >
        <div className={`flex flex-col gap-3 ${show3D ? 'h-full min-h-0' : ''}`}>
          {!hideHeader && (
            <div className="flex items-center justify-between border-b border-cyan-500/20 pb-2.5 font-mono shrink-0">
              <span className="text-sm font-bold text-white truncate">{hud.title}</span>
              <div className="flex items-center gap-2 text-xs text-cyan-400 shrink-0">
                <span className="px-2 py-0.5 rounded bg-cyan-950/60 border border-cyan-500/30 uppercase">{parsed.mode}</span>
                {show3D && telemetry && (
                  <span className={`px-2 py-0.5 rounded border ${telemetry.status === 'error' ? 'bg-rose-950/70 border-rose-500/40 text-rose-300' : telemetry.status === 'empty' ? 'bg-amber-950/70 border-amber-500/40 text-amber-300' : 'bg-slate-900 border-cyan-500/30'}`}>
                    {telemetry.meshes}m / {telemetry.triangles}t
                  </span>
                )}
                <span className="px-2 py-0.5 rounded bg-cyan-950/60 border border-cyan-500/30">{hud.idHex}</span>
              </div>
            </div>
          )}

          {show3D ? (
            <div className="flex-1 min-h-0 flex flex-col">
              <HoloLabViewer
                mode={parsed.mode}
                presetId={parsed.presetId}
                dsl={parsed.dsl}
                script={parsed.script}
                lod={currentLod}
                onTelemetry={handleTelemetry}
              />
            </div>
          ) : (
            <div className="py-4 px-3 rounded-lg bg-cyan-950/20 border border-cyan-500/15 font-mono text-xs text-cyan-300/80 flex items-center justify-between">
              <span>
                {parsed.mode === 'script'
                  ? `Script 3D (${parsed.scriptLines} linhas)`
                  : parsed.mode === 'dsl'
                    ? `DSL 3D (${parsed.nodeCount} nós)`
                    : `Preset (${parsed.presetId || 'padrão'})`}
              </span>
              <span className="text-[11px] text-cyan-500/70">Clique para abrir 3D</span>
            </div>
          )}

          <div className="flex items-center justify-between pt-2 border-t border-cyan-500/15 text-xs shrink-0">
            {show3D ? (
              <button onClick={() => setCurrentLod((p) => (p === 3 ? 1 : p + 1))} className="px-2.5 py-1.5 rounded bg-cyan-950/40 border border-cyan-500/30 text-cyan-300 font-mono">
                LOD: {currentLod}
              </button>
            ) : <span className="text-cyan-500/60 font-mono">Lazy 3D</span>}
            <div className="flex items-center gap-2">
              {!isMaximized && (
                <button onClick={() => setIsExpanded((v) => !v)} className="p-1.5 rounded bg-cyan-950/40 border border-cyan-500/30 text-cyan-300" title={isExpanded ? 'Minimizar' : 'Expandir 3D'}>
                  <Maximize2 className="w-4 h-4" />
                </button>
              )}
              <button
                onClick={() => {
                  onThrowToDevice?.(index, 'default-receiver')
                  onAction?.('edge_throw', { index, hud })
                }}
                className="px-3 py-1.5 rounded bg-gradient-to-r from-cyan-500 to-blue-600 text-white flex items-center gap-1.5 font-mono"
              >
                <Send className="w-4 h-4" />
                <span>Throw</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
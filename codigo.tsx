import React, { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";

// ============================================================================
// 1. TIPOS DO COMPILADOR / DSL RESTRITA (SEM EVAL ARBITRÁRIO)
// ============================================================================

type Vec3 = [number, number, number];

type HoloNode =
  | {
      type: "box";
      pos?: Vec3;
      rot?: Vec3;
      size?: Vec3;
      color?: string;
      opacity?: number;
      anim?: "spin" | "float" | "pulse";
      speed?: number;
    }
  | {
      type: "cyl";
      pos?: Vec3;
      rot?: Vec3;
      radiusTop?: number;
      radiusBottom?: number;
      height?: number;
      segments?: number;
      color?: string;
      opacity?: number;
      anim?: "spin" | "float" | "pulse";
      speed?: number;
    }
  | {
      type: "sphere";
      pos?: Vec3;
      radius?: number;
      color?: string;
      opacity?: number;
      anim?: "spin" | "float" | "pulse";
      speed?: number;
    }
  | {
      type: "torus";
      pos?: Vec3;
      rot?: Vec3;
      radius?: number;
      tube?: number;
      color?: string;
      opacity?: number;
      anim?: "spin" | "float" | "pulse";
      speed?: number;
    }
  | {
      type: "ring";
      pos?: Vec3;
      rot?: Vec3;
      innerRadius?: number;
      outerRadius?: number;
      color?: string;
      opacity?: number;
      anim?: "spin" | "float" | "pulse";
      speed?: number;
    }
  | {
      type: "grid3d";
      origin?: Vec3;
      counts: [number, number, number];
      spacing: Vec3;
      node: Omit<Extract<HoloNode, { type: "box" | "sphere" | "cyl" }>, "pos">;
      skipCenter?: boolean;
    }
  | {
      type: "radial";
      center?: Vec3;
      count: number;
      radius: number;
      axis?: "y" | "x" | "z";
      node: HoloNode;
    }
  | {
      type: "group";
      pos?: Vec3;
      rot?: Vec3;
      anim?: "spin" | "float" | "pulse";
      speed?: number;
      children: HoloNode[];
    };

type PresetKey =
  | "rubik"
  | "house"
  | "robot"
  | "station"
  | "dna"
  | "city";

// ============================================================================
// 2. SHADER HOLOGRÁFICO REUTILIZÁVEL (FRESNEL + SCANLINES + ADITIVO)
// ============================================================================

function createHoloMaterial(
  colorHex = "#00f0ff",
  opacity = 0.78,
  timeUniform: { value: number }
) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uOpacity: { value: opacity },
      uTime: timeUniform,
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      varying vec3 vWorldPos;

      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        vec4 mvPos = viewMatrix * worldPos;
        vNormalView = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uTime;

      varying vec3 vNormalView;
      varying vec3 vViewDir;
      varying vec3 vWorldPos;

      void main() {
        float fresnel = pow(1.0 - abs(dot(normalize(vNormalView), normalize(vViewDir))), 2.2);
        float scan = 0.72 + 0.28 * sin(vWorldPos.y * 28.0 - uTime * 4.5);
        float pulse = 0.92 + 0.08 * sin(uTime * 2.0);
        float alpha = clamp((0.18 + fresnel * 0.95) * scan * pulse * uOpacity, 0.0, 1.0);
        vec3 col = mix(uColor, vec3(0.85, 0.98, 1.0), fresnel * 0.55);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

// ============================================================================
// 3. HELPERS DE MONTAGEM ("LEGO" EM CÓDIGO)
// ============================================================================

const H = {
  box: (
    size: Vec3,
    pos: Vec3 = [0, 0, 0],
    color = "#00f0ff",
    extra: Partial<Extract<HoloNode, { type: "box" }>> = {}
  ): HoloNode => ({ type: "box", size, pos, color, ...extra }),

  cyl: (
    radiusTop: number,
    radiusBottom: number,
    height: number,
    pos: Vec3 = [0, 0, 0],
    color = "#38bdf8",
    extra: Partial<Extract<HoloNode, { type: "cyl" }>> = {}
  ): HoloNode => ({
    type: "cyl",
    radiusTop,
    radiusBottom,
    height,
    pos,
    color,
    ...extra,
  }),

  sphere: (
    radius: number,
    pos: Vec3 = [0, 0, 0],
    color = "#67e8f9",
    extra: Partial<Extract<HoloNode, { type: "sphere" }>> = {}
  ): HoloNode => ({ type: "sphere", radius, pos, color, ...extra }),

  group: (
    children: HoloNode[],
    pos: Vec3 = [0, 0, 0],
    extra: Partial<Extract<HoloNode, { type: "group" }>> = {}
  ): HoloNode => ({ type: "group", children, pos, ...extra }),

  radial: (
    count: number,
    radius: number,
    node: HoloNode,
    axis: "y" | "x" | "z" = "y",
    center: Vec3 = [0, 0, 0]
  ): HoloNode => ({ type: "radial", count, radius, node, axis, center }),
};

// ============================================================================
// 4. EXEMPLOS PRONTOS (INCLUINDO CUBO MÁGICO 3x3x3)
// ============================================================================

function buildRubikCube(): HoloNode[] {
  const faces = {
    U: "#ffffff", // topo
    D: "#facc15", // base
    F: "#22c55e", // frente
    B: "#3b82f6", // trás
    R: "#ef4444", // direita
    L: "#f97316", // esquerda
  };

  const step = 0.72;
  const cubieSize = 0.65;
  const stickerThickness = 0.04;
  const cubies: HoloNode[] = [];

  for (let x = -1; x <= 1; x++) {
    for (let y = -1; y <= 1; y++) {
      for (let z = -1; z <= 1; z++) {
        const parts: HoloNode[] = [
          H.box([cubieSize, cubieSize, cubieSize], [0, 0, 0], "#1e293b", {
            opacity: 0.45,
          }),
        ];

        const offset = cubieSize / 2 + stickerThickness / 2;
        if (y === 1)
          parts.push(H.box([0.54, stickerThickness, 0.54], [0, offset, 0], faces.U, { opacity: 0.95 }));
        if (y === -1)
          parts.push(H.box([0.54, stickerThickness, 0.54], [0, -offset, 0], faces.D, { opacity: 0.95 }));
        if (z === 1)
          parts.push(H.box([0.54, 0.54, stickerThickness], [0, 0, offset], faces.F, { opacity: 0.95 }));
        if (z === -1)
          parts.push(H.box([0.54, 0.54, stickerThickness], [0, 0, -offset], faces.B, { opacity: 0.95 }));
        if (x === 1)
          parts.push(H.box([stickerThickness, 0.54, 0.54], [offset, 0, 0], faces.R, { opacity: 0.95 }));
        if (x === -1)
          parts.push(H.box([stickerThickness, 0.54, 0.54], [-offset, 0, 0], faces.L, { opacity: 0.95 }));

        const isTopLayer = y === 1;
        cubies.push(
          H.group(parts, [x * step, y * step, z * step], {
            anim: isTopLayer ? "spin" : undefined,
            speed: isTopLayer ? 0.65 : 0,
          })
        );
      }
    }
  }

  return [
    H.group(cubies, [0, 0, 0], { anim: "float", speed: 0.8 }),
  ];
}

const PRESETS: Record<PresetKey, { label: string; nodes: HoloNode[] }> = {
  rubik: {
    label: "Cubo Mágico 3×3×3",
    nodes: buildRubikCube(),
  },
  house: {
    label: "Casa Moderna",
    nodes: [
      H.box([4.2, 0.25, 3.2], [0, 0.12, 0], "#00f0ff"),
      H.box([3.8, 2.1, 2.8], [0, 1.3, 0], "#38bdf8", { opacity: 0.55 }),
      H.box([4.4, 0.22, 3.4], [0, 2.45, 0], "#a5f3fc"),
      H.box([1.1, 1.6, 0.15], [-0.9, 1.0, 1.45], "#22d3ee"),
      H.box([1.1, 0.9, 0.15], [0.85, 1.35, 1.45], "#7dd3fc"),
      H.cyl(0.35, 0.42, 3.2, [2.3, 1.6, -0.9], "#34d399"),
      H.sphere(1.05, [2.3, 3.6, -0.9], "#4ade80", { anim: "pulse", speed: 1.4 }),
    ],
  },
  robot: {
    label: "Boneco / Robô",
    nodes: [
      H.box([1.3, 1.6, 0.8], [0, 2.2, 0], "#00f0ff"),
      H.box([0.95, 0.85, 0.85], [0, 3.55, 0], "#67e8f9", { anim: "float", speed: 1.5 }),
      H.box([0.32, 1.3, 0.35], [-0.92, 2.2, 0], "#38bdf8"),
      H.box([0.32, 1.3, 0.35], [0.92, 2.2, 0], "#38bdf8"),
      H.box([0.4, 1.4, 0.45], [-0.36, 0.7, 0], "#0284c7"),
      H.box([0.4, 1.4, 0.45], [0.36, 0.7, 0], "#0284c7"),
    ],
  },
  station: {
    label: "Estação Orbital",
    nodes: [
      H.sphere(0.9, [0, 0, 0], "#22d3ee", { anim: "pulse", speed: 2.2 }),
      { type: "torus", radius: 2.3, tube: 0.08, color: "#00f0ff", anim: "spin", speed: 0.5 },
      H.radial(6, 2.3, H.box([0.35, 0.35, 1.4], [0, 0, 0], "#38bdf8")),
    ],
  },
  dna: {
    label: "Hélice Bio-Digital",
    nodes: Array.from({ length: 16 }, (_, i) => {
      const y = (i - 7.5) * 0.34;
      const angle = i * 0.45;
      const x = Math.cos(angle) * 1.1;
      const z = Math.sin(angle) * 1.1;
      return H.group([
        H.sphere(0.18, [x, y, z], i % 2 === 0 ? "#00f0ff" : "#818cf8"),
        H.sphere(0.18, [-x, y, -z], i % 2 === 0 ? "#34d399" : "#f472b6"),
      ]);
    }),
  },
  city: {
    label: "Mini-Cidade",
    nodes: [
      {
        type: "grid3d",
        counts: [4, 1, 4],
        spacing: [1.5, 0, 1.5],
        origin: [-2.25, 0, -2.25],
        node: { type: "box", size: [0.95, 2.2, 0.95], color: "#00f0ff", opacity: 0.65 },
      },
    ],
  },
};

// ============================================================================
// 5. COMPILADOR THREE.JS
// ============================================================================

function buildObjectFromNode(
  node: HoloNode,
  timeUniform: { value: number },
  animatedRefs: Array<{ obj: THREE.Object3D; anim?: string; speed: number }>
): THREE.Object3D {
  const makeMat = (color = "#00f0ff", opacity = 0.78) =>
    createHoloMaterial(color, opacity, timeUniform);

  if (node.type === "group") {
    const g = new THREE.Group();
    if (node.pos) g.position.set(...node.pos);
    if (node.rot) g.rotation.set(...node.rot);
    for (const child of node.children) {
      g.add(buildObjectFromNode(child, timeUniform, animatedRefs));
    }
    if (node.anim) animatedRefs.push({ obj: g, anim: node.anim, speed: node.speed ?? 1 });
    return g;
  }

  if (node.type === "radial") {
    const g = new THREE.Group();
    g.position.set(...(node.center ?? [0, 0, 0]));
    for (let i = 0; i < node.count; i++) {
      const a = (i / node.count) * Math.PI * 2;
      const child = buildObjectFromNode(node.node, timeUniform, animatedRefs);
      if (node.axis === "x") {
        child.position.set(0, Math.cos(a) * node.radius, Math.sin(a) * node.radius);
        child.rotation.x = a;
      } else if (node.axis === "z") {
        child.position.set(Math.cos(a) * node.radius, Math.sin(a) * node.radius, 0);
        child.rotation.z = a;
      } else {
        child.position.set(Math.cos(a) * node.radius, 0, Math.sin(a) * node.radius);
        child.rotation.y = -a;
      }
      g.add(child);
    }
    return g;
  }

  if (node.type === "grid3d") {
    const g = new THREE.Group();
    const [cx, cy, cz] = node.counts;
    const [sx, sy, sz] = node.spacing;
    const [ox, oy, oz] = node.origin ?? [0, 0, 0];
    for (let ix = 0; ix < cx; ix++) {
      for (let iy = 0; iy < cy; iy++) {
        for (let iz = 0; iz < cz; iz++) {
          const hScale = 0.45 + ((ix * 7 + iz * 13) % 10) * 0.22;
          const child = buildObjectFromNode(
            { ...node.node, pos: [0, 0, 0] } as HoloNode,
            timeUniform,
            animatedRefs
          );
          if (node.node.type === "box") {
            child.scale.y = hScale;
            child.position.set(ox + ix * sx, oy + (node.node.size?.[1] ?? 1) * hScale * 0.5, oz + iz * sz);
          } else {
            child.position.set(ox + ix * sx, oy + iy * sy, oz + iz * sz);
          }
          g.add(child);
        }
      }
    }
    return g;
  }

  let geom: THREE.BufferGeometry;
  if (node.type === "box") {
    const [w, h, d] = node.size ?? [1, 1, 1];
    geom = new THREE.BoxGeometry(w, h, d);
  } else if (node.type === "cyl") {
    geom = new THREE.CylinderGeometry(
      node.radiusTop ?? 0.5,
      node.radiusBottom ?? 0.5,
      node.height ?? 1.5,
      node.segments ?? 24
    );
  } else if (node.type === "sphere") {
    geom = new THREE.SphereGeometry(node.radius ?? 0.7, 24, 18);
  } else if (node.type === "torus") {
    geom = new THREE.TorusGeometry(node.radius ?? 1.5, node.tube ?? 0.08, 16, 64);
  } else {
    geom = new THREE.RingGeometry(node.innerRadius ?? 0.8, node.outerRadius ?? 1.1, 48);
  }

  const mesh = new THREE.Mesh(geom, makeMat(node.color, node.opacity));
  if ("pos" in node && node.pos) mesh.position.set(...node.pos);
  if ("rot" in node && node.rot) mesh.rotation.set(...node.rot);
  if ("anim" in node && node.anim) {
    animatedRefs.push({ obj: mesh, anim: node.anim, speed: node.speed ?? 1 });
  }
  return mesh;
}

// ============================================================================
// 6. COMPONENTE PRINCIPAL
// ============================================================================

export default function HoloLab() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [preset, setPreset] = useState<PresetKey>("rubik");
  const [jsonText, setJsonText] = useState(() =>
    JSON.stringify(PRESETS.rubik.nodes, null, 2)
  );
  const [error, setError] = useState<string | null>(null);

  const parsedNodes = useMemo<HoloNode[]>(() => {
    try {
      const data = JSON.parse(jsonText);
      if (!Array.isArray(data)) throw new Error("O JSON precisa ser um array de nós.");
      setError(null);
      return data as HoloNode[];
    } catch (e) {
      setError(e instanceof Error ? e.message : "JSON inválido");
      return PRESETS[preset].nodes;
    }
  }, [jsonText, preset]);

  const selectPreset = (key: PresetKey) => {
    setPreset(key);
    setJsonText(JSON.stringify(PRESETS[key].nodes, null, 2));
  };

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(
      48,
      container.clientWidth / Math.max(1, container.clientHeight),
      0.1,
      200
    );
    camera.position.set(5.5, 4.2, 6.2);

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setSize(container.clientWidth, container.clientHeight);
    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;

    const grid = new THREE.GridHelper(14, 14, 0x0ea5e9, 0x1e293b);
    grid.position.y = -2.2;
    scene.add(grid);

    const timeUniform = { value: 0 };
    const root = new THREE.Group();
    const animatedRefs: Array<{ obj: THREE.Object3D; anim?: string; speed: number }> = [];

    for (const node of parsedNodes) {
      root.add(buildObjectFromNode(node, timeUniform, animatedRefs));
    }
    scene.add(root);

    let rafId = 0;
    const clock = new THREE.Clock();

    const animate = () => {
      rafId = requestAnimationFrame(animate);
      const t = clock.getElapsedTime();
      timeUniform.value = t;

      for (const item of animatedRefs) {
        if (item.anim === "spin") item.obj.rotation.y += 0.012 * item.speed;
        if (item.anim === "float") item.obj.position.y = Math.sin(t * item.speed) * 0.18;
        if (item.anim === "pulse") {
          const s = 1 + Math.sin(t * item.speed * 2) * 0.08;
          item.obj.scale.setScalar(s);
        }
      }

      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    const onResize = () => {
      if (!container) return;
      camera.aspect = container.clientWidth / Math.max(1, container.clientHeight);
      camera.updateProjectionMatrix();
      renderer.setSize(container.clientWidth, container.clientHeight);
    };
    window.addEventListener("resize", onResize);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("resize", onResize);
      controls.dispose();
      renderer.dispose();
    };
  }, [parsedNodes]);

  return (
    <div className="flex h-screen w-full bg-slate-950 text-slate-100 overflow-hidden">
      <div className="relative flex-1">
        <div ref={mountRef} className="h-full w-full" />
        <div className="absolute top-4 left-4 flex flex-wrap gap-2">
          {(Object.keys(PRESETS) as PresetKey[]).map((key) => (
            <button
              key={key}
              onClick={() => selectPreset(key)}
              className={`px-3 py-1.5 rounded text-xs font-medium border ${
                preset === key
                  ? "bg-cyan-500/20 border-cyan-400 text-cyan-200"
                  : "bg-slate-900/80 border-slate-700 text-slate-300"
              }`}
            >
              {PRESETS[key].label}
            </button>
          ))}
        </div>
      </div>

      <aside className="w-[420px] border-l border-slate-800 bg-slate-900/90 flex flex-col p-3 gap-2">
        <div className="text-xs font-semibold uppercase tracking-wider text-cyan-400">
          DSL JSON (LEGO 3D)
        </div>
        {error && (
          <div className="text-xs text-rose-300 bg-rose-950/60 border border-rose-800 rounded p-2">
            {error}
          </div>
        )}
        <textarea
          value={jsonText}
          onChange={(e) => setJsonText(e.target.value)}
          className="flex-1 w-full rounded bg-slate-950 border border-slate-800 p-2 font-mono text-xs text-cyan-100 focus:outline-none focus:border-cyan-500"
          spellCheck={false}
        />
      </aside>
    </div>
  );
}
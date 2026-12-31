export function buildSandboxSrcDoc(params: {
  script: string
  dprCap: number
  instanceId: string
}): string {
  const serializedScript = JSON.stringify(params.script)
  const instanceId = JSON.stringify(params.instanceId)

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <style>
    html, body, #root { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; background: #030712; }
    #hud-err {
      position: fixed; inset: 12px; z-index: 20; display: none;
      background: rgba(69, 10, 10, 0.92); color: #fecaca; border: 1px solid #f87171;
      border-radius: 10px; padding: 12px; font: 12px/1.4 monospace; white-space: pre-wrap;
    }
  </style>
  <script src="https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js"><\/script>
  <script src="https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/controls/OrbitControls.js"><\/script>
</head>
<body>
  <div id="root"></div>
  <div id="hud-err"></div>
  <script>
    (function() {
      const instanceId = ${instanceId};
      const errBox = document.getElementById('hud-err');
      const notify = (payload) => {
        try { window.parent.postMessage({ source: 'skynet-holo-sandbox', instanceId, ...payload }, '*'); } catch (_) {}
      };
      const showError = (msg) => {
        errBox.style.display = 'block';
        errBox.textContent = 'SCRIPT ERROR: ' + msg;
        notify({
          type: 'telemetry',
          telemetry: {
            meshes: 0,
            triangles: 0,
            boxSize: [0, 0, 0],
            status: 'error',
            warnings: [msg],
            error: msg,
          },
        });
      };

      window.addEventListener('error', (e) => showError(e.message || 'Erro runtime'));
      window.addEventListener('unhandledrejection', (e) => showError(String(e.reason || 'Promise rejeitada')));

      try {
        const container = document.getElementById('root');
        const scene = new THREE.Scene();
        const camera = new THREE.PerspectiveCamera(46, container.clientWidth / Math.max(1, container.clientHeight), 0.1, 500);
        camera.position.set(8, 5, 10);

        const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, ${params.dprCap}));
        renderer.setSize(container.clientWidth, container.clientHeight);
        renderer.domElement.addEventListener('webglcontextlost', (e) => {
          e.preventDefault();
        }, false);
        container.appendChild(renderer.domElement);

        // Atualiza LOD/DPR a quente sem recriar o iframe (evita piscada)
        window.addEventListener('message', (ev) => {
          const data = ev.data;
          if (data && data.source === 'skynet-holo-host' && data.type === 'set_dpr') {
            const cap = Number(data.dprCap) || 1.5;
            renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, cap));
            renderer.setSize(container.clientWidth, container.clientHeight);
          }
        });

        const OrbitCtrl = THREE.OrbitControls || window.OrbitControls;
        const controls = OrbitCtrl ? new OrbitCtrl(camera, renderer.domElement) : null;
        if (controls) { controls.enableDamping = true; controls.dampingFactor = 0.06; }

        scene.add(new THREE.AmbientLight(0xcbd5e1, 1.35));
        scene.add(new THREE.HemisphereLight(0x7dd3fc, 0x0f172a, 1.15));
        const dirA = new THREE.DirectionalLight(0xffffff, 1.8);
        dirA.position.set(12, 18, 14);
        scene.add(dirA);
        const dirB = new THREE.DirectionalLight(0x38bdf8, 0.85);
        dirB.position.set(-14, 6, -12);
        scene.add(dirB);

        const grid = new THREE.GridHelper(24, 24, 0x0ea5e9, 0x1e293b);
        grid.position.y = -2.2;
        scene.add(grid);

        const root = new THREE.Group();
        scene.add(root);

        const timeUniform = { value: 0 };
        function holoMat(colorHex = '#00f0ff', opacity = 0.78) {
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
            vertexShader: 'varying vec3 vN; varying vec3 vV; varying vec3 vW; void main(){ vec4 wp = modelMatrix*vec4(position,1.0); vW = wp.xyz; vec4 mv = viewMatrix*wp; vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix*mv; }',
            fragmentShader: 'uniform vec3 uColor; uniform float uOpacity; uniform float uTime; varying vec3 vN; varying vec3 vV; varying vec3 vW; void main(){ float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.0); float scan = 0.88 + 0.12 * sin(vW.y*16.0 - uTime*2.4); float a = clamp((0.28 + f*0.72)*scan*uOpacity, 0.0, 1.0); gl_FragColor = vec4(mix(uColor, vec3(0.9,0.99,1.0), f*0.45), a); }',
          });
        }

        function cadMat(colorHex = '#e2e8f0', opts = {}) {
          const base = new THREE.Color(colorHex);
          const op = opts.opacity ?? 1;
          const isTransparent = op < 0.99;
          return new THREE.MeshStandardMaterial({
            color: base,
            emissive: base.clone().multiplyScalar(opts.emissive ?? 0.25),
            metalness: opts.metalness ?? 0.35,
            roughness: opts.roughness ?? 0.35,
            transparent: isTransparent,
            opacity: op,
            depthWrite: !isTransparent,
            wireframe: Boolean(opts.wireframe),
            side: THREE.DoubleSide,
          });
        }

        const parts = {
          liveryPalette(name) {
            if (name === 'latam') return { primary: '#f8fafc', navy: '#1b133a', coral: '#e31837', accent: '#38bdf8' };
            return { primary: '#00f0ff', navy: '#0f172a', coral: '#f43f5e', accent: '#67e8f9' };
          },
          lathe(pts, mat, segs = 36) {
            const g = new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), segs);
            return new THREE.Mesh(g, mat);
          },
          tube(pts, radius, mat, tubularSegs = 64) {
            const curve = new THREE.CatmullRomCurve3(pts.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
            return new THREE.Mesh(new THREE.TubeGeometry(curve, tubularSegs, radius, 14, false), mat);
          },
          wing(span, chord, sweep, mat) {
            const s = new THREE.Shape();
            s.moveTo(0, 0);
            s.lineTo(chord, 0);
            s.lineTo(chord * 0.62 + sweep, span);
            s.lineTo(sweep, span);
            s.closePath();
            const g = new THREE.ExtrudeGeometry(s, { depth: 0.14, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03 });
            g.rotateX(-Math.PI / 2);
            return new THREE.Mesh(g, mat);
          },
          pod(length, radius, mat, ringMat) {
            const g = new THREE.Group();
            const body = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.92, radius, length, 24), mat);
            body.rotation.x = Math.PI / 2;
            g.add(body);
            if (ringMat) {
              const intake = new THREE.Mesh(new THREE.TorusGeometry(radius * 0.9, radius * 0.12, 12, 28), ringMat);
              intake.position.z = length * 0.5;
              g.add(intake);
            }
            return g;
          },
        };

        function fitCamera(customBox) {
          const box = customBox || new THREE.Box3().setFromObject(root);
          if (box.isEmpty()) return;
          const center = box.getCenter(new THREE.Vector3());
          const size = box.getSize(new THREE.Vector3());
          const maxDim = Math.max(size.x, size.y, size.z, 1);
          const dist = maxDim * 1.45;
          camera.position.set(center.x + dist * 0.85, center.y + dist * 0.48, center.z + dist * 0.95);
          if (controls) { controls.target.copy(center); controls.update(); }
          else camera.lookAt(center);
        }

        const tickFns = [];
        function onTick(fn) { if (typeof fn === 'function') tickFns.push(fn); }

        const userCode = ${serializedScript};
        const fn = new Function('THREE', 'root', 'holoMat', 'cadMat', 'parts', 'fitCamera', 'onTick', userCode);
        fn(THREE, root, holoMat, cadMat, parts, fitCamera, onTick);
        fitCamera();

        let meshes = 0;
        let triangles = 0;
        let hasInvalidGeo = false;
        let darkMaterials = 0;
        const warnings = [];

        root.traverse((o) => {
          if (o.isMesh && o.geometry) {
            meshes += 1;
            const idx = o.geometry.index;
            const pos = o.geometry.attributes && o.geometry.attributes.position;
            if (pos && pos.array) {
              for (let k = 0; k < Math.min(pos.array.length, 300); k++) {
                if (!Number.isFinite(pos.array[k])) { hasInvalidGeo = true; break; }
              }
            }
            triangles += idx ? Math.floor(idx.count / 3) : pos ? Math.floor(pos.count / 3) : 0;

            const mats = Array.isArray(o.material) ? o.material : [o.material];
            for (const m of mats) {
              if (!m) continue;
              const isBasic = m.type === 'MeshBasicMaterial';
              const col = m.color;
              const lum = col ? (0.299 * col.r + 0.587 * col.g + 0.114 * col.b) : 1;
              if (isBasic && lum < 0.06) darkMaterials += 1;
            }
          }
        });

        const box = new THREE.Box3().setFromObject(root);
        const size = box.isEmpty() ? new THREE.Vector3() : box.getSize(new THREE.Vector3());
        const invalidBox = !Number.isFinite(size.x) || !Number.isFinite(size.y) || !Number.isFinite(size.z);

        if (meshes === 0 || triangles === 0) warnings.push('Nenhuma malha/triângulo válido adicionado em root.');
        if (hasInvalidGeo || invalidBox) warnings.push('Geometria contém NaN/Infinity.');
        if (darkMaterials > 0) warnings.push('Detectado material MeshBasicMaterial muito escuro/preto (risco de silhueta).');

        const status =
          meshes === 0 || triangles === 0 || hasInvalidGeo || invalidBox ? 'error' :
          warnings.length > 0 ? 'warn' : 'ok';

        notify({
          type: 'telemetry',
          telemetry: {
            meshes,
            triangles,
            boxSize: invalidBox
              ? [0, 0, 0]
              : [Number(size.x.toFixed(2)), Number(size.y.toFixed(2)), Number(size.z.toFixed(2))],
            status,
            warnings,
            error: status === 'error' ? warnings.join(' | ') : undefined,
          },
        });

        const clock = new THREE.Clock();
        const animate = () => {
          requestAnimationFrame(animate);
          const dt = clock.getDelta();
          const t = clock.elapsedTime;
          timeUniform.value = t;
          for (let i = 0; i < tickFns.length; i++) {
            try { tickFns[i](t, dt); } catch (_) {}
          }
          if (controls) controls.update();
          renderer.render(scene, camera);
        };
        animate();

        window.addEventListener('resize', () => {
          camera.aspect = container.clientWidth / Math.max(1, container.clientHeight);
          camera.updateProjectionMatrix();
          renderer.setSize(container.clientWidth, container.clientHeight);
        });
      } catch (err) {
        showError(err && err.message ? err.message : String(err));
      }
    })();
  <\/script>
</body>
</html>`
}
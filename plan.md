# Tarefa: Desbloquear Criação 3D Máxima no SKYNET / Aethra (`spawn_holo`: DSL + Three.js Script em Sandbox)

Você vai evoluir o motor holográfico 3D do **SKYNET / Aethra** (Cloudflare Workers, Hono, D1, Durable Object `HubRoom`, WebSockets, PWA e Gemini Live API `bidiGenerateContent`) para o modelo conseguir criar tanto objetos modulares rápidos quanto cenas matemáticas/articuladas complexas (ex.: Cubo Mágico 3×3×3 com giro real de fatias, escada caracol, engrenagens extrudadas, sistemas orbitais, estruturas paramétricas).

## Regras Iniciais
1. **Inspecione primeiro** a estrutura atual do projeto: `room.ts` (`HubRoom`), rotas HTTP/WebSocket do Worker, `SKYNET_BRIDGE`, tipos compartilhados, declarações de ferramentas e system prompt do Gemini Live, e o viewport 3D atual do front-end.
2. **Não altere secrets/autenticação** (API keys continuam vindo de `.env` / Wrangler secrets).
3. **Semântica obrigatória**:
   - `throw_card`: painéis 2D / HUDs (`matrix_compare_hud`, `chrono_scrubber`, notas, tabelas).
   - `spawn_holo`: projeções 3D holográficas com 3 modos:
     - `mode: "preset"` — cenas prontas do catálogo.
     - `mode: "dsl"` — JSON declarativo enxuto (padrão rápido e seguro).
     - `mode: "script"` — válvula de escape com código **JavaScript / Three.js** rodando em sandbox isolada.

## O que Implementar

### 1. Expandir a Camada 1 (`dsl`)
- Além de `box`, `cyl`, `sphere`, `torus`, `ring`, `grid3d`, `radial`, `group`, adicione suporte a:
  - `extrude`: recebe um perfil 2D (`points` ou SVG path) + `depth` e usa `THREE.ExtrudeGeometry` (para fachadas, engrenagens, logos, asas, janelas vazadas).
  - `tube`: recebe uma lista de pontos 3D (`path`) + `radius` e usa `THREE.TubeGeometry` com `CatmullRomCurve3` (para cabos, dutos, hélices contínuas, pontes).
  - `lathe`: recebe pontos `[r, y]` e usa `THREE.LatheGeometry` (para vasos, cúpulas, foguetes, turbinas).
- Adicione orçamento/validação de nós no cliente e no Worker para não travar mobile/tablet.

### 2. Implementar a Camada 2 (`script` — Sandbox Three.js com Poder Máximo)
- Crie um executor isolado (ex.: `iframe` com `sandbox="allow-scripts"` via `srcdoc` + `postMessage`, sem `window.parent`, `fetch`, `localStorage` ou acesso ao DOM do app).
- Injete no escopo do script apenas os helpers:
  - `THREE` (biblioteca Three.js)
  - `root` (`THREE.Group` onde tudo deve ser adicionado)
  - `holoMat(colorHex, opacity)` (shader GLSL Fresnel + scanlines + transparência aditiva já usado no app)
  - `onTick(fn)` para registrar callback `(t, dt) => void` de animação real (ex.: giro de camada de 90° no Cubo Mágico, órbitas, pistões).
- Adicione **guardrails obrigatórios**:
  - Timeout de compilação/execução inicial.
  - Limite máximo de objetos/triângulos no `root` (ou checagem via `renderer.info.render.triangles`).
  - `try/catch` com envio do erro de volta via `postMessage` para o HUD mostrar um fallback wireframe em vez de quebrar a tela.
  - Teto de `dpr` (`1` a `1.5`) e limpeza de WebGL (`dispose`) ao desmontar ou trocar de projeção.

### 3. Atualizar Contratos, `HubRoom` e Gemini Live Tool
- Atualize os tipos compartilhados e a ferramenta `spawn_holo` para aceitar:
  - `mode: "preset" | "dsl" | "script"`
  - `title: string`
  - `presetId?: string`
  - `dsl?: HoloNode[]`
  - `script?: string`
- Atualize o `HubRoom` (`room.ts`) e o `SKYNET_BRIDGE` para validar tamanho do payload, fazer broadcast sincronizado para os dispositivos conectados e retornar confirmação curta ao modelo.
- Mantenha `throw_card` 100% compatível.

### 4. Atualizar o System Prompt do Assistente
Adicione ao system prompt do **SKYNET / Aethra** o bloco abaixo (adaptando apenas o nome da variável/arquivo onde as instruções ficam):

```text
## Projeções 3D (`spawn_holo`) vs Cards 2D (`throw_card`)
- Use `throw_card` apenas para painéis 2D (texto, tabelas, timelines, métricas, comparações).
- Use `spawn_holo` para qualquer objeto, cena, arquitetura, grafo ou simulação 3D:
  1. `mode: "preset"` quando um preset existente já atender.
  2. `mode: "dsl"` (padrão) para objetos modulares rápidos usando: box, cyl, sphere, torus, ring, extrude, tube, lathe, grid3d, radial, group.
  3. `mode: "script"` quando precisar de geometria matemática, curvas, lógica condicional, simulação ou animação articulada (ex.: girar camadas de um cubo mágico 3×3×3, órbitas, mecanismos). No modo `script`, você tem disponíveis apenas: `THREE`, `root` (THREE.Group), `holoMat(hex, opacity)` e `onTick((t, dt) => ...)`. Sempre adicione suas malhas em `root` e use `holoMat()` para manter o visual holográfico.
- Convenção espacial fixa: 1 unidade = 1 metro, eixo Y para cima, base apoiada em y = 0.
- Prefira código conciso, loops e matemática ao invés de dezenas de objetos repetidos na mão.
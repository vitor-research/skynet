Atualize o frontend `web/` e o contrato de cards do `worker/` do **NEXUS-THROW** para suportar **cards interativos e navegáveis** enviados pelo **SKYNET**, com estética de projeção holográfica / HUD frameless (sem moldura de janela, fundo escuro puro `#000000`, linhas de `1px`, acentos `#2F9E41` e dourado `#D4AF37`, tipografia técnica/monoespaçada). O objetivo é parecer um artefato projetado no ar — não um dashboard comum — mantendo segurança estrita (sem `dangerouslySetInnerHTML`, sem `eval`/`new Function` e com validação de schema).

### 0. Direção Visual & Cinemática ("Filmes Futuristas")
- **Superfície e camadas:**
  - Fundo `#000000` com *scanline*/retícula sutil em CSS (`pointer-events: none`, opacidade baixíssima), marcadores de canto em `1px` (`#2F9E41` inativo, `#D4AF37` em foco) e *hairlines* conectando nós em vez de caixas pesadas.
  - Em telas compatíveis (`PC` / `GET NexPro` / `Samsung Galaxy A15`), respeite `prefers-reduced-motion` e use transições curtas (`140ms–220ms`, `cubic-bezier(0.22, 1, 0.36, 1)`).
- **Micro-telemetria discreta:** código do card (`NX-XXXX`), origem (`SKYNET`, `PC`, `GET NexPro`, `Galaxy A15`), timestamp curto e indicador de latência (`ms`).
- **Arremesso com trajetória (*fling*):** ao arrastar um card ou recorte para uma zona/alvo (`PC`, `NEXPRO`, `A15`, `TODOS`), dispare um rastro direcional curto (`1px` + pulso `#2F9E41`/`#D4AF37`) antes de confirmar no `HubRoom`.

### 1. Contrato de Dados e Validação (`worker/` + `web/` compartilhado)
- Adicione `card_type = 'interactive'` com:
  - `widget`: `'timeline' | 'compare' | 'node_graph' | 'checklist_live'`
  - `payload`: objeto tipado e validado em runtime (ex.: guardas/parsers explícitos sem `any` solto) + `version: 1`.
- Defina schemas estritos para cada widget:
  - `timeline`: `{ items: Array<{ id, date, label, summary, details, tags?, meta? }>, initial_index?: number, axis_label?: string }`
  - `compare`: `{ columns: Array<{ id, title, badge?, metrics?: Record<string, string>, points: string[], verdict?: string }>, highlight_id?: string }`
  - `node_graph`: `{ nodes: Array<{ id, label, group?, summary, details?, x?: number, y?: number }>, edges: Array<{ from, to, relation?: string }>, focus_id?: string }`
  - `checklist_live`: `{ phases: Array<{ id, title, items: Array<{ id, text, status: 'pending' | 'active' | 'done' | 'blocked', note? }> }> }`
- No `worker/` (`POST /api/throw`, `POST /api/agent/throw`, `GET /api/cards`), rejeite `card_type === 'interactive'` com payload inválido ou excedendo limite de tamanho (ex.: `64KB` por card).
- No `web/`, crie um `WidgetRegistry` com `ErrorBoundary` por card para que um payload malformado nunca derrube o HUD inteiro.

### 2. Widget `TimelineWidget` (Holográfico e Navegável)
- **Barra temporal horizontal:**
  - Navegação por toque (`touch-action: pan-y` / gesto horizontal), arraste com inércia leve, roda do mouse convertida em deslocamento horizontal e setas `←`/`→` (quando focado).
  - Régua de ticks de `1px`, linha base contínua e **nó ativo** destacado em `#D4AF37` com anel/marcador de leitura; nós adjacentes em `#2F9E41` e secundários em cinza frio.
  - Mini-índice de posição (`03 / 12`) e filtro rápido por `tags` sem poluir a projeção.
- **Painel de detalhes expansível:**
  - Exibe `date`, `label`, `summary`, `details` (com quebras seguras, sem HTML bruto), `tags` e `meta` chave-valor.
  - Botão **Copiar** (copia resumo + detalhes formatados com feedback instantâneo).
  - Botão **Arremessar recorte** (abre seletor rápido `PC`, `GET NexPro`, `Galaxy A15`, `TODOS` e dispara `POST /api/throw` criando um card `note`/`interactive` derivado com `parent_card_id` e `item_id`).

### 3. Modo **Frameless HUD**
- Botão/atalho (`F` ou ícone discreto no canto) que ativa o modo projeção:
  - Oculta cabeçalho global, barra de composição, listas laterais e histórico secundário.
  - Mantém apenas o widget ativo flutuante centralizado, telemetria mínima (`widget`, `focus`, `ms`) e um **gatilho discreto de saída** (canto superior direito semi-oculto + `Esc` + duplo toque em área vazia).
  - Suporta `requestFullscreen()` quando disponível com fallback limpo para overlay `100dvh` no PWA.

### 4. Sincronização `widget_focus` no WebSocket (`HubRoom`)
- Adicione a mensagem leve no `HubRoom`:
  - Cliente -> Hub: `{ type: 'widget_focus', card_id, widget, focus_id, index, sender_device_id }`
  - Hub -> Sala: broadcast para os demais dispositivos conectados (sem persistir cada clique no D1 para evitar *write amplification*; opcionalmente cache em memória do Durable Object).
- No `web/`, adicione um toggle **Sync HUD** (ligado/desligado por dispositivo, ex.: para o `GET NexPro` acompanhar o `PC`, ou travar leitura local no `Galaxy A15`) com indicador sutil de quem moveu o foco (`FOLLOW: PC`).

### 5. Integração no Agente (`client/src/tools/nexus_client.py` ou `registry.py`)
- Implemente `nexus_throw_timeline(title, items, target_device_id=None, axis_label=None, initial_index=0)`:
  - Valida `items` (não vazio, campos obrigatórios), monta `card_type = 'interactive'` e `widget = 'timeline'`, envia via `POST /api/agent/throw` (ou rota autenticada do agente) e retorna `card_id` + resumo.
- Mantenha compatibilidade com `nexus_throw_card`, `nexus_list_cards` e `nexus_ack_card`, documentando no `GEMINI.md` quando o **SKYNET** deve preferir `timeline`, `compare`, `node_graph` ou `checklist_live` em vez de texto corrido.

### 6. Entrega e Verificação
1. Liste os arquivos criados/alterados em `worker/`, `web/` e `client/`.
2. Inclua testes ou exemplos de payload JSON para os 4 widgets (`timeline`, `compare`, `node_graph`, `checklist_live`).
3. Forneça um checklist curto de validação:
   - Envio de `timeline` pelo SKYNET -> renderização sem erros no `web/`.
   - Navegação por `←`/`→`, arraste e expansão do painel de detalhes.
   - "Arremessar recorte" para outro alvo.
   - Alternância para **Frameless HUD** e saída por `Esc`/gatilho.
   - `widget_focus` sincronizando entre 2 janelas/dispositivos e respeitando o toggle de desligar sync.
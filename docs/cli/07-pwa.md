Você é um engenheiro full-stack sênior especializado em Cloudflare Workers, D1, Durable Objects, Web Push API e PWAs em TypeScript/React. Construa um PWA minimalista e de alto contraste (paleta `#2F9E41` verde, dourado `#D4AF37`, fundo escuro `#0B0F0C` e branco) chamado **NEXUS-THROW** para transferir informações em tempo real entre **PC**, **GET NexPro** (tablet) e **Samsung Galaxy A15** (celular), com experiência de "arremesso" instantâneo de cards.

### 1. Arquitetura e Stack
- **Backend (`worker/`):**
  - Cloudflare Worker com TypeScript + Hono.
  - **Durable Object (`HubRoom`)** para manter conexões WebSocket ativas por sala/usuário e fazer broadcast em tempo real com medição de latência (`ping`/`pong` em `ms`).
  - **Cloudflare D1 (`db/schema.sql`)** para persistir dispositivos pareados, histórico de cards enviados, payloads maiores e assinaturas Web Push.
  - **Web Push API** para acordar dispositivos em segundo plano quando receberem um card (especialmente tablet/celular).
- **Frontend (`web/`):**
  - PWA em React + TypeScript + Vite (com `manifest.json`, `service-worker.js` e ícones instaláveis).
  - Suporte a gestos de **arrastar/arremessar** (*fling*) para a borda ou toque rápido nos alvos de destino (`PC`, `NEXPRO`, `A15`, `TODOS`).
  - Layout responsivo, limpo e de alto contraste, sem estética genérica de IA.

### 2. Schema D1 (`worker/db/schema.sql`)
Crie as tabelas:
- `rooms`: `id`, `pair_code` (6 caracteres únicos), `created_at`
- `devices`: `id`, `room_id`, `name` (`PC`, `GET NexPro`, `Galaxy A15` ou custom), `device_type` (`desktop` | `tablet` | `mobile`), `token` (hash), `last_seen_at`, `push_subscription_json`
- `cards`: `id`, `room_id`, `sender_device_id`, `target_device_id` (`NULL` = broadcast), `card_type` (`text` | `code` | `link` | `note` | `image_data_url` | `action`), `title`, `content`, `created_at`, `expires_at`

### 3. Endpoints da API (Worker)
- `POST /api/rooms` — cria sala e gera `pair_code`.
- `POST /api/pair` — pareia dispositivo usando `pair_code`, `name` e `device_type`; retorna `device_id`, `room_id` e `device_token`.
- `GET /api/ws?room_id=...&token=...` — faz upgrade para WebSocket no Durable Object `HubRoom`.
- `POST /api/throw` — valida token, salva o card no D1, faz broadcast via Durable Object e dispara Web Push para destinatários offline.
- `GET /api/cards?room_id=...` — retorna histórico recente (últimos 50 cards não expirados).
- `DELETE /api/cards/:id` — remove card.
- `POST /api/push/subscribe` — salva a `PushSubscription` do dispositivo.

### 4. Protocolo WebSocket (`HubRoom`)
Eventos JSON:
- `presence`: lista de dispositivos online na sala com `device_id`, `name`, `device_type` e `last_seen`.
- `card:new`: novo card arremessado (inclui `sender_name`, `target_device_id`, `card_type`, `title`, `content`, `created_at`).
- `card:delete`: remoção sincronizada.
- `ping` / `pong`: cálculo de latência (`ms`) exibido no HUD.

### 5. Interface e Funcionalidades do PWA (`web/`)
- **Tela de Pareamento:**
  - Opção de "Criar Sala" (mostra código de 6 dígitos e QR Code) ou "Entrar com Código" escolhendo o perfil do aparelho (`PC`, `GET NexPro`, `Galaxy A15`).
- **HUD Principal (Stage):**
  - Barra superior minimalista com status de conexão, latência (`ms`) e badges dos dispositivos online.
  - Área de composição rápida: detecta automaticamente `link`, `code` ou `text`, e permite colar imagem da área de transferência (`Ctrl+V`) ou anexar imagem curta.
  - **Botões de Arremesso / Gestos:** botões grandes e rápidos para enviar ao `PC`, `NEXPRO`, `A15` ou `TODOS`, além de gesto touch/mouse de arrastar um card para o topo para disparar o envio com animação curta e limpa.
  - **Feed de Cards Recebidos:**
    - `code` -> botão "Copiar Código" com feedback imediato.
    - `link` -> botão "Abrir" e "Copiar".
    - `note` / `text` -> leitura limpa com botão "Copiar".
    - `action` -> reservado para integração futura com o **SKYNET** (ex.: `send_to_device`, `open_preview`), exibindo payload JSON estruturado.
- **PWA / Offline:**
  - `manifest.json` com `display: standalone`, cores `#0B0F0C` e `#2F9E41`.
  - `service-worker.js` com cache de shell estático, listener de `push` (mostra notificação com título do remetente e prévia) e `notificationclick` abrindo o app na sala.
  - Reconexão automática do WebSocket em `visibilitychange` e `online`.

### 6. Qualidade e Entrega
1. Gere a estrutura completa de pastas (`worker/` e `web/`), `wrangler.toml`, `package.json`, `tsconfig.json` e `.env.example` (com `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` e instruções de geração).
2. Use TypeScript estrito, código modular e sem placeholders incompletos nos fluxos principais.
3. Ao final, entregue um guia curto com os comandos exatos para:
   - Criar e migrar o banco D1 (`wrangler d1 create` + `wrangler d1 execute`).
   - Rodar localmente (`worker` e `web`).
   - Fazer deploy na Cloudflare.
   - Testar o arremesso de um card entre 2 abas/dispositivos e verificar a reconexão automática.

### 7. Controle pelo Agente SKYNET
- Adicione `device_type = 'agent'` e suporte a `POST /api/agent/throw` + `POST /api/cards/:id/ack` (autenticados por `Bearer` token de agente, separado dos tokens de `desktop`/`tablet`/`mobile`).
- Inclua no `web/` um badge `SKYNET` no HUD e um filtro para cards `action` com payload JSON (`intent`, `target`, `params`), sem disparar execução automática no navegador.
- Adicione um módulo `client/src/tools/nexus_client.py` (ou função em `registry.py`) com `throw_to_device(target, card_type, title, content)` e `list_room_cards(limit)` para o SKYNET enviar e ler cards do D1/Worker.
- Gere um `.env.example` para o agente com `NEXUS_WORKER_URL`, `NEXUS_ROOM_ID` e `NEXUS_AGENT_TOKEN`.
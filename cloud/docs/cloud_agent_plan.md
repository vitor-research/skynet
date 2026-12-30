# Plano de Migração: SKYNET Cloud-Native Agent & Multi-Device Web App

Este documento detalha o plano arquitetural e operacional para hospedar o motor do agente SKYNET diretamente na infraestrutura da Cloudflare (Workers + Durable Objects + D1), transformando o sistema em uma aplicação de IA multi-dispositivo acessível via web (`skynet-nexus-web.pages.dev`).

---

## 1. Objetivos da Migração
1. **Desacoplamento Local:** Eliminar a necessidade de rodar scripts Python locais (`client/src/main.py`) para interagir com o agente.
2. **Acesso Multi-Dispositivo:** Permitir que celulares, tablets e PCs acessem o chat com o SKYNET em tempo real simultaneamente através de uma única interface web moderna e imersiva.
3. **Gerenciamento de Taxa (Rate Limiting / Token Management):** Proteger contra o estouro do limite de tokens por minuto (RPM / TPM) da API do Gemini através de cache em Durable Objects e controle de histórico por janela deslizante.
4. **Widgets Holográficos Integrados:** Renderizar widgets interativos (`timeline`, `compare`, `node_graph`, `checklist_live`) diretamente no fluxo do chat.

---

## 2. Arquitetura Técnica

```
┌────────────────────────────────────────────────────────┐
│            Frontend (Cloudflare Pages PWA)             │
│   - Chat imersivo HUD estilo "Filme Futurista"        │
│   - WebSocket para sincronização e presença            │
└──────────────────────────┬─────────────────────────────┘
                           │ HTTP / WS
                           ▼
┌────────────────────────────────────────────────────────┐
│          Cloudflare Worker (Hono Router)               │
│   - POST /api/chat (Endpoint de inferência e tools)    │
│   - GET  /api/ws   (Durable Object HubRoom)            │
└────┬─────────────────────┬─────────────────────────┬───┘
     │                     │                         │
     ▼                     ▼                         ▼
┌─────────────┐     ┌──────────────┐         ┌──────────────┐
│  D1 SQLite  │     │ Durable Obj. │         │  Gemini API  │
│  - Memórias │     │  - Presença  │         │  - LLM Calls │
│  - Notas    │     │  - Cache/Sync│         │  - v1beta SDK│
│  - Chats    │     │              │         │              │
└─────────────┘     └──────────────┘         └──────────────┘
```

---

## 3. Fases de Execução

### Fase 1: Persistência e Banco de Dados (`cloud/migrations/`)
- Criação de tabelas D1 otimizadas para conversas e histórico de mensagens do chat com o agente.
- Índices por `room_id` e `created_at` para recuperação rápida de contexto sem re-enviar histórico excessivo (economizando tokens).

### Fase 2: Motor de Ferramentas em TypeScript (`cloud/src/agent.ts`)
- Tradução das ferramentas Python (`registry.py`) para funções TypeScript executadas no Worker:
  - `save_memory`, `list_memories`, `save_note`.
  - `nexus_throw_timeline` (disparo de widgets via WebSocket).
- Implementação de um sistema de "Janela Deslizante" (Sliding Window) para as últimas 15-20 mensagens, evitando estouro de limite de 250k TPM (Tokens Per Minute).

### Fase 3: Endpoints de Chat no Hono (`cloud/src/index.ts`)
- Adição de `POST /api/chat` para processar requisições de conversação do usuário.
- Integração com o SDK `@google/genai` utilizando `gemini-2.5-flash`.

### Fase 4: Interface Web de Chat Estilo HUD (`cloud/web/src/App.tsx`)
- Expansão do frontend para suportar:
  - Histórico de chat em tempo real via WebSocket.
  - Renderização de blocos de código formatados.
  - Exibição embutida dos 4 widgets interativos (`timeline`, `compare`, `node_graph`, `checklist_live`).

---

## 4. Segurança e Governança de Credenciais
- Chaves sensíveis (como `GEMINI_API_KEY`) serão armazenadas estritamente em **Wrangler Secrets** (`npx wrangler secret put GEMINI_API_KEY`), nunca expostas no código ou no repositório.
- Isolamento por salas criptografadas no D1 (`rooms` e `devices`).

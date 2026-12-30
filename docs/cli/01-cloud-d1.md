# Etapa 1: API de Memória e Sync com Cloudflare Workers + Hono + D1

Crie em `cloud/`:
- `migrations/0001_init.sql` com as tabelas:
  - `memories (id INTEGER PRIMARY KEY AUTOINCREMENT, category TEXT, key TEXT UNIQUE, value TEXT, updated_at TEXT DEFAULT CURRENT_TIMESTAMP)`
  - `notes (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT, content TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP)`
  - `interactions (id INTEGER PRIMARY KEY AUTOINCREMENT, mode TEXT, user_text TEXT, assistant_text TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP)`
- `src/index.ts` usando Hono com middleware de autenticação via header `Authorization: Bearer <JARVIS_API_TOKEN>`:
  - `GET /health` (público)
  - `GET /memories` e `POST /memories` (upsert por `key`)
  - `GET /notes` e `POST /notes`
  - `POST /interactions` e `GET /interactions?limit=20`
- `wrangler.jsonc` com binding `DB` apontando para o database `jarvis-db`.
- No final, valide a sintaxe TypeScript e documente os comandos de `wrangler d1 migrations apply` e `wrangler secret put JARVIS_API_TOKEN`.
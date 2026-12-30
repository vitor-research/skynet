# SKYNET Cloud Worker — Diretrizes e Ferramentas

## Identidade
- Worker Cloudflare Hono + D1 Database integrando a Gemini Live API (WebSocket `BidiGenerateContent`).
- Suporta áudio nativo (`Kore`), transcrição de saída (`outputAudioTranscription`), histórico de conversas e execução automática de ferramentas via Function Calling.

## Ferramentas Disponíveis na Nuvem
1. `query_db`: Executa queries SQL SELECT no banco D1.
2. `save_memory`: Salva ou atualiza memórias chave-valor persistentes.
3. `create_note`: Cria notas no sistema D1.
4. `google_search`: Realiza pesquisa web em tempo real.
5. `list_calendar_events`: Lista eventos do Google Calendar.
6. `add_calendar_event`: Adiciona eventos ao Google Calendar.
7. `delete_calendar_event`: Remove eventos do Google Calendar pelo ID.

## Convenções
- Respostas em Português do Brasil de forma direta, técnica e estruturada.
- Nunca commitar segredos (`.dev.vars` / `credentials.json` permanecem locais).

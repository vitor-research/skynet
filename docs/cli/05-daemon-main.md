# Etapa 5: Loop Principal (Daemon CLI)

Crie em `client/src/main.py`:
- Carrega `.env` (`GEMINI_API_KEY`, `JARVIS_CLOUD_URL`, `JARVIS_API_TOKEN`, `LIVE_MODEL`, `RESPONSE_MODE`).
- Estados claros impressos no terminal: `IDLE -> LISTENING -> THINKING -> SPEAKING`.
- Permite rodar em modo `--text` (só terminal, sem microfone) ou `--voice` (microfone + saída de áudio).
- Ao encerrar cada turno, salva um registro em `POST /interactions` no Cloudflare D1 de forma assíncrona sem travar a resposta.
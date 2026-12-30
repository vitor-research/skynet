# Etapa 4: Ferramentas (Function Calling) e Sync com D1

Crie em `client/src/tools/`:
- `d1_client.py`: cliente HTTP (`httpx`) para chamar `GET/POST` no Worker Cloudflare (`JARVIS_CLOUD_URL` + `JARVIS_API_TOKEN`).
- `registry.py`: declarar e despachar as ferramentas para o Gemini Live:
  - `save_memory(category, key, value)` -> grava no D1
  - `list_memories()` -> lê do D1
  - `save_note(title, content)` -> grava no D1
  - `run_safe_command(command)` -> só executa se estiver na allowlist (`ls`, `pwd`, `git status`, `date`)
  - `ask_deep_model(prompt)` -> chama um modelo de raciocínio para perguntas difíceis de matemática/código
- Criar `client/tests/test_tools.py` testando a allowlist (bloqueando comandos fora dela) e mockando o D1.
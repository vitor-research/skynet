# Etapa 2: Cliente Gemini Live API (com reconexão)

Crie em `client/src/live/client.py`:
- Usar `google-genai` com `genai.Client(api_key=..., http_options={"api_version": "v1beta"})`.
- Modelo padrão para tarefas rápidas: `gemini-3-flash-live` (permitir sobrescrever via env `LIVE_MODEL`, ex: `gemini-4-live`).
- Permitir alternar `response_modalities` entre `["TEXT"]` e `["AUDIO"]` via env `RESPONSE_MODE`.
- Ativar `output_audio_transcription` quando estiver em modo `AUDIO`.
- Implementar loop de reconexão automática caso o WebSocket caia ou expire, injetando no `system_instruction` um resumo dos últimos turnos obtidos da memória.
- Criar `client/tests/test_live_mock.py` validando construção de config e loop de reconexão sem exigir microfone.
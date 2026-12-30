# Spec 08 — Live Pool Manager & Cascata Multi-Modelo (Anti-429)

## Objetivo
Implementar um gerenciador de múltiplas sessões Gemini Live API no diretório `client/` que:
1. Mantém o áudio contínuo (`AUDIO`) apenas no modelo de 1M TPM (`gemini-2.5-flash-native-audio-latest`).
2. Executa raciocínio pesado e chamadas de ferramentas em sessões efêmeras de texto (`TEXT`) nos modelos de 65K TPM (`gemini-4-live`, `gemini-3.8-live`, `gemini-3.8-live-extended-thinking`).
3. Aplica fallback automático (circuit breaker) quando houver erro `429 RESOURCE_EXHAUSTED`, e aborta rápido (sem retry infinito) em erro `1008 policy violation`.

## Regras gerais para o CLI
- Não altere segredos, `.env` ou arquivos de `cloud/wrangler.jsonc`.
- Use `print` explícito para diagnóstico (evite configurar `logging` complexo).
- Mantenha todas as configurações de modelo lidas de variáveis de ambiente com valores padrão seguros.
- Sempre preserve a compatibilidade com o modo `--text`.

---

## ETAPA 1 — Configuração e Circuit Breaker (`client/src/live/pool_config.py`)

Crie `client/src/live/pool_config.py` contendo:
1. Variáveis de ambiente (com defaults):
   - `VOICE_MODEL = os.getenv("VOICE_MODEL", "gemini-2.5-flash-native-audio-latest")`
   - `LIVE_REASONING_CASCADE`: lista lida de `LIVE_REASONING_CASCADE` (csv) com default:
     `["gemini-4-live", "gemini-3.8-live", "gemini-2.5-flash-native-audio-latest"]`
   - `DEEP_THINK_MODEL = os.getenv("DEEP_THINK_MODEL", "gemini-3.8-live-extended-thinking")`
   - `LIVE_API_VERSION = os.getenv("LIVE_API_VERSION", "v1beta")`
   - `LIVE_COOLDOWN_SECONDS = int(os.getenv("LIVE_COOLDOWN_SECONDS", "60"))`
2. Classe `ModelCircuitBreaker`:
   - Mantém um dict `_cooldown_until: dict[str, float]`.
   - `mark_rate_limited(model_id: str, seconds: int | None = None) -> None`: marca cooldown usando `time.monotonic()`.
   - `is_available(model_id: str) -> bool`: retorna `True` se não estiver em cooldown.
   - `next_available(candidates: list[str]) -> str`: retorna o primeiro candidato disponível; se todos estiverem em cooldown, retorna o último da lista (paraquedas de 1M TPM).
3. Função utilitária `is_fatal_model_error(exc: Exception) -> bool`:
   - Retorna `True` se a mensagem contiver `1008` ou `is not found` ou `is not supported for bidiGenerateContent`.
4. Função utilitária `is_rate_limit_error(exc: Exception) -> bool`:
   - Retorna `True` se a mensagem contiver `429` ou `RESOURCE_EXHAUSTED`.

**Critério de pronto:** arquivo criado sem dependências externas além da stdlib.

---

## ETAPA 2 — Pool de Sessões Live (`client/src/live/pool_manager.py`)

Crie `client/src/live/pool_manager.py` contendo a classe `LivePoolManager`:
1. Recebe `api_key: str`, `api_version: str = LIVE_API_VERSION`, `circuit_breaker: ModelCircuitBreaker | None = None`.
2. Inicializa `genai.Client(api_key=api_key, http_options={"api_version": api_version})`.
3. Método assíncrono `ask_ephemeral(prompt: str, mode: str = "reasoning", system_instruction: str | None = None, timeout_s: float = 45.0) -> dict`:
   - Se `mode == "deep"`, `candidates = [DEEP_THINK_MODEL, *LIVE_REASONING_CASCADE]`.
   - Caso contrário (`mode == "reasoning"`), `candidates = list(LIVE_REASONING_CASCADE)`.
   - Tenta os candidatos na ordem (pulando os que estiverem em cooldown no `ModelCircuitBreaker`):
     - Abre sessão Live efêmera com `response_modalities=["TEXT"]`.
     - Envia `prompt` via `session.send_client_content(..., turn_complete=True)`.
     - Coleta chunks de texto até `turn_complete`.
     - Em caso de sucesso, retorna `{"ok": True, "model": model_id, "text": resposta}`.
     - Se `is_rate_limit_error(exc)`: chama `mark_rate_limited(model_id)` e tenta o próximo candidato.
     - Se `is_fatal_model_error(exc)`: imprime aviso claro com `model_id` e `api_version`, pula para o próximo candidato sem loop de retry no mesmo modelo.
     - Aplica `asyncio.wait_for(..., timeout=timeout_s)`.
   - Se todos falharem, retorna `{"ok": False, "model": None, "text": "Nenhum modelo Live disponível no momento."}`.
4. Método assíncrono `run_parallel(tasks: list[dict]) -> list[dict]`:
   - Recebe lista de dicts `{"prompt": str, "mode": str}` e executa com `asyncio.gather(..., return_exceptions=False)` para análises paralelas em background.

**Critério de pronto:** classe implementada e importável sem erro de sintaxe.

---

## ETAPA 3 — Ferramenta `ask_deep_live` e Integração no Cliente

1. No registro de ferramentas (`client/src/tools/registry.py` ou módulo equivalente):
   - Registre a ferramenta `ask_deep_live(problem_context: str, mode: str = "deep") -> str`.
   - Ela deve chamar `LivePoolManager.ask_ephemeral(...)` e retornar apenas o texto consolidado (com prefixo `[modelo_usado]`).
2. No cliente principal (`client/src/live/client.py`):
   - Garanta que, ao receber erro `1008` na sessão principal de áudio/texto, o loop de reconexão **pare imediatamente** imprimindo `LIVE_MODEL` e `LIVE_API_VERSION`.
   - Ao receber erro `429` na sessão principal, marque o modelo no `ModelCircuitBreaker` e selecione o próximo disponível via `next_available`.
   - Adicione no `.env.example` as novas variáveis:
     `VOICE_MODEL`, `LIVE_REASONING_CASCADE`, `DEEP_THINK_MODEL`, `LIVE_COOLDOWN_SECONDS`.

**Critério de pronto:** `client/src/live/client.py` usa o breaker e expõe `ask_deep_live` para o modelo de voz.

---

## ETAPA 4 — Testes Unitários Offline (`client/tests/test_live_pool.py`)

Crie `client/tests/test_live_pool.py` com `pytest` cobrindo (sem chamar API real, usando mocks):
1. `ModelCircuitBreaker`: cooldown ativo, expiração e fallback para o último candidato (1M TPM).
2. `is_fatal_model_error`: detecta `1008` / `not found` e rejeita erros comuns.
3. `is_rate_limit_error`: detecta `429` / `RESOURCE_EXHAUSTED`.
4. `LivePoolManager.ask_ephemeral`:
   - Simula `429` no primeiro modelo (`gemini-4-live`) e confirma fallback automático para `gemini-3.8-live`.
   - Simula `1008` e confirma que não há loop infinito no mesmo modelo.

Execute:
`pytest client/tests/test_live_pool.py -v`

**Critério de pronto:** todos os testes passam.
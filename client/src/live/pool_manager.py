import asyncio
from typing import Optional, List, Dict, Any
from google import genai
from google.genai import types

from client.src.live.pool_config import (
    VOICE_MODEL,
    LIVE_REASONING_CASCADE,
    DEEP_THINK_MODEL,
    LIVE_API_VERSION,
    ModelCircuitBreaker,
    is_fatal_model_error,
    is_rate_limit_error,
)

class LivePoolManager:
    def __init__(
        self,
        api_key: str,
        api_version: str = LIVE_API_VERSION,
        circuit_breaker: Optional[ModelCircuitBreaker] = None,
    ):
        self.api_key = api_key
        self.api_version = api_version
        self.client = genai.Client(
            api_key=self.api_key,
            http_options={"api_version": self.api_version}
        )
        self.circuit_breaker = circuit_breaker or ModelCircuitBreaker()

    async def ask_ephemeral(
        self,
        prompt: str,
        mode: str = "reasoning",
        system_instruction: Optional[str] = None,
        timeout_s: float = 45.0,
    ) -> Dict[str, Any]:
        if mode == "deep":
            candidates = [DEEP_THINK_MODEL, *LIVE_REASONING_CASCADE]
        else:
            candidates = list(LIVE_REASONING_CASCADE)

        # Ensure uniqueness preserving order
        seen = set()
        unique_candidates = []
        for c in candidates:
            if c not in seen:
                seen.add(c)
                unique_candidates.append(c)

        last_error = None
        for model_id in unique_candidates:
            if not self.circuit_breaker.is_available(model_id):
                print(f"[LivePoolManager] Modelo {model_id} está em cooldown. Pulando.")
                continue

            try:
                print(f"[LivePoolManager] Tentando sessão efêmera com o modelo: {model_id} (api_version={self.api_version})")
                
                async def _run_session():
                    generation_config = None
                    if "extended-thinking" in model_id:
                        try:
                            generation_config = types.LiveGenerationConfig(
                                thinking_config=types.ThinkingConfig(thinking_budget=1024)
                            )
                        except AttributeError:
                            try:
                                generation_config = {"thinking_config": {"thinking_budget": 1024}}
                            except Exception:
                                pass

                    config_kwargs = {
                        "response_modalities": ["AUDIO"],
                        "system_instruction": system_instruction or "Você é um assistente de IA analítico e direto."
                    }
                    if generation_config:
                        config_kwargs["generation_config"] = generation_config

                    config = types.LiveConnectConfig(**config_kwargs)

                    async def _connect_and_run(c_client):
                        async with c_client.aio.live.connect(model=model_id, config=config) as session:
                            await session.send_client_content(
                                types.Content(parts=[types.Part.from_text(text=prompt)]),
                                turn_complete=True
                            )
                            full_text = []
                            async for response in session.receive():
                                server_content = response.server_content
                                if server_content and server_content.model_turn:
                                    for part in server_content.model_turn.parts:
                                        if part.text:
                                            full_text.append(part.text)
                                if server_content and server_content.turn_complete:
                                    break
                            return "".join(full_text)

                    try:
                        return await _connect_and_run(self.client)
                    except TypeError as te:
                        if "extra_headers" in str(te):
                            print(f"[LivePoolManager] Detectado incompatibilidade de extra_headers no websockets. Recriando cliente limpo para {model_id}...")
                            clean_client = genai.Client(api_key=self.api_key)
                            return await _connect_and_run(clean_client)
                        else:
                            raise te

                result_text = await asyncio.wait_for(_run_session(), timeout=timeout_s)
                return {
                    "ok": True,
                    "model": model_id,
                    "text": result_text or "(Sem resposta em texto do modelo)"
                }

            except Exception as exc:
                last_error = exc
                print(f"[LivePoolManager] Erro no modelo {model_id}: {exc}")
                if is_rate_limit_error(exc):
                    print(f"[LivePoolManager] Rate limit (429/RESOURCE_EXHAUSTED) detectado para {model_id}. Marcando cooldown.")
                    self.circuit_breaker.mark_rate_limited(model_id)
                elif is_fatal_model_error(exc) or "1007" in str(exc) or "not supported by the model" in str(exc):
                    print(f"[LivePoolManager] Erro fatal/modalidade (1007/1008) para {model_id} (api_version={self.api_version}). Pulando modelo permanentemente nesta execução.")
                    self.circuit_breaker.mark_rate_limited(model_id, seconds=86400)
                else:
                    # Generic error, brief cooldown
                    self.circuit_breaker.mark_rate_limited(model_id, seconds=10)

        return {
            "ok": False,
            "model": None,
            "text": f"Nenhum modelo Live disponível no momento. Último erro: {last_error}"
        }

    async def run_parallel(self, tasks: List[Dict[str, str]]) -> List[Dict[str, Any]]:
        coros = [
            self.ask_ephemeral(
                prompt=t.get("prompt", ""),
                mode=t.get("mode", "reasoning"),
                system_instruction=t.get("system_instruction")
            )
            for t in tasks
        ]
        return await asyncio.gather(*coros, return_exceptions=False)

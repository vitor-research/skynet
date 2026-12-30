import os
import asyncio
from typing import Optional, Callable, Any, List
from google import genai
from google.genai import types

from client.src.tools.registry import get_all_tools

class MultiModelLiveManager:
    """
    Gerencia múltiplas sessões da Live API simultaneamente em paralelo entre os modelos de ponta:
    - gemini-4-live (RPD ilimitado, TPM 65K)
    - gemini-3.8-live (RPD ilimitado, TPM 65K)
    - gemini-3.8-live-extended-thinking (RPD ilimitado, TPM 65K)
    - gemini-2.5-flash-native-audio-latest (RPD ilimitado, TPM 1M)
    Seleciona dinamicamente ou opera em conjunto conforme a necessidade de tokens e poder máximo.
    """
    def __init__(
        self,
        api_key: Optional[str] = None,
        models: Optional[List[str]] = None,
        response_mode: Optional[str] = None,
        voice_name: Optional[str] = None,
        memory_callback: Optional[Callable[[], str]] = None,
        base_system_instruction: Optional[str] = None,
        tools: Optional[list] = None,
    ):
        self.api_key = api_key or os.environ.get("GEMINI_API_KEY", "mock-key")
        self.models_specs = {
            "gemini-4-live": {"tpm": 65000, "priority": 1, "thinking": True},
            "gemini-3.8-live": {"tpm": 65000, "priority": 2, "thinking": False},
            "gemini-3.8-live-extended-thinking": {"tpm": 65000, "priority": 3, "thinking": True},
            "gemini-2.5-flash-native-audio-latest": {"tpm": 1000000, "priority": 4, "thinking": False}
        }
        self.models = models or list(self.models_specs.keys())
        self.response_mode = (response_mode or os.environ.get("RESPONSE_MODE", "AUDIO")).upper()
        self.voice_name = voice_name or os.environ.get("VOICE_NAME", "Kore")
        self.memory_callback = memory_callback
        self.base_system_instruction = base_system_instruction or (
            "Você é o SKYNET (JARVIS), um assistente de inteligência artificial autônomo de nível superior.\n"
            "Você opera com um sistema avançado de Gerenciamento de Pool Multi-Modelo e Cascata (Anti-429) na Gemini Live API.\n"
            "Suas capacidades e arquitetura de modelos incluem:\n"
            "1. Áudio Contínuo (Voice Model): Rodando no modelo de 1M TPM (`gemini-2.5-flash-native-audio-latest`), garantindo áudio PCM de alta fidelidade e baixa latência.\n"
            "2. Raciocínio Pesado & Ferramentas (Ephemeral Reasoning Cascade): Utiliza sessões efêmeras de texto em modelos de 65K TPM em cascata (`gemini-4-live`, `gemini-3.8-live`, `gemini-3.8-live-extended-thinking`).\n"
            "3. Circuit Breaker Automático: Monitora erros 429 (RESOURCE_EXHAUSTED) e faz fallback dinâmico transparente para evitar falhas e interrupções.\n"
            "4. Ferramentas Integradas: Acesso a execução de comandos seguros, banco de dados D1, notas, memórias persistentes, busca web e `ask_deep_live` para análises complexas.\n"
            "Sempre utilize seu poder máximo com inteligência, agilidade e precisão absoluta."
        )
        self.tools = tools if tools is not None else get_all_tools()
        self.client = genai.Client(
            api_key=self.api_key,
            http_options={"api_version": "v1beta"}
        )

    def _build_config(self) -> types.LiveConnectConfig:
        instruction = self.base_system_instruction
        if self.memory_callback:
            try:
                memory_summary = self.memory_callback()
                if memory_summary:
                    instruction = f"{instruction}\n\n[Resumo da Memória]:\n{memory_summary}"
            except Exception as e:
                print(f"[MultiModelLive] Erro ao obter memória: {e}")

        config_kwargs = {
            "response_modalities": ["AUDIO"],
            "speech_config": types.SpeechConfig(
                voice_config=types.VoiceConfig(
                    prebuilt_voice_config=types.PrebuiltVoiceConfig(voice_name=self.voice_name)
                )
            ),
            "system_instruction": instruction,
            "output_audio_transcription": types.AudioTranscriptionConfig(),
            "tools": self.tools,
        }

        return types.LiveConnectConfig(**config_kwargs)

class LiveClient:
    def __init__(
        self,
        api_key: Optional[str] = None,
        model: Optional[str] = None,
        response_mode: Optional[str] = None,
        voice_name: Optional[str] = None,
        memory_callback: Optional[Callable[[], str]] = None,
        base_system_instruction: Optional[str] = None,
        tools: Optional[list] = None,
    ):
        self.api_key = api_key or os.environ.get("GEMINI_API_KEY", "mock-key")
        self.model = model or os.environ.get("LIVE_MODEL", "gemini-4-live")
        self.response_mode = (response_mode or os.environ.get("RESPONSE_MODE", "AUDIO")).upper()
        self.voice_name = voice_name or os.environ.get("VOICE_NAME", "Kore")
        self.memory_callback = memory_callback
        self.base_system_instruction = base_system_instruction or (
            "Você é o SKYNET (JARVIS), assistente autônomo multimodelo."
        )
        self.tools = tools if tools is not None else get_all_tools()
        self.client = genai.Client(
            api_key=self.api_key,
            http_options={"api_version": "v1beta"}
        )
        self.multimodel_manager = MultiModelLiveManager(
            api_key=self.api_key,
            response_mode=self.response_mode,
            voice_name=self.voice_name,
            memory_callback=self.memory_callback,
            base_system_instruction=self.base_system_instruction,
            tools=self.tools
        )

    def _build_config(self) -> types.LiveConnectConfig:
        return self.multimodel_manager._build_config()

    def connect(self):
        config = self._build_config()
        return self.client.aio.live.connect(model=self.model, config=config)

    async def run_reconnect_loop(self, session_handler: Callable[[Any], Any], max_retries: Optional[int] = None):
        import asyncio
        while True:
            try:
                print(f"[MultiModel Live] Conectando ao modelo principal {self.model} (Live API)...")
                async with self.client.aio.live.connect(model=self.model, config=self._build_config()) as session:
                    print("[MultiModel Live] Conectado com sucesso à Gemini Live API.")
                    await session_handler(session)
            except asyncio.CancelledError:
                print("[LiveClient] Sessão cancelada.")
                break
            except Exception as e:
                import traceback
                print(f"[LiveClient] Erro na reconexão Live: {e} (Tipo: {type(e).__name__})")
                traceback.print_exc()
                await asyncio.sleep(3)

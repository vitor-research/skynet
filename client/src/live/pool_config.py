import os
import time

VOICE_MODEL = os.getenv("VOICE_MODEL", "gemini-2.5-flash-native-audio-latest")
LIVE_REASONING_CASCADE = os.getenv("LIVE_REASONING_CASCADE", "gemini-4-live,gemini-3.8-live,gemini-2.5-flash-native-audio-latest").split(",")
LIVE_REASONING_CASCADE = [m.strip() for m in LIVE_REASONING_CASCADE if m.strip()]
DEEP_THINK_MODEL = os.getenv("DEEP_THINK_MODEL", "gemini-3.8-live-extended-thinking")
LIVE_API_VERSION = os.getenv("LIVE_API_VERSION", "v1beta")
LIVE_COOLDOWN_SECONDS = int(os.getenv("LIVE_COOLDOWN_SECONDS", "60"))

class ModelCircuitBreaker:
    def __init__(self, default_cooldown: int = LIVE_COOLDOWN_SECONDS):
        self.default_cooldown = default_cooldown
        self._cooldown_until: dict[str, float] = {}

    def mark_rate_limited(self, model_id: str, seconds: int | None = None) -> None:
        cd = seconds if seconds is not None else self.default_cooldown
        self._cooldown_until[model_id] = time.monotonic() + cd

    def is_available(self, model_id: str) -> bool:
        until = self._cooldown_until.get(model_id, 0.0)
        return time.monotonic() >= until

    def next_available(self, candidates: list[str]) -> str:
        for c in candidates:
            if self.is_available(c):
                return c
        # Parachute: se todos estiverem em cooldown, retorna o último da lista
        return candidates[-1] if candidates else VOICE_MODEL

def is_fatal_model_error(exc: Exception) -> bool:
    msg = str(exc).lower()
    return "1008" in msg or "is not found" in msg or "is not supported for bidigeneratecontent" in msg

def is_rate_limit_error(exc: Exception) -> bool:
    msg = str(exc).lower()
    return "429" in msg or "resource_exhausted" in msg

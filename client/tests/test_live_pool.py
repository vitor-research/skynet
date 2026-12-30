import pytest
import asyncio
from unittest.mock import AsyncMock, MagicMock, patch

from client.src.live.pool_config import (
    ModelCircuitBreaker,
    is_fatal_model_error,
    is_rate_limit_error,
    VOICE_MODEL,
    LIVE_REASONING_CASCADE,
)
from client.src.live.pool_manager import LivePoolManager


def test_circuit_breaker_basic():
    cb = ModelCircuitBreaker(default_cooldown=5)
    model = "gemini-4-live"
    
    assert cb.is_available(model) is True
    cb.mark_rate_limited(model)
    assert cb.is_available(model) is False

    # Test fallback next_available when all are cooled down
    candidates = ["gemini-4-live", "gemini-3.8-live"]
    cb.mark_rate_limited("gemini-3.8-live")
    # Both in cooldown, next_available should return the last candidate as parachute
    next_m = cb.next_available(candidates)
    assert next_m == "gemini-3.8-live"


def test_error_detectors():
    assert is_fatal_model_error(Exception("Error 1008: policy violation")) is True
    assert is_fatal_model_error(Exception("model is not found")) is True
    assert is_fatal_model_error(Exception("is not supported for bidiGenerateContent")) is True
    assert is_fatal_model_error(Exception("some other error")) is False

    assert is_rate_limit_error(Exception("HTTP 429 RESOURCE_EXHAUSTED")) is True
    assert is_rate_limit_error(Exception("Quota exceeded")) is False


@pytest.mark.asyncio
async def test_live_pool_manager_fallback():
    manager = LivePoolManager(api_key="mock-key")
    
    # Mock genai.Client.aio.live.connect to raise 429 on first model, and success on second
    class MockSession:
        async def __aenter__(self):
            return self
        async def __aexit__(self, exc_type, exc_val, exc_tb):
            pass
        async def send_client_content(self, *args, **kwargs):
            pass
        async def receive(self):
            # yield server content with text
            resp = MagicMock()
            resp.server_content.model_turn.parts = [MagicMock(text="Resposta simulada com sucesso")]
            resp.server_content.turn_complete = True
            yield resp

    call_count = 0
    class MockConnectContext:
        async def __aenter__(self):
            nonlocal call_count
            call_count += 1
            if call_count == 1:
                raise Exception("429 RESOURCE_EXHAUSTED")
            return MockSession()
        async def __aexit__(self, exc_type, exc_val, exc_tb):
            pass

    def mock_connect(*args, **kwargs):
        return MockConnectContext()

    with patch.object(manager.client.aio.live, "connect", side_effect=mock_connect):
        res = await manager.ask_ephemeral("Olá, teste de cascade", mode="reasoning")
        assert res["ok"] is True
        assert res["text"] == "Resposta simulada com sucesso"
        assert call_count == 2


@pytest.mark.asyncio
async def test_live_pool_manager_fatal_1008():
    manager = LivePoolManager(api_key="mock-key")

    async def mock_connect_fatal(*args, **kwargs):
        raise Exception("1008 policy violation / disconnected")

    with patch.object(manager.client.aio.live, "connect", side_effect=mock_connect_fatal):
        res = await manager.ask_ephemeral("Teste erro 1008", mode="reasoning")
        assert res["ok"] is False
        assert "Nenhum modelo Live disponível" in res["text"]

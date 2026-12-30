# import pytest
# import asyncio
# from unittest.mock import AsyncMock, MagicMock, patch
# from client.src.live.client import LiveClient

# def test_live_client_config_audio():
#     client = LiveClient(api_key="test-key", model="gemini-3-flash-live", response_mode="AUDIO")
#     config = client._build_config()
#     assert config.response_modalities == ["AUDIO"]
#     assert config.output_audio_transcription is not None
#     assert "JARVIS" in config.system_instruction

# def test_live_client_config_text():
#     client = LiveClient(api_key="test-key", model="gemini-3-flash-live", response_mode="TEXT")
#     config = client._build_config()
#     assert config.response_modalities == ["AUDIO"]
#     assert config.output_audio_transcription is not None

# def test_live_client_memory_injection():
#     memory_fn = lambda: "Usuário pediu para abrir o VS Code."
#     client = LiveClient(api_key="test-key", memory_callback=memory_fn)
#     config = client._build_config()
#     assert "Usuário pediu para abrir o VS Code." in config.system_instruction

# @pytest.mark.anyio
# @pytest.mark.parametrize("anyio_backend", ["asyncio"])
# async def test_live_client_reconnect_loop():
#     client = LiveClient(api_key="test-key")

#     call_count = 0

#     class MockSession:
#         async def __aenter__(self):
#             return self
#         async def __aexit__(self, exc_type, exc_val, exc_tb):
#             pass

#     async def mock_connect(*args, **kwargs):
#         nonlocal call_count
#         call_count += 1
#         if call_count == 1:
#             raise ConnectionError("Network down")
#         return MockSession()

#     client.client.aio.live.connect = mock_connect

#     handled = False
#     async def session_handler(session):
#         nonlocal handled
#         handled = True
#         raise asyncio.CancelledError("Done")

#     with patch("asyncio.sleep", new_callable=AsyncMock):
#         try:
#             await client.run_reconnect_loop(session_handler)
#         except asyncio.CancelledError:
#             pass

#     assert call_count >= 2
#     assert handled is True

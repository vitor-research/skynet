import pytest
import asyncio
from unittest.mock import AsyncMock, MagicMock, patch
from google.genai import types

class AsyncIteratorMock:
    def __init__(self, sequence):
        self.sequence = sequence

    def __aiter__(self):
        self.iterator = iter(self.sequence)
        return self

    async def __anext__(self):
        try:
            return next(self.iterator)
        except StopIteration:
            raise StopAsyncIteration

@pytest.mark.anyio
async def test_tool_response_flow():
    mock_session = AsyncMock()
    
    msg1 = MagicMock()
    msg1.tool_call = MagicMock()
    fc = MagicMock()
    fc.name = "run_safe_command"
    fc.args = {"command": "echo test"}
    fc.id = "call_123"
    msg1.tool_call.function_calls = [fc]
    msg1.server_content = None

    msg2 = MagicMock()
    msg2.tool_call = None
    msg2.server_content = MagicMock()
    part = MagicMock()
    part.text = "Arquivo criado com sucesso."
    msg2.server_content.model_turn = MagicMock()
    msg2.server_content.model_turn.parts = [part]
    msg2.server_content.turn_complete = True

    # mock_session.receive is an async method or regular method returning async iterator
    mock_session.receive = MagicMock(return_value=AsyncIteratorMock([msg1, msg2]))

    tool_called = False
    received_texts = []

    async for message in mock_session.receive():
        if message.tool_call:
            tool_called = True
            tool_responses = []
            for fc in message.tool_call.function_calls:
                res = "executed successfully"
                tool_resp = types.FunctionResponse(name=fc.name, response={"result": res}, id=fc.id)
                tool_responses.append(tool_resp)
            
            await mock_session.send_tool_response(function_responses=tool_responses)
            break

    assert tool_called is True
    mock_session.send_tool_response.assert_awaited_once()

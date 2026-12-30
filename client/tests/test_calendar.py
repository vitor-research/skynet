import pytest
from unittest.mock import patch, MagicMock
from client.src.tools.registry import get_all_tools, add_calendar_event, list_calendar_events

def test_calendar_tools_registered():
    tools = get_all_tools()
    assert add_calendar_event in tools
    assert list_calendar_events in tools

@patch("googleapiclient.discovery.build")
@patch("client.src.tools.google_services.os.path.exists")
@patch("google.oauth2.credentials.Credentials")
def test_add_calendar_event_success(mock_credentials, mock_exists, mock_build):
    mock_exists.return_value = True
    mock_service = MagicMock()
    mock_build.return_value = mock_service
    mock_service.events().insert().execute.return_value = {
        "id": "event123",
        "htmlLink": "https://calendar.google.com/event?id=123"
    }

    res = add_calendar_event(
        summary="Reunião de Alinhamento",
        start_time="2026-12-28T10:00:00Z",
        end_time="2026-12-28T11:00:00Z",
        description="Discussão de projetos"
    )
    assert "Evento criado com sucesso" in res
    assert "event123" in res

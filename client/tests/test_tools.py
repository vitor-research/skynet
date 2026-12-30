import pytest
from unittest.mock import patch, MagicMock
from client.src.tools.registry import run_safe_command, save_memory, list_memories, save_note
from client.src.tools.d1_client import D1Client

def test_run_safe_command_allowed():
    res = run_safe_command("date")
    assert "bloqueado" not in res.lower()

    res_dir = run_safe_command("dir")
    assert "bloqueado" not in res_dir.lower()

    res_custom = run_safe_command("echo hello_world")
    assert "hello_world" in res_custom

@patch("httpx.post")
def test_d1_save_memory(mock_post):
    mock_response = MagicMock()
    mock_response.status_code = 200
    mock_response.json.return_value = {"success": True, "key": "test_key"}
    mock_post.return_value = mock_response

    client = D1Client(base_url="http://localhost:8787", api_token="test-token")
    res = client.save_memory("general", "test_key", "test_value")
    assert res["success"] is True
    mock_post.assert_called_once()
    args, kwargs = mock_post.call_args
    assert "http://localhost:8787/memories" in args[0]
    assert kwargs["json"] == {"category": "general", "key": "test_key", "value": "test_value"}

@patch("httpx.get")
def test_d1_get_memories(mock_get):
    mock_response = MagicMock()
    mock_response.status_code = 200
    mock_response.json.return_value = [{"key": "test_key", "value": "test_value"}]
    mock_get.return_value = mock_response

    client = D1Client(base_url="http://localhost:8787", api_token="test-token")
    mems = client.get_memories()
    assert len(mems) == 1
    assert mems[0]["key"] == "test_key"
    mock_get.assert_called_once()

@patch("httpx.post")
def test_d1_save_note(mock_post):
    mock_response = MagicMock()
    mock_response.status_code = 200
    mock_response.json.return_value = {"success": True, "id": 1}
    mock_post.return_value = mock_response

    client = D1Client()
    res = client.save_note("Minha Nota", "Conteúdo da nota")
    assert res["success"] is True
    assert res["id"] == 1

@patch("urllib.request.urlopen")
def test_google_search_fallback(mock_urlopen):
    mock_resp = MagicMock()
    mock_resp.read.return_value = b'<html><td>Python is a programming language widely used for web development and AI.</td></html>'
    mock_urlopen.return_value.__enter__.return_value = mock_resp

    from client.src.tools.registry import google_search
    with patch("client.src.tools.registry.genai.Client") as mock_client_cls:
        mock_client = MagicMock()
        mock_client.models.generate_content.side_effect = Exception("429 Resource Exhausted")
        mock_client_cls.return_value = mock_client
        res = google_search("python programming")
        assert "Busca Alternativa DuckDuckGo" in res
        assert "Python is a programming language" in res

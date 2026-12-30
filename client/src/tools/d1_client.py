import os
import httpx
from typing import Optional, Any, Dict, List

class D1Client:
    def __init__(self, base_url: Optional[str] = None, api_token: Optional[str] = None):
        self.base_url = base_url or os.environ.get("SKYNET_CLOUD_URL", "http://localhost:8787")
        self.api_token = api_token or os.environ.get("SKYNET_API_TOKEN", "")

    def _get_headers(self) -> Dict[str, str]:
        headers = {"Content-Type": "application/json"}
        if self.api_token:
            headers["Authorization"] = f"Bearer {self.api_token}"
        return headers

    def get_memories(self) -> List[Dict[str, Any]]:
        try:
            response = httpx.get(f"{self.base_url}/memories", headers=self._get_headers(), timeout=5.0)
            response.raise_for_status()
            return response.json()
        except Exception as e:
            print(f"[D1Client] Erro ao obter memórias: {e}")
            return []

    def save_memory(self, category: str, key: str, value: str) -> Dict[str, Any]:
        try:
            response = httpx.post(
                f"{self.base_url}/memories",
                headers=self._get_headers(),
                json={"category": category, "key": key, "value": value},
                timeout=5.0
            )
            response.raise_for_status()
            return response.json()
        except Exception as e:
            print(f"[D1Client] Erro ao salvar memória: {e}")
            return {"error": str(e)}

    def get_notes(self) -> List[Dict[str, Any]]:
        try:
            response = httpx.get(f"{self.base_url}/notes", headers=self._get_headers(), timeout=5.0)
            response.raise_for_status()
            return response.json()
        except Exception as e:
            print(f"[D1Client] Erro ao obter notas: {e}")
            return []

    def save_note(self, title: str, content: str) -> Dict[str, Any]:
        try:
            response = httpx.post(
                f"{self.base_url}/notes",
                headers=self._get_headers(),
                json={"title": title, "content": content},
                timeout=5.0
            )
            response.raise_for_status()
            return response.json()
        except Exception as e:
            print(f"[D1Client] Erro ao salvar nota: {e}")
            return {"error": str(e)}

    def get_interactions(self, limit: int = 20, conversation_id: Optional[str] = None) -> List[Dict[str, Any]]:
        try:
            url = f"{self.base_url}/interactions?limit={limit}"
            if conversation_id:
                url += f"&conversation_id={conversation_id}"
            response = httpx.get(url, headers=self._get_headers(), timeout=5.0)
            response.raise_for_status()
            return response.json()
        except Exception as e:
            print(f"[D1Client] Erro ao obter interações: {e}")
            return []

    def save_interaction(self, mode: str, user_text: str, assistant_text: str = "", conversation_id: Optional[str] = None) -> Dict[str, Any]:
        try:
            payload: Dict[str, Any] = {"mode": mode, "user_text": user_text, "assistant_text": assistant_text}
            if conversation_id:
                payload["conversation_id"] = conversation_id
            response = httpx.post(
                f"{self.base_url}/interactions",
                headers=self._get_headers(),
                json=payload,
                timeout=5.0
            )
            response.raise_for_status()
            return response.json()
        except Exception as e:
            print(f"[D1Client] Erro ao salvar interação: {e}")
            return {"error": str(e)}

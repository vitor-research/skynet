import os
import requests
from typing import Optional, Dict, Any, List

try:
    from dotenv import load_dotenv
    # Carregar o .env da raiz do projeto (subindo dois níveis a partir de client/src/tools)
    current_dir = os.path.dirname(os.path.abspath(__file__))
    root_env = os.path.abspath(os.path.join(current_dir, "..", "..", "..", ".env"))
    if os.path.exists(root_env):
        load_dotenv(root_env)
    else:
        load_dotenv()
except ImportError:
    pass

class NexusClient:
    def __init__(self, worker_url: Optional[str] = None, room_id: Optional[str] = None, agent_token: Optional[str] = None):
        self.worker_url = worker_url or os.getenv("NEXUS_WORKER_URL", "https://skynet-nexus-throw.eneagonlosamigos.workers.dev")
        self.room_id = room_id or os.getenv("NEXUS_ROOM_ID", "")
        self.agent_token = agent_token or os.getenv("NEXUS_AGENT_TOKEN", "")

    def throw_to_device(self, target: Optional[str], card_type: str, title: str, content: str) -> Dict[str, Any]:
        url = f"{self.worker_url}/api/agent/throw"
        headers = {
            "Authorization": f"Bearer {self.agent_token}",
            "Content-Type": "application/json"
        }
        payload = {
            "targetDeviceId": target,
            "cardType": card_type,
            "title": title,
            "content": content
        }
        response = requests.post(url, json=payload, headers=headers)
        response.raise_for_status()
        return response.json()

    def list_room_cards(self, limit: int = 50) -> List[Dict[str, Any]]:
        if not self.room_id:
            raise ValueError("NEXUS_ROOM_ID is not configured.")
        url = f"{self.worker_url}/api/cards?room_id={self.room_id}"
        response = requests.get(url)
        response.raise_for_status()
        cards = response.json()
        return cards[:limit]

    def ack_card(self, card_id: str) -> Dict[str, Any]:
        url = f"{self.worker_url}/api/cards/{card_id}/ack"
        headers = {
            "Authorization": f"Bearer {self.agent_token}",
            "Content-Type": "application/json"
        }
        response = requests.post(url, headers=headers)
        response.raise_for_status()
        return response.json()

    def throw_interactive(self, target: Optional[str], widget: str, payload: Dict[str, Any], title: str = "Interactive Widget") -> Dict[str, Any]:
        url = f"{self.worker_url}/api/agent/throw"
        headers = {
            "Authorization": f"Bearer {self.agent_token}",
            "Content-Type": "application/json"
        }
        interactive_content = {
            "widget": widget,
            "version": 1,
            "payload": payload
        }
        body = {
            "targetDeviceId": target,
            "cardType": "interactive",
            "title": title,
            "content": json.dumps(interactive_content) if isinstance(interactive_content, dict) else interactive_content
        }
        response = requests.post(url, json=body, headers=headers)
        response.raise_for_status()
        return response.json()

    def nexus_throw_timeline(self, title: str, items: List[Dict[str, Any]], target_device_id: Optional[str] = None, axis_label: Optional[str] = None, initial_index: int = 0) -> Dict[str, Any]:
        if not items:
            raise ValueError("Timeline items cannot be empty.")
        payload = {
            "items": items,
            "initial_index": initial_index,
            "axis_label": axis_label or "TIMELINE"
        }
        return self.throw_interactive(target_device_id, "timeline", payload, title=title)

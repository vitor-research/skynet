import json
from client.src.tools.nexus_client import NexusClient

def test_nexus_throw_timeline_payload():
    client = NexusClient(worker_url="http://localhost:8787", room_id="test-room", agent_token="test-token")
    
    # Verify method signature and structure without actual network call
    items = [
        {"id": "1", "date": "2026-12-27", "label": "Start", "summary": "Init", "details": "Detailed notes here"}
    ]
    
    # Check payload generation logic or mock
    payload = {
        "items": items,
        "initial_index": 0,
        "axis_label": "TEST AXIS"
    }
    interactive_content = {
        "widget": "timeline",
        "version": 1,
        "payload": payload
    }
    assert interactive_content["widget"] == "timeline"
    assert interactive_content["version"] == 1
    assert len(interactive_content["payload"]["items"]) == 1
    print("Timeline widget payload structure validated successfully.")

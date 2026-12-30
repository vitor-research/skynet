import asyncio
import logging
from typing import Any, Dict, List, Optional
from google.genai import types

from client.src.tools.registry import (
    ask_deep_model,
    google_search,
    list_memories,
    run_safe_command,
    save_memory,
    save_note,
    write_file,
    list_calendar_events,
    add_calendar_event,
    update_calendar_event,
    delete_calendar_event,
    authenticate_google_calendar,
    nexus_throw_card,
    nexus_list_cards,
    nexus_ack_card,
)

logger = logging.getLogger("SKYNET")

TOOLS_MAP = {
    "save_memory": save_memory,
    "list_memories": list_memories,
    "save_note": save_note,
    "write_file": write_file,
    "run_safe_command": run_safe_command,
    "ask_deep_model": ask_deep_model,
    "google_search": google_search,
    "list_calendar_events": list_calendar_events,
    "add_calendar_event": add_calendar_event,
    "update_calendar_event": update_calendar_event,
    "delete_calendar_event": delete_calendar_event,
    "authenticate_google_calendar": authenticate_google_calendar,
    "nexus_throw_card": nexus_throw_card,
    "nexus_list_cards": nexus_list_cards,
    "nexus_ack_card": nexus_ack_card,
}

async def execute_tool_calls(
    function_calls: Any,
    on_status: Optional[Any] = None,
) -> List[types.FunctionResponse]:
    tool_responses: List[types.FunctionResponse] = []
    for fc in function_calls:
        name = fc.name
        args: Dict[str, Any] = fc.args or {}
        func = TOOLS_MAP.get(name)

        if on_status:
            on_status(f"\n[FERRAMENTA] A executar {name}...\n", "class:thinking")

        if func:
            try:
                if asyncio.iscoroutinefunction(func):
                    res = await func(**args)
                else:
                    res = await asyncio.to_thread(func, **args)
                if on_status:
                    on_status(f"[FERRAMENTA CONCLUÍDA: {name}]\n", "class:system")
            except Exception as e:
                logger.exception("Erro ao executar ferramenta %s", name)
                res = f"Erro: {e}"
                if on_status:
                    on_status(f"[ERRO NA FERRAMENTA {name}]: {e}\n", "class:error")
        else:
            res = f"Ferramenta desconhecida: {name}"
            if on_status:
                on_status(f"[FERRAMENTA DESCONHECIDA: {name}]\n", "class:error")

        tool_responses.append(
            types.FunctionResponse(name=name, response={"result": res}, id=fc.id)
        )
    return tool_responses

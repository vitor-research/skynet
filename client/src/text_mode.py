import asyncio
import logging
import os
from typing import Any, Dict, List, Optional

from google.genai import types

from client.src.audio.playback import AudioPlayback
from client.src.tool_executor import execute_tool_calls
from client.src.tools.d1_client import D1Client

logger = logging.getLogger("SKYNET")


def _extract_transcription_text(trans_obj: Any) -> str:
    if trans_obj is None:
        return ""
    if isinstance(trans_obj, str):
        return trans_obj
    text = getattr(trans_obj, "text", None)
    return text if isinstance(text, str) else ""


async def run_text_mode(session, d1_client: D1Client, live_client):
    conversation_id = os.environ.get("CONVERSATION_ID", "default")
    output_mode = os.environ.get("RESPONSE_MODE", "TEXT").upper()
    if output_mode not in ("TEXT", "AUDIO"):
        output_mode = "TEXT"

    playback: Optional[AudioPlayback] = None
    local_history: List[Dict[str, str]] = []

    past_interactions = d1_client.get_interactions(limit=20, conversation_id=conversation_id)
    history_context_str = ""
    if past_interactions:
        past_interactions.reverse()
        for inter in past_interactions:
            u_txt = inter.get("user_text", "")
            a_txt = inter.get("assistant_text", "")
            if u_txt and not u_txt.startswith("[Voz"):
                local_history.append({"user": u_txt, "assistant": a_txt})

        history_lines = ["[Histórico de conversas anteriores desta sessão:]"]
        for h in local_history[-10:]:
            history_lines.append(f"Usuário: {h['user']}")
            if h["assistant"]:
                history_lines.append(f"Assistente: {h['assistant']}")
        history_context_str = "\n".join(history_lines) + "\n\n"

    from prompt_toolkit import Application
    from prompt_toolkit.key_binding import KeyBindings
    from prompt_toolkit.layout.containers import HSplit
    from prompt_toolkit.layout.layout import Layout
    from prompt_toolkit.patch_stdout import patch_stdout
    from prompt_toolkit.styles import Style
    from prompt_toolkit.widgets import Frame, TextArea

    output_lines: List[str] = [
        f"✦ Gemini CLI (SKYNET) — Modelo: {live_client.model} | Conversa: {conversation_id}\n",
        "Type /audio, /text, /clear, /tokens, /auth, /sair for commands.\n\n",
    ]

    output_area = TextArea(
        text="".join(output_lines),
        focusable=True,
        read_only=True,
        scrollbar=True,
        wrap_lines=True,
    )

    input_field = TextArea(
        height=3,
        prompt="Você > ",
        multiline=False,
    )

    container = HSplit([
        Frame(output_area, title="SKYNET Live Console"),
        Frame(input_field, title="Input (Enter to send, Ctrl+C to exit)"),
    ])

    style = Style.from_dict({
        "output-field": "bg:#000000 #ffffff",
        "input-field": "bg:#111111 #ffffff",
        "thinking": "#d4af37",
        "system": "#2f9e41",
        "error": "#ff6b6b",
    })

    layout = Layout(container, focused_element=input_field)
    kb = KeyBindings()

    user_queue: asyncio.Queue = asyncio.Queue()
    loop_holder: Dict[str, asyncio.AbstractEventLoop] = {}
    app_holder: Dict[str, Application] = {}

    def append_output(text: str, style_name: str = ""):
        output_lines.append(text)
        new_text = "".join(output_lines[-500:])
        output_area.text = new_text
        output_area.buffer.cursor_position = len(output_area.buffer.text)
        app_obj = app_holder.get("app")
        if app_obj is not None:
            app_obj.invalidate()
        logger.debug("OUTPUT (%s): %s", style_name, text.strip())

    @kb.add("c-c")
    @kb.add("c-d")
    def _(event):
        event.app.exit()

    @kb.add("enter")
    def _(event):
        val = input_field.text.strip()
        input_field.text = ""
        if val and "loop" in loop_holder:
            asyncio.run_coroutine_threadsafe(user_queue.put(val), loop_holder["loop"])

    app = Application(
        layout=layout,
        key_bindings=kb,
        style=style,
        full_screen=True,
        mouse_support=True,
    )
    app_holder["app"] = app

    async def worker():
        nonlocal history_context_str, playback, output_mode
        loop_holder["loop"] = asyncio.get_running_loop()

        while True:
            user_text = await user_queue.get()
            cmd = user_text.lower()

            if cmd in ("/sair", "/exit"):
                app.exit()
                break

            if cmd == "/clear":
                local_history.clear()
                output_lines.clear()
                output_lines.append(f"✦ Gemini CLI (SKYNET) — Modelo: {live_client.model}\n\n")
                output_area.text = "".join(output_lines)
                app.invalidate()
                continue

            if cmd == "/tokens":
                total_chars = sum(len(h["user"]) + len(h["assistant"]) for h in local_history)
                append_output(f"\n[SISTEMA] ~{total_chars // 4} tokens estimados.\n", "class:system")
                continue

            if cmd in ("/audio", "/voz"):
                output_mode = "AUDIO"
                if not playback:
                    playback = AudioPlayback()
                    await playback.start()
                append_output("\n[SISTEMA] Modo: ÁUDIO\n", "class:system")
                continue

            if cmd in ("/text", "/texto"):
                output_mode = "TEXT"
                if playback:
                    await playback.stop()
                    playback = None
                append_output("\n[SISTEMA] Modo: TEXTO\n", "class:system")
                continue

            if cmd.startswith("/"):
                append_output(
                    f"\nComando não suportado no modo texto interativo: {user_text}\n",
                    "class:system",
                )
                continue

            append_output(f"\nVocê > {user_text}\n")
            local_history.append({"user": user_text, "assistant": ""})
            saved_interaction = False

            full_prompt = history_context_str + f"Usuário: {user_text}"
            history_context_str = ""

            try:
                await session.send_client_content(
                    turns=types.Content(role="user", parts=[types.Part(text=full_prompt)]),
                    turn_complete=True,
                )

                assistant_response_text = ""
                prefix_printed = False
                interrupted = False
                had_tool_call = False
                max_tool_hops = int(os.environ.get("MAX_TOOL_HOPS", "100"))
                tool_hops = 0
                max_nudges = int(os.environ.get("MAX_NUDGES", "3"))
                nudge_attempts = 0
                last_chunk = ""

                async def consume_until_text_or_done():
                    nonlocal assistant_response_text, prefix_printed, interrupted, had_tool_call, tool_hops, playback, last_chunk
                    turn_stream = session.receive()

                    while True:
                        try:
                            message = await asyncio.wait_for(
                                anext(turn_stream),
                                timeout=120.0,
                            )
                        except StopAsyncIteration:
                            break
                        except asyncio.TimeoutError:
                            append_output("\n[TIMEOUT DA LIVE API]\n", "class:error")
                            break

                        logger.debug("[TEXT MODE RECEIVE]: %s", message)

                        if getattr(message, "tool_call", None):
                            had_tool_call = True
                            tool_hops += 1
                            if max_tool_hops > 0 and tool_hops > max_tool_hops:
                                append_output(
                                    "\n[ERRO]: Limite máximo de chamadas encadeadas de ferramentas atingido.\n",
                                    "class:error",
                                )
                                break

                            tool_responses = await execute_tool_calls(
                                message.tool_call.function_calls,
                                on_status=lambda msg, st="": append_output(msg, st),
                            )
                            await session.send_tool_response(function_responses=tool_responses)
                            prefix_printed = False
                            continue

                        if getattr(message, "server_content", None):
                            sc = message.server_content
                            chunk_parts: List[str] = []

                            out_trans = _extract_transcription_text(
                                getattr(sc, "output_transcription", None)
                            )
                            if out_trans and out_trans != last_chunk:
                                chunk_parts.append(out_trans)
                                last_chunk = out_trans

                            if sc.model_turn:
                                for part in sc.model_turn.parts:
                                    if part.text and part.text != last_chunk and part.text not in chunk_parts:
                                        chunk_parts.append(part.text)
                                        last_chunk = part.text
                                    if part.inline_data and part.inline_data.data:
                                        if output_mode == "AUDIO":
                                            if not playback:
                                                playback = AudioPlayback()
                                                await playback.start()
                                            await playback.enqueue(part.inline_data.data)

                            if chunk_parts:
                                if not prefix_printed:
                                    append_output("SKYNET > ")
                                    prefix_printed = True
                                combined = "".join(chunk_parts)
                                append_output(combined)
                                assistant_response_text += combined

                            if sc.turn_complete:
                                break

                await consume_until_text_or_done()

                while (
                    had_tool_call
                    and not interrupted
                    and not assistant_response_text.strip()
                    and nudge_attempts < max_nudges
                ):
                    nudge_attempts += 1
                    logger.info("NUDGE_POST_TOOL attempt=%s hops=%s", nudge_attempts, tool_hops)
                    await session.send_client_content(
                        turns=types.Content(
                            role="user",
                            parts=[
                                types.Part(
                                    text="[SISTEMA] Confirme em 1 linha o resultado das ferramentas executadas."
                                )
                            ],
                        ),
                        turn_complete=True,
                    )
                    prefix_printed = False
                    last_chunk = ""
                    await consume_until_text_or_done()

                if not interrupted:
                    append_output("\n", "")

            except Exception as e:
                logger.exception("Erro crítico no turno (Text Mode)")
                append_output(
                    f"\n[ERRO CRÍTICO]: {e} (Veja logs/daemon_error.log)\n",
                    "class:error",
                )

            if local_history and not interrupted and not saved_interaction:
                local_history[-1]["assistant"] = assistant_response_text
                asyncio.create_task(
                    asyncio.to_thread(
                        d1_client.save_interaction,
                        "TEXT",
                        user_text,
                        assistant_response_text,
                        conversation_id,
                    )
                )

    async def run_app():
        worker_task = asyncio.create_task(worker())
        with patch_stdout():
            await app.run_async()
        worker_task.cancel()
        await asyncio.gather(worker_task, return_exceptions=True)

    try:
        await run_app()
    finally:
        if playback:
            await playback.stop()
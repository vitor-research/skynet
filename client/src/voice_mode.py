import asyncio
import logging
import os
from typing import Optional
from google.genai import types

from client.src.audio.capture import AudioCapture
from client.src.audio.playback import AudioPlayback
from client.src.audio.vad import SimpleVAD
from client.src.audio.wakeword import WakeWordListener
from client.src.tools.d1_client import D1Client
from client.src.tool_executor import execute_tool_calls

logger = logging.getLogger("SKYNET")

async def run_voice_mode(session, d1_client: D1Client):
    conversation_id = os.environ.get("CONVERSATION_ID", "default")
    capture = AudioCapture()
    playback = AudioPlayback()
    vad = SimpleVAD()
    wakeword = WakeWordListener()

    print(f"[IDLE] SKYNET Voice Mode iniciado (Conversa ID: {conversation_id}).")

    past_interactions = d1_client.get_interactions(limit=20, conversation_id=conversation_id)
    if past_interactions:
        past_interactions.reverse()
        context_turns = []
        for inter in past_interactions:
            u_txt = inter.get("user_text", "")
            a_txt = inter.get("assistant_text", "")
            if u_txt and not u_txt.startswith("[Voz"):
                context_turns.append(
                    types.Content(role="user", parts=[types.Part(text=u_txt)])
                )
                if a_txt:
                    context_turns.append(
                        types.Content(role="model", parts=[types.Part(text=a_txt)])
                    )
        if context_turns:
            try:
                await session.send_client_content(turns=context_turns, turn_complete=True)
                print(
                    f"[SKYNET] Histórico anterior restaurado ({len(past_interactions)} interações)."
                )
            except Exception as e:
                logger.exception("Aviso ao enviar contexto anterior (Voice)")
                print(f"[SKYNET] Aviso ao enviar contexto anterior (Voice): {e}")

    await capture.start()
    await playback.start()

    try:
        while True:
            print("\n[IDLE] Aguardando wake-word ou Push-to-Talk...")
            await wakeword.wait_for_wake_word(capture)

            print("[LISTENING] Ouvindo áudio do microfone...")

            async def send_audio_task():
                async for chunk in capture.stream_generator():
                    if not capture.is_running:
                        break
                    if vad.is_speech(chunk):
                        await session.send_realtime_input(
                            audio=types.Blob(data=chunk, mime_type="audio/pcm;rate=16000")
                        )

            send_task = asyncio.create_task(send_audio_task())
            print("[THINKING] SKYNET ativo e ouvindo...")

            assistant_response_text = ""
            user_speech_summary = "[Voz do Usuário (Áudio Live)]"

            try:
                async for message in session.receive():
                    logger.debug("[VOICE RECEIVE]: %s", message)

                    if getattr(message, "tool_call", None):
                        tool_responses = await execute_tool_calls(
                            message.tool_call.function_calls,
                            on_status=lambda msg, _style="": print(msg, end="", flush=True),
                        )
                        await session.send_tool_response(function_responses=tool_responses)
                        continue

                    if getattr(message, "server_content", None):
                        sc = message.server_content
                        if sc.model_turn:
                            for part in sc.model_turn.parts:
                                if part.text:
                                    print(part.text, end="", flush=True)
                                    assistant_response_text += part.text
                                if part.inline_data and part.inline_data.data:
                                    await playback.enqueue(part.inline_data.data)
                        if sc.turn_complete:
                            break
            except Exception as e:
                logger.exception("Erro crítico no modo Voice")
                print(f"\n[ERRO VOICE]: {e} (Veja logs/daemon_error.log)")
            finally:
                send_task.cancel()
                await asyncio.gather(send_task, return_exceptions=True)

            asyncio.create_task(
                asyncio.to_thread(
                    d1_client.save_interaction,
                    "VOICE",
                    user_speech_summary,
                    assistant_response_text,
                    conversation_id,
                )
            )
            print("\n[IDLE] Turno concluído.")

    finally:
        await capture.stop()
        await playback.stop()

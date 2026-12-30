import asyncio
import os
from google import genai
from google.genai import types

MODELS = [
    # "gemini-3.1-flash-live-preview",
    # "gemini-3.8-live",
    # "gemini-3.8-live-extended-thinking",
    # "gemini-4-live",
    # "gemini-2.5-flash-native-audio-latest",
    "gemini-3.5-transcribe-live",
    "gemini-transcribe-live-1",
    "gemini-4-live-translate",
]

async def probe(model_id: str) -> None:
    client = genai.Client(
        api_key="",
        http_options={"api_version": "v1beta"},
    )
    cfg = types.LiveConnectConfig(response_modalities=["TEXT"])
    try:
        async with client.aio.live.connect(model=model_id, config=cfg) as session:
            await session.send_client_content(
                turns={"role": "user", "parts": [{"text": "Responda apenas: OK"}]},
                turn_complete=True,
            )
            out = []
            async for msg in session.receive():
                sc = msg.server_content
                if sc and sc.model_turn:
                    for part in sc.model_turn.parts:
                        if part.text:
                            out.append(part.text)
                if sc and sc.turn_complete:
                    break
            print(f"{model_id}: ACEITA TEXT -> {''.join(out).strip()!r}")
    except Exception as e:
        print(f"{model_id}: FALHOU -> {type(e).__name__}: {e}")

async def main() -> None:
    for m in MODELS:
        await probe(m)

asyncio.run(main())
import asyncio
import argparse
import logging
import os

from client.src.live.client import LiveClient
from client.src.tools.d1_client import D1Client
from client.src.text_mode import run_text_mode
from client.src.voice_mode import run_voice_mode

try:
    from dotenv import load_dotenv
    load_dotenv()
except ImportError:
    pass

os.makedirs("logs", exist_ok=True)
logging.basicConfig(
    filename="logs/daemon_error.log",
    level=logging.DEBUG,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("SKYNET")

d1 = D1Client()


async def main():
    parser = argparse.ArgumentParser(description="SKYNET Daemon CLI")
    parser.add_argument("--text", action="store_true", help="Rodar em modo texto (sem microfone)")
    parser.add_argument("--voice", action="store_true", help="Rodar em modo voz (microfone + áudio)")
    args = parser.parse_args()

    api_key = os.environ.get("GEMINI_API_KEY")
    if not api_key:
        print("[ERRO] GEMINI_API_KEY não encontrada no ambiente (.env).")
        return

    live_client = LiveClient(api_key=api_key)

    try:
        async with live_client.connect() as session:
            if args.voice:
                await run_voice_mode(session, d1)
            else:
                await run_text_mode(session, d1, live_client)
    except Exception as e:
        logger.exception("Erro crítico no Daemon principal")
        print(f"\n[ERRO CRÍTICO]: {e} (Veja logs/daemon_error.log)")


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        print("\n[SKYNET] Encerrado pelo usuário.")

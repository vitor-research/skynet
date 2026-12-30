import asyncio
import numpy as np
import sounddevice as sd
from typing import Optional, AsyncGenerator

class AudioCapture:
    def __init__(self, sample_rate: int = 16000, channels: int = 1, blocksize: int = 320):
        self.sample_rate = sample_rate
        self.channels = channels
        self.blocksize = blocksize
        self._queue: asyncio.Queue[bytes] = asyncio.Queue()
        self._stream: Optional[sd.InputStream] = None
        self._loop: Optional[asyncio.AbstractEventLoop] = None
        self.is_running = False

    def _callback(self, indata: np.ndarray, frames: int, time_info, status):
        if status:
            print(f"[AudioCapture] Status warning: {status}")
        if self._loop and self.is_running:
            pcm_bytes = indata.tobytes()
            try:
                self._loop.call_soon_threadsafe(self._queue.put_nowait, pcm_bytes)
            except Exception:
                pass

    async def start(self):
        if self.is_running:
            return
        self._loop = asyncio.get_running_loop()
        self.is_running = True
        try:
            self._stream = sd.InputStream(
                samplerate=self.sample_rate,
                channels=self.channels,
                dtype='int16',
                blocksize=self.blocksize,
                callback=self._callback
            )
            self._stream.start()
            print(f"[AudioCapture] Microfone iniciado ({self.sample_rate}Hz, {self.channels} canal, int16).")
        except Exception as e:
            print(f"[AudioCapture] Erro ao iniciar microfone (modo sem microfone/mock?): {e}")
            # Non-fatal if running tests without microphone hardware

    async def stop(self):
        if not self.is_running:
            return
        self.is_running = False
        if self._stream:
            try:
                self._stream.stop()
                self._stream.close()
            except Exception:
                pass
            self._stream = None
        print("[AudioCapture] Microfone parado.")

    async def read_chunk(self) -> bytes:
        return await self._queue.get()

    async def stream_generator(self) -> AsyncGenerator[bytes, None]:
        while self.is_running:
            try:
                chunk = await asyncio.wait_for(self.read_chunk(), timeout=1.0)
                yield chunk
            except asyncio.TimeoutError:
                continue

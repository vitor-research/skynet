import asyncio
import numpy as np
import sounddevice as sd
from typing import Optional
import queue
import threading

class AudioPlayback:
    def __init__(self, sample_rate: int = 24000, channels: int = 1):
        self.sample_rate = sample_rate
        self.channels = channels
        self._sync_queue: queue.Queue[Optional[bytes]] = queue.Queue()
        self._is_playing = False
        self._thread: Optional[threading.Thread] = None

    async def start(self):
        if self._is_playing:
            return
        self._is_playing = True
        self._thread = threading.Thread(target=self._playback_worker_thread, daemon=True)
        self._thread.start()
        print("[AudioPlayback] Stream contínuo de áudio iniciado.")

    async def stop(self):
        self._is_playing = False
        self._sync_queue.put(None)
        if self._thread:
            self._thread.join(timeout=1.0)
            self._thread = None
        print("[AudioPlayback] Stream contínuo de áudio parado.")

    async def enqueue(self, pcm_bytes: bytes):
        if pcm_bytes and self._is_playing:
            self._sync_queue.put(pcm_bytes)

    def _playback_worker_thread(self):
        try:
            with sd.OutputStream(samplerate=self.sample_rate, channels=self.channels, dtype='int16') as stream:
                while self._is_playing:
                    try:
                        pcm_bytes = self._sync_queue.get(timeout=0.1)
                        if pcm_bytes is None:
                            break
                        audio_data = np.frombuffer(pcm_bytes, dtype=np.int16)
                        if audio_data.ndim == 1:
                            audio_data = audio_data.reshape(-1, self.channels)
                        stream.write(audio_data)
                    except queue.Empty:
                        continue
        except Exception as e:
            print(f"[AudioPlayback] Erro no stream de áudio: {e}")

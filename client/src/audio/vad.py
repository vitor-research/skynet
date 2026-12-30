import numpy as np
from typing import Optional

class SimpleVAD:
    def __init__(self, energy_threshold: float = 300.0, use_webrtcvad: bool = False, sample_rate: int = 16000):
        self.energy_threshold = energy_threshold
        self.sample_rate = sample_rate
        self.webrtc_vad = None
        
        if use_webrtcvad:
            try:
                import webrtcvad
                self.webrtc_vad = webrtcvad.Vad(2) # aggressiveness mode 2
                print("[VAD] Usando webrtcvad.")
            except ImportError:
                print("[VAD] webrtcvad não instalado, usando filtro de energia por RMS.")
            except Exception as e:
                print(f"[VAD] Erro ao inicializar webrtcvad: {e}, usando filtro de energia.")

    def is_speech(self, pcm_bytes: bytes) -> bool:
        if not pcm_bytes:
            return False

        if self.webrtc_vad:
            try:
                if len(pcm_bytes) == 640:
                    return bool(self.webrtc_vad.is_speech(pcm_bytes, self.sample_rate))
            except Exception:
                pass

        # Fallback / Energy RMS VAD
        try:
            audio_data = np.frombuffer(pcm_bytes, dtype=np.int16)
            if audio_data.size == 0:
                return False
            rms = float(np.sqrt(np.mean(audio_data.astype(np.float32) ** 2)))
            return bool(rms >= self.energy_threshold)
        except Exception:
            return True

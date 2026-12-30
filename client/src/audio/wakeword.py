import asyncio
import os
from typing import Optional

class WakeWordListener:
    def __init__(self, model_name: Optional[str] = None):
        self.model_name = model_name or os.environ.get("WAKEWORD_MODEL", "skynet")
        self.openwakeword_model = None
        self.available = False

        try:
            import openwakeword
            from openwakeword.model import Model
            self.openwakeword_model = Model(wakeword_models=[self.model_name])
            self.available = True
            print(f"[WakeWord] openWakeWord inicializado com sucesso para o modelo '{self.model_name}'.")
        except ImportError:
            print("[WakeWord] openWakeWord não instalado. Usando modo Push-to-Talk (Pressione Enter para falar).")
        except Exception as e:
            print(f"[WakeWord] Falha ao carregar openWakeWord ({e}). Usando Push-to-Talk.")

    async def wait_for_wake_word(self, audio_capture=None) -> None:
        """
        Espera até que a palavra-chave seja detectada ou, caso openWakeWord não esteja disponível,
        aguarda o usuário pressionar Enter (Push-to-Talk).
        """
        if not self.available or audio_capture is None:
            print("[IDLE] Pressione [Enter] para falar com SKYNET (Push-to-Talk)...")
            loop = asyncio.get_running_loop()
            await loop.run_in_executor(None, input, "")
            print("[LISTENING] Ouvindo...")
            return

        print(f"[IDLE] Aguardando wake-word ('{self.model_name}') ou pressione [Enter]...")
        # We can also allow Enter as fallback during wake-word waiting
        loop = asyncio.get_running_loop()
        input_task = loop.run_in_executor(None, input, "")
        
        while audio_capture.is_running:
            if input_task.done():
                print("[LISTENING] Ativado por Push-to-Talk.")
                return

            try:
                # Use a small timeout or non-blocking check
                chunk = await asyncio.wait_for(audio_capture.read_chunk(), timeout=0.1)
                if self.openwakeword_model:
                    import numpy as np
                    audio_data = np.frombuffer(chunk, dtype=np.int16)
                    self.openwakeword_model.predict(audio_data)
                    for model_key, scores in self.openwakeword_model.prediction_buffer.items():
                        if scores and any(s > 0.5 for s in scores):
                            print(f"[WakeWord] Wake-word detectado! ({model_key})")
                            if not input_task.done():
                                input_task.cancel()
                            return
            except asyncio.TimeoutError:
                continue
            except Exception:
                await asyncio.sleep(0.1)

# Etapa 3: Captura de Áudio, VAD e Wake-Word Local

Crie em `client/src/audio/`:
- `capture.py`: captura áudio do microfone via `sounddevice` em PCM 16-bit, 16kHz, mono, little-endian.
- `vad.py`: filtro de energia/silêncio simples (ou `webrtcvad` se instalado) para só enviar frames com fala e economizar TPM.
- `wakeword.py`: wrapper opcional para `openWakeWord` que fica em `IDLE` até ouvir a palavra-chave; se a lib não estiver instalada, cai graciosamente para modo Push-to-Talk (pressionar Enter).
- `playback.py`: toca áudio PCM de saída sem travar o loop `asyncio`.
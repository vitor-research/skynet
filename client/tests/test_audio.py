import pytest
import asyncio
import numpy as np
from client.src.audio.vad import SimpleVAD
from client.src.audio.capture import AudioCapture
from client.src.audio.playback import AudioPlayback
from client.src.audio.wakeword import WakeWordListener

def test_vad_energy():
    vad = SimpleVAD(energy_threshold=300.0)
    
    # Silence frame (low amplitude)
    silence_audio = np.zeros(320, dtype=np.int16).tobytes()
    assert vad.is_speech(silence_audio) is False

    # Speech frame (high amplitude)
    speech_audio = (np.ones(320, dtype=np.int16) * 1000).tobytes()
    assert vad.is_speech(speech_audio) is True

def test_wakeword_fallback():
    listener = WakeWordListener(model_name="nonexistent-model")
    assert listener.available is False

@pytest.mark.anyio
@pytest.mark.parametrize("anyio_backend", ["asyncio"])
async def test_audio_playback_queue():
    playback = AudioPlayback(sample_rate=16000)
    await playback.start()
    
    silence_audio = np.zeros(160, dtype=np.int16).tobytes()
    await playback.enqueue(silence_audio)
    
    await asyncio.sleep(0.1)
    await playback.stop()
    assert playback._is_playing is False

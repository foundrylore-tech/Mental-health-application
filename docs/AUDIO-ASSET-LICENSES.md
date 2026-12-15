# Audio Asset Licensing & Provenance — KALMA Phase 8

**Audit Date**: 2026-12-14  
**Scope**: `/relax/sounds` calming soundscape player (`src/lib/relax/sound-engine.ts` and `src/components/app/soundscape-player.tsx`).

## 1. Provenance & Licensing Summary

All six calming soundscapes in KALMA Phase 8 are **100% original, real-time procedural audio synthesized directly in the user's browser via the standard Web Audio API**:

| Soundscape ID | Display Title | Synthesis Method | External File / URL | License / Ownership |
|---|---|---|---|---|
| `sound-gentle-rain` | Gentle Rain | Filtered Brownian-pink noise buffer (`BiquadFilterNode` bandpass) + soft gain ramp | None | 100% Original KALMA Code |
| `sound-ocean-waves` | Ocean Waves | Filtered noise + slow ~10.5s LFO sweep (`OscillatorNode`) modeling coastal surf | None | 100% Original KALMA Code |
| `sound-forest-ambience` | Forest Canopy | Soft dual-band filtered canopy breeze noise buffer | None | 100% Original KALMA Code |
| `sound-soft-wind` | Soft Wind | Low-pass filtered airflow modulated by a mellow 0.14 Hz LFO | None | 100% Original KALMA Code |
| `sound-night-crickets` | Evening Meadow | Soft dusk low-pass ambient hush paired with low 220 Hz sine warmth | None | 100% Original KALMA Code |
| `sound-calm-ambient` | Warm Ambient Hum | Four soft low-gain sine oscillators (C3, G3, B3, E4 chord harmonics) | None | 100% Original KALMA Code |

## 2. Why Real-Time Web Audio Synthesis Was Chosen
- **Zero Copyright / Attribution Risk**: Zero third-party MP3/WAV/OGG files, zero scraped URLs, zero external streaming servers, and zero restrictive or mismatched licenses.
- **Safety & Comfort Tuning**: Soft gain ceilings (`masterGain <= 0.65`), gradual 900ms fade-in and 350ms fade-out envelopes, and low/mid-band filtering avoid jarring volume spikes or harsh high frequencies.
- **Privacy & Reliability**: Soundscapes work locally in the browser without sending network telemetry or third-party requests, and `KalmaSoundEngine.dispose()` stops all oscillators/buffers and closes the `AudioContext` on unmount.

## 3. Limitations & Browser Behavior Notice
- **Explicit User Interaction Required**: Mobile and desktop browsers block `AudioContext` playback before a user gesture; KALMA never autoplays soundscapes and displays clear, friendly recovery copy if a browser blocks audio or lacks Web Audio API support.
- **Recorded Field Audio Availability**: No pre-recorded nature audio files were included in the repository because no verified public-domain/CC0 audio files were bundled or independently downloadable in this environment. If recorded CC0 field audio files are added in a future phase, verify their exact source URL, author, and CC0/public-domain license metadata in this file before shipping.

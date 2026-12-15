export type SoundscapeId =
  | "sound-gentle-rain"
  | "sound-ocean-waves"
  | "sound-forest-ambience"
  | "sound-soft-wind"
  | "sound-night-crickets"
  | "sound-calm-ambient";

export type SoundscapeMeta = {
  id: SoundscapeId;
  title: string;
  subtitle: string;
  safetyNote: string;
};

export const SOUNDSCAPES: readonly SoundscapeMeta[] = [
  {
    id: "sound-gentle-rain",
    title: "Gentle Rain",
    subtitle: "Warm, steady rainfall without sudden thunder or sharp spikes.",
    safetyNote: "Soft low-pass rain texture synthesized locally in your browser.",
  },
  {
    id: "sound-ocean-waves",
    title: "Ocean Waves",
    subtitle: "Slow rising and receding shore wash (~10 second natural swell).",
    safetyNote: "Smoothly modulated surf texture; stops gently when timer ends.",
  },
  {
    id: "sound-forest-ambience",
    title: "Forest Canopy",
    subtitle: "Soft leaves and open meadow hush for quiet rest.",
    safetyNote: "Gentle dual-band air & canopy soundscape; zero abrupt cues.",
  },
  {
    id: "sound-soft-wind",
    title: "Soft Wind",
    subtitle: "Warm sweeping breeze tuned low for evening relaxation.",
    safetyNote: "Mellow filtered airflow without whistling frequencies.",
  },
  {
    id: "sound-night-crickets",
    title: "Evening Meadow",
    subtitle: "Warm twilight background hush with subtle evening shimmer.",
    safetyNote: "Ultra-soft evening atmosphere—no loud high-pitched chirps.",
  },
  {
    id: "sound-calm-ambient",
    title: "Warm Ambient Hum",
    subtitle: "Gentle low C-major seventh pad for soft focus or winding down.",
    safetyNote: "Quiet sine-wave harmonics with soft attack and fade-out.",
  },
];

type ActiveGraph = {
  stop: () => void;
  gain: GainNode;
};

function createFilteredNoiseBuffer(ctx: AudioContext, seconds = 6): AudioBuffer {
  const length = Math.max(ctx.sampleRate * seconds, 1);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  // Warm Brownian-pink hybrid noise (soft on ears, zero harsh digital clicks)
  let lastOut = 0;
  for (let i = 0; i < length; i += 1) {
    const white = Math.random() * 2 - 1;
    lastOut = (lastOut + 0.045 * white) / 1.045;
    data[i] = Math.max(-0.9, Math.min(0.9, lastOut * 2.8));
  }
  return buffer;
}

export class KalmaSoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private activeGraph: ActiveGraph | null = null;
  private activeId: SoundscapeId | null = null;
  private volume = 0.45;
  private noiseBuffer: AudioBuffer | null = null;

  public isSupported(): boolean {
    if (typeof window === "undefined") return false;
    return typeof window.AudioContext !== "undefined" || typeof (window as unknown as { webkitAudioContext?: unknown }).webkitAudioContext !== "undefined";
  }

  public getActiveId(): SoundscapeId | null {
    return this.activeId;
  }

  private ensureContext(): AudioContext {
    if (typeof window === "undefined") {
      throw new Error("Sound playback is only available in the browser.");
    }
    if (!this.ctx) {
      const Ctor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) {
        throw new Error("Your browser does not support gentle sound playback.");
      }
      this.ctx = new Ctor();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.setValueAtTime(this.volume * 0.65, this.ctx.currentTime);
      this.masterGain.connect(this.ctx.destination);
      this.noiseBuffer = createFilteredNoiseBuffer(this.ctx, 6);
    }
    return this.ctx;
  }

  public async play(soundId: SoundscapeId, volume = this.volume): Promise<void> {
    this.volume = Math.min(1, Math.max(0, volume));
    const ctx = this.ensureContext();
    if (ctx.state === "suspended") {
      await ctx.resume();
    }

    // Stop any previous active sound cleanly so only one plays at a time
    this.stopImmediate();

    const master = this.masterGain!;
    master.gain.cancelScheduledValues(ctx.currentTime);
    master.gain.setValueAtTime(this.volume * 0.65, ctx.currentTime);

    const streamGain = ctx.createGain();
    streamGain.gain.setValueAtTime(0.0001, ctx.currentTime);
    streamGain.connect(master);

    const stoppables: Array<{ stop: () => void }> = [];
    const disconnectables: AudioNode[] = [streamGain];

    if (soundId === "sound-calm-ambient") {
      const freqs = [130.81, 196.0, 246.94, 329.63]; // Soft C3, G3, B3, E4
      freqs.forEach((hz, idx) => {
        const osc = ctx.createOscillator();
        osc.type = "sine";
        osc.frequency.setValueAtTime(hz, ctx.currentTime);
        const voiceGain = ctx.createGain();
        voiceGain.gain.setValueAtTime(0.14 / (idx + 1), ctx.currentTime);
        osc.connect(voiceGain);
        voiceGain.connect(streamGain);
        osc.start();
        stoppables.push(osc);
        disconnectables.push(voiceGain);
      });
    } else {
      const source = ctx.createBufferSource();
      source.buffer = this.noiseBuffer!;
      source.loop = true;

      const filter = ctx.createBiquadFilter();
      if (soundId === "sound-gentle-rain") {
        filter.type = "bandpass";
        filter.frequency.setValueAtTime(950, ctx.currentTime);
        filter.Q.setValueAtTime(0.55, ctx.currentTime);
      } else if (soundId === "sound-ocean-waves") {
        filter.type = "lowpass";
        filter.frequency.setValueAtTime(420, ctx.currentTime);
        const lfo = ctx.createOscillator();
        lfo.frequency.setValueAtTime(0.095, ctx.currentTime); // ~10.5s gentle tide cycle
        const lfoGain = ctx.createGain();
        lfoGain.gain.setValueAtTime(220, ctx.currentTime);
        lfo.connect(lfoGain);
        lfoGain.connect(filter.frequency);
        lfo.start();
        stoppables.push(lfo);
        disconnectables.push(lfoGain);
      } else if (soundId === "sound-forest-ambience") {
        filter.type = "bandpass";
        filter.frequency.setValueAtTime(620, ctx.currentTime);
        filter.Q.setValueAtTime(0.7, ctx.currentTime);
      } else if (soundId === "sound-soft-wind") {
        filter.type = "lowpass";
        filter.frequency.setValueAtTime(340, ctx.currentTime);
        const lfo = ctx.createOscillator();
        lfo.frequency.setValueAtTime(0.14, ctx.currentTime);
        const lfoGain = ctx.createGain();
        lfoGain.gain.setValueAtTime(140, ctx.currentTime);
        lfo.connect(lfoGain);
        lfoGain.connect(filter.frequency);
        lfo.start();
        stoppables.push(lfo);
        disconnectables.push(lfoGain);
      } else {
        // sound-night-crickets: soft dusk warmth + subtle harmonic shimmer
        filter.type = "lowpass";
        filter.frequency.setValueAtTime(480, ctx.currentTime);
        const pad = ctx.createOscillator();
        pad.type = "sine";
        pad.frequency.setValueAtTime(220, ctx.currentTime);
        const padGain = ctx.createGain();
        padGain.gain.setValueAtTime(0.05, ctx.currentTime);
        pad.connect(padGain);
        padGain.connect(streamGain);
        pad.start();
        stoppables.push(pad);
        disconnectables.push(padGain);
      }

      source.connect(filter);
      filter.connect(streamGain);
      source.start();
      stoppables.push(source);
      disconnectables.push(filter);
    }

    // Soft 900ms fade-in
    streamGain.gain.linearRampToValueAtTime(1, ctx.currentTime + 0.9);
    this.activeId = soundId;
    this.activeGraph = {
      gain: streamGain,
      stop: () => {
        for (const node of stoppables) {
          try {
            node.stop();
          } catch {
            // Already stopped
          }
        }
        for (const node of disconnectables) {
          try {
            node.disconnect();
          } catch {
            // Already disconnected
          }
        }
      },
    };
  }

  public setVolume(nextVolume: number): void {
    this.volume = Math.min(1, Math.max(0, nextVolume));
    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(this.volume * 0.65, now, 0.08);
    }
  }

  public async pause(): Promise<void> {
    if (!this.ctx || !this.activeGraph) return;
    const now = this.ctx.currentTime;
    this.activeGraph.gain.gain.cancelScheduledValues(now);
    this.activeGraph.gain.gain.setValueAtTime(this.activeGraph.gain.gain.value, now);
    this.activeGraph.gain.gain.linearRampToValueAtTime(0.0001, now + 0.25);
    await new Promise((resolve) => setTimeout(resolve, 260));
    if (this.ctx.state === "running") {
      await this.ctx.suspend();
    }
  }

  public async resume(): Promise<void> {
    if (!this.ctx || !this.activeGraph) return;
    if (this.ctx.state === "suspended") {
      await this.ctx.resume();
    }
    const now = this.ctx.currentTime;
    this.activeGraph.gain.gain.cancelScheduledValues(now);
    this.activeGraph.gain.gain.setValueAtTime(0.0001, now);
    this.activeGraph.gain.gain.linearRampToValueAtTime(1, now + 0.5);
  }

  public async stop(): Promise<void> {
    if (!this.ctx || !this.activeGraph) {
      this.activeId = null;
      return;
    }
    const graph = this.activeGraph;
    this.activeGraph = null;
    this.activeId = null;
    const now = this.ctx.currentTime;
    graph.gain.gain.cancelScheduledValues(now);
    graph.gain.gain.setValueAtTime(graph.gain.gain.value, now);
    graph.gain.gain.linearRampToValueAtTime(0.0001, now + 0.35);
    await new Promise((resolve) => setTimeout(resolve, 370));
    graph.stop();
  }

  public stopImmediate(): void {
    if (this.activeGraph) {
      this.activeGraph.stop();
      this.activeGraph = null;
    }
    this.activeId = null;
  }

  public dispose(): void {
    this.stopImmediate();
    if (this.ctx) {
      void this.ctx.close().catch(() => undefined);
      this.ctx = null;
      this.masterGain = null;
      this.noiseBuffer = null;
    }
  }
}

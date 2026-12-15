export type BreathingPatternId = "gentle-4-6" | "balanced-4-4" | "user-paced";

export type BreathingPatternConfig = {
  id: BreathingPatternId;
  activityId: string;
  label: string;
  inhaleSeconds: number;
  exhaleSeconds: number;
  description: string;
};

export const BREATHING_PATTERNS: ReadonlyArray<BreathingPatternConfig> = [
  {
    id: "gentle-4-6",
    activityId: "breathing-gentle-4-6",
    label: "Gentle 4–6",
    inhaleSeconds: 4,
    exhaleSeconds: 6,
    description: "Inhale for 4 seconds, exhale smoothly for 6 seconds. No breath holding.",
  },
  {
    id: "balanced-4-4",
    activityId: "breathing-balanced-4-4",
    label: "Balanced 4–4",
    inhaleSeconds: 4,
    exhaleSeconds: 4,
    description: "Even 4-second inhales and exhales for a calm, steady cadence.",
  },
  {
    id: "user-paced",
    activityId: "breathing-user-paced",
    label: "Your Own Pace",
    inhaleSeconds: 4,
    exhaleSeconds: 5,
    description: "Adjust inhale (2–7s) and exhale (3–9s) to match what feels comfortable.",
  },
];

export const BREATHING_DURATIONS_SECONDS = [60, 180, 300] as const;
export type BreathingDurationOption = (typeof BREATHING_DURATIONS_SECONDS)[number] | 0; // 0 = open-ended

export type BreathingPhase = "inhale" | "exhale";

export type BreathingSessionStatus = "idle" | "running" | "paused" | "completed";

export type BreathingSessionState = {
  patternId: BreathingPatternId;
  inhaleSeconds: number;
  exhaleSeconds: number;
  durationSeconds: BreathingDurationOption;
  status: BreathingSessionStatus;
  phase: BreathingPhase;
  phaseElapsedMs: number;
  totalElapsedMs: number;
  completedCycles: number;
};

export const BREATHING_SAFETY_NOTE =
  "Breathe lightly through your nose or mouth—never force deep inhales or hold your breath. If you feel dizzy, lightheaded, or uneasy, stop immediately and rest or try a visual grounding exercise instead.";

export function getBreathingPattern(id: unknown): BreathingPatternConfig {
  return BREATHING_PATTERNS.find((p) => p.id === id) ?? BREATHING_PATTERNS[0];
}

export function clampCustomBreathSeconds(inhale: number, exhale: number): {
  inhaleSeconds: number;
  exhaleSeconds: number;
} {
  const safeInhale = Number.isFinite(inhale) ? Math.min(7, Math.max(2, Math.round(inhale))) : 4;
  const safeExhale = Number.isFinite(exhale) ? Math.min(9, Math.max(3, Math.round(exhale))) : 5;
  return { inhaleSeconds: safeInhale, exhaleSeconds: safeExhale };
}

export function createBreathingSession(opts?: {
  patternId?: BreathingPatternId;
  durationSeconds?: BreathingDurationOption;
  inhaleSeconds?: number;
  exhaleSeconds?: number;
}): BreathingSessionState {
  const pattern = getBreathingPattern(opts?.patternId);
  const custom =
    pattern.id === "user-paced"
      ? clampCustomBreathSeconds(opts?.inhaleSeconds ?? pattern.inhaleSeconds, opts?.exhaleSeconds ?? pattern.exhaleSeconds)
      : { inhaleSeconds: pattern.inhaleSeconds, exhaleSeconds: pattern.exhaleSeconds };

  return {
    patternId: pattern.id,
    inhaleSeconds: custom.inhaleSeconds,
    exhaleSeconds: custom.exhaleSeconds,
    durationSeconds: opts?.durationSeconds ?? 180,
    status: "idle",
    phase: "inhale",
    phaseElapsedMs: 0,
    totalElapsedMs: 0,
    completedCycles: 0,
  };
}

export function startBreathingSession(state: BreathingSessionState): BreathingSessionState {
  if (state.status === "completed") {
    return {
      ...state,
      status: "running",
      phase: "inhale",
      phaseElapsedMs: 0,
      totalElapsedMs: 0,
      completedCycles: 0,
    };
  }
  return { ...state, status: "running" };
}

export function pauseBreathingSession(state: BreathingSessionState): BreathingSessionState {
  if (state.status !== "running") return state;
  return { ...state, status: "paused" };
}

export function resetBreathingSession(state: BreathingSessionState): BreathingSessionState {
  return {
    ...state,
    status: "idle",
    phase: "inhale",
    phaseElapsedMs: 0,
    totalElapsedMs: 0,
    completedCycles: 0,
  };
}

export function advanceBreathingSession(
  state: BreathingSessionState,
  deltaMs: number,
): BreathingSessionState {
  if (state.status !== "running" || !Number.isFinite(deltaMs) || deltaMs <= 0) {
    return state;
  }

  let nextTotalMs = state.totalElapsedMs + deltaMs;
  const maxDurationMs = state.durationSeconds > 0 ? state.durationSeconds * 1000 : null;
  let completed = false;
  let effectiveDeltaMs = deltaMs;

  if (maxDurationMs !== null && nextTotalMs >= maxDurationMs) {
    effectiveDeltaMs = Math.max(0, maxDurationMs - state.totalElapsedMs);
    nextTotalMs = maxDurationMs;
    completed = true;
  }

  let phase: BreathingPhase = state.phase;
  let phaseElapsedMs = state.phaseElapsedMs + effectiveDeltaMs;
  let completedCycles = state.completedCycles;

  // Step across phase boundaries smoothly without any breath-hold states
  let guard = 0;
  while (guard < 64) {
    guard += 1;
    const phaseLengthMs = (phase === "inhale" ? state.inhaleSeconds : state.exhaleSeconds) * 1000;
    if (phaseElapsedMs < phaseLengthMs) break;
    phaseElapsedMs -= phaseLengthMs;
    if (phase === "inhale") {
      phase = "exhale";
    } else {
      phase = "inhale";
      completedCycles += 1;
    }
  }

  return {
    ...state,
    status: completed ? "completed" : "running",
    phase,
    phaseElapsedMs,
    totalElapsedMs: nextTotalMs,
    completedCycles,
  };
}

export function getBreathingPhaseProgress(state: BreathingSessionState): {
  phaseFraction: number;
  phaseRemainingSeconds: number;
  scale: number;
} {
  const phaseLengthMs = (state.phase === "inhale" ? state.inhaleSeconds : state.exhaleSeconds) * 1000;
  const clamped = Math.min(phaseLengthMs, Math.max(0, state.phaseElapsedMs));
  const fraction = phaseLengthMs > 0 ? clamped / phaseLengthMs : 0;
  const remainingSec = Math.max(1, Math.ceil((phaseLengthMs - clamped) / 1000));
  const scale = state.phase === "inhale" ? 0.72 + 0.28 * fraction : 1.0 - 0.28 * fraction;
  return {
    phaseFraction: fraction,
    phaseRemainingSeconds: state.status === "idle" ? (state.phase === "inhale" ? state.inhaleSeconds : state.exhaleSeconds) : remainingSec,
    scale,
  };
}

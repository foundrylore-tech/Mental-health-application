export type ActivityCategory =
  | "breathing"
  | "grounding"
  | "mindfulness"
  | "sounds"
  | "games"
  | "creative"
  | "hobbies"
  | "challenges";

export const ACTIVITY_CATEGORY_LABELS: Record<ActivityCategory, string> = {
  breathing: "Breathing",
  grounding: "Grounding",
  mindfulness: "Mindfulness",
  sounds: "Sounds",
  games: "Mini game",
  creative: "Coloring",
  hobbies: "Offline hobbies",
  challenges: "Daily challenge",
};

export type ActivityTone = "primary" | "lavender" | "apricot" | "sky" | "moss";

export type CatalogActivity = {
  id: string;
  title: string;
  summary: string;
  category: ActivityCategory;
  route: string;
  durationLabel: string;
  tone: ActivityTone;
  reviewNote: string;
};

export const CATALOG_ACTIVITIES: readonly CatalogActivity[] = [
  {
    id: "breathing-gentle-4-6",
    title: "Gentle 4–6 Breathing",
    summary: "A slower out-breath (4s in, 6s out) to help tension settle at an easy pace.",
    category: "breathing",
    route: "/relax/breathing?pattern=gentle-4-6",
    durationLabel: "1–5 min",
    tone: "primary",
    reviewNote: "Wellness relaxation guide · Non-clinical · Stop if lightheaded",
  },
  {
    id: "breathing-balanced-4-4",
    title: "Balanced 4–4 Breathing",
    summary: "Even four-second inhales and exhales for quiet, steady rhythm without holds.",
    category: "breathing",
    route: "/relax/breathing?pattern=balanced-4-4",
    durationLabel: "1–5 min",
    tone: "primary",
    reviewNote: "Wellness relaxation guide · Non-clinical · Natural pacing",
  },
  {
    id: "breathing-user-paced",
    title: "Your Own Pace Breathing",
    summary: "Adjust inhale and exhale timing manually—no forced rhythm or breath holds.",
    category: "breathing",
    route: "/relax/breathing?pattern=user-paced",
    durationLabel: "Open pace",
    tone: "moss",
    reviewNote: "Self-paced wellness tool · Adjustable comfort range",
  },
  {
    id: "grounding-5-4-3-2-1",
    title: "5-4-3-2-1 Sensory Grounding",
    summary: "Notice five sights, four textures, three sounds, two scents, and one steady detail around you.",
    category: "grounding",
    route: "/relax/grounding?exercise=sensory-54321",
    durationLabel: "3 min",
    tone: "lavender",
    reviewNote: "Optional step-by-step · Non-clinical · Nothing is recorded",
  },
  {
    id: "grounding-present-moment",
    title: "Present Moment Anchor",
    summary: "A short three-step check-in with the room, the floor beneath your feet, and right now.",
    category: "grounding",
    route: "/relax/grounding?exercise=present-moment",
    durationLabel: "2 min",
    tone: "sky",
    reviewNote: "Quiet orientation guide · No text input collected",
  },
  {
    id: "grounding-gentle-body",
    title: "Gentle Physical Grounding",
    summary: "Light, optional ways to notice your hands, shoulders, and posture—skip any step anytime.",
    category: "grounding",
    route: "/relax/grounding?exercise=gentle-body",
    durationLabel: "2 min",
    tone: "moss",
    reviewNote: "Optional comfort check-in · Skip any movement that feels uncomfortable",
  },
  {
    id: "mindfulness-quiet-reset",
    title: "One-Minute Quiet Reset",
    summary: "Settle into one gentle minute of listening and letting thoughts pass like background noise.",
    category: "mindfulness",
    route: "/relax/mindfulness?session=mindfulness-quiet-reset",
    durationLabel: "1 min",
    tone: "primary",
    reviewNote: "Quiet wellness pause · Non-diagnostic · Move at your pace",
  },
  {
    id: "mindfulness-soft-shoulders",
    title: "Softening Tension",
    summary: "Notice tightness around the jaw, neck, and shoulders without trying to force change.",
    category: "mindfulness",
    route: "/relax/mindfulness?session=mindfulness-soft-shoulders",
    durationLabel: "3 min",
    tone: "moss",
    reviewNote: "Quiet wellness pause · Non-diagnostic · Move at your pace",
  },
  {
    id: "mindfulness-racing-thoughts",
    title: "Giving Racing Thoughts Room",
    summary: "Step back slightly from busy thoughts and let them sit on the side for a moment.",
    category: "mindfulness",
    route: "/relax/mindfulness?session=mindfulness-racing-thoughts",
    durationLabel: "3 min",
    tone: "lavender",
    reviewNote: "Quiet wellness pause · Non-diagnostic · Move at your pace",
  },
  {
    id: "mindfulness-evening-unwind",
    title: "Evening Wind-Down",
    summary: "A low-stimulus pause at the end of a long day before rest or sleep.",
    category: "mindfulness",
    route: "/relax/mindfulness?session=mindfulness-evening-unwind",
    durationLabel: "5 min",
    tone: "sky",
    reviewNote: "Quiet wellness pause · Non-diagnostic · Move at your pace",
  },
  {
    id: "mindfulness-kind-pause",
    title: "Steady Self-Kindness",
    summary: "Speak to yourself with the patience you would offer a tired friend.",
    category: "mindfulness",
    route: "/relax/mindfulness?session=mindfulness-kind-pause",
    durationLabel: "3 min",
    tone: "apricot",
    reviewNote: "Quiet wellness pause · Non-diagnostic · Move at your pace",
  },
  {
    id: "sound-gentle-rain",
    title: "Gentle Rain",
    summary: "Warm filtered rainfall texture synthesized softly in your browser.",
    category: "sounds",
    route: "/relax/sounds?sound=sound-gentle-rain",
    durationLabel: "5–30 min timer",
    tone: "sky",
    reviewNote: "Original KALMA Web Audio synthesis · Royalty-free",
  },
  {
    id: "sound-ocean-waves",
    title: "Ocean Waves",
    summary: "Slow rising and receding coastal surf without sudden volume spikes.",
    category: "sounds",
    route: "/relax/sounds?sound=sound-ocean-waves",
    durationLabel: "5–30 min timer",
    tone: "primary",
    reviewNote: "Original KALMA Web Audio synthesis · Royalty-free",
  },
  {
    id: "sound-forest-ambience",
    title: "Forest Canopy",
    summary: "Soft rustling leaves and warm outdoor air texture.",
    category: "sounds",
    route: "/relax/sounds?sound=sound-forest-ambience",
    durationLabel: "5–30 min timer",
    tone: "moss",
    reviewNote: "Original KALMA Web Audio synthesis · Royalty-free",
  },
  {
    id: "sound-soft-wind",
    title: "Soft Wind",
    summary: "Mellow filtered breeze for reading, coloring, or resting.",
    category: "sounds",
    route: "/relax/sounds?sound=sound-soft-wind",
    durationLabel: "5–30 min timer",
    tone: "lavender",
    reviewNote: "Original KALMA Web Audio synthesis · Royalty-free",
  },
  {
    id: "sound-night-crickets",
    title: "Evening Meadow",
    summary: "Warm low dusk hush with subtle night-meadow shimmer.",
    category: "sounds",
    route: "/relax/sounds?sound=sound-night-crickets",
    durationLabel: "5–30 min timer",
    tone: "apricot",
    reviewNote: "Original KALMA Web Audio synthesis · Royalty-free",
  },
  {
    id: "sound-calm-ambient",
    title: "Warm Ambient Hum",
    summary: "Soft low harmonic drone tuned for gentle focus with zero harsh frequencies.",
    category: "sounds",
    route: "/relax/sounds?sound=sound-calm-ambient",
    durationLabel: "5–30 min timer",
    tone: "lavender",
    reviewNote: "Original KALMA Web Audio synthesis · Royalty-free",
  },
  {
    id: "play-memory-match",
    title: "Gentle Memory Match",
    summary: "Uncover matching calm symbols at your own pace—no timer, no score pressure.",
    category: "games",
    route: "/play?tab=memory",
    durationLabel: "2–5 min",
    tone: "apricot",
    reviewNote: "Calm solo play · Zero scores or timers",
  },
  {
    id: "play-pattern-puzzle",
    title: "Quiet Pattern Puzzle",
    summary: "Complete simple 3×3 visual patterns across gentle difficulty levels.",
    category: "games",
    route: "/play?tab=pattern",
    durationLabel: "2–4 min",
    tone: "sky",
    reviewNote: "Calm solo play · Gentle visual logic",
  },
  {
    id: "play-digital-coloring",
    title: "Warm Lantern Coloring",
    summary: "Fill calm botanical and lantern line art using gentle Warm Lantern colors.",
    category: "creative",
    route: "/play?tab=coloring",
    durationLabel: "Open pace",
    tone: "apricot",
    reviewNote: "Solo creative activity · Saves only to your device if exported",
  },
  {
    id: "hobby-creative-prompts",
    title: "Gentle Hobby & Sketch Ideas",
    summary: "Offline ideas for drawing, tea pauses, photography walks, and small creative breaks.",
    category: "hobbies",
    route: "/play?tab=hobbies",
    durationLabel: "5–15 min",
    tone: "moss",
    reviewNote: "Offline hobby prompts · Nothing uploaded",
  },
] as const;

export const VALID_ACTIVITY_IDS = CATALOG_ACTIVITIES.map((a) => a.id) as readonly string[];

const ACTIVITY_MAP = new Map<string, CatalogActivity>(CATALOG_ACTIVITIES.map((a) => [a.id, a]));

export function getCatalogActivity(id: string): CatalogActivity | null {
  return ACTIVITY_MAP.get(id) ?? null;
}

export function isValidActivityId(id: unknown): id is string {
  return typeof id === "string" && ACTIVITY_MAP.has(id);
}

export type GroundingExercise = {
  id: string;
  title: string;
  subtitle: string;
  tone: ActivityTone;
  safetyNote: string;
  steps: ReadonlyArray<{
    stepNumber: number;
    heading: string;
    prompt: string;
    helper: string;
  }>;
};

export const GROUNDING_EXERCISES: readonly GroundingExercise[] = [
  {
    id: "sensory-54321",
    title: "5-4-3-2-1 Sensory Grounding",
    subtitle: "Gently anchor attention in your surroundings using the five senses.",
    tone: "lavender",
    safetyNote:
      "You do not need to write anything down. If any sense feels overwhelming right now, skip to the next step or switch to a calming soundscape.",
    steps: [
      {
        stepNumber: 1,
        heading: "5 things you can see",
        prompt: "Let your eyes rest on five ordinary details in front of you—a color, a shadow, a mug, a leaf, or light on a wall.",
        helper: "Take one normal breath as you name them silently.",
      },
      {
        stepNumber: 2,
        heading: "4 things you can feel",
        prompt: "Notice four textures—fabric against your skin, the warmth of a cup, cool air, or the chair supporting your back.",
        helper: "Notice the contact without needing to change your posture.",
      },
      {
        stepNumber: 3,
        heading: "3 things you can hear",
        prompt: "Listen for three steady sounds near or far—a fan hum, distant traffic, birds, or quiet room tone.",
        helper: "Let sounds come and go without judging them.",
      },
      {
        stepNumber: 4,
        heading: "2 things you can smell",
        prompt: "Notice two faint scents nearby—soap, tea, rain, or simply fresh air.",
        helper: "If you cannot smell much right now, just notice the temperature of the air.",
      },
      {
        stepNumber: 5,
        heading: "1 steady thing right here",
        prompt: "Notice one calm taste or one comforting thought—a sip of water, or reminding yourself you are safe in this chair right now.",
        helper: "You can pause here or repeat gently if helpful.",
      },
    ],
  },
  {
    id: "present-moment",
    title: "Present Moment Anchor",
    subtitle: "A three-step pause to step out of racing thoughts back into this room.",
    tone: "sky",
    safetyNote: "Go at your own speed. Nothing here is timed or scored.",
    steps: [
      {
        stepNumber: 1,
        heading: "Notice where you are",
        prompt: "Silently name today's day of the week and the room or space you are in right now.",
        helper: "Simple orientation can quiet mental noise.",
      },
      {
        stepNumber: 2,
        heading: "Feel solid support",
        prompt: "Bring attention to the chair, sofa, or floor holding your weight so you do not have to carry everything by yourself.",
        helper: "Notice gravity doing the holding for a few seconds.",
      },
      {
        stepNumber: 3,
        heading: "Choose one small next minute",
        prompt: "You do not have to solve the whole week right now. Pick just one gentle thing for the next five minutes—water, rest, or quiet.",
        helper: "Tiny steadiness counts.",
      },
    ],
  },
  {
    id: "gentle-body",
    title: "Gentle Physical Grounding",
    subtitle: "Light physical awareness with zero forced movement.",
    tone: "moss",
    safetyNote:
      "Only do what feels physically comfortable and safe for your body today. Skip any step without hesitation.",
    steps: [
      {
        stepNumber: 1,
        heading: "Rest your hands",
        prompt: "Set your hands softly on your lap or a table and notice the warmth between your palms or against the surface.",
        helper: "No need to squeeze or stretch if that feels uncomfortable.",
      },
      {
        stepNumber: 2,
        heading: "Let shoulders drop slightly",
        prompt: "On an easy out-breath, allow your shoulders to lower half an inch away from your ears.",
        helper: "Keep the movement tiny and effortless.",
      },
      {
        stepNumber: 3,
        heading: "Notice both feet or heels",
        prompt: "Press your heels lightly into the ground or notice your feet resting on the mattress or cushion.",
        helper: "Skip if lying down—just notice the back of your heels or calves.",
      },
    ],
  },
];

export type MindfulnessSession = {
  id: string;
  title: string;
  defaultMinutes: 1 | 3 | 5;
  tone: ActivityTone;
  intro: string;
  cues: readonly string[];
  closingNote: string;
};

export const MINDFULNESS_SESSIONS: readonly MindfulnessSession[] = [
  {
    id: "mindfulness-quiet-reset",
    title: "One-Minute Quiet Reset",
    defaultMinutes: 1,
    tone: "primary",
    intro: "A brief moment to set things down without fixing anything.",
    cues: [
      "Let your gaze soften or rest on one still spot.",
      "Notice three slow breaths moving naturally—no need to deepen them.",
      "Notice one place in the room that feels quiet or steady.",
    ],
    closingNote: "One quiet minute is enough when your mind feels full.",
  },
  {
    id: "mindfulness-soft-shoulders",
    title: "Softening Tension",
    defaultMinutes: 3,
    tone: "moss",
    intro: "Gently observe where you may be holding tightness today.",
    cues: [
      "Notice if your jaw is lightly clenched; let a tiny space form between your teeth.",
      "Allow your shoulders to settle slightly down as you exhale naturally.",
      "Let your hands rest open or loosely curled—whatever feels safest.",
    ],
    closingNote: "Even noticing tension gently can ease the load slightly.",
  },
  {
    id: "mindfulness-racing-thoughts",
    title: "Giving Racing Thoughts Room",
    defaultMinutes: 3,
    tone: "lavender",
    intro: "Practice watching busy thoughts pass without arguing with them.",
    cues: [
      "Imagine setting noisy to-do thoughts on a small shelf beside you for three minutes.",
      "When a worry pops back up, silently label it 'thinking' and return to your breath or chair.",
      "You do not have to silence your mind—just widen the space around the thoughts.",
    ],
    closingNote: "Thoughts are allowed to wait while you take three minutes for yourself.",
  },
  {
    id: "mindfulness-evening-unwind",
    title: "Evening Wind-Down",
    defaultMinutes: 5,
    tone: "sky",
    intro: "Transition gently from daytime effort into quieter evening rest.",
    cues: [
      "Mentally thank yourself for getting through whatever today brought.",
      "Feel the weight of the day slowly draining through your shoulders and arms.",
      "Give yourself permission for tonight to simply be rest, not productivity.",
    ],
    closingNote: "You do not have to finish everything to deserve rest tonight.",
  },
  {
    id: "mindfulness-kind-pause",
    title: "Steady Self-Kindness",
    defaultMinutes: 3,
    tone: "apricot",
    intro: "Offer yourself the steady gentleness you would give someone you care about.",
    cues: [
      "Notice if an inner critic has been loud today—acknowledge that things have felt heavy.",
      "Silently repeat a grounded phrase: 'I am doing what I can with today's energy.'",
      "Take one easy breath and decide on one kind, practical thing you can offer yourself next.",
    ],
    closingNote: "Kindness toward yourself does not require forced cheerfulness.",
  },
];

export type HobbyPrompt = {
  id: string;
  category: "Drawing & doodling" | "Quiet observation" | "Hands-on pause" | "Gentle reflection";
  title: string;
  prompt: string;
  timeHint: string;
};

export const HOBBY_PROMPTS: readonly HobbyPrompt[] = [
  {
    id: "hobby-doodle-window",
    category: "Drawing & doodling",
    title: "Three ordinary shapes",
    prompt: "Grab any scrap paper or open the Coloring tab and fill a corner with simple leaves, circles, or slow wavy lines—no finished art needed.",
    timeHint: "5 min offline",
  },
  {
    id: "hobby-sky-color",
    category: "Quiet observation",
    title: "Look at the sky or window light",
    prompt: "Step to a window for two minutes and name the exact shades of light, cloud, or leaf color you see right now.",
    timeHint: "3 min offline",
  },
  {
    id: "hobby-warm-drink",
    category: "Hands-on pause",
    title: "Slow cup of water or tea",
    prompt: "Prepare a glass of water, tea, or warm broth without checking notifications until you finish the first few sips.",
    timeHint: "5 min offline",
  },
  {
    id: "hobby-tiny-tidy",
    category: "Hands-on pause",
    title: "Clear one square foot",
    prompt: "Put away just three items on your nightstand or desk so your eyes have a calmer spot to rest.",
    timeHint: "4 min offline",
  },
  {
    id: "hobby-photo-texture",
    category: "Quiet observation",
    title: "Spot one calm texture",
    prompt: "Notice something quietly pleasant nearby—light on wood, rain droplets, a soft blanket, or a potted plant.",
    timeHint: "3 min offline",
  },
  {
    id: "hobby-paper-note",
    category: "Gentle reflection",
    title: "One line on paper (for you only)",
    prompt: "Write a short private note on paper—a song lyric you like, or one tiny thing you do not have to carry tonight.",
    timeHint: "5 min offline",
  },
];

export type DailyChallenge = {
  id: string;
  title: string;
  category: "Calm & breathing" | "Gentle movement" | "Everyday care" | "Creative pause" | "Grounded notice";
  prompt: string;
  gentleOption: string;
  durationHint: string;
};

export const DAILY_CHALLENGES: readonly DailyChallenge[] = [
  {
    id: "challenge-slow-sip",
    title: "Drink a full glass of water slowly",
    category: "Everyday care",
    prompt: "Pause for a couple of minutes to drink a glass of water or warm tea without multitasking.",
    gentleOption: "Even a few slow sips counts.",
    durationHint: "2 min",
  },
  {
    id: "challenge-five-senses",
    title: "Notice three details around the room",
    category: "Grounded notice",
    prompt: "Look away from screens and notice one color, one texture, and one quiet sound nearby.",
    gentleOption: "Done right from your chair or bed.",
    durationHint: "1–2 min",
  },
  {
    id: "challenge-unclench-jaw",
    title: "Shoulder and jaw softness check",
    category: "Calm & breathing",
    prompt: "Let your jaw un-tense and drop your shoulders away from your ears over three easy exhales.",
    gentleOption: "Skip any movement that feels stiff—just exhale once.",
    durationHint: "1 min",
  },
  {
    id: "challenge-step-outside-light",
    title: "Catch two minutes of daylight or fresh air",
    category: "Gentle movement",
    prompt: "Open a window, step onto a porch, or look outdoors for two quiet minutes.",
    gentleOption: "Looking out a window counts completely.",
    durationHint: "2–5 min",
  },
  {
    id: "challenge-clear-small-corner",
    title: "Tidy one tiny surface",
    category: "Everyday care",
    prompt: "Clear just a coaster, a mug, or two papers from the space closest to you.",
    gentleOption: "One single item is plenty.",
    durationHint: "2–3 min",
  },
  {
    id: "challenge-color-a-tile",
    title: "Color a few shapes or doodle softly",
    category: "Creative pause",
    prompt: "Open Warm Lantern Coloring in Play or sketch simple shapes on paper just to let your hands unwind.",
    gentleOption: "Even coloring three shapes counts as a break.",
    durationHint: "3–5 min",
  },
  {
    id: "challenge-kind-message-self",
    title: "Offer yourself one patient sentence",
    category: "Calm & breathing",
    prompt: "Pick one realistic, gentle reminder—like 'One small thing at a time is enough today.'",
    gentleOption: "Keep it plain and honest; no need to force cheerfulness.",
    durationHint: "1 min",
  },
  {
    id: "challenge-screen-pause",
    title: "Five-minute notification quiet",
    category: "Grounded notice",
    prompt: "Set your phone face down for five minutes while listening to Gentle Rain or resting your eyes.",
    gentleOption: "Two quiet minutes is just as good.",
    durationHint: "2–5 min",
  },
  {
    id: "challenge-gentle-stretch",
    title: "Easy wrist and neck roll",
    category: "Gentle movement",
    prompt: "Roll your wrists slowly three times or gently tilt your head from side to side while seated.",
    gentleOption: "Stop immediately if anything feels uncomfortable.",
    durationHint: "2 min",
  },
  {
    id: "challenge-quiet-soundscape",
    title: "Listen to a soft soundscape",
    category: "Calm & breathing",
    prompt: "Put on Ocean Waves or Forest Canopy for a short timer and simply rest without doing work.",
    gentleOption: "Even one minute with softer background sound counts.",
    durationHint: "3–5 min",
  },
];

export const VALID_CHALLENGE_IDS = DAILY_CHALLENGES.map((c) => c.id) as readonly string[];

const CHALLENGE_MAP = new Map<string, DailyChallenge>(DAILY_CHALLENGES.map((c) => [c.id, c]));

export function getDailyChallengeById(id: string): DailyChallenge | null {
  return CHALLENGE_MAP.get(id) ?? null;
}

export function isValidChallengeId(id: unknown): id is string {
  return typeof id === "string" && CHALLENGE_MAP.has(id);
}

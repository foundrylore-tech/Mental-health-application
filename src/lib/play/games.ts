// Pure logic for KALMA Calm Mini Games & Digital Coloring
// Zero scores, zero countdown timers, zero competitive mechanics.

export type MemoryBoardSize = "gentle" | "calm"; // gentle = 6 pairs (12 cards), calm = 8 pairs (16 cards)

export type MemorySymbolId =
  | "lantern"
  | "leaf"
  | "wave"
  | "moon"
  | "cloud"
  | "blossom"
  | "tea"
  | "sunbeam";

export type MemoryCard = {
  id: string;
  symbol: MemorySymbolId;
  label: string;
  revealed: boolean;
  matched: boolean;
};

export type MemoryGameState = {
  size: MemoryBoardSize;
  cards: MemoryCard[];
  openCardIds: string[];
  turns: number;
  completed: boolean;
};

const MEMORY_SYMBOLS: ReadonlyArray<{ symbol: MemorySymbolId; label: string }> = [
  { symbol: "lantern", label: "Warm Lantern" },
  { symbol: "leaf", label: "Sage Leaf" },
  { symbol: "wave", label: "Quiet Wave" },
  { symbol: "moon", label: "Crescent Moon" },
  { symbol: "cloud", label: "Soft Cloud" },
  { symbol: "blossom", label: "Meadow Blossom" },
  { symbol: "tea", label: "Warm Cup" },
  { symbol: "sunbeam", label: "Morning Light" },
];

export function shuffleWithRng<T>(items: readonly T[], rng: () => number = Math.random): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

export function createMemoryGame(
  size: MemoryBoardSize = "gentle",
  rng: () => number = Math.random,
): MemoryGameState {
  const pairCount = size === "calm" ? 8 : 6;
  const chosen = MEMORY_SYMBOLS.slice(0, pairCount);
  const deck = chosen.flatMap((entry, idx) => [
    {
      id: `${entry.symbol}-a-${idx}`,
      symbol: entry.symbol,
      label: entry.label,
      revealed: false,
      matched: false,
    },
    {
      id: `${entry.symbol}-b-${idx}`,
      symbol: entry.symbol,
      label: entry.label,
      revealed: false,
      matched: false,
    },
  ]);

  return {
    size,
    cards: shuffleWithRng(deck, rng),
    openCardIds: [],
    turns: 0,
    completed: false,
  };
}

export function flipMemoryCard(state: MemoryGameState, cardId: string): {
  nextState: MemoryGameState;
  needsMismatchReset: boolean;
} {
  if (state.completed || state.openCardIds.length >= 2) {
    return { nextState: state, needsMismatchReset: false };
  }

  const target = state.cards.find((c) => c.id === cardId);
  if (!target || target.matched || target.revealed || state.openCardIds.includes(cardId)) {
    return { nextState: state, needsMismatchReset: false };
  }

  const cards = state.cards.map((c) => (c.id === cardId ? { ...c, revealed: true } : c));
  const openCardIds = [...state.openCardIds, cardId];

  if (openCardIds.length === 1) {
    return {
      nextState: { ...state, cards, openCardIds },
      needsMismatchReset: false,
    };
  }

  const [firstId, secondId] = openCardIds;
  const first = cards.find((c) => c.id === firstId);
  const second = cards.find((c) => c.id === secondId);
  const isMatch = Boolean(first && second && first.symbol === second.symbol);

  if (isMatch) {
    const updatedCards = cards.map((c) =>
      c.id === firstId || c.id === secondId ? { ...c, revealed: true, matched: true } : c,
    );
    const completed = updatedCards.every((c) => c.matched);
    return {
      nextState: {
        ...state,
        cards: updatedCards,
        openCardIds: [],
        turns: state.turns + 1,
        completed,
      },
      needsMismatchReset: false,
    };
  }

  return {
    nextState: {
      ...state,
      cards,
      openCardIds,
      turns: state.turns + 1,
    },
    needsMismatchReset: true,
  };
}

export function resolveMemoryMismatch(state: MemoryGameState): MemoryGameState {
  if (state.openCardIds.length !== 2) return state;
  const openSet = new Set(state.openCardIds);
  return {
    ...state,
    cards: state.cards.map((c) => (openSet.has(c.id) && !c.matched ? { ...c, revealed: false } : c)),
    openCardIds: [],
  };
}

// ----------------------------------------------------------------------------
// Quiet Pattern Puzzle (3x3 Calm Tile Pattern Completion)
// ----------------------------------------------------------------------------

export type PatternDifficulty = "gentle" | "steady";

export type PatternTileShape = "circle" | "leaf" | "diamond" | "wave" | "ring";
export type PatternTileTone = "sage" | "apricot" | "lavender" | "sky";

export type PatternTile = {
  shape: PatternTileShape;
  tone: PatternTileTone;
  label: string;
};

export type PatternPuzzle = {
  id: string;
  difficulty: PatternDifficulty;
  title: string;
  hint: string;
  grid: Array<PatternTile | null>; // length 9; index 8 is missing slot
  options: PatternTile[];
  correctIndex: number;
};

const TILES = {
  sageCircle: { shape: "circle", tone: "sage", label: "Sage circle" },
  apricotLeaf: { shape: "leaf", tone: "apricot", label: "Apricot leaf" },
  lavenderDiamond: { shape: "diamond", tone: "lavender", label: "Lavender diamond" },
  skyWave: { shape: "wave", tone: "sky", label: "Sky wave" },
  sageRing: { shape: "ring", tone: "sage", label: "Sage ring" },
  apricotCircle: { shape: "circle", tone: "apricot", label: "Apricot circle" },
  lavenderLeaf: { shape: "leaf", tone: "lavender", label: "Lavender leaf" },
  skyDiamond: { shape: "diamond", tone: "sky", label: "Sky diamond" },
  apricotRing: { shape: "ring", tone: "apricot", label: "Apricot ring" },
} as const satisfies Record<string, PatternTile>;

export const PATTERN_PUZZLES: readonly PatternPuzzle[] = [
  {
    id: "pattern-row-repeat",
    difficulty: "gentle",
    title: "Calm Row Rhythm",
    hint: "Each row repeats the same shape and color across all three tiles.",
    grid: [
      TILES.sageCircle,
      TILES.sageCircle,
      TILES.sageCircle,
      TILES.apricotLeaf,
      TILES.apricotLeaf,
      TILES.apricotLeaf,
      TILES.skyWave,
      TILES.skyWave,
      null,
    ],
    options: [TILES.sageCircle, TILES.skyWave, TILES.apricotLeaf, TILES.lavenderDiamond],
    correctIndex: 1,
  },
  {
    id: "pattern-diagonal-calm",
    difficulty: "gentle",
    title: "Evening Diagonal",
    hint: "Follow the soft matching tiles running from the top-left to the bottom-right corner.",
    grid: [
      TILES.lavenderDiamond,
      TILES.sageCircle,
      TILES.sageCircle,
      TILES.sageCircle,
      TILES.lavenderDiamond,
      TILES.sageCircle,
      TILES.sageCircle,
      TILES.sageCircle,
      null,
    ],
    options: [TILES.sageCircle, TILES.skyDiamond, TILES.lavenderDiamond, TILES.apricotRing],
    correctIndex: 2,
  },
  {
    id: "pattern-column-order",
    difficulty: "steady",
    title: "Three Columns",
    hint: "Every row moves through Sage Circle, Apricot Leaf, then Lavender Diamond.",
    grid: [
      TILES.sageCircle,
      TILES.apricotLeaf,
      TILES.lavenderDiamond,
      TILES.sageCircle,
      TILES.apricotLeaf,
      TILES.lavenderDiamond,
      TILES.sageCircle,
      TILES.apricotLeaf,
      null,
    ],
    options: [TILES.apricotLeaf, TILES.sageRing, TILES.lavenderDiamond, TILES.skyWave],
    correctIndex: 2,
  },
  {
    id: "pattern-latin-grid",
    difficulty: "steady",
    title: "Balanced Triad",
    hint: "Each row and column contains one Sage Ring, one Apricot Circle, and one Sky Diamond.",
    grid: [
      TILES.sageRing,
      TILES.apricotCircle,
      TILES.skyDiamond,
      TILES.apricotCircle,
      TILES.skyDiamond,
      TILES.sageRing,
      TILES.skyDiamond,
      TILES.sageRing,
      null,
    ],
    options: [TILES.sageRing, TILES.apricotCircle, TILES.skyDiamond, TILES.lavenderLeaf],
    correctIndex: 1,
  },
];

export function getPuzzlesByDifficulty(difficulty: PatternDifficulty): PatternPuzzle[] {
  return PATTERN_PUZZLES.filter((p) => p.difficulty === difficulty);
}

export function evaluatePatternAnswer(puzzle: PatternPuzzle, optionIndex: number): {
  isCorrect: boolean;
  message: string;
} {
  if (!Number.isInteger(optionIndex) || optionIndex < 0 || optionIndex >= puzzle.options.length) {
    return { isCorrect: false, message: "Select one of the shapes below." };
  }
  if (optionIndex === puzzle.correctIndex) {
    return { isCorrect: true, message: "Nicely spotted—the pattern feels complete." };
  }
  return {
    isCorrect: false,
    message: `Not quite that tile—${puzzle.hint}`,
  };
}

// ----------------------------------------------------------------------------
// Digital Coloring (Warm Lantern Original Vector Templates)
// ----------------------------------------------------------------------------

export type ColoringSwatch = {
  id: string;
  label: string;
  hex: string;
};

export const COLORING_PALETTE: readonly ColoringSwatch[] = [
  { id: "sage", label: "Warm Sage", hex: "#2f6f68" },
  { id: "soft-sage", label: "Mist Sage", hex: "#9fc4bd" },
  { id: "apricot", label: "Lantern Glow", hex: "#d68c5c" },
  { id: "cream-apricot", label: "Soft Peach", hex: "#f1cdb0" },
  { id: "lavender", label: "Dusk Lavender", hex: "#8b7eb8" },
  { id: "sky", label: "Calm Sky", hex: "#7ba7c2" },
  { id: "moss", label: "Meadow Moss", hex: "#78986b" },
  { id: "linen", label: "Warm Linen", hex: "#f5efe6" },
];

export type ColoringRegion = {
  id: string;
  label: string;
  pathD: string;
};

export type ColoringTemplate = {
  id: string;
  title: string;
  description: string;
  viewBox: string;
  regions: readonly ColoringRegion[];
};

export const COLORING_TEMPLATES: readonly ColoringTemplate[] = [
  {
    id: "lantern-garden",
    title: "Evening Lantern",
    description: "A quiet paper lantern surrounded by soft garden leaves.",
    viewBox: "0 0 320 260",
    regions: [
      { id: "sky", label: "Evening sky backdrop", pathD: "M 10 10 H 310 V 250 H 10 Z" },
      { id: "cap", label: "Lantern top cap", pathD: "M 130 42 H 190 L 180 58 H 140 Z" },
      { id: "body-left", label: "Lantern left curve", pathD: "M 140 58 C 102 88, 102 152, 140 182 L 152 182 C 132 145, 132 95, 152 58 Z" },
      { id: "body-center", label: "Lantern warm center", pathD: "M 152 58 C 132 95, 132 145, 152 182 H 168 C 188 145, 188 95, 168 58 Z" },
      { id: "body-right", label: "Lantern right curve", pathD: "M 168 58 C 188 95, 188 145, 168 182 L 180 182 C 218 152, 218 88, 180 58 Z" },
      { id: "base", label: "Lantern base", pathD: "M 138 182 H 182 L 174 198 H 146 Z" },
      { id: "hill", label: "Quiet foreground hill", pathD: "M 10 218 Q 160 192 310 218 V 250 H 10 Z" },
      { id: "leaf-left", label: "Left garden leaf", pathD: "M 42 225 C 48 175, 92 162, 118 205 C 94 226, 66 232, 42 225 Z" },
      { id: "leaf-right", label: "Right garden leaf", pathD: "M 278 225 C 272 175, 228 162, 202 205 C 226 226, 254 232, 278 225 Z" },
    ],
  },
  {
    id: "calm-hills",
    title: "Coastal Horizon",
    description: "Slow rolling hills, quiet water, and a gentle setting sun.",
    viewBox: "0 0 320 260",
    regions: [
      { id: "upper-sky", label: "Upper sky", pathD: "M 10 10 H 310 V 140 H 10 Z" },
      { id: "sun", label: "Setting sun", pathD: "M 122 120 A 38 38 0 1 1 198 120 Z" },
      { id: "distant-hill", label: "Distant hill", pathD: "M 10 135 Q 90 105 180 135 T 310 128 V 175 H 10 Z" },
      { id: "water-band", label: "Calm water band", pathD: "M 10 165 H 310 V 210 H 10 Z" },
      { id: "wave-ribbon", label: "Gentle shoreline ripple", pathD: "M 10 186 Q 85 174 160 186 T 310 186 V 202 Q 235 212 160 200 T 10 202 Z" },
      { id: "shore", label: "Warm pebble shore", pathD: "M 10 208 Q 160 196 310 208 V 250 H 10 Z" },
    ],
  },
  {
    id: "quiet-lotus",
    title: "Botanical Bloom",
    description: "Symmetrical petals and calm leaves at an easy rhythm.",
    viewBox: "0 0 320 260",
    regions: [
      { id: "canvas", label: "Soft backdrop", pathD: "M 10 10 H 310 V 250 H 10 Z" },
      { id: "petal-center", label: "Center petal", pathD: "M 160 44 C 190 84, 190 138, 160 176 C 130 138, 130 84, 160 44 Z" },
      { id: "petal-left", label: "Left inner petal", pathD: "M 108 72 C 142 94, 152 142, 154 176 C 118 164, 96 124, 108 72 Z" },
      { id: "petal-right", label: "Right inner petal", pathD: "M 212 72 C 178 94, 168 142, 166 176 C 202 164, 224 124, 212 72 Z" },
      { id: "petal-outer-l", label: "Left outer petal", pathD: "M 64 114 C 102 118, 130 148, 148 180 C 104 184, 72 158, 64 114 Z" },
      { id: "petal-outer-r", label: "Right outer petal", pathD: "M 256 114 C 218 118, 190 148, 172 180 C 216 184, 248 158, 256 114 Z" },
      { id: "pond-pad", label: "Resting lily pad", pathD: "M 68 192 C 112 178, 208 178, 252 192 C 232 222, 88 222, 68 192 Z" },
    ],
  },
];

export type ColoringState = {
  templateId: string;
  fills: Record<string, string>;
  history: Array<Record<string, string>>;
};

export function createColoringState(templateId = COLORING_TEMPLATES[0].id): ColoringState {
  const valid = COLORING_TEMPLATES.some((t) => t.id === templateId) ? templateId : COLORING_TEMPLATES[0].id;
  return {
    templateId: valid,
    fills: {},
    history: [],
  };
}

export function applyColorFill(state: ColoringState, regionId: string, hex: string): ColoringState {
  const tpl = COLORING_TEMPLATES.find((t) => t.id === state.templateId);
  if (!tpl || !tpl.regions.some((r) => r.id === regionId)) return state;
  if (!/^#[0-9a-fA-F]{6}$/.test(hex)) return state;
  if (state.fills[regionId] === hex) return state;

  return {
    ...state,
    fills: { ...state.fills, [regionId]: hex },
    history: [...state.history.slice(-19), state.fills],
  };
}

export function undoColorFill(state: ColoringState): ColoringState {
  if (state.history.length === 0) return state;
  const previous = state.history[state.history.length - 1];
  return {
    ...state,
    fills: previous,
    history: state.history.slice(0, -1),
  };
}

export function resetColoring(state: ColoringState): ColoringState {
  return {
    ...state,
    fills: {},
    history: [],
  };
}

export function serializeColoringSvg(template: ColoringTemplate, fills: Record<string, string>): string {
  const paths = template.regions
    .map((r) => {
      const fill = /^#[0-9a-fA-F]{6}$/.test(fills[r.id] ?? "") ? fills[r.id] : "#faf7f2";
      return `<path d="${r.pathD}" fill="${fill}" stroke="#3e3932" stroke-width="2" stroke-linejoin="round" />`;
    })
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${template.viewBox}" role="img" aria-label="${template.title}">${paths}</svg>`;
}

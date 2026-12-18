import { LoadedTranslation, bibleStore } from "../bibleStore";
import { formatReferenceLabel } from "../bibleParser";
import { VerseDetectionEvent } from "../../types/domain";

/**
 * Pass B2 — Offline Local Semantic & Paraphrase Scripture Detector (PRD v1.7 Section 02 & 08).
 *
 * Slots cleanly into the Module 1 pipeline detection boundary between Pass A (offline regex
 * citation matcher) and Pass B (online Gemini deep reasoning) without touching capture,
 * transcription, or rendering.
 *
 * Performance-engineered for 120,000+ verses (4+ full Bible translations) on an 8 GB Windows PC:
 * - Zero-regex ASCII fast-path tokenizer with Unicode diacritic folding (English + Hausa/Yoruba/Igbo/Pidgin)
 * - Archaic-to-modern biblical concept normalization + morphological stemmer
 * - Compact unigram inverted posting index (~15k concepts, <600ms build for 4 full Bibles)
 * - Stage 2 reranker computes L2-normalized TF-IDF concept cosine + on-the-fly semantic bigram
 *   cosine + verse IDF coverage + ordered phrase-sequence ratio on top-100 candidates (<15ms/query)
 * - O(1) adjacent multi-verse merge (no refLookup Map) + canonical-verse ambiguity margin
 */

export interface PassB2Options {
  transcriptWindow: string;
  recentSegment?: string;
  confidenceThreshold: number;
  preferredTranslation?: string;
}

export interface PassB2IndexStats {
  status: "idle" | "indexing" | "ready";
  indexedTranslations: string[];
  totalVersesIndexed: number;
  uniqueConcepts: number;
  indexBuildMs: number;
  lastUpdatedAt: string | null;
}

export interface PassB2MatchCandidate {
  book: string;
  chapter: number;
  verseStart: number;
  verseEnd: number;
  matchedTranslation: string;
  confidence: number;
  cosineScore: number;
  bm25Score: number;
  bigramScore: number;
  verseCoverage: number;
  orderScore: number;
  exactPhraseHit: boolean;
  rarityBoost: number;
}

export interface PassB2NearMiss {
  reference: string;
  translation: string;
  confidence: number;
  cosineScore: number;
  bm25Score: number;
  bigramScore: number;
  verseCoverage: number;
  orderScore: number;
  exactPhraseHit: boolean;
  rarityBoost: number;
}

export interface ConceptScriptureSearchHit {
  book: string;
  chapter: number;
  verse: number;
  translation: string;
  text: string;
  score: number;
  inPreferredBook: boolean;
  matchedByConcept: boolean;
}

const STOPWORDS = new Set([
  "a", "an", "the", "and", "or", "but", "if", "so", "as", "at", "by", "in", "on", "of",
  "to", "up", "it", "is", "be", "am", "are", "was", "were", "been", "being", "do", "does",
  "did", "done", "doing", "doth", "doeth", "didst", "have", "has", "had", "hath", "hast",
  "will", "would", "shall", "shalt", "should", "can", "could", "may", "might", "must",
  "wilt", "art", "wert", "for", "from", "into", "onto", "unto", "upon", "with", "within",
  "without", "out", "off", "over", "under", "about", "after", "before", "between", "through",
  "during", "that", "this", "these", "those", "there", "here", "where", "when", "while",
  "then", "than", "thus", "also", "even", "just", "very", "too", "yet", "now",
  "because", "therefore", "wherefore", "moreover", "nevertheless", "though", "although",
  "i", "me", "my", "mine", "myself", "we", "us", "our", "ours", "you", "your", "yours",
  "ye", "thou", "thee", "thy", "thine", "he", "him", "his", "himself", "she", "her", "hers",
  "they", "them", "their", "theirs", "who", "whom", "whose", "which", "what", "whoever",
  "whosoever", "whoso", "whatsoever", "anyone", "everyone", "someone", "people", "person",
  "man", "men", "thing", "things", "one", "ones", "some", "any", "every", "each", "many",
  "much", "more", "most", "such", "own", "same", "other", "another", "both", "all",
  "not", "no", "nor", "neither", "never", "dont", "wont", "cant", "isnt", "arent", "wasnt",
  "said", "saith", "say", "says", "saying", "spake", "spoke", "speak", "tell", "told",
  "came", "come", "comes", "coming", "went", "go", "goes", "going", "gone", "made", "make",
  "makes", "making", "let", "lets", "put", "set", "take", "took", "taken", "behold",
  "verily", "truly", "surely", "lo", "yea", "nay", "oh", "o", "amen", "hallelujah",
  "please", "church", "tonight", "today", "morning", "evening", "brother", "sister",
  "brothers", "sisters", "preacher", "bible", "scripture", "verse", "chapter",
]);

/**
 * Biblical archaic-to-modern & sermon-paraphrase concept equivalence table.
 */
const SEMANTIC_CONCEPTS: Record<string, string> = {
  strengtheneth: "strengthen",
  strengthens: "strengthen",
  strengthened: "strengthen",
  strengthen: "strengthen",
  empowers: "strengthen",
  empower: "strengthen",
  empowered: "strengthen",
  strength: "strength",
  strong: "strength",
  mighty: "strength",

  loved: "love",
  loveth: "love",
  loves: "love",
  loving: "love",
  charity: "love",
  beloved: "love",

  everlasting: "eternal",
  eternal: "eternal",
  forever: "eternal",
  forevermore: "eternal",
  perish: "perish",
  perisheth: "perish",
  perished: "perish",
  destroyed: "perish",
  begotten: "begotten",

  believeth: "believe",
  believes: "believe",
  believed: "believe",
  believing: "believe",
  believe: "believe",
  trusteth: "trust",
  trusts: "trust",
  trusted: "trust",
  trusting: "trust",
  trust: "trust",
  substance: "substance",
  assurance: "substance",
  confidence: "substance",
  certainty: "substance",
  evidence: "evidence",
  conviction: "evidence",
  proof: "evidence",
  unseen: "unseen",
  invisible: "unseen",
  hoped: "hope",
  hoping: "hope",
  hope: "hope",

  shepherd: "shepherd",
  shepherds: "shepherd",
  pastor: "shepherd",
  pastors: "shepherd",
  caretaker: "shepherd",
  want: "lack",
  lack: "lack",
  lacking: "lack",
  need: "lack",
  pastures: "pasture",
  pasture: "pasture",
  meadow: "pasture",
  meadows: "pasture",
  grasslands: "pasture",
  maketh: "rest",
  lie: "rest",
  lies: "rest",
  lay: "rest",
  rests: "rest",
  resting: "rest",
  leadeth: "lead",
  leads: "lead",
  guides: "lead",
  guide: "lead",
  guiding: "lead",
  still: "still",
  quiet: "still",
  calm: "still",
  tranquil: "still",
  peaceful: "still",
  waters: "water",
  water: "water",
  streams: "water",
  stream: "water",
  brooks: "water",
  restoreth: "restore",
  restores: "restore",
  refreshes: "restore",
  renews: "restore",
  revives: "restore",
  valley: "valley",
  shadow: "shadow",
  darkest: "shadow",
  death: "death",

  schoolmaster: "schoolmaster",
  tutor: "schoolmaster",
  tutors: "schoolmaster",
  custodian: "schoolmaster",
  pedagogue: "schoolmaster",

  fear: "fear",
  fearful: "fear",
  feareth: "fear",
  afraid: "fear",
  timidity: "fear",
  timid: "fear",
  cowardice: "fear",
  dismayed: "dismay",
  discouraged: "dismay",
  courageous: "courage",
  courage: "courage",
  sound: "soundmind",
  discipline: "soundmind",
  sober: "soundmind",

  anxious: "anxious",
  careful: "anxious",
  worry: "anxious",
  worried: "anxious",
  worrying: "anxious",
  anxiety: "anxious",
  fret: "anxious",
  supplication: "pray",
  petition: "pray",
  petitions: "pray",
  prayers: "pray",
  prayer: "pray",
  praying: "pray",
  prayeth: "pray",
  prayed: "pray",
  pray: "pray",
  thanksgiving: "thankful",
  thankful: "thankful",
  thankfulness: "thankful",
  transcends: "surpass",
  passeth: "surpass",
  surpasses: "surpass",
  exceeds: "surpass",
  guard: "guard",
  keep: "guard",
  protect: "guard",

  thoughts: "plan",
  thought: "plan",
  plans: "plan",
  plan: "plan",
  purposes: "plan",
  purpose: "plan",
  harm: "harm",
  calamity: "harm",
  disaster: "harm",
  evil: "harm",
  future: "future",
  expected: "future",
  prosper: "prosper",
  prosperity: "prosper",
  welfare: "prosper",
  succeed: "prosper",

  weapon: "weapon",
  weapons: "weapon",
  formed: "form",
  forged: "form",
  fashioned: "form",
  tongue: "tongue",
  rise: "rise",
  riseth: "rise",
  condemn: "condemn",
  condemnation: "condemn",
  condemned: "condemn",
  refute: "condemn",

  wounded: "pierce",
  pierced: "pierce",
  bruised: "crush",
  crushed: "crush",
  transgressions: "sin",
  transgression: "sin",
  iniquities: "sin",
  iniquity: "sin",
  trespasses: "sin",
  sins: "sin",
  sin: "sin",
  sinned: "sin",
  stripes: "stripe",
  wounds: "stripe",
  welts: "stripe",
  healed: "heal",
  healing: "heal",
  healeth: "heal",
  heal: "heal",
  cured: "heal",
  chastisement: "punishment",
  punishment: "punishment",

  lean: "lean",
  depend: "lean",
  rely: "lean",
  understanding: "understand",
  understand: "understand",
  comprehension: "understand",
  acknowledge: "acknowledge",
  submit: "acknowledge",
  direct: "direct",
  straight: "straight",
  paths: "path",
  path: "path",
  ways: "path",
  way: "path",

  seek: "seek",
  seeketh: "seek",
  first: "first",
  kingdom: "kingdom",
  righteousness: "righteous",
  righteous: "righteous",
  added: "add",
  given: "give",
  gave: "give",
  giveth: "give",
  give: "give",

  gathered: "gather",
  gather: "gather",
  assembled: "gather",
  meet: "gather",
  midst: "midst",
  among: "midst",
  humble: "humble",
  humbled: "humble",
  wicked: "wicked",
  forgive: "forgive",
  forgiven: "forgive",
  forgives: "forgive",
  pardon: "forgive",
  land: "land",

  worketh: "work",
  works: "work",
  working: "work",
  work: "work",
  together: "together",
  called: "call",
  calling: "call",
  conquerors: "conquer",
  victorious: "conquer",
  overcomers: "conquer",
  conformed: "conform",
  pattern: "conform",
  transformed: "transform",
  renewing: "renew",
  renewal: "renew",
  renew: "renew",
  living: "live",
  live: "live",
  liveth: "live",
  sacrifice: "sacrifice",
  acceptable: "acceptable",
  pleasing: "acceptable",

  beginning: "beginning",
  created: "create",
  create: "create",
  heavens: "heaven",
  heaven: "heaven",
  earth: "earth",

  labor: "weary",
  labour: "weary",
  weary: "weary",
  tired: "weary",
  exhausted: "weary",
  faint: "faint",
  heavy: "heavy",
  laden: "burden",
  burdened: "burden",
  burden: "burden",
  burdens: "burden",
  rest: "rest",
  yoke: "yoke",
  wait: "wait",
  waiting: "wait",
  mount: "soar",
  soar: "soar",
  wings: "wing",
  wing: "wing",
  eagles: "eagle",
  eagle: "eagle",

  walk: "walk",
  walketh: "walk",
  walking: "walk",
  sight: "sight",
  greater: "greater",
  abide: "abide",
  abideth: "abide",
  remain: "abide",
  remains: "abide",
  dwell: "abide",
  dwelleth: "abide",
  vine: "vine",
  branches: "branch",
  branch: "branch",
  fruit: "fruit",
  fruits: "fruit",

  nations: "nation",
  hearts: "heart",
  souls: "soul",
  minds: "mind",
  eyes: "eye",
  hands: "hand",
  feet: "foot",
  mountains: "mountain",
  hills: "hill",
  enemies: "enemy",
  foes: "enemy",
  angels: "angel",
  spirits: "spirit",
  lords: "lord",
  gods: "god",
  kings: "king",
  sons: "son",
  daughters: "daughter",
  children: "child",
  words: "word",
  blessings: "bless",
  blessed: "bless",
  blesseth: "bless",
  bless: "bless",
  rejoice: "rejoice",
  rejoiceth: "rejoice",
  rejoicing: "rejoice",
  gladness: "rejoice",
  delight: "delight",
  desires: "desire",
  desire: "desire",
  commit: "commit",
  mercies: "mercy",
  mercy: "mercy",
  compassions: "compassion",
  compassion: "compassion",
  faithfulness: "faithful",
  faithful: "faithful",
  salvation: "save",
  saved: "save",
  saveth: "save",
  save: "save",
  deliver: "deliver",
  delivered: "deliver",
  delivereth: "deliver",
  deliverance: "deliver",
  refuge: "refuge",
  fortress: "refuge",
  shelter: "refuge",
  trouble: "trouble",
  tribulation: "trouble",
  affliction: "trouble",
  afflictions: "trouble",
  distress: "trouble",
  darkness: "dark",
  dark: "dark",
  light: "light",
  shineth: "shine",
  shines: "shine",
  shine: "shine",
  shining: "shine",
  overcome: "overcome",
  overcometh: "overcome",
  overcame: "overcome",
  ashamed: "ashamed",
  gospel: "gospel",
  power: "power",
  grace: "grace",
  sufficient: "sufficient",
  weakness: "weak",
  weak: "weak",
  perfect: "perfect",
  perfected: "perfect",
  glory: "glory",
  glorious: "glory",
  glorify: "glory",
  praise: "praise",
  praiseth: "praise",
  praises: "praise",
  joy: "joy",
  peace: "peace",
  truth: "truth",
  true: "truth",
  free: "free",
  freedom: "free",
  liberty: "free",
  armor: "armor",
  armour: "armor",
  shield: "shield",
  sword: "sword",
  helmet: "helmet",
  breastplate: "breastplate",
  fiery: "fiery",
  flaming: "fiery",
  darts: "arrow",
  arrows: "arrow",
  wept: "weep",
  weep: "weep",
  weeping: "weep",
  ceasing: "cease",
  cease: "cease",
  continually: "cease",
  evermore: "always",
  always: "always",
  provision: "supply",
  supply: "supply",
  supplies: "supply",
  riches: "rich",
  rich: "rich",
  needs: "need",
};

// Memoize normalized concepts across 124,000+ verses (dramatically speeds up indexing!)
const CONCEPT_CACHE = new Map<string, string>();

function normalizeRawToken(lower: string, hasNonAscii: boolean): string {
  const cached = CONCEPT_CACHE.get(lower);
  if (cached !== undefined) return cached;

  let folded = lower;
  if (hasNonAscii) {
    folded = lower
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]/g, "");
  }

  let result = "";
  if (folded.length >= 2 && !STOPWORDS.has(folded)) {
    const direct = SEMANTIC_CONCEPTS[folded];
    if (direct) {
      result = direct;
    } else {
      let w = folded;
      const len = w.length;
      if (len > 5 && w.endsWith("eth")) w = w.slice(0, -3);
      else if (len > 5 && w.endsWith("est")) w = w.slice(0, -3);
      else if (len > 5 && w.endsWith("ing")) w = w.slice(0, -3);
      else if (len > 4 && w.endsWith("ied")) w = w.slice(0, -3) + "y";
      else if (len > 4 && w.endsWith("ies")) w = w.slice(0, -3) + "y";
      else if (len > 5 && w.endsWith("ness")) w = w.slice(0, -4);
      else if (len > 5 && w.endsWith("ment")) w = w.slice(0, -4);
      else if (len > 4 && w.endsWith("ed")) w = w.slice(0, -2);
      else if (len > 4 && w.endsWith("ly")) w = w.slice(0, -2);
      else if (len > 4 && w.endsWith("es") && !w.endsWith("ss")) w = w.slice(0, -2);
      else if (
        len > 3 &&
        w.endsWith("s") &&
        !w.endsWith("ss") &&
        !w.endsWith("us") &&
        !w.endsWith("is")
      ) {
        w = w.slice(0, -1);
      }

      if (w.length > 3) {
        const last = w.charCodeAt(w.length - 1);
        if (last === w.charCodeAt(w.length - 2) && last !== 108 && last !== 115 && last !== 102) {
          w = w.slice(0, -1);
        }
      }

      if (w.length >= 2 && !STOPWORDS.has(w)) {
        result = SEMANTIC_CONCEPTS[w] ?? w;
      }
    }
  }

  if (CONCEPT_CACHE.size < 65_000) {
    CONCEPT_CACHE.set(lower, result);
  }
  return result;
}

/**
 * Zero-regex, ASCII-fast-path semantic concept extractor with multi-word biblical phrase folding
 * (e.g., "not seen" -> "unseen", "sound mind" -> "soundmind", "self control" -> "soundmind").
 */
export function extractSemanticConcepts(text: string): string[] {
  const concepts: string[] = [];
  const len = text.length;
  let tokenStart = -1;
  let hasNonAscii = false;
  let prevRaw = "";

  const flushToken = (end: number) => {
    if (tokenStart === -1) return;
    let raw = text.slice(tokenStart, end).toLowerCase();
    // Strip embedded apostrophes without regex
    if (raw.includes("'") || raw.includes("\u2019")) {
      raw = raw.replace(/['\u2019]/g, "");
    }
    tokenStart = -1;

    // Multi-word phrase folding before stopword drop
    if (prevRaw === "not" && raw === "seen") {
      concepts.push("unseen");
      prevRaw = raw;
      hasNonAscii = false;
      return;
    }
    if (prevRaw === "self" && raw === "control") {
      concepts.push("soundmind");
      prevRaw = raw;
      hasNonAscii = false;
      return;
    }
    if (prevRaw === "sound" && raw === "mind") {
      // "sound" was already pushed as "soundmind"; don't also push "mind"
      prevRaw = raw;
      hasNonAscii = false;
      return;
    }

    const c = normalizeRawToken(raw, hasNonAscii);
    if (c) concepts.push(c);
    prevRaw = raw;
    hasNonAscii = false;
  };

  for (let i = 0; i < len; i++) {
    const code = text.charCodeAt(i);
    const isAsciiAlphaNum =
      (code >= 97 && code <= 122) ||
      (code >= 65 && code <= 90) ||
      (code >= 48 && code <= 57);
    const isApostrophe = code === 39 || code === 8217;
    const isNonAsciiLetter = code > 127 && code !== 8217 && code !== 8220 && code !== 8221 && code !== 8211 && code !== 8212;

    if (isAsciiAlphaNum || isNonAsciiLetter || (isApostrophe && tokenStart !== -1)) {
      if (tokenStart === -1) {
        tokenStart = i;
        hasNonAscii = false;
      }
      if (isNonAsciiLetter) hasNonAscii = true;
    } else {
      flushToken(i);
    }
  }
  flushToken(len);

  return concepts;
}

interface VerseEntry {
  bookIdx: number;
  chapter: number;
  verse: number;
  translationIdx: number;
  conceptIds: Uint32Array;
  rawText: string;
  totalIdf: number;
  vectorNorm: number;
}

const MAX_POSTING_DF_RATIO = 0.14;
const ULTRA_RARE_DF_RATIO = 0.0005; // ~0.05% of indexed verses (e.g. <= 62 of 124k verses)
const STAGE1_CANDIDATE_LIMIT = 100;
const SHORT_QUERY_CANDIDATE_LIMIT = 180;
const BIGRAM_WEIGHT = 1.65;
const BM25_K1 = 1.2;
const BM25_B = 0.35;

/**
 * Normalizes a text snippet for fast whole-word exact phrase matching across translations
 * (folds case, collapses punctuation like "LORD ?" into single spaces).
 */
function normalizePhraseText(text: string): string {
  return text
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9\u00c0-\u024f\u1e00-\u1eff]+/g, " ")
    .trim();
}

/**
 * Computes Longest Increasing Subsequence length on matched positions to measure
 * how closely spoken concepts preserve the scripture's natural clause order.
 */
function computeOrderedRatio(queryConcepts: number[], verseConcepts: Uint32Array): number {
  const positions: number[] = [];
  let searchFrom = 0;
  for (let q = 0; q < queryConcepts.length; q++) {
    const qc = queryConcepts[q];
    let found = -1;
    for (let i = searchFrom; i < verseConcepts.length; i++) {
      if (verseConcepts[i] === qc) {
        found = i;
        break;
      }
    }
    if (found === -1) {
      for (let i = 0; i < searchFrom; i++) {
        if (verseConcepts[i] === qc) {
          found = i;
          break;
        }
      }
    }
    if (found !== -1) {
      positions.push(found);
      searchFrom = found + 1;
    }
  }
  if (positions.length <= 1) return positions.length === 1 ? 0.5 : 0;

  const tails: number[] = [];
  for (let i = 0; i < positions.length; i++) {
    const pos = positions[i];
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (tails[mid] < pos) lo = mid + 1;
      else hi = mid;
    }
    tails[lo] = pos;
  }
  return tails.length / positions.length;
}

function packBigram(a: number, b: number): number {
  return a * 65536 + b;
}

class PassB2SemanticIndex {
  private status: PassB2IndexStats["status"] = "idle";
  private bookNames: string[] = [];
  private bookNameToIdx = new Map<string, number>();
  private translationCodes: string[] = [];
  private translationCodeToIdx = new Map<string, number>();
  private indexedTranslations = new Set<string>();

  private conceptToId = new Map<string, number>();
  private conceptDf: number[] = [];
  private conceptIdf: Float32Array = new Float32Array(0);
  private conceptBm25Idf: Float32Array = new Float32Array(0);
  private avgVerseConceptLen = 10;
  private postings: number[][] = [];
  private verses: VerseEntry[] = [];
  private lastNearMisses: PassB2NearMiss[] = [];

  private lastBuildMs = 0;
  private lastUpdatedAt: string | null = null;
  private buildPromise: Promise<PassB2IndexStats> | null = null;
  private autoIndexTimer: ReturnType<typeof setTimeout> | null = null;

  // B53c: boot deferral. Automatic index builds wait until this moment so first paint is
  // not interrupted by a full-translation tokenize pass on a slow or low-disk machine.
  private holdUntil = 0;

  /** Hold automatic index builds for `ms` (boot deferral). Explicit builds still run. */
  deferIndexing(ms: number): void {
    this.holdUntil = Math.max(this.holdUntil, Date.now() + ms);
  }
  private listeners = new Set<(stats: PassB2IndexStats) => void>();
  private subscribedToStore = false;

  constructor() {
    this.ensureStoreSubscription();
  }

  private ensureStoreSubscription(): void {
    if (this.subscribedToStore) return;
    this.subscribedToStore = true;
    bibleStore.onTranslationLoaded((code) => {
      if (this.indexedTranslations.has(code.toUpperCase())) return;
      // Debounce rapid parallel loads (KJV + ASV + BBE + WEB at boot) into a single build pass
      if (this.autoIndexTimer) clearTimeout(this.autoIndexTimer);
      this.autoIndexTimer = setTimeout(() => {
        this.autoIndexTimer = null;
        const waitMs = this.holdUntil - Date.now();
        if (waitMs > 0) {
          this.autoIndexTimer = setTimeout(() => {
            this.autoIndexTimer = null;
            void this.ensureIndexed();
          }, waitMs);
          return;
        }
        void this.ensureIndexed();
      }, 60);
    });
  }

  onStatsChange(listener: (stats: PassB2IndexStats) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notifyListeners(): void {
    const snap = this.getStats();
    for (const fn of this.listeners) {
      try {
        fn(snap);
      } catch {
        // ignore UI observer errors
      }
    }
  }

  getStats(): PassB2IndexStats {
    return {
      status: this.status,
      indexedTranslations: Array.from(this.indexedTranslations),
      totalVersesIndexed: this.verses.length,
      uniqueConcepts: this.conceptToId.size,
      indexBuildMs: this.lastBuildMs,
      lastUpdatedAt: this.lastUpdatedAt,
    };
  }

  reset(): void {
    if (this.autoIndexTimer) {
      clearTimeout(this.autoIndexTimer);
      this.autoIndexTimer = null;
    }
    this.status = "idle";
    this.bookNames = [];
    this.bookNameToIdx.clear();
    this.translationCodes = [];
    this.translationCodeToIdx.clear();
    this.indexedTranslations.clear();
    this.conceptToId.clear();
    this.conceptDf = [];
    this.conceptIdf = new Float32Array(0);
    this.conceptBm25Idf = new Float32Array(0);
    this.avgVerseConceptLen = 10;
    this.postings = [];
    this.verses = [];
    this.lastNearMisses = [];
    this.lastBuildMs = 0;
    this.lastUpdatedAt = null;
  }

  getLastNearMisses(): PassB2NearMiss[] {
    return this.lastNearMisses;
  }

  /**
   * Ensures every translation currently loaded in `bibleStore` is indexed in the local
   * semantic vector index. Builds incrementally when new translations are downloaded.
   */
  async ensureIndexed(forceRebuild = false): Promise<PassB2IndexStats> {
    if (this.autoIndexTimer) {
      clearTimeout(this.autoIndexTimer);
      this.autoIndexTimer = null;
    }

    const loaded = bibleStore.getLoadedTranslationsSnapshot();
    if (loaded.length === 0) return this.getStats();

    if (!forceRebuild && this.status === "ready") {
      const missing = loaded.filter((t) => !this.indexedTranslations.has(t.meta.code.toUpperCase()));
      if (missing.length === 0) return this.getStats();
    }

    if (this.buildPromise && !forceRebuild) {
      return this.buildPromise;
    }

    this.buildPromise = this.buildIndexInternal(loaded, forceRebuild);
    try {
      return await this.buildPromise;
    } finally {
      this.buildPromise = null;
    }
  }

  /**
   * Synchronous build path for deterministic unit tests and immediate first-query fallback.
   */
  buildIndexSync(loadedTranslations?: LoadedTranslation[], forceRebuild = false): PassB2IndexStats {
    if (this.autoIndexTimer) {
      clearTimeout(this.autoIndexTimer);
      this.autoIndexTimer = null;
    }
    const targets = loadedTranslations ?? bibleStore.getLoadedTranslationsSnapshot();
    if (targets.length === 0) return this.getStats();
    if (forceRebuild) this.reset();

    const toIndex = targets.filter((t) => !this.indexedTranslations.has(t.meta.code.toUpperCase()));
    if (toIndex.length === 0 && this.status === "ready") return this.getStats();

    const t0 = performance.now();
    this.status = "indexing";
    this.notifyListeners();

    for (const tr of toIndex) {
      this.indexTranslation(tr);
    }

    this.finalizeIdfAndNorms();
    this.lastBuildMs = Math.max(1, Math.round(performance.now() - t0));
    this.lastUpdatedAt = new Date().toISOString();
    this.status = "ready";
    this.notifyListeners();
    return this.getStats();
  }

  private async buildIndexInternal(
    loaded: LoadedTranslation[],
    forceRebuild: boolean
  ): Promise<PassB2IndexStats> {
    if (forceRebuild) this.reset();
    const toIndex = loaded.filter((t) => !this.indexedTranslations.has(t.meta.code.toUpperCase()));
    if (toIndex.length === 0 && this.status === "ready") return this.getStats();

    const t0 = performance.now();
    this.status = "indexing";
    this.notifyListeners();

    for (const tr of toIndex) {
      this.indexTranslation(tr);
      await new Promise((resolve) => setTimeout(resolve, 0));
    }

    this.finalizeIdfAndNorms();
    this.lastBuildMs = Math.max(1, Math.round(performance.now() - t0));
    this.lastUpdatedAt = new Date().toISOString();
    this.status = "ready";
    this.notifyListeners();
    return this.getStats();
  }

  private getOrAddBookIdx(bookName: string): number {
    const existing = this.bookNameToIdx.get(bookName);
    if (existing !== undefined) return existing;
    const idx = this.bookNames.length;
    this.bookNames.push(bookName);
    this.bookNameToIdx.set(bookName, idx);
    return idx;
  }

  private getOrAddTranslationIdx(code: string): number {
    const upper = code.toUpperCase();
    const existing = this.translationCodeToIdx.get(upper);
    if (existing !== undefined) return existing;
    const idx = this.translationCodes.length;
    this.translationCodes.push(upper);
    this.translationCodeToIdx.set(upper, idx);
    return idx;
  }

  private getOrAddConceptId(concept: string): number {
    const existing = this.conceptToId.get(concept);
    if (existing !== undefined) return existing;
    const id = this.conceptToId.size;
    this.conceptToId.set(concept, id);
    this.conceptDf.push(0);
    this.postings.push([]);
    return id;
  }

  private indexTranslation(tr: LoadedTranslation): void {
    const code = tr.meta.code.toUpperCase();
    if (this.indexedTranslations.has(code)) return;

    const tIdx = this.getOrAddTranslationIdx(code);

    for (let bi = 0; bi < tr.books.length; bi++) {
      const bk = tr.books[bi];
      const bIdx = this.getOrAddBookIdx(bk.name);
      const chapters = bk.chapters;
      for (let c = 0; c < chapters.length; c++) {
        const ch = chapters[c];
        for (let v = 0; v < ch.length; v++) {
          const concepts = extractSemanticConcepts(ch[v]);
          const cLen = concepts.length;
          if (cLen === 0) continue;

          const verseArrayIdx = this.verses.length;
          const orderedIds = new Uint32Array(cLen);

          for (let i = 0; i < cLen; i++) {
            const cid = this.getOrAddConceptId(concepts[i]);
            orderedIds[i] = cid;

            // Only push verseArrayIdx once per unique concept in this verse (fast O(k) check since k ~ 8-12)
            let duplicate = false;
            for (let prev = 0; prev < i; prev++) {
              if (orderedIds[prev] === cid) {
                duplicate = true;
                break;
              }
            }
            if (!duplicate) {
              this.conceptDf[cid] += 1;
              this.postings[cid].push(verseArrayIdx);
            }
          }

          this.verses.push({
            bookIdx: bIdx,
            chapter: c + 1,
            verse: v + 1,
            translationIdx: tIdx,
            conceptIds: orderedIds,
            rawText: ch[v],
            totalIdf: 0,
            vectorNorm: 1,
          });
        }
      }
    }

    this.indexedTranslations.add(code);
  }

  private finalizeIdfAndNorms(): void {
    const nVerses = Math.max(1, this.verses.length);
    const idf = new Float32Array(this.conceptDf.length);
    const bm25Idf = new Float32Array(this.conceptDf.length);

    for (let cid = 0; cid < this.conceptDf.length; cid++) {
      const df = Math.max(1, this.conceptDf[cid]);
      idf[cid] = Math.log((nVerses + 1) / (df + 1)) + 1.0;
      // Robertson-Sparck-Jones BM25 IDF (non-negative)
      bm25Idf[cid] = Math.log((nVerses - df + 0.5) / (df + 0.5) + 1.0);
    }
    this.conceptIdf = idf;
    this.conceptBm25Idf = bm25Idf;

    let totalConceptLen = 0;
    for (let i = 0; i < this.verses.length; i++) {
      const entry = this.verses[i];
      const ids = entry.conceptIds;
      const len = ids.length;
      totalConceptLen += len;
      let sumIdf = 0;
      let sumSq = 0;
      let bigramCount = 0;

      for (let j = 0; j < len; j++) {
        const cid = ids[j];
        let seen = false;
        for (let p = 0; p < j; p++) {
          if (ids[p] === cid) {
            seen = true;
            break;
          }
        }
        if (!seen) {
          const w = idf[cid];
          sumIdf += w;
          sumSq += w * w;
        }
        if (j + 1 < len && ids[j] !== ids[j + 1]) {
          bigramCount += 1;
        }
      }

      sumSq += bigramCount * BIGRAM_WEIGHT * BIGRAM_WEIGHT;
      entry.totalIdf = Math.max(0.001, sumIdf);
      entry.vectorNorm = Math.max(0.001, Math.sqrt(sumSq));
    }

    this.avgVerseConceptLen = Math.max(1, totalConceptLen / nVerses);
  }

  /**
   * Queries the local semantic vector index across every installed translation.
   * Returns the top reranked candidate or null if no candidate clears silence discipline.
   */
  searchBestMatch(options: PassB2Options): PassB2MatchCandidate | null {
    if (this.verses.length === 0) {
      if (bibleStore.getLoadedTranslationsSnapshot().length === 0) return null;
      this.buildIndexSync();
      if (this.verses.length === 0) return null;
    }

    const spans: string[] = [];
    const fullWindow = options.transcriptWindow.trim();
    if (fullWindow) spans.push(fullWindow);

    if (
      options.recentSegment &&
      options.recentSegment.trim() &&
      options.recentSegment.trim() !== fullWindow
    ) {
      spans.push(options.recentSegment.trim());
    }

    const words = fullWindow.split(/\s+/).filter(Boolean);
    if (words.length > 24) {
      spans.push(words.slice(-22).join(" "));
    }

    this.lastNearMisses = [];
    let globalBest: PassB2MatchCandidate | null = null;
    const collectedNearMisses: PassB2NearMiss[] = [];

    for (const span of spans) {
      const { match, nearMisses } = this.evaluateSpan(
        span,
        options.confidenceThreshold,
        options.preferredTranslation
      );
      if (match && (!globalBest || match.confidence > globalBest.confidence)) {
        globalBest = match;
      }
      if (nearMisses.length > 0) {
        collectedNearMisses.push(...nearMisses);
      }
    }

    if (!globalBest && collectedNearMisses.length > 0) {
      // Deduplicate by canonical reference and log top 3 near-miss candidates with component scores
      const seenRefs = new Set<string>();
      const topNearMisses: PassB2NearMiss[] = [];
      collectedNearMisses
        .sort((a, b) => b.confidence - a.confidence)
        .forEach((nm) => {
          if (topNearMisses.length >= 3 || seenRefs.has(nm.reference)) return;
          seenRefs.add(nm.reference);
          topNearMisses.push(nm);
        });
      this.lastNearMisses = topNearMisses;
      if (topNearMisses.length > 0) {
        console.info(
          `[PassB2 near-miss] query="${fullWindow.slice(0, 80)}" threshold=${options.confidenceThreshold.toFixed(2)}`,
          topNearMisses.map((m) => ({
            ref: `${m.reference} (${m.translation})`,
            conf: Number(m.confidence.toFixed(3)),
            cosine: Number(m.cosineScore.toFixed(3)),
            bm25: Number(m.bm25Score.toFixed(3)),
            cov: Number(m.verseCoverage.toFixed(3)),
            phrase: m.exactPhraseHit,
            rarity: Number(m.rarityBoost.toFixed(3)),
          }))
        );
      }
    }

    return globalBest;
  }

  private evaluateSpan(
    spanText: string,
    confidenceThreshold: number,
    preferredTranslation?: string
  ): { match: PassB2MatchCandidate | null; nearMisses: PassB2NearMiss[] } {
    const concepts = extractSemanticConcepts(spanText);
    if (concepts.length === 0) return { match: null, nearMisses: [] };

    const queryIds: number[] = [];
    const queryUnique = new Set<number>();
    for (let i = 0; i < concepts.length; i++) {
      const cid = this.conceptToId.get(concepts[i]);
      if (cid !== undefined) {
        queryIds.push(cid);
        queryUnique.add(cid);
      }
    }
    if (queryUnique.size === 0) return { match: null, nearMisses: [] };

    const nVerses = Math.max(1, this.verses.length);
    const maxDfAllowed = Math.max(80, Math.floor(nVerses * MAX_POSTING_DF_RATIO));
    const ultraRareMaxDf = Math.max(12, Math.floor(nVerses * ULTRA_RARE_DF_RATIO));

    let distinctiveQueryTerms = 0;
    let ultraRareQueryTerms = 0;
    let queryTotalIdf = 0;
    let maxIdealBm25 = 0;

    const queryBigrams = new Set<number>();
    for (let i = 0; i + 1 < queryIds.length; i++) {
      if (queryIds[i] !== queryIds[i + 1]) {
        queryBigrams.add(packBigram(queryIds[i], queryIds[i + 1]));
      }
    }
    let querySq = queryBigrams.size * BIGRAM_WEIGHT * BIGRAM_WEIGHT;

    for (const cid of queryUnique) {
      const w = this.conceptIdf[cid];
      queryTotalIdf += w;
      querySq += w * w;
      const bIdf = this.conceptBm25Idf[cid] ?? w;
      maxIdealBm25 += bIdf * ((BM25_K1 + 1) / (1 + BM25_K1));

      const posting = this.postings[cid];
      if (!posting || posting.length === 0) continue;
      if (posting.length <= maxDfAllowed) {
        distinctiveQueryTerms += 1;
      }
      if (posting.length <= ultraRareMaxDf) {
        ultraRareQueryTerms += 1;
      }
    }

    // Bug 14: Rarity-aware entry guard instead of blind count-based guard.
    // - 1-concept query enters ONLY when that concept is ultra-rare (<= ~0.05% verse frequency, e.g. "schoolmaster")
    // - 2+-concept query enters when >= 2 distinctive terms, OR >= 1 ultra-rare term,
    //   OR >= 1 distinctive term paired with a common biblical term (e.g. "hill of the lord")
    if (queryUnique.size === 1 && ultraRareQueryTerms === 0) {
      return { match: null, nearMisses: [] };
    }
    if (distinctiveQueryTerms === 0 && ultraRareQueryTerms === 0) {
      return { match: null, nearMisses: [] };
    }

    const isShortQuery = queryUnique.size <= 3;
    const candidateLimit = isShortQuery ? SHORT_QUERY_CANDIDATE_LIMIT : STAGE1_CANDIDATE_LIMIT;

    // Stage 1A (Vector TF-IDF postings) + Stage 1B (Lexical BM25 postings) — retrieve top-K from BOTH
    const vectorScoreMap = new Map<number, number>();
    const bm25ScoreMap = new Map<number, number>();

    for (const cid of queryUnique) {
      const posting = this.postings[cid];
      if (!posting || posting.length === 0 || posting.length > maxDfAllowed) continue;

      const w = this.conceptIdf[cid];
      const vecBoost = w * w;
      const bIdf = this.conceptBm25Idf[cid] ?? w;

      for (let i = 0; i < posting.length; i++) {
        const vIdx = posting[i];
        vectorScoreMap.set(vIdx, (vectorScoreMap.get(vIdx) ?? 0) + vecBoost);

        const dl = this.verses[vIdx].conceptIds.length;
        const bm25Term =
          (bIdf * (BM25_K1 + 1)) /
          (1 + BM25_K1 * (1 - BM25_B + BM25_B * (dl / this.avgVerseConceptLen)));
        bm25ScoreMap.set(vIdx, (bm25ScoreMap.get(vIdx) ?? 0) + bm25Term);
      }
    }

    if (vectorScoreMap.size === 0 && bm25ScoreMap.size === 0) {
      return { match: null, nearMisses: [] };
    }

    const pickTopK = (map: Map<number, number>, k: number): number[] => {
      const top: Array<[number, number]> = [];
      let minScore = 0;
      for (const [vIdx, score] of map.entries()) {
        if (top.length < k) {
          top.push([vIdx, score]);
          if (top.length === k) {
            top.sort((a, b) => b[1] - a[1]);
            minScore = top[k - 1][1];
          }
        } else if (score > minScore) {
          top[k - 1] = [vIdx, score];
          top.sort((a, b) => b[1] - a[1]);
          minScore = top[k - 1][1];
        }
      }
      return top.map((t) => t[0]);
    };

    // Union of Vector top-K and Lexical BM25 top-K for hybrid Stage 2 reranking
    const unionIds = new Set<number>([
      ...pickTopK(vectorScoreMap, candidateLimit),
      ...pickTopK(bm25ScoreMap, candidateLimit),
    ]);

    const queryNorm = Math.max(0.001, Math.sqrt(querySq));
    const normQueryPhrase = normalizePhraseText(spanText);
    const queryWordCount = normQueryPhrase ? normQueryPhrase.split(" ").length : 0;
    const checkExactPhrase = queryWordCount >= 2 && normQueryPhrase.length >= 7;

    // Stage 2: Hybrid Dense Vector Cosine + Lexical BM25 + Exact Phrase + Rarity-Aware Reranker
    const prefUpper = preferredTranslation?.toUpperCase();
    const candidates: Array<{
      vIdx: number;
      canonicalKey: string;
      candidate: PassB2MatchCandidate;
    }> = [];

    for (const vIdx of unionIds) {
      const entry = this.verses[vIdx];
      const ids = entry.conceptIds;
      const vLen = ids.length;

      let uniqueVerseConceptCount = 0;
      let matchedConceptCount = 0;
      let matchedDistinctiveCount = 0;
      let matchedUltraRareCount = 0;
      let matchedMinDf = nVerses;
      let matchedIdfSum = 0;
      let dotProduct = 0;
      let bm25Raw = 0;
      let verseBigramCount = 0;
      let matchedBigramCount = 0;

      const dlNorm = 1 - BM25_B + BM25_B * (vLen / this.avgVerseConceptLen);

      for (let i = 0; i < vLen; i++) {
        const cid = ids[i];
        let seen = false;
        for (let p = 0; p < i; p++) {
          if (ids[p] === cid) {
            seen = true;
            break;
          }
        }
        if (!seen) {
          uniqueVerseConceptCount += 1;
          if (queryUnique.has(cid)) {
            matchedConceptCount += 1;
            const df = Math.max(1, this.conceptDf[cid]);
            if (df <= maxDfAllowed) matchedDistinctiveCount += 1;
            if (df <= ultraRareMaxDf) matchedUltraRareCount += 1;
            if (df < matchedMinDf) matchedMinDf = df;

            const w = this.conceptIdf[cid];
            matchedIdfSum += w;
            dotProduct += w * w;

            // Count exact term frequency in this verse for BM25
            let tf = 1;
            for (let f = i + 1; f < vLen; f++) {
              if (ids[f] === cid) tf += 1;
            }
            const bIdf = this.conceptBm25Idf[cid] ?? w;
            bm25Raw += (bIdf * (tf * (BM25_K1 + 1))) / (tf + BM25_K1 * dlNorm);
          }
        }

        if (i + 1 < vLen && ids[i] !== ids[i + 1]) {
          verseBigramCount += 1;
          if (queryBigrams.has(packBigram(ids[i], ids[i + 1]))) {
            matchedBigramCount += 1;
            dotProduct += BIGRAM_WEIGHT * BIGRAM_WEIGHT;
          }
        }
      }

      if (matchedConceptCount === 0) continue;

      let exactPhraseHit = false;
      if (checkExactPhrase && matchedConceptCount >= 2) {
        const normVerse = normalizePhraseText(entry.rawText);
        if (` ${normVerse} `.includes(` ${normQueryPhrase} `)) {
          exactPhraseHit = true;
        }
      }

      // Rarity-aware minimum concept guard:
      // 1) Ultra-rare concept (<= 0.05% verse frequency, e.g. "schoolmaster") passes alone on focused queries
      // 2) Exact biblical phrase match with >= 1 distinctive concept (e.g. "hill of the lord") passes at 2 concepts
      // 3) Standard non-rare paraphrases keep strict 2-3 concept discipline so ordinary speech stays silent
      const ultraRareFocusedHit =
        matchedUltraRareCount >= 1 && (queryUnique.size <= 3 || matchedIdfSum / Math.max(0.001, queryTotalIdf) >= 0.45);
      const exactShortPhraseHit =
        exactPhraseHit && matchedConceptCount >= 2 && matchedDistinctiveCount >= 1 && queryUnique.size <= 4;

      if (!ultraRareFocusedHit && !exactShortPhraseHit) {
        const minConceptsRequired = uniqueVerseConceptCount <= 4 ? 2 : 3;
        if (matchedConceptCount < minConceptsRequired) continue;
        if (matchedConceptCount === 2 && (matchedBigramCount < 1 || uniqueVerseConceptCount > 3)) {
          continue;
        }
      }

      const cosineScore = Math.min(1, dotProduct / (queryNorm * entry.vectorNorm));
      const bm25Score =
        maxIdealBm25 > 0
          ? Math.min(1, bm25Raw / Math.max(2.5, maxIdealBm25 * 0.92))
          : 0;
      const verseCoverage = Math.min(1, matchedIdfSum / entry.totalIdf);
      const queryCoverage = Math.min(1, matchedIdfSum / Math.max(0.001, queryTotalIdf));
      const bigramScore =
        verseBigramCount > 0
          ? Math.min(1, matchedBigramCount / Math.min(verseBigramCount, Math.max(1, queryBigrams.size)))
          : 0;
      const orderScore = computeOrderedRatio(queryIds, ids);

      if (!ultraRareFocusedHit && !exactShortPhraseHit && verseCoverage < 0.36 && queryCoverage < 0.45) {
        continue;
      }

      const f1Coverage =
        verseCoverage + queryCoverage > 0
          ? (2 * verseCoverage * queryCoverage) / (verseCoverage + queryCoverage)
          : 0;
      const clauseCoverage = Math.max(
        f1Coverage,
        Math.min(verseCoverage * 1.15, queryCoverage * 0.95)
      );

      // Rarity boost: ultra-rare lexical hits (e.g. "schoolmaster" df=2/124k) survive verse-length dilution
      let rarityBoost = 0;
      if (ultraRareFocusedHit && queryCoverage >= 0.55) {
        const rarityStrength = Math.max(0, 1 - matchedMinDf / ultraRareMaxDf); // ~0.97 for df=2
        rarityBoost = (0.34 + 0.16 * rarityStrength) * queryCoverage;
      } else if (exactShortPhraseHit && queryCoverage >= 0.7) {
        // Exact multi-word biblical phrase (e.g. "hill of the lord" in Psalm 24:3)
        rarityBoost = 0.24 * queryCoverage + (verseCoverage >= 0.28 ? 0.08 : 0);
      }

      // Blended hybrid score: TF-IDF Vector Cosine + Lexical BM25 + Clause Coverage
      // + Elevated Concept-Level Order-of-Appearance (18% weight) + Bigram + Rarity
      let rawConfidence =
        cosineScore * 0.28 +
        bm25Score * 0.22 +
        clauseCoverage * 0.22 +
        orderScore * 0.18 +
        bigramScore * 0.10 +
        rarityBoost;

      if (exactPhraseHit && matchedConceptCount >= 2) {
        rawConfidence += 0.12;
      }

      // Strong concept-level order-of-appearance coherence boost over few paraphrased keywords
      // (e.g. "the lord is my pastor I will not lack" -> Psalm 23:1 even with different wording)
      if (
        matchedConceptCount >= 4 &&
        orderScore >= 0.85 &&
        matchedDistinctiveCount >= 2 &&
        queryCoverage >= 0.5
      ) {
        rawConfidence += 0.15;
      } else if (
        matchedConceptCount >= 3 &&
        orderScore >= 0.85 &&
        matchedDistinctiveCount >= 2 &&
        queryCoverage >= 0.55 &&
        verseCoverage >= 0.36
      ) {
        rawConfidence += 0.11;
      } else if (matchedConceptCount >= 3 && matchedBigramCount >= 1 && verseCoverage >= 0.55) {
        rawConfidence += 0.08;
      } else if (
        matchedConceptCount === 2 &&
        matchedBigramCount >= 1 &&
        verseCoverage >= 0.85 &&
        queryCoverage >= 0.85
      ) {
        rawConfidence += 0.06;
      }

      if (
        !ultraRareFocusedHit &&
        !exactPhraseHit &&
        matchedConceptCount <= 3 &&
        matchedBigramCount === 0 &&
        uniqueVerseConceptCount >= 9
      ) {
        rawConfidence -= 0.12;
      }

      const book = this.bookNames[entry.bookIdx];
      const trCode = this.translationCodes[entry.translationIdx];
      const prefTieBreak = prefUpper && trCode === prefUpper ? 0.005 : 0;
      const confidence = Math.max(0, Math.min(0.99, rawConfidence + prefTieBreak));

      candidates.push({
        vIdx,
        canonicalKey: `${entry.bookIdx}:${entry.chapter}:${entry.verse}`,
        candidate: {
          book,
          chapter: entry.chapter,
          verseStart: entry.verse,
          verseEnd: entry.verse,
          matchedTranslation: trCode,
          confidence,
          cosineScore,
          bm25Score,
          bigramScore,
          verseCoverage,
          orderScore,
          exactPhraseHit,
          rarityBoost,
        },
      });
    }

    if (candidates.length === 0) return { match: null, nearMisses: [] };

    // Multi-translation consensus: if the same canonical verse matches across multiple translations
    // (e.g. Psalm 24:3 matches "hill of the lord" in both KJV & BBE), grant a small tie-breaking boost.
    const canonicalHitCounts = new Map<string, number>();
    for (const c of candidates) {
      canonicalHitCounts.set(c.canonicalKey, (canonicalHitCounts.get(c.canonicalKey) ?? 0) + 1);
    }
    for (const c of candidates) {
      const count = canonicalHitCounts.get(c.canonicalKey) ?? 1;
      if (count >= 2 && (c.candidate.exactPhraseHit || c.candidate.rarityBoost > 0)) {
        c.candidate.confidence = Math.min(0.99, c.candidate.confidence + 0.03);
      }
    }

    candidates.sort((a, b) => b.candidate.confidence - a.candidate.confidence);

    // Adjacent introducing-verse tie-breaker for single ultra-rare word queries
    // (e.g. "schoolmaster" appears in Galatians 3:24 and 3:25 — prefer introducing verse 3:24)
    let best = candidates[0];
    if (queryUnique.size === 1 && ultraRareQueryTerms === 1 && candidates.length > 1) {
      const bestEntryTmp = this.verses[best.vIdx];
      const earlierAdjacent = candidates.find((c) => {
        const e = this.verses[c.vIdx];
        return (
          e.bookIdx === bestEntryTmp.bookIdx &&
          e.chapter === bestEntryTmp.chapter &&
          e.verse === bestEntryTmp.verse - 1 &&
          best.candidate.confidence - c.candidate.confidence < 0.08
        );
      });
      if (earlierAdjacent) {
        best = earlierAdjacent;
      }
    }

    const bestEntry = this.verses[best.vIdx];

    // Canonical ambiguity margin (ignoring other translations of same verse & adjacent verses)
    const runnerUp = candidates.find((c) => {
      if (c.canonicalKey === best.canonicalKey) return false;
      const e = this.verses[c.vIdx];
      if (
        e.bookIdx === bestEntry.bookIdx &&
        e.chapter === bestEntry.chapter &&
        Math.abs(e.verse - bestEntry.verse) <= 1
      ) {
        return false;
      }
      return true;
    });

    let finalConf = best.candidate.confidence;
    if (runnerUp) {
      const margin = best.candidate.confidence - runnerUp.candidate.confidence;
      if (margin < 0.03 && best.candidate.cosineScore < 0.72 && !best.candidate.exactPhraseHit) {
        finalConf -= 0.08;
      }
    }

    if (finalConf < confidenceThreshold) {
      const nearMisses: PassB2NearMiss[] = [];
      const seen = new Set<string>();
      for (const c of candidates) {
        if (seen.has(c.canonicalKey)) continue;
        seen.add(c.canonicalKey);
        nearMisses.push({
          reference: formatReferenceLabel(
            c.candidate.book,
            c.candidate.chapter,
            c.candidate.verseStart,
            c.candidate.verseEnd
          ),
          translation: c.candidate.matchedTranslation,
          confidence: c.candidate.confidence,
          cosineScore: c.candidate.cosineScore,
          bm25Score: c.candidate.bm25Score,
          bigramScore: c.candidate.bigramScore,
          verseCoverage: c.candidate.verseCoverage,
          orderScore: c.candidate.orderScore,
          exactPhraseHit: c.candidate.exactPhraseHit,
          rarityBoost: c.candidate.rarityBoost,
        });
        if (nearMisses.length >= 3) break;
      }
      return { match: null, nearMisses };
    }

    // O(1) adjacent multi-verse span check (both backward v-1 and forward v+1, e.g. Psalm 23:1-2).
    const bestConceptSet = new Set<number>(bestEntry.conceptIds);
    const residualQueryUnique = new Set<number>();
    for (const cid of queryUnique) {
      if (!bestConceptSet.has(cid)) residualQueryUnique.add(cid);
    }

    const adjacentMatches = (adjIdx: number, expectedVerse: number): boolean => {
      if (residualQueryUnique.size < 2 || adjIdx < 0 || adjIdx >= this.verses.length) return false;
      const adj = this.verses[adjIdx];
      if (
        adj.translationIdx !== bestEntry.translationIdx ||
        adj.bookIdx !== bestEntry.bookIdx ||
        adj.chapter !== bestEntry.chapter ||
        adj.verse !== expectedVerse
      ) {
        return false;
      }
      let adjUniqueCount = 0;
      let adjNewMatched = 0;
      let adjNewIdf = 0;
      const aIds = adj.conceptIds;
      for (let i = 0; i < aIds.length; i++) {
        const cid = aIds[i];
        let seen = false;
        for (let p = 0; p < i; p++) {
          if (aIds[p] === cid) {
            seen = true;
            break;
          }
        }
        if (!seen) {
          adjUniqueCount += 1;
          if (residualQueryUnique.has(cid)) {
            adjNewMatched += 1;
            adjNewIdf += this.conceptIdf[cid];
          }
        }
      }
      const adjNewCov = adjNewIdf / adj.totalIdf;
      const minAdj = adjUniqueCount <= 3 ? 2 : 3;
      return adjNewMatched >= minAdj && adjNewCov >= 0.42;
    };

    let verseStart = bestEntry.verse;
    let verseEnd = bestEntry.verse;
    if (adjacentMatches(best.vIdx - 1, bestEntry.verse - 1)) {
      verseStart = bestEntry.verse - 1;
    }
    if (adjacentMatches(best.vIdx + 1, bestEntry.verse + 1)) {
      verseEnd = bestEntry.verse + 1;
    }

    return {
      match: {
        ...best.candidate,
        verseStart,
        verseEnd,
        confidence: Number(Math.max(0, Math.min(0.99, finalConf)).toFixed(3)),
      },
      nearMisses: [],
    };
  }

  /**
   * Book-boosted concept-normalized Scripture Browser search:
   * - Does NOT filter out other books; ranks matches in `preferredBook` first, then the rest of the Bible below.
   * - Uses concept-normalized matching (synonyms & archaic forms like pastor↔shepherd, tutor↔schoolmaster,
   *   charity↔love, strengtheneth↔empowers) combined with exact phrase/substring matching and order-of-appearance.
   */
  searchVersesConceptBoosted(
    query: string,
    options: {
      preferredBook?: string;
      translationCode?: string;
      searchAllTranslations?: boolean;
      limit?: number;
    } = {}
  ): ConceptScriptureSearchHit[] {
    const cleanQuery = query.trim();
    if (cleanQuery.length < 2) return [];

    if (this.verses.length === 0) {
      if (bibleStore.getLoadedTranslationsSnapshot().length === 0) return [];
      this.buildIndexSync();
      if (this.verses.length === 0) return [];
    }

    const limit = options.limit ?? 40;
    const prefBookLower = options.preferredBook?.trim().toLowerCase() ?? "";
    const prefTrUpper = options.translationCode?.toUpperCase() ?? "KJV";
    const normQuery = normalizePhraseText(cleanQuery);
    const queryConcepts = extractSemanticConcepts(cleanQuery);
    const queryIds: number[] = [];
    const queryUnique = new Set<number>();

    for (const c of queryConcepts) {
      const cid = this.conceptToId.get(c);
      if (cid !== undefined) {
        queryIds.push(cid);
        queryUnique.add(cid);
      }
    }

    const candidateIndices = new Set<number>();

    // 1. Gather concept-normalized posting candidates (synonyms & archaic forms included)
    for (const cid of queryUnique) {
      const posting = this.postings[cid];
      if (!posting) continue;
      for (let i = 0; i < posting.length; i++) {
        candidateIndices.add(posting[i]);
      }
    }

    // 2. Fallback raw substring scan if query had no indexed concepts (e.g. proper name / short word)
    if (candidateIndices.size === 0 && normQuery.length >= 2) {
      for (let i = 0; i < this.verses.length; i++) {
        if (this.verses[i].rawText.toLowerCase().includes(normQuery)) {
          candidateIndices.add(i);
          if (candidateIndices.size >= 400) break;
        }
      }
    }

    if (candidateIndices.size === 0) return [];

    // Deduplicate by canonical book:chapter:verse (keeping active translation when available,
    // or best-scoring translation when searching across all translations)
    const bestByCanonical = new Map<string, ConceptScriptureSearchHit>();

    for (const vIdx of candidateIndices) {
      const entry = this.verses[vIdx];
      const trCode = this.translationCodes[entry.translationIdx];
      const isPreferredTr = trCode === prefTrUpper;

      // If single-translation mode, prefer active translation but still allow cross-translation hits
      // at a slight tie-break discount so rare terms like "schoolmaster" work regardless of active Bible
      const bookName = this.bookNames[entry.bookIdx];
      const inPreferredBook = Boolean(prefBookLower && bookName.toLowerCase() === prefBookLower);

      const normVerse = normalizePhraseText(entry.rawText);
      const exactPhrase = normQuery.length >= 2 && ` ${normVerse} `.includes(` ${normQuery} `);
      const exactSubstr = !exactPhrase && normQuery.length >= 3 && normVerse.includes(normQuery);

      let matchedConcepts = 0;
      let bm25Raw = 0;
      const dlNorm = 1 - BM25_B + BM25_B * (entry.conceptIds.length / this.avgVerseConceptLen);

      for (const cid of queryUnique) {
        let tf = 0;
        for (let k = 0; k < entry.conceptIds.length; k++) {
          if (entry.conceptIds[k] === cid) tf += 1;
        }
        if (tf > 0) {
          matchedConcepts += 1;
          const bIdf = this.conceptBm25Idf[cid] ?? this.conceptIdf[cid] ?? 1;
          bm25Raw += (bIdf * (tf * (BM25_K1 + 1))) / (tf + BM25_K1 * dlNorm);
        }
      }

      if (!exactPhrase && !exactSubstr && matchedConcepts === 0) continue;

      const queryCov = queryUnique.size > 0 ? matchedConcepts / queryUnique.size : 0;
      // For multi-concept browser queries, require at least half the concepts (or exact phrase)
      if (!exactPhrase && queryUnique.size >= 2 && queryCov < 0.5) continue;

      const orderScore = queryIds.length >= 2 ? computeOrderedRatio(queryIds, entry.conceptIds) : 1;
      const matchedByConcept = !exactPhrase && !exactSubstr && matchedConcepts > 0;

      let score = bm25Raw + queryCov * 4.0 + orderScore * 2.5;
      if (exactPhrase) score += 8.0;
      else if (exactSubstr) score += 3.0;
      if (isPreferredTr) score += 1.5;

      // If not searching all translations and this isn't the active translation, still keep it as
      // a concept-normalized match only if it's a strong hit (e.g. exact phrase or all concepts match)
      if (!options.searchAllTranslations && !isPreferredTr && !exactPhrase && queryCov < 1) {
        continue;
      }

      const canonicalKey = `${entry.bookIdx}:${entry.chapter}:${entry.verse}`;
      const existing = bestByCanonical.get(canonicalKey);
      if (!existing || score > existing.score) {
        bestByCanonical.set(canonicalKey, {
          book: bookName,
          chapter: entry.chapter,
          verse: entry.verse,
          translation: trCode,
          text: entry.rawText,
          score,
          inPreferredBook,
          matchedByConcept,
        });
      }
    }

    const hits = Array.from(bestByCanonical.values());
    hits.sort((a, b) => {
      // Amendment: selected book ALWAYS ranks above the rest of the Bible
      if (a.inPreferredBook !== b.inPreferredBook) {
        return a.inPreferredBook ? -1 : 1;
      }
      // For closely-scored hits in the same book & chapter (e.g. Galatians 3:24 vs 3:25 for "schoolmaster"),
      // preserve natural reading order so the introducing verse always leads.
      if (a.book === b.book && a.chapter === b.chapter && Math.abs(b.score - a.score) < 1.2) {
        return a.verse - b.verse;
      }
      if (Math.abs(b.score - a.score) > 0.001) {
        return b.score - a.score;
      }
      if (a.book !== b.book) return a.book.localeCompare(b.book);
      if (a.chapter !== b.chapter) return a.chapter - b.chapter;
      return a.verse - b.verse;
    });

    return hits.slice(0, limit);
  }
}

export const passB2SemanticIndex = new PassB2SemanticIndex();

/**
 * Clean Module 1 Detection Interface for Pass B2 (Offline Local Semantic & Paraphrase Search).
 * Runs 100% offline in milliseconds across every installed translation in `bibleStore`.
 */
export async function detectScripturePassB2(
  options: PassB2Options
): Promise<VerseDetectionEvent | null> {
  const windowText = options.transcriptWindow.trim();
  if (windowText.length < 4) return null;

  const match = passB2SemanticIndex.searchBestMatch(options);
  if (!match) return null;

  return {
    id: crypto.randomUUID(),
    book: match.book,
    chapter: match.chapter,
    verseStart: match.verseStart,
    verseEnd: match.verseEnd,
    referenceLabel: formatReferenceLabel(
      match.book,
      match.chapter,
      match.verseStart,
      match.verseEnd
    ),
    pass: "pass_b2_semantic",
    confidence: match.confidence,
    transcriptSnippet: windowText.slice(-180),
    matchedTranslation: match.matchedTranslation,
    detectedAt: new Date().toISOString(),
  };
}

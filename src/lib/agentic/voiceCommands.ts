import { VoiceCommandAction } from "../../types/domain";

/**
 * Module 3 — Toggleable Voice Commands Parser (OFF by default).
 * Rides Module 1's transcript stream with strict, constrained phrases and a cooldown
 * so ordinary preaching never accidentally clears or advances the screen.
 */

const TRANSLATION_PHRASE_MAP: Record<string, string> = {
  kjv: "KJV",
  "king james": "KJV",
  asv: "ASV",
  "american standard": "ASV",
  bbe: "BBE",
  "basic english": "BBE",
  web: "WEB",
  "world english": "WEB",
  niv: "NIV",
  nlt: "NLT",
  "new living": "NLT",
  amp: "AMP",
  amplified: "AMP",
  msg: "MSG",
  message: "MSG",
  tpt: "TPT",
  passion: "TPT",
  erv: "ERV",
  "easy to read": "ERV",
  nkjv: "NKJV",
  esv: "ESV",
  nasb: "NASB",
  net: "NET",
  hausa: "HAU",
  yoruba: "YOR",
  igbo: "IGB",
  pidgin: "PCM",
};

export interface VoiceCommandMatch {
  action: VoiceCommandAction;
  label: string;
  matchedPhrase: string;
}

export function parseVoiceCommand(
  transcript: string,
  requireWakePhrase = false
): VoiceCommandMatch | null {
  const clean = transcript
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!clean) return null;

  let commandText = clean;
  if (requireWakePhrase) {
    // Wake phrase must immediately precede the command (<= 5 words after wake) so casual
    // preaching mentioning "Jewel City" earlier in a sentence can NEVER trigger a booth action.
    const wakeMatch = /\b(?:booth command|booth|operator|jewel city)\s+([a-z0-9]+(?:\s+[a-z0-9]+){0,4})$/.exec(
      clean
    );
    if (!wakeMatch) return null;
    commandText = wakeMatch[1].trim();
  }

  // Translation switch:
  // - "switch to Hausa", "change translation to KJV"
  // - Pewbeam-style natural commands: "give me KJV", "use King James", "NLT please", "KJV please"
  const switchRegex = requireWakePhrase
    ? /^(?:(?:switch|change)(?:\s+translation)?\s+to|give\s+me|use)\s+([a-z\s]{2,20})$/
    : /\b(?:(?:switch|change)(?:\s+translation)?\s+to|give\s+me|use)\s+([a-z\s]{2,20})$/;
  const switchMatch = switchRegex.exec(commandText);
  if (switchMatch) {
    const rawTarget = switchMatch[1].trim();
    // Exact phrase match only — prevents "network" -> NET, "passionate" -> TPT, "websites" -> WEB
    if (rawTarget in TRANSLATION_PHRASE_MAP) {
      const code = TRANSLATION_PHRASE_MAP[rawTarget];
      return {
        action: { type: "switch_translation", code },
        label: `Switch Bible → ${code}`,
        matchedPhrase: switchMatch[0],
      };
    }
  }

  const pleaseRegex = requireWakePhrase
    ? /^([a-z\s]{2,20})\s+please$/
    : /\b([a-z\s]{2,20})\s+please$/;
  const pleaseMatch = pleaseRegex.exec(commandText);
  if (pleaseMatch) {
    const rawTarget = pleaseMatch[1].trim();
    if (rawTarget in TRANSLATION_PHRASE_MAP) {
      const code = TRANSLATION_PHRASE_MAP[rawTarget];
      return {
        action: { type: "switch_translation", code },
        label: `Switch Bible → ${code}`,
        matchedPhrase: pleaseMatch[0],
      };
    }
  }

  const cycleRegex = requireWakePhrase
    ? /^(?:switch|next)\s+translation$/
    : /\b(?:switch|next)\s+translation\s*$/;
  if (cycleRegex.test(commandText)) {
    return {
      action: { type: "switch_translation" },
      label: "Cycle Bible Translation",
      matchedPhrase: "switch translation",
    };
  }

  // Strict constrained commands: anchored ^...$ when wake phrase is required, end-anchored otherwise.
  // Removed ambiguous "go back" to prevent sermon phrases ("never go back") from stepping slides.
  const anchor = (pattern: string) =>
    requireWakePhrase ? new RegExp(`^(?:${pattern})$`) : new RegExp(`\\b(?:${pattern})\\s*$`);

  if (anchor("next\\s+slide|next\\s+verse").test(commandText)) {
    return { action: { type: "next" }, label: "Next Slide / Verse", matchedPhrase: commandText };
  }
  if (anchor("previous\\s+slide|previous\\s+verse|back\\s+slide").test(commandText)) {
    return { action: { type: "prev" }, label: "Previous Slide / Verse", matchedPhrase: commandText };
  }
  if (anchor("clear\\s+screen|clear\\s+text").test(commandText)) {
    return { action: { type: "clear" }, label: "Clear Text", matchedPhrase: commandText };
  }
  if (anchor("black\\s+screen|blank\\s+screen").test(commandText)) {
    return { action: { type: "black" }, label: "Black Screen", matchedPhrase: commandText };
  }
  if (anchor("show\\s+logo|church\\s+logo").test(commandText)) {
    return { action: { type: "logo" }, label: "Church Logo", matchedPhrase: commandText };
  }
  if (anchor("go\\s+live|show\\s+screen|resume\\s+screen").test(commandText)) {
    return { action: { type: "live" }, label: "Resume Live", matchedPhrase: commandText };
  }

  return null;
}

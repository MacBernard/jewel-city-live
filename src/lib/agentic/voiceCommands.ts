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
    const wakeMatch = /\b(?:jewel city|media|booth)\s+(.+)$/.exec(clean);
    if (!wakeMatch) return null;
    commandText = wakeMatch[1].trim();
  }

  // Translation switch: "switch to Hausa", "switch translation to KJV", "switch translation"
  const switchMatch = /\b(?:switch|change)(?:\s+translation)?\s+to\s+([a-z\s]{2,20})$/.exec(
    commandText
  );
  if (switchMatch) {
    const rawTarget = switchMatch[1].trim();
    for (const [phrase, code] of Object.entries(TRANSLATION_PHRASE_MAP)) {
      if (rawTarget === phrase || rawTarget.startsWith(phrase)) {
        return {
          action: { type: "switch_translation", code },
          label: `Switch Bible → ${code}`,
          matchedPhrase: switchMatch[0],
        };
      }
    }
  }
  if (/\b(?:switch|next)\s+translation\b/.test(commandText)) {
    return {
      action: { type: "switch_translation" },
      label: "Cycle Bible Translation",
      matchedPhrase: "switch translation",
    };
  }

  // Strict constrained commands (matched at end of utterance to reduce false positives)
  if (/\b(?:next\s+slide|next\s+verse)\s*$/.test(commandText)) {
    return { action: { type: "next" }, label: "Next Slide / Verse", matchedPhrase: commandText };
  }
  if (/\b(?:previous\s+slide|previous\s+verse|go\s+back|back\s+slide)\s*$/.test(commandText)) {
    return { action: { type: "prev" }, label: "Previous Slide / Verse", matchedPhrase: commandText };
  }
  if (/\b(?:clear\s+screen|clear\s+text)\s*$/.test(commandText)) {
    return { action: { type: "clear" }, label: "Clear Text", matchedPhrase: commandText };
  }
  if (/\b(?:black\s+screen|blank\s+screen)\s*$/.test(commandText)) {
    return { action: { type: "black" }, label: "Black Screen", matchedPhrase: commandText };
  }
  if (/\b(?:show\s+logo|church\s+logo)\s*$/.test(commandText)) {
    return { action: { type: "logo" }, label: "Church Logo", matchedPhrase: commandText };
  }
  if (/\b(?:go\s+live|show\s+screen|resume\s+screen)\s*$/.test(commandText)) {
    return { action: { type: "live" }, label: "Resume Live", matchedPhrase: commandText };
  }

  return null;
}

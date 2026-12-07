export type SttEngineId = "offline_whisper" | "online_deepgram" | "online_gemini";
export type ConfirmMode = "operator_confirm" | "auto_project";
export type WhisperModelId = "tiny.en" | "base.en" | "small.en" | "medium.en";

export interface PipelineSettings {
  sttMode: SttEngineId;
  confirmMode: ConfirmMode;
  whisperModel: WhisperModelId;
  passB2Enabled: boolean; // Offline local semantic & paraphrase search (PRD v1.7)
  passB2ConfidenceThreshold: number; // default 0.76 ("silence discipline")
  passBEnabled: boolean;
  passBConfidenceThreshold: number; // default 0.78 ("silence discipline")
  autoProjectThreshold: number; // default 0.90
  selectedAudioDeviceId: string;
  inputGain: number; // 0.2 to 3.0
  geminiApiKey: string;
  deepgramApiKey: string;
}

const STORAGE_KEY = "jcl_v1_pipeline_settings";

export const DEFAULT_PIPELINE_SETTINGS: PipelineSettings = {
  sttMode: "offline_whisper",
  confirmMode: "operator_confirm",
  whisperModel: "base.en",
  passB2Enabled: true,
  passB2ConfidenceThreshold: 0.76,
  passBEnabled: true,
  passBConfidenceThreshold: 0.78,
  autoProjectThreshold: 0.9,
  selectedAudioDeviceId: "",
  inputGain: 1.0,
  geminiApiKey: "",
  deepgramApiKey: "",
};

export function loadPipelineSettings(): PipelineSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PIPELINE_SETTINGS };
    return { ...DEFAULT_PIPELINE_SETTINGS, ...(JSON.parse(raw) as Partial<PipelineSettings>) };
  } catch {
    return { ...DEFAULT_PIPELINE_SETTINGS };
  }
}

export function savePipelineSettings(settings: PipelineSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // ignore quota issues
  }
}

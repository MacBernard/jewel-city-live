import React, { useEffect, useState } from "react";
import {
  Activity,
  Check,
  Cpu,
  Download,
  KeyRound,
  Play,
  RefreshCw,
  Save,
  Sliders,
  Sparkles,
} from "lucide-react";
import { AuditLogEntry } from "../types/domain";
import {
  AudioInputDeviceOption,
  AudioSignalTelemetry,
  describeSignalHealth,
  listBrowserAudioInputs,
} from "../lib/pipeline/audioCapture";
import {
  ApiKeyValidationResult,
  isPassBArmed,
} from "../lib/pipeline/apiKeyValidator";
import {
  PassB2IndexStats,
  passB2SemanticIndex,
} from "../lib/pipeline/passB2Semantic";
import {
  isTauriRuntime,
  ModelDownloadProgress,
  tauriListAudioDevices,
  tauriWhisperDownloadModel,
  tauriWhisperListModels,
  WhisperModelStatus,
} from "../lib/tauriBridge";
import {
  ConfirmMode,
  PipelineSettings,
  SttEngineId,
  WhisperModelId,
} from "../lib/pipeline/pipelineSettings";

interface PipelinePanelProps {
  settings: PipelineSettings;
  onUpdateSettings: (next: PipelineSettings) => void;
  geminiValidation: ApiKeyValidationResult;
  deepgramValidation: ApiKeyValidationResult;
  onSaveAndValidateGeminiKey: (key: string) => Promise<ApiKeyValidationResult>;
  onSaveAndValidateDeepgramKey: (key: string) => Promise<ApiKeyValidationResult>;
  statusMessage: string;
  activeEngineLabel: string;
  telemetry: AudioSignalTelemetry;
  auditLog: AuditLogEntry[];
  onSimulateTranscript: (text: string) => void;
  evaluationWindowText?: string;
  onClearEvaluationWindow?: () => void;
  whisperModels?: WhisperModelStatus[];
  downloadingModelId?: WhisperModelId | null;
  downloadProgress?: ModelDownloadProgress | null;
  onDownloadWhisperModel?: (modelId: WhisperModelId) => Promise<void>;
  isListening?: boolean;
}

/**
 * Center AI Pipeline Tab — Configuration & Calibration Only.
 * Live monitoring (scrolling transcript, incoming scripture detection cards, Listen toggle,
 * and engine status) lives permanently in the right-hand docked LIVE TRANSCRIPTION panel.
 */
export const PipelinePanel: React.FC<PipelinePanelProps> = ({
  settings,
  onUpdateSettings,
  geminiValidation,
  deepgramValidation,
  onSaveAndValidateGeminiKey,
  onSaveAndValidateDeepgramKey,
  statusMessage,
  activeEngineLabel,
  telemetry,
  auditLog,
  onSimulateTranscript,
  evaluationWindowText = "",
  onClearEvaluationWindow,
  whisperModels: sharedWhisperModels,
  downloadingModelId: sharedDownloadingModelId,
  downloadProgress: sharedDownloadProgress,
  onDownloadWhisperModel,
  isListening = false,
}) => {
  const [devices, setDevices] = useState<AudioInputDeviceOption[]>([]);
  const [localWhisperModels, setLocalWhisperModels] = useState<WhisperModelStatus[]>([]);
  const [localDownloadingModel, setLocalDownloadingModel] = useState<string | null>(null);
  const [modelNotice, setModelNotice] = useState<string | null>(null);
  const whisperModels = sharedWhisperModels ?? localWhisperModels;
  const downloadingModel =
    sharedDownloadingModelId !== undefined ? sharedDownloadingModelId : localDownloadingModel;
  const downloadProgress = sharedDownloadProgress ?? null;
  const [geminiDraft, setGeminiDraft] = useState(settings.geminiApiKey);
  const [deepgramDraft, setDeepgramDraft] = useState(settings.deepgramApiKey);
  const [geminiSaved, setGeminiSaved] = useState(false);
  const [deepgramSaved, setDeepgramSaved] = useState(false);
  const [b2Stats, setB2Stats] = useState<PassB2IndexStats>(() => passB2SemanticIndex.getStats());

  useEffect(() => {
    setGeminiDraft(settings.geminiApiKey);
  }, [settings.geminiApiKey]);

  useEffect(() => {
    setDeepgramDraft(settings.deepgramApiKey);
  }, [settings.deepgramApiKey]);
  const [simInput, setSimInput] = useState(
    "The Lord is my shepherd I shall not want he makes me lie down in green pastures"
  );

  const refreshDevices = async () => {
    if (isTauriRuntime()) {
      const nativeDevs = await tauriListAudioDevices();
      if (nativeDevs.length > 0) {
        setDevices(
          nativeDevs.map((d) => ({
            id: d.name,
            label: `${d.name}${d.is_default ? " (Default)" : ""} • ${(d.sample_rate / 1000).toFixed(1)}kHz`,
          }))
        );
        return;
      }
    }
    const found = await listBrowserAudioInputs();
    setDevices(found);
  };

  const refreshWhisperModels = async () => {
    if (sharedWhisperModels) return;
    const list = await tauriWhisperListModels();
    setLocalWhisperModels(list);
  };

  useEffect(() => {
    void refreshDevices();
    void refreshWhisperModels();
    setB2Stats(passB2SemanticIndex.getStats());
    const unsub = passB2SemanticIndex.onStatsChange(setB2Stats);
    void passB2SemanticIndex.ensureIndexed();
    return unsub;
  }, []);

  const selectedModelInfo = whisperModels.find((m) => m.id === settings.whisperModel);

  const handleDownloadWhisperModel = async () => {
    const targetModel = settings.whisperModel;
    if (onDownloadWhisperModel) {
      await onDownloadWhisperModel(targetModel);
      return;
    }
    setLocalDownloadingModel(targetModel);
    setModelNotice(`Downloading ggml-${targetModel}.bin into Data Library\\models\\...`);
    try {
      const installed = await tauriWhisperDownloadModel(targetModel);
      setModelNotice(`Installed ${installed.filename} — offline whisper.cpp is ready!`);
      await refreshWhisperModels();
    } catch (err) {
      setModelNotice(err instanceof Error ? err.message : "Failed to download Whisper model.");
    } finally {
      setLocalDownloadingModel(null);
    }
  };

  const meterPercent = Math.max(0, Math.min(100, Math.round(((telemetry.rmsDb + 60) / 60) * 100)));
  const signalHealth = describeSignalHealth(telemetry);

  const healthBadge = () => {
    switch (telemetry.status) {
      case "good":
        return "bg-emerald-950 text-emerald-300 border-emerald-700/60";
      case "clipping":
        return "bg-red-950 text-red-300 border-red-600/70 animate-pulse";
      case "below_gate":
      case "low":
        return "bg-amber-950 text-amber-300 border-amber-700/60";
      case "disconnected":
        return "bg-red-950 text-red-300 border-red-700/60";
      default:
        return "bg-neutral-900 text-neutral-400 border-neutral-800";
    }
  };

  const exportAuditCsv = () => {
    if (auditLog.length === 0) return;
    const header = "timestamp,reference,pass,confidence,latency_ms,action,transcript_snippet";
    const rows = auditLog.map((e) => {
      const safeSnippet = `"${e.transcriptSnippet.replace(/"/g, '""')}"`;
      return `${e.timestamp},"${e.reference}",${e.pass},${e.confidence.toFixed(2)},${e.latencyMs},${e.action},${safeSnippet}`;
    });
    const blob = new Blob([[header, ...rows].join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `jewel-city-live-audit-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="grid h-full grid-cols-12 gap-2.5 overflow-hidden">
      {/* LEFT: ENGINE, MIXER INPUT, WHISPER MODEL, THRESHOLDS & KEYS */}
      <div className="col-span-12 lg:col-span-7 flex flex-col gap-2 overflow-y-auto rounded-lg border border-neutral-800 bg-neutral-900/60 p-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-blue-300">
              <Activity className="h-3.5 w-3.5" />
              <span>AI Pipeline Configuration</span>
              <span className="rounded bg-neutral-800 px-1.5 py-0.2 text-[10px] font-normal text-neutral-300">
                {activeEngineLabel}
              </span>
            </div>
            <div className="truncate text-[10px] text-neutral-400">
              {statusMessage} • Live monitoring runs in the docked right-hand panel.
            </div>
          </div>
        </div>

        {/* Audio Input Device + Gain + Signal Health Calibration */}
        <div className="rounded-lg border border-neutral-800 bg-neutral-950/70 p-2 space-y-1.5">
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <div className="flex items-center gap-1.5 min-w-0 flex-1">
              <select
                value={settings.selectedAudioDeviceId}
                onChange={(e) =>
                  onUpdateSettings({ ...settings, selectedAudioDeviceId: e.target.value })
                }
                className="flex-1 truncate rounded border border-neutral-800 bg-neutral-900 px-2 py-1 text-[11px] text-neutral-200"
                title="Select direct feed from the hall's mixing desk (never a room mic)"
              >
                <option value="">Default Windows Mixer / Line-In</option>
                {devices.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => void refreshDevices()}
                title="Refresh audio devices"
                className="rounded border border-neutral-800 bg-neutral-900 p-1 text-neutral-400 hover:text-white"
              >
                <RefreshCw className="h-3 w-3" />
              </button>
            </div>
            <span
              className={`shrink-0 w-32 truncate text-center rounded border px-1.5 py-0.5 text-[10px] font-bold uppercase ${healthBadge()}`}
              title={signalHealth.hint ?? undefined}
            >
              {signalHealth.shortBadge}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-neutral-900 border border-neutral-800">
              <div
                className={`h-full transition-all duration-75 ${
                  telemetry.status === "clipping"
                    ? "bg-red-500"
                    : telemetry.status === "below_gate" || telemetry.status === "low"
                    ? "bg-amber-500"
                    : "bg-emerald-500"
                }`}
                style={{ width: `${meterPercent}%` }}
              />
            </div>
            <span className="w-16 text-right font-mono text-[10px] text-neutral-400">
              {telemetry.rmsDb.toFixed(0)} dBFS
            </span>
            <label
              title="Digital input gain (0.2x to 16.0x / up to +24 dB)"
              className="flex items-center gap-1 text-[10px] text-neutral-400"
            >
              <Sliders className="h-3 w-3" />
              <input
                type="range"
                min={0.2}
                max={16.0}
                step={0.2}
                value={settings.inputGain}
                onChange={(e) =>
                  onUpdateSettings({ ...settings, inputGain: Number(e.target.value) })
                }
                className="w-16 accent-blue-500"
              />
              <span className="w-9 text-right font-mono">{settings.inputGain.toFixed(1)}x</span>
            </label>
          </div>
          {/* Fixed-height single-line signal status slot — never mounts/unmounts so the setup panel never bounces */}
          <div
            title={signalHealth.hint ?? undefined}
            className={`h-4 leading-4 truncate text-[10px] ${
              !isListening
                ? "text-neutral-500"
                : telemetry.status === "clipping"
                ? "text-red-300"
                : signalHealth.hint
                ? "text-amber-300"
                : "text-emerald-400/90"
            }`}
          >
            {!isListening
              ? "Idle — click Listen to monitor live audio"
              : signalHealth.hint ??
                `Signal healthy (gate ${(telemetry.vadThresholdDb ?? -48).toFixed(0)} dBFS)`}
          </div>
        </div>

        {/* Engine, Whisper Model & Projection Gate */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 text-xs min-w-0">
          <label className="flex flex-col gap-0.5">
            <span className="text-[10px] text-neutral-400">STT Engine</span>
            <select
              value={settings.sttMode}
              onChange={(e) =>
                onUpdateSettings({ ...settings, sttMode: e.target.value as SttEngineId })
              }
              className="rounded border border-neutral-800 bg-neutral-950 px-1.5 py-1 text-[11px] text-neutral-200"
            >
              <option value="offline_whisper">Offline Whisper (No Connection)</option>
              <option value="online_deepgram">Deepgram Nova-3 (Primary)</option>
              <option value="online_gemini">Gemini Audio (Alternative)</option>
            </select>
          </label>

          <label className="flex flex-col gap-0.5">
            <span className="flex items-center justify-between text-[10px] text-neutral-400">
              <span>Whisper Model</span>
              {selectedModelInfo && (
                <span
                  className={
                    selectedModelInfo.installed ? "text-emerald-400 font-semibold" : "text-amber-300"
                  }
                >
                  {selectedModelInfo.installed ? "Installed" : `${selectedModelInfo.sizeMb} MB`}
                </span>
              )}
            </span>
            <div className="flex items-center gap-1">
              <select
                value={settings.whisperModel}
                disabled={downloadingModel !== null}
                onChange={(e) =>
                  onUpdateSettings({ ...settings, whisperModel: e.target.value as WhisperModelId })
                }
                title={
                  downloadingModel
                    ? `Model switching locked while downloading ${downloadingModel}`
                    : "Select Whisper model (auto-restarts worker if Listen is active)"
                }
                className="min-w-0 flex-1 rounded border border-neutral-800 bg-neutral-950 px-1.5 py-1 text-[11px] text-neutral-200 disabled:opacity-50"
              >
                <option value="tiny.en">tiny.en (CPU Fast)</option>
                <option value="base.en">base.en (Balanced)</option>
                <option value="small.en">small.en (GPU Best)</option>
                <option value="medium.en">medium.en (High Acc)</option>
              </select>
              {isTauriRuntime() && selectedModelInfo && !selectedModelInfo.installed && (
                <button
                  type="button"
                  disabled={downloadingModel !== null}
                  onClick={() => void handleDownloadWhisperModel()}
                  title={`Download ggml-${settings.whisperModel}.bin (${selectedModelInfo.sizeMb} MB)`}
                  className="shrink-0 rounded bg-blue-600 px-1.5 py-1 text-[10px] font-bold text-white hover:bg-blue-500 disabled:opacity-50"
                >
                  {downloadingModel ? "..." : "Get"}
                </button>
              )}
            </div>
          </label>

          <label className="flex flex-col gap-0.5">
            <span className="text-[10px] text-neutral-400">Projection Gate</span>
            <select
              value={settings.confirmMode}
              onChange={(e) =>
                onUpdateSettings({ ...settings, confirmMode: e.target.value as ConfirmMode })
              }
              className="rounded border border-neutral-800 bg-neutral-950 px-1.5 py-1 text-[11px] text-neutral-200"
            >
              <option value="operator_confirm">Confirm Card (Y/N)</option>
              <option value="auto_project">Auto-Project (&gt;=90%)</option>
            </select>
          </label>
        </div>

        {downloadProgress && downloadProgress.status === "downloading" && (
          <div className="rounded border border-blue-500/40 bg-blue-950/35 px-2.5 py-1.5 text-[10px] text-blue-100 space-y-1">
            <div className="flex items-center justify-between font-mono">
              <span>Downloading {downloadProgress.modelId}...</span>
              <span>
                {downloadProgress.downloadedMb.toFixed(1)} / {downloadProgress.totalMb.toFixed(0)} MB (
                {Math.round(downloadProgress.percent)}%)
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-neutral-900">
              <div
                className="h-full bg-blue-500 transition-all duration-150"
                style={{ width: `${Math.min(100, Math.round(downloadProgress.percent))}%` }}
              />
            </div>
          </div>
        )}

        {modelNotice && (
          <div className="rounded border border-blue-500/40 bg-blue-950/30 px-2 py-1 text-[10px] text-neutral-100">
            {modelNotice}
          </div>
        )}

        {/* Pass B2 Offline Semantic Vector Index (PRD v1.7) */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-cyan-800/50 bg-cyan-950/20 px-2.5 py-1.5 text-[11px]">
          <div className="flex flex-wrap items-center gap-1.5">
            <label className="flex items-center gap-1.5 text-neutral-100 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.passB2Enabled}
                onChange={(e) =>
                  onUpdateSettings({ ...settings, passB2Enabled: e.target.checked })
                }
                className="accent-cyan-400"
              />
              <Cpu className="h-3 w-3 text-cyan-300" />
              <span className="font-medium">Pass B2 Offline Semantic</span>
            </label>
            <span
              className={`rounded px-1.5 py-0.2 text-[9px] font-semibold ${
                !settings.passB2Enabled
                  ? "bg-neutral-800 text-neutral-400"
                  : b2Stats.status === "ready"
                  ? "bg-cyan-950 text-cyan-300 border border-cyan-700/60"
                  : "bg-amber-950 text-amber-300 border border-amber-700/50"
              }`}
              title={`Indexed translations: ${b2Stats.indexedTranslations.join(", ") || "none"} (${b2Stats.indexBuildMs}ms)`}
            >
              {!settings.passB2Enabled
                ? "OFF"
                : b2Stats.status === "ready"
                ? `READY • ${b2Stats.totalVersesIndexed.toLocaleString()} verses (${b2Stats.indexedTranslations.length} tr)`
                : b2Stats.status === "indexing"
                ? "INDEXING..."
                : "LOADING..."}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <label className="flex items-center gap-1 text-[10px] text-neutral-400">
              <span>Min Conf:</span>
              <input
                type="range"
                min={0.6}
                max={0.95}
                step={0.01}
                value={settings.passB2ConfidenceThreshold}
                onChange={(e) =>
                  onUpdateSettings({
                    ...settings,
                    passB2ConfidenceThreshold: Number(e.target.value),
                  })
                }
                className="w-14 accent-cyan-400"
              />
              <span className="font-mono text-neutral-200">
                {Math.round(settings.passB2ConfidenceThreshold * 100)}%
              </span>
            </label>
            <button
              type="button"
              onClick={() => void passB2SemanticIndex.ensureIndexed(true)}
              title="Rebuild local semantic vector index across all installed translations"
              className="rounded border border-cyan-800/60 bg-neutral-900 px-1.5 py-0.5 text-[10px] text-cyan-200 hover:bg-cyan-950/60"
            >
              Re-index
            </button>
          </div>
        </div>

        {/* Pass B Online Gemini Feature Flag + Thresholds (strict Bug 9 validation gate) */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-neutral-800 bg-neutral-950/60 px-2.5 py-1.5 text-[11px]">
          <label className="flex items-center gap-1.5 text-neutral-200 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.passBEnabled}
              onChange={(e) => onUpdateSettings({ ...settings, passBEnabled: e.target.checked })}
              className="accent-blue-500"
            />
            <Sparkles className="h-3 w-3 text-blue-400" />
            <span>Pass B Online Gemini</span>
            {(() => {
              const armed = isPassBArmed(
                settings.passBEnabled,
                settings.geminiApiKey,
                geminiValidation
              );
              const cls = !settings.passBEnabled
                ? "bg-neutral-800 text-neutral-400"
                : armed
                ? "bg-emerald-950 text-emerald-300 border border-emerald-700/50"
                : geminiValidation.status === "invalid"
                ? "bg-red-950 text-red-300 border border-red-700/50"
                : "bg-amber-950 text-amber-300 border border-amber-700/50";
              const txt = !settings.passBEnabled
                ? "OFF"
                : armed
                ? "ARMED"
                : !settings.geminiApiKey.trim()
                ? "SILENT (no key)"
                : geminiValidation.status === "validating"
                ? "VALIDATING..."
                : geminiValidation.status === "invalid"
                ? "INVALID KEY"
                : geminiValidation.status === "offline"
                ? "OFFLINE (unverified)"
                : "UNVERIFIED";
              return (
                <span className={`rounded px-1.5 py-0.2 text-[9px] font-semibold ${cls}`}>
                  {txt}
                </span>
              );
            })()}
          </label>

          <label className="flex items-center gap-1 text-[10px] text-neutral-400">
            <span>Pass B Min Conf:</span>
            <input
              type="range"
              min={0.65}
              max={0.95}
              step={0.01}
              value={settings.passBConfidenceThreshold}
              onChange={(e) =>
                onUpdateSettings({
                  ...settings,
                  passBConfidenceThreshold: Number(e.target.value),
                })
              }
              className="w-16 accent-blue-500"
            />
            <span className="font-mono text-neutral-200">
              {Math.round(settings.passBConfidenceThreshold * 100)}%
            </span>
          </label>
        </div>

        {/* Inline API Keys (Gemini & Deepgram) with explicit Save & Live Validation */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 rounded-lg border border-neutral-800 bg-neutral-950/70 p-2 text-[11px]">
          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between gap-1 text-[10px]">
              <span className="flex items-center gap-1 text-neutral-300 font-medium">
                <KeyRound className="h-3 w-3 text-blue-400" />
                Gemini API Key
              </span>
              <span className="flex items-center gap-1">
                {geminiSaved && (
                  <span className="inline-flex items-center gap-0.5 text-emerald-400">
                    <Check className="h-2.5 w-2.5" /> Saved
                  </span>
                )}
                {geminiValidation.status === "valid" && (
                  <span className="rounded bg-emerald-950 px-1 text-[9px] font-bold text-emerald-300">Valid</span>
                )}
                {geminiValidation.status === "invalid" && (
                  <span className="rounded bg-red-950 px-1 text-[9px] font-bold text-red-300">Invalid</span>
                )}
                {geminiValidation.status === "offline" && (
                  <span
                    title={geminiValidation.message}
                    className="rounded bg-amber-950 px-1 text-[9px] font-bold text-amber-300"
                  >
                    Not verified
                  </span>
                )}
              </span>
            </div>
            <div className="flex items-center gap-1">
              <input
                type="password"
                value={geminiDraft}
                onChange={(e) => setGeminiDraft(e.target.value)}
                onBlur={() => {
                  if (geminiDraft.trim() !== settings.geminiApiKey.trim()) {
                    void onSaveAndValidateGeminiKey(geminiDraft).then(() => {
                      setGeminiSaved(true);
                      window.setTimeout(() => setGeminiSaved(false), 2000);
                    });
                  }
                }}
                placeholder="AIza... (local config only)"
                className="min-w-0 flex-1 rounded border border-neutral-800 bg-neutral-900 px-2 py-1 text-xs text-neutral-100"
              />
              <button
                type="button"
                disabled={geminiValidation.status === "validating"}
                onClick={() => {
                  void onSaveAndValidateGeminiKey(geminiDraft).then(() => {
                    setGeminiSaved(true);
                    window.setTimeout(() => setGeminiSaved(false), 2000);
                  });
                }}
                className="flex shrink-0 items-center gap-1 rounded bg-blue-600 px-2 py-1 text-[10px] font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
              >
                <Save className="h-3 w-3" />
                Save
              </button>
            </div>
            {geminiValidation.status === "invalid" && (
              <span className="truncate text-[9px] text-red-400" title={geminiValidation.message}>
                {geminiValidation.message}
              </span>
            )}
          </div>

          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between gap-1 text-[10px]">
              <span className="flex items-center gap-1 text-neutral-300 font-medium">
                <KeyRound className="h-3 w-3 text-neutral-400" />
                Deepgram API Key
              </span>
              <span className="flex items-center gap-1">
                {deepgramSaved && (
                  <span className="inline-flex items-center gap-0.5 text-emerald-400">
                    <Check className="h-2.5 w-2.5" /> Saved
                  </span>
                )}
                {deepgramValidation.status === "valid" && (
                  <span className="rounded bg-emerald-950 px-1 text-[9px] font-bold text-emerald-300">Valid</span>
                )}
                {deepgramValidation.status === "invalid" && (
                  <span className="rounded bg-red-950 px-1 text-[9px] font-bold text-red-300">Invalid</span>
                )}
                {deepgramValidation.status === "offline" && (
                  <span
                    title={deepgramValidation.message}
                    className="rounded bg-amber-950 px-1 text-[9px] font-bold text-amber-300"
                  >
                    Not verified
                  </span>
                )}
              </span>
            </div>
            <div className="flex items-center gap-1">
              <input
                type="password"
                value={deepgramDraft}
                onChange={(e) => setDeepgramDraft(e.target.value)}
                onBlur={() => {
                  if (deepgramDraft.trim() !== settings.deepgramApiKey.trim()) {
                    void onSaveAndValidateDeepgramKey(deepgramDraft).then(() => {
                      setDeepgramSaved(true);
                      window.setTimeout(() => setDeepgramSaved(false), 2000);
                    });
                  }
                }}
                placeholder="dg_... (optional)"
                className="min-w-0 flex-1 rounded border border-neutral-800 bg-neutral-900 px-2 py-1 text-xs text-neutral-100"
              />
              <button
                type="button"
                disabled={deepgramValidation.status === "validating"}
                onClick={() => {
                  void onSaveAndValidateDeepgramKey(deepgramDraft).then(() => {
                    setDeepgramSaved(true);
                    window.setTimeout(() => setDeepgramSaved(false), 2000);
                  });
                }}
                className="flex shrink-0 items-center gap-1 rounded bg-blue-600 px-2 py-1 text-[10px] font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
              >
                <Save className="h-3 w-3" />
                Save
              </button>
            </div>
            {deepgramValidation.status === "invalid" && (
              <span className="truncate text-[9px] text-red-400" title={deepgramValidation.message}>
                {deepgramValidation.message}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* RIGHT: CALIBRATION SIMULATOR & DETECTION AUDIT LOG */}
      <div className="col-span-12 lg:col-span-5 flex flex-col gap-2 min-w-0 overflow-hidden rounded-lg border border-neutral-800 bg-neutral-900/60 p-2.5">
        <div className="flex flex-wrap gap-1.5 min-w-0">
          <input
            value={simInput}
            onChange={(e) => setSimInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && simInput.trim()) {
                onSimulateTranscript(simInput.trim());
              }
            }}
            placeholder='Test Pass A ("Rom 8:28"), Pass B2 offline paraphrase, or Pass B...'
            className="min-w-[140px] flex-1 rounded border border-neutral-800 bg-neutral-950 px-2.5 py-1 text-xs text-white"
          />
          <button
            type="button"
            onClick={() => {
              if (simInput.trim()) onSimulateTranscript(simInput.trim());
            }}
            className="flex items-center gap-1 rounded bg-blue-600 px-2.5 py-1 text-xs font-bold text-white"
          >
            <Play className="h-3 w-3" />
            Test
          </button>
        </div>

        {/* Active Evaluation Window preview + Clear button (zero hidden rolling-window contamination) */}
        <div className="flex items-center justify-between gap-2 rounded border border-neutral-800 bg-neutral-950/80 px-2 py-1 text-[10px]">
          <div className="min-w-0 flex-1 truncate text-neutral-400" title={evaluationWindowText || "Evaluation window is empty"}>
            <span className="font-semibold uppercase tracking-wider text-neutral-500 mr-1.5">
              Window:
            </span>
            {evaluationWindowText ? (
              <span className="text-neutral-200">"{evaluationWindowText}"</span>
            ) : (
              <span className="italic text-neutral-500">Empty — each Test evaluates in isolation</span>
            )}
          </div>
          <button
            type="button"
            disabled={!evaluationWindowText}
            onClick={() => onClearEvaluationWindow?.()}
            className="shrink-0 rounded border border-neutral-700 bg-neutral-900 px-1.5 py-0.5 text-[9.5px] font-semibold text-neutral-300 hover:border-blue-500/50 hover:text-white disabled:opacity-40"
          >
            Clear
          </button>
        </div>

        <div className="flex flex-1 flex-col overflow-hidden">
          <div className="mb-1 flex items-center justify-between text-[11px]">
            <span className="font-semibold text-neutral-300">
              Detection Audit Log ({auditLog.length})
            </span>
            {auditLog.length > 0 && (
              <button
                type="button"
                onClick={exportAuditCsv}
                className="flex items-center gap-1 rounded bg-neutral-800 px-2 py-0.5 text-[10px] text-neutral-300 hover:text-white"
              >
                <Download className="h-3 w-3" />
                Export CSV
              </button>
            )}
          </div>
          <div className="flex-1 overflow-y-auto space-y-1 pr-1 text-[11px]">
            {auditLog.length === 0 ? (
              <div className="text-neutral-500">
                Every Pass A, Pass B2 (offline semantic), &amp; Pass B detection is logged here with timestamp, confidence, latency, and decision.
              </div>
            ) : (
              auditLog.map((entry) => (
                <div
                  key={entry.id}
                  className="flex items-center justify-between gap-2 rounded bg-neutral-950/80 px-2 py-1 border border-neutral-800/80"
                >
                  <div className="min-w-0">
                    <span className="font-semibold text-blue-300">{entry.reference}</span>
                    <span
                      className={`ml-1.5 rounded px-1 text-[9px] uppercase ${
                        entry.pass === "pass_b2_semantic"
                          ? "bg-cyan-950 text-cyan-300 border border-cyan-800/60"
                          : entry.pass === "pass_b_gemini"
                          ? "bg-amber-950 text-amber-300 border border-amber-800/60"
                          : "bg-neutral-800 text-neutral-300"
                      }`}
                    >
                      {entry.pass === "pass_b2_semantic"
                        ? "Pass B2"
                        : entry.pass === "pass_b_gemini"
                        ? "Pass B"
                        : "Pass A"}
                    </span>
                    <span className="ml-1.5 text-[10px] text-neutral-400">
                      {Math.round(entry.confidence * 100)}% • {entry.latencyMs}ms
                    </span>
                    <div className="truncate text-[10px] text-neutral-500">
                      "{entry.transcriptSnippet}"
                    </div>
                  </div>
                  <span
                    className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                      entry.action === "accepted" || entry.action === "auto_projected"
                        ? "bg-emerald-950 text-emerald-300"
                        : "bg-neutral-800 text-neutral-400"
                    }`}
                  >
                    {entry.action}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

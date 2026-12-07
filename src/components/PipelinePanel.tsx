import React, { useEffect, useState } from "react";
import {
  Activity,
  Download,
  KeyRound,
  Mic,
  MicOff,
  Play,
  RefreshCw,
  Sliders,
  Sparkles,
} from "lucide-react";
import { AuditLogEntry } from "../types/domain";
import {
  AudioInputDeviceOption,
  AudioSignalTelemetry,
  listBrowserAudioInputs,
} from "../lib/pipeline/audioCapture";
import {
  isTauriRuntime,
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
import { TranscriptSegment } from "../lib/pipeline/transcriptionEngines";

interface PipelinePanelProps {
  settings: PipelineSettings;
  onUpdateSettings: (next: PipelineSettings) => void;
  isListening: boolean;
  statusMessage: string;
  activeEngineLabel: string;
  telemetry: AudioSignalTelemetry;
  transcripts: TranscriptSegment[];
  auditLog: AuditLogEntry[];
  onToggleListening: () => void;
  onSimulateTranscript: (text: string) => void;
}

export const PipelinePanel: React.FC<PipelinePanelProps> = ({
  settings,
  onUpdateSettings,
  isListening,
  statusMessage,
  activeEngineLabel,
  telemetry,
  transcripts,
  auditLog,
  onToggleListening,
  onSimulateTranscript,
}) => {
  const [devices, setDevices] = useState<AudioInputDeviceOption[]>([]);
  const [whisperModels, setWhisperModels] = useState<WhisperModelStatus[]>([]);
  const [downloadingModel, setDownloadingModel] = useState<string | null>(null);
  const [modelNotice, setModelNotice] = useState<string | null>(null);
  const [showKeys, setShowKeys] = useState(false);
  const [simInput, setSimInput] = useState(
    "Open your Bibles with me to Romans chapter eight verse twenty eight"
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
    const list = await tauriWhisperListModels();
    setWhisperModels(list);
  };

  useEffect(() => {
    void refreshDevices();
    void refreshWhisperModels();
  }, []);

  const selectedModelInfo = whisperModels.find((m) => m.id === settings.whisperModel);

  const handleDownloadWhisperModel = async () => {
    setDownloadingModel(settings.whisperModel);
    setModelNotice(`Downloading ggml-${settings.whisperModel}.bin into Data Library\\models\\...`);
    try {
      const installed = await tauriWhisperDownloadModel(settings.whisperModel);
      setModelNotice(`Installed ${installed.filename} — offline whisper.cpp is ready!`);
      await refreshWhisperModels();
    } catch (err) {
      setModelNotice(err instanceof Error ? err.message : "Failed to download Whisper model.");
    } finally {
      setDownloadingModel(null);
    }
  };

  // Convert -60..0 dBFS into 0..100% meter width
  const meterPercent = Math.max(0, Math.min(100, Math.round(((telemetry.rmsDb + 60) / 60) * 100)));

  const healthBadge = () => {
    switch (telemetry.status) {
      case "good":
        return "bg-emerald-950 text-emerald-300 border-emerald-700/60";
      case "clipping":
        return "bg-red-950 text-red-300 border-red-600/70 animate-pulse";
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
      {/* LEFT: MIXER CAPTURE, SIGNAL HEALTH, ENGINE & KEYS */}
      <div className="col-span-12 lg:col-span-6 flex flex-col gap-2 overflow-y-auto rounded-lg border border-neutral-800 bg-neutral-900/60 p-2.5">
        {/* Top Start/Stop + Live Status */}
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#F0D78C]">
              <Activity className="h-3.5 w-3.5" />
              <span>Live Scripture Agent</span>
              <span className="rounded bg-neutral-800 px-1.5 py-0.2 text-[10px] font-normal text-neutral-300">
                {activeEngineLabel}
              </span>
            </div>
            <div className="truncate text-[10px] text-neutral-400">{statusMessage}</div>
          </div>

          <button
            type="button"
            onClick={onToggleListening}
            className={`flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
              isListening
                ? "bg-red-600 text-white hover:bg-red-500 shadow-sm shadow-red-600/40"
                : "bg-[#D4AF37] text-[#24060F] hover:bg-[#e5c14d]"
            }`}
          >
            {isListening ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
            {isListening ? "Stop Listening" : "Start Listening"}
          </button>
        </div>

        {/* Mixer Signal Health Meter + Input Device + Gain */}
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
            <span className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-bold uppercase ${healthBadge()}`}>
              {telemetry.status === "good" && telemetry.speechActive
                ? "SPEECH GOOD"
                : telemetry.status.toUpperCase()}
            </span>
          </div>

          {/* Live dBFS bar */}
          <div className="flex items-center gap-2">
            <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-neutral-900 border border-neutral-800">
              <div
                className={`h-full transition-all duration-75 ${
                  telemetry.status === "clipping"
                    ? "bg-red-500"
                    : telemetry.status === "low"
                    ? "bg-amber-500"
                    : "bg-emerald-500"
                }`}
                style={{ width: `${meterPercent}%` }}
              />
            </div>
            <span className="w-20 text-right font-mono text-[10px] text-neutral-400">
              {telemetry.rmsDb.toFixed(0)} dBFS
            </span>
            <label className="flex items-center gap-1 text-[10px] text-neutral-400">
              <Sliders className="h-3 w-3" />
              <input
                type="range"
                min={0.2}
                max={3.0}
                step={0.1}
                value={settings.inputGain}
                onChange={(e) =>
                  onUpdateSettings({ ...settings, inputGain: Number(e.target.value) })
                }
                className="w-14 accent-[#D4AF37]"
              />
              <span className="w-7 font-mono">{settings.inputGain.toFixed(1)}x</span>
            </label>
          </div>
        </div>

        {/* Engine, Whisper Model & Projection Gate */}
        <div className="grid grid-cols-3 gap-1.5 text-xs">
          <label className="flex flex-col gap-0.5">
            <span className="text-[10px] text-neutral-400">STT Engine</span>
            <select
              value={settings.sttMode}
              onChange={(e) =>
                onUpdateSettings({ ...settings, sttMode: e.target.value as SttEngineId })
              }
              className="rounded border border-neutral-800 bg-neutral-950 px-1.5 py-1 text-[11px] text-neutral-200"
            >
              <option value="offline_whisper">Offline Whisper</option>
              <option value="online_deepgram">Deepgram Nova-3</option>
              <option value="online_gemini">Gemini Audio</option>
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
                onChange={(e) =>
                  onUpdateSettings({ ...settings, whisperModel: e.target.value as WhisperModelId })
                }
                className="min-w-0 flex-1 rounded border border-neutral-800 bg-neutral-950 px-1.5 py-1 text-[11px] text-neutral-200"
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
                  title={`Download ggml-${settings.whisperModel}.bin (${selectedModelInfo.sizeMb} MB) into Data Library\\models\\`}
                  className="shrink-0 rounded bg-[#D4AF37] px-1.5 py-1 text-[10px] font-bold text-[#24060F] hover:bg-[#e5c351] disabled:opacity-50"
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
              <option value="operator_confirm">Confirm Toast (Y/N)</option>
              <option value="auto_project">Auto-Project (&gt;=90%)</option>
            </select>
          </label>
        </div>

        {modelNotice && (
          <div className="rounded border border-[#D4AF37]/40 bg-[#4A0E1E]/40 px-2 py-1 text-[10px] text-[#FBF7F0]">
            {modelNotice}
          </div>
        )}

        {/* Pass B Translation-Aware Uncited Controls + API Keys toggle */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-neutral-800 bg-neutral-950/60 px-2.5 py-1.5 text-[11px]">
          <label className="flex items-center gap-1.5 text-neutral-200 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.passBEnabled}
              onChange={(e) => onUpdateSettings({ ...settings, passBEnabled: e.target.checked })}
              className="accent-[#D4AF37]"
            />
            <Sparkles className="h-3 w-3 text-[#D4AF37]" />
            <span>Pass B Uncited</span>
            <span
              className={`rounded px-1.5 py-0.2 text-[9px] font-semibold ${
                !settings.passBEnabled
                  ? "bg-neutral-800 text-neutral-400"
                  : settings.geminiApiKey.trim()
                  ? "bg-emerald-950 text-emerald-300 border border-emerald-700/50"
                  : "bg-amber-950 text-amber-300 border border-amber-700/50"
              }`}
            >
              {!settings.passBEnabled
                ? "OFF"
                : settings.geminiApiKey.trim()
                ? "ARMED (18 trans)"
                : "SILENT (no key)"}
            </span>
          </label>

          <label className="flex items-center gap-1 text-[10px] text-neutral-400">
            <span>Min Conf:</span>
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
              className="w-16 accent-[#D4AF37]"
            />
            <span className="font-mono text-neutral-200">
              {Math.round(settings.passBConfidenceThreshold * 100)}%
            </span>
          </label>

          <button
            type="button"
            onClick={() => setShowKeys((v) => !v)}
            className="flex items-center gap-1 rounded bg-neutral-800 px-2 py-0.5 text-[10px] text-[#F0D78C] hover:bg-neutral-700"
          >
            <KeyRound className="h-3 w-3" />
            {showKeys ? "Hide Keys" : "API Keys"}
          </button>
        </div>

        {showKeys && (
          <div className="grid grid-cols-2 gap-2 rounded-lg border border-[#D4AF37]/30 bg-neutral-950 p-2 text-[11px]">
            <label className="flex flex-col gap-0.5">
              <span className="text-[10px] text-neutral-400">
                Gemini API Key (Pass B + Gemini Audio)
              </span>
              <input
                type="password"
                value={settings.geminiApiKey}
                onChange={(e) => onUpdateSettings({ ...settings, geminiApiKey: e.target.value })}
                placeholder="AIza..."
                className="rounded border border-neutral-800 bg-neutral-900 px-2 py-1 text-xs text-white"
              />
            </label>
            <label className="flex flex-col gap-0.5">
              <span className="text-[10px] text-neutral-400">
                Deepgram API Key (Nova-3 Streaming)
              </span>
              <input
                type="password"
                value={settings.deepgramApiKey}
                onChange={(e) => onUpdateSettings({ ...settings, deepgramApiKey: e.target.value })}
                placeholder="dg_..."
                className="rounded border border-neutral-800 bg-neutral-900 px-2 py-1 text-xs text-white"
              />
            </label>
          </div>
        )}
      </div>

      {/* RIGHT: LIVE TRANSCRIPT, DUAL-PASS SIMULATOR & AUDIT LOG */}
      <div className="col-span-12 lg:col-span-6 flex flex-col gap-2 overflow-hidden rounded-lg border border-neutral-800 bg-neutral-900/60 p-2.5">
        {/* Dual-Pass Simulator */}
        <div className="flex gap-1.5">
          <input
            value={simInput}
            onChange={(e) => setSimInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && simInput.trim()) {
                onSimulateTranscript(simInput.trim());
              }
            }}
            placeholder='Test Pass A ("Rom 8:28") or Pass B uncited ("The Lord is my shepherd...")'
            className="flex-1 rounded border border-neutral-800 bg-neutral-950 px-2.5 py-1 text-xs text-white"
          />
          <button
            type="button"
            onClick={() => {
              if (simInput.trim()) onSimulateTranscript(simInput.trim());
            }}
            className="flex items-center gap-1 rounded bg-[#D4AF37] px-2.5 py-1 text-xs font-bold text-[#24060F]"
          >
            <Play className="h-3 w-3" />
            Test
          </button>
        </div>

        {/* Rolling Live Transcript Feed */}
        <div className="h-16 overflow-y-auto rounded border border-neutral-800 bg-neutral-950/90 px-2.5 py-1.5 text-[11px] space-y-0.5">
          {transcripts.length === 0 ? (
            <div className="text-neutral-500 italic">
              Live sermon transcript will appear here once listening starts (or when testing above).
            </div>
          ) : (
            transcripts.slice(0, 8).map((seg) => (
              <div key={seg.id} className={seg.isFinal ? "text-neutral-200" : "text-neutral-500 italic"}>
                <span className="mr-1.5 rounded bg-neutral-800 px-1 text-[9px] text-neutral-400">
                  {seg.engine}
                </span>
                {seg.text}
              </div>
            ))
          )}
        </div>

        {/* Audit Log + Export CSV */}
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
                Every Pass A &amp; Pass B detection is logged here with latency and confidence for post-service tuning.
              </div>
            ) : (
              auditLog.map((entry) => (
                <div
                  key={entry.id}
                  className="flex items-center justify-between gap-2 rounded bg-neutral-950/80 px-2 py-1 border border-neutral-800/80"
                >
                  <div className="min-w-0">
                    <span className="font-semibold text-[#F0D78C]">{entry.reference}</span>
                    <span className="ml-1.5 rounded bg-neutral-800 px-1 text-[9px] uppercase text-neutral-300">
                      {entry.pass === "pass_b_gemini" ? "Pass B" : "Pass A"}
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

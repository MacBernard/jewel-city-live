import React, { useEffect, useState } from "react";
import {
  CheckCircle2,
  Copy,
  Database,
  Download,
  ExternalLink,
  Keyboard,
  Lock,
  Printer,
  RotateCcw,
  ShieldCheck,
  Smartphone,
  Upload,
  X,
} from "lucide-react";
import {
  AuditLogEntry,
  RemoteServerInfo,
  Schedule,
  SermonArchive,
  Song,
  ThemeConfig,
} from "../types/domain";
import {
  buildChurchBackup,
  ChurchBackupBundle,
  loadRemotePin,
  parseChurchBackup,
  saveRemotePin,
} from "../lib/backupAndRemote";
import {
  DEFAULT_SHORTCUTS,
  eventToShortcutCombo,
  SHORTCUT_META,
  ShortcutActionId,
  ShortcutMap,
} from "../lib/shortcuts";
import { isTauriRuntime, tauriBackupDatabase, tauriGetRemoteInfo } from "../lib/tauriBridge";

interface SettingsAndShipModalProps {
  open: boolean;
  onClose: () => void;
  songs: Song[];
  schedules: Schedule[];
  themes: ThemeConfig[];
  sermonArchives: SermonArchive[];
  auditLog: AuditLogEntry[];
  shortcutMap: ShortcutMap;
  onUpdateShortcutMap: (next: ShortcutMap) => void;
  onRestoreBackup: (bundle: ChurchBackupBundle) => void;
  onRemotePinChange: (pin: string) => void;
  onOpenEasyWorshipImport: () => void;
}

const CHECKLIST_STORAGE = "jcl_v1_sunday_checklist";

const ACCEPTANCE_ITEMS = [
  { id: "mixer", label: "Direct mixing-desk audio feed verified (green SPEECH GOOD meter, never room mic)" },
  { id: "offline_bibles", label: "Offline KJV + ASV + BBE translations tested with router unplugged" },
  { id: "displays", label: "Main Screen (F5) and Stage Display (F6) verified on booth multi-monitor setup" },
  { id: "pipeline", label: "Quoted verse appears on screen within 3 seconds (Pass A + Confirm Toast)" },
  { id: "power_recovery", label: "Power-flicker test: restart app and confirm active schedule auto-restores" },
  { id: "volunteer", label: "New booth volunteer ran one full rehearsal using the printed Operator Card" },
];

export const SettingsAndShipModal: React.FC<SettingsAndShipModalProps> = ({
  open,
  onClose,
  songs,
  schedules,
  themes,
  sermonArchives,
  auditLog,
  shortcutMap,
  onUpdateShortcutMap,
  onRestoreBackup,
  onRemotePinChange,
  onOpenEasyWorshipImport,
}) => {
  const [remoteInfo, setRemoteInfo] = useState<RemoteServerInfo | null>(null);
  const [pin, setPin] = useState(() => loadRemotePin());
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [capturingAction, setCapturingAction] = useState<ShortcutActionId | null>(null);
  const [dbBackupPath, setDbBackupPath] = useState("C:\\JewelCityBackups\\jewel_city_live_backup.db");
  const [checks, setChecks] = useState<Record<string, boolean>>(() => {
    try {
      return JSON.parse(localStorage.getItem(CHECKLIST_STORAGE) || "{}") as Record<string, boolean>;
    } catch {
      return {};
    }
  });

  useEffect(() => {
    if (!open) return;
    void (async () => {
      const info = await tauriGetRemoteInfo();
      setRemoteInfo(info);
    })();
  }, [open]);

  useEffect(() => {
    if (!capturingAction) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") {
        setCapturingAction(null);
        return;
      }
      const combo = eventToShortcutCombo(e);
      if (!combo) return;
      onUpdateShortcutMap({ ...shortcutMap, [capturingAction]: combo });
      setStatusMsg(`Updated shortcut to "${combo}".`);
      setCapturingAction(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [capturingAction, shortcutMap, onUpdateShortcutMap]);

  if (!open) return null;

  const browserRemoteUrl = `${window.location.origin}${window.location.pathname}?view=remote`;
  const printableCardUrl = `${window.location.origin}${window.location.pathname}?view=card`;

  const toggleCheck = (id: string) => {
    const next = { ...checks, [id]: !checks[id] };
    setChecks(next);
    try {
      localStorage.setItem(CHECKLIST_STORAGE, JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  const handleSavePin = () => {
    saveRemotePin(pin);
    onRemotePinChange(pin.trim());
    setStatusMsg(pin.trim() ? "Booth Remote PIN saved." : "Booth Remote PIN cleared (open on hall Wi-Fi).");
  };

  const handleExportJsonBackup = () => {
    const bundle = buildChurchBackup({
      songs,
      schedules,
      themes,
      sermonArchives,
      auditLog,
    });
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `jewel-city-live-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setStatusMsg("Full church backup (.json) downloaded.");
  };

  const handleImportJsonBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const bundle = parseChurchBackup(text);
      onRestoreBackup(bundle);
      setStatusMsg(
        `Restored ${bundle.songs.length} songs, ${bundle.schedules.length} schedules, ${bundle.themes.length} themes, and ${bundle.sermonArchives.length} sermon archives.`
      );
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : "Failed to restore backup file.");
    }
    e.target.value = "";
  };

  const handleNativeSqliteBackup = async () => {
    try {
      const savedPath = await tauriBackupDatabase(dbBackupPath);
      setStatusMsg(`SQLite database backed up to: ${savedPath}`);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : "SQLite backup failed.");
    }
  };

  const checkedCount = ACCEPTANCE_ITEMS.filter((i) => checks[i.id]).length;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-[#D4AF37]/40 bg-neutral-900 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-neutral-800 bg-[#18080D] px-5 py-3.5">
          <div>
            <h2 className="text-sm font-bold tracking-wider text-[#F0D78C] uppercase">
              Booth Settings, Phone Remote &amp; Church Backup
            </h2>
            <p className="text-[11px] text-neutral-400">
              Jewel City Live v0.1.0 • Offline-First Tauri 2 Build
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-neutral-400 hover:bg-neutral-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
          {statusMsg && (
            <div className="rounded-lg border border-[#D4AF37]/50 bg-[#4A0E1E]/60 px-3 py-2 text-[#FBF7F0]">
              {statusMsg}
            </div>
          )}

          {/* 1. LAN Phone / Tablet Remote */}
          <section className="rounded-xl border border-neutral-800 bg-neutral-950/70 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2 font-bold text-[#F0D78C]">
                <Smartphone className="h-4 w-4" />
                Phone / Tablet Remote (Hall Wi-Fi)
              </span>
              <button
                type="button"
                onClick={() => window.open(browserRemoteUrl, "jcl-remote", "width=420,height=780")}
                className="flex items-center gap-1 rounded-lg bg-[#D4AF37] px-2.5 py-1 text-[11px] font-bold text-[#24060F]"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Open Remote Deck
              </button>
            </div>
            <p className="text-neutral-400">
              Open this URL on any phone or tablet connected to the same hall Wi-Fi (no app install needed):
            </p>
            <div className="flex items-center gap-2">
              <input
                readOnly
                value={isTauriRuntime() && remoteInfo ? remoteInfo.remote_url : browserRemoteUrl}
                className="flex-1 rounded-lg border border-neutral-800 bg-neutral-900 px-3 py-1.5 font-mono text-xs text-[#FBF7F0]"
              />
              <button
                type="button"
                onClick={() => {
                  const target =
                    isTauriRuntime() && remoteInfo ? remoteInfo.remote_url : browserRemoteUrl;
                  void navigator.clipboard?.writeText(target);
                  setStatusMsg("Phone Remote URL copied to clipboard.");
                }}
                className="flex items-center gap-1 rounded-lg bg-neutral-800 px-3 py-1.5 text-neutral-200 hover:bg-neutral-700"
              >
                <Copy className="h-3.5 w-3.5" />
                Copy
              </button>
            </div>
            <div className="flex items-center gap-2">
              <Lock className="h-3.5 w-3.5 text-neutral-400" />
              <span className="text-neutral-300">Optional Booth PIN:</span>
              <input
                type="password"
                inputMode="numeric"
                maxLength={6}
                value={pin}
                onChange={(e) => setPin(e.target.value)}
                placeholder="e.g. 2026"
                className="w-28 rounded border border-neutral-700 bg-neutral-900 px-2 py-1 text-xs text-white"
              />
              <button
                type="button"
                onClick={handleSavePin}
                className="rounded bg-neutral-800 px-2.5 py-1 text-[11px] font-semibold text-neutral-100 hover:bg-neutral-700"
              >
                Save PIN
              </button>
            </div>
          </section>

          {/* 2. Church Data Backup & Restore */}
          <section className="rounded-xl border border-neutral-800 bg-neutral-950/70 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2 font-bold text-[#F0D78C]">
                <Database className="h-4 w-4" />
                Local Church Backup &amp; Restore
              </span>
              <span className="text-[10px] text-neutral-400">
                {songs.length} songs • {schedules.length} schedules • {sermonArchives.length} archives
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleExportJsonBackup}
                className="flex items-center gap-1.5 rounded-lg bg-[#D4AF37] px-3 py-1.5 font-bold text-[#24060F]"
              >
                <Download className="h-3.5 w-3.5" />
                Export Church Backup (.json)
              </button>
              <label className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-neutral-700 bg-neutral-900 px-3 py-1.5 font-medium text-neutral-200 hover:border-[#D4AF37]/50">
                <Upload className="h-3.5 w-3.5" />
                Restore from Backup
                <input
                  type="file"
                  accept=".json"
                  onChange={(e) => void handleImportJsonBackup(e)}
                  className="hidden"
                />
              </label>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenEasyWorshipImport();
                }}
                className="flex items-center gap-1.5 rounded-lg border border-[#D4AF37]/50 bg-[#4A0E1E]/70 px-3 py-1.5 font-bold text-[#FBF7F0] hover:bg-[#4A0E1E]"
              >
                <Database className="h-3.5 w-3.5 text-[#D4AF37]" />
                Import from EasyWorship 7
              </button>
            </div>

            {isTauriRuntime() && (
              <div className="flex items-center gap-2 border-t border-neutral-800 pt-2.5">
                <input
                  value={dbBackupPath}
                  onChange={(e) => setDbBackupPath(e.target.value)}
                  className="flex-1 rounded border border-neutral-800 bg-neutral-900 px-2.5 py-1 font-mono text-[11px] text-neutral-200"
                />
                <button
                  type="button"
                  onClick={() => void handleNativeSqliteBackup()}
                  className="rounded bg-emerald-700 px-3 py-1 text-[11px] font-bold text-white"
                >
                  Copy SQLite .db
                </button>
              </div>
            )}
          </section>

          {/* 4. Editable Keyboard Shortcuts (PRD v1.3) */}
          <section className="rounded-xl border border-neutral-800 bg-neutral-950/70 p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2 font-bold text-[#F0D78C]">
                <Keyboard className="h-4 w-4" />
                Editable Keyboard Shortcuts (Synced to Printed Operator Card)
              </span>
              <button
                type="button"
                onClick={() => {
                  onUpdateShortcutMap({ ...DEFAULT_SHORTCUTS });
                  setStatusMsg("Keyboard shortcuts reset to EasyWorship defaults.");
                }}
                className="flex items-center gap-1 rounded bg-neutral-800 px-2.5 py-1 text-[11px] text-neutral-200 hover:bg-neutral-700"
              >
                <RotateCcw className="h-3 w-3" />
                Reset Defaults
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              {SHORTCUT_META.map((meta) => {
                const isCapturing = capturingAction === meta.id;
                return (
                  <div
                    key={meta.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-neutral-800/80 bg-neutral-900/50 px-2.5 py-1.5"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-medium text-neutral-200">{meta.label}</div>
                      <div className="truncate text-[10px] text-neutral-500">{meta.description}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setCapturingAction(isCapturing ? null : meta.id)}
                      className={`shrink-0 rounded px-2.5 py-1 font-mono text-[11px] font-bold transition ${
                        isCapturing
                          ? "bg-[#D4AF37] text-[#24060F] animate-pulse"
                          : "border border-neutral-700 bg-neutral-950 text-[#F0D78C] hover:border-[#D4AF37]"
                      }`}
                    >
                      {isCapturing ? "Press key..." : shortcutMap[meta.id]}
                    </button>
                  </div>
                );
              })}
            </div>
          </section>

          {/* 3. Printable Volunteer Operator Card + Sunday Readiness Checklist */}
          <section className="rounded-xl border border-neutral-800 bg-neutral-950/70 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2 font-bold text-[#F0D78C]">
                <ShieldCheck className="h-4 w-4" />
                v1 Sunday Readiness Checklist ({checkedCount}/{ACCEPTANCE_ITEMS.length})
              </span>
              <button
                type="button"
                onClick={() => window.open(printableCardUrl, "jcl-card", "width=900,height=980")}
                className="flex items-center gap-1.5 rounded-lg border border-[#D4AF37]/50 bg-[#4A0E1E]/70 px-3 py-1 text-[11px] font-bold text-[#FBF7F0] hover:bg-[#4A0E1E]"
              >
                <Printer className="h-3.5 w-3.5 text-[#D4AF37]" />
                Print 1-Page Operator Card
              </button>
            </div>
            <div className="space-y-1.5">
              {ACCEPTANCE_ITEMS.map((item) => (
                <label
                  key={item.id}
                  className="flex items-center gap-2.5 rounded-lg border border-neutral-800/80 bg-neutral-900/50 px-3 py-2 cursor-pointer hover:border-neutral-700"
                >
                  <input
                    type="checkbox"
                    checked={Boolean(checks[item.id])}
                    onChange={() => toggleCheck(item.id)}
                    className="accent-[#D4AF37]"
                  />
                  <span
                    className={
                      checks[item.id] ? "text-emerald-300 line-through opacity-80" : "text-neutral-200"
                    }
                  >
                    {item.label}
                  </span>
                  {checks[item.id] && <CheckCircle2 className="ml-auto h-3.5 w-3.5 text-emerald-400" />}
                </label>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};

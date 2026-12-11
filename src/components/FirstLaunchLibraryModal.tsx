import React, { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, FolderOpen, HardDrive } from "lucide-react";
import { LibraryFolderProbe, LibraryInfo } from "../lib/librarySettings";
import {
  isTauriRuntime,
  tauriLibraryPickFolder,
  tauriLibraryProbeFolder,
  tauriLibrarySelectFolder,
} from "../lib/tauriBridge";

interface FirstLaunchLibraryModalProps {
  open: boolean;
  initialInfo: LibraryInfo | null;
  onComplete: (info: LibraryInfo) => void;
}

/**
 * PRD v1.5 First-Launch Library Picker:
 * Lets the operator immediately use the default `Documents\Jewel City Presenter` folder
 * (or connect a pre-copied church library folder on a booth PC — copy-and-launch, not a migration).
 */
export const FirstLaunchLibraryModal: React.FC<FirstLaunchLibraryModalProps> = ({
  open,
  initialInfo,
  onComplete,
}) => {
  const [selectedPath, setSelectedPath] = useState(
    initialInfo?.defaultLibraryPath ?? "C:\\Users\\bened\\Documents\\Jewel City Presenter"
  );
  const [probe, setProbe] = useState<LibraryFolderProbe | null>(null);
  const [allowRemovable, setAllowRemovable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !initialInfo) return;
    setSelectedPath(initialInfo.libraryPath || initialInfo.defaultLibraryPath);
    setAllowRemovable(false);
    setErrorMsg(null);
  }, [open, initialInfo]);

  useEffect(() => {
    if (!open) return;
    const trimmed = selectedPath.trim();
    if (!trimmed) {
      setProbe(null);
      return;
    }
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const p = await tauriLibraryProbeFolder(trimmed);
          setProbe(p);
          if (!p.drive.isRemovable) setAllowRemovable(false);
        } catch {
          setProbe(null);
        }
      })();
    }, 200);
    return () => window.clearTimeout(timer);
  }, [open, selectedPath]);

  if (!open || !initialInfo) return null;

  const handleBrowse = async () => {
    try {
      const picked = await tauriLibraryPickFolder(selectedPath);
      if (picked) {
        setSelectedPath(picked);
        setErrorMsg(null);
        setAllowRemovable(false);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Could not open folder picker.");
    }
  };

  const handleConfirm = async () => {
    const trimmed = selectedPath.trim();
    if (!trimmed) {
      setErrorMsg("Please choose or enter a data library folder.");
      return;
    }
    if (probe?.drive.isRemovable && !allowRemovable) {
      setErrorMsg("Tick the removable drive acknowledgment box before continuing.");
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      const updated = await tauriLibrarySelectFolder(trimmed, allowRemovable);
      onComplete(updated);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to initialize data library.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/85 p-4 backdrop-blur-xs">
      <div className="w-full max-w-xl overflow-hidden rounded-2xl border border-blue-500/50 bg-neutral-900 shadow-2xl">
        <div className="border-b border-neutral-800 bg-neutral-950 px-5 py-4">
          <div className="flex items-center gap-2 text-sm font-bold tracking-wider text-blue-300 uppercase">
            <HardDrive className="h-4 w-4 text-blue-400" />
            Welcome to Jewel City Presenter — Choose Your Data Library
          </div>
          <p className="mt-1 text-xs text-neutral-300">
            Your songs, media, schedules, SQLite database, and backups live in one portable folder.
            Only lightweight configuration stays in AppData — making booth PC setup a copy-and-launch job.
          </p>
        </div>

        <div className="space-y-4 p-5 text-xs">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="font-semibold text-neutral-200">
                Data Library Folder (Use Existing or Create New)
              </label>
              <button
                type="button"
                onClick={() => {
                  setSelectedPath(initialInfo.defaultLibraryPath);
                  setErrorMsg(null);
                }}
                className="text-[11px] text-blue-300 hover:underline"
              >
                Use Default ({initialInfo.defaultLibraryPath})
              </button>
            </div>
            <div className="flex items-center gap-2">
              <input
                value={selectedPath}
                onChange={(e) => {
                  setSelectedPath(e.target.value);
                  setErrorMsg(null);
                }}
                className="flex-1 rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 font-mono text-xs text-neutral-100 focus:border-blue-500 focus:outline-none"
              />
              {isTauriRuntime() && (
                <button
                  type="button"
                  onClick={() => void handleBrowse()}
                  disabled={busy}
                  className="flex items-center gap-1.5 rounded-lg border border-neutral-700 bg-neutral-800 px-3 py-2 font-semibold text-neutral-100 hover:bg-neutral-700"
                >
                  <FolderOpen className="h-4 w-4 text-blue-400" />
                  Pick Folder...
                </button>
              )}
            </div>
          </div>

          {probe && (
            <div className="rounded-xl border border-neutral-800 bg-neutral-950/80 p-3 space-y-1.5">
              {probe.hasExistingDb ? (
                <div className="flex items-center gap-2 font-semibold text-emerald-300">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  Existing Jewel City Presenter library detected ({probe.mediaFileCount} media files,{" "}
                  {probe.backupFileCount} backups) — ready to connect without overwriting.
                </div>
              ) : (
                <div className="text-neutral-300">
                  A fresh Jewel City Presenter library (<code className="text-blue-300">jewel_city_presenter.db</code>,{" "}
                  <code className="text-blue-300">media\</code>,{" "}
                  <code className="text-blue-300">backups\</code>) will be ready in this folder.
                </div>
              )}
              <div className="text-[11px] text-neutral-500">
                AppData config file: <span className="font-mono text-neutral-400">{initialInfo.configPath}</span>
              </div>
            </div>
          )}

          {probe?.drive.warning && (
            <div className="rounded-xl border border-amber-500/60 bg-amber-950/60 p-3 space-y-2 text-[11px] text-amber-200">
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                <span>{probe.drive.warning}</span>
              </div>
              {probe.drive.isRemovable && (
                <label className="flex items-center gap-2 cursor-pointer font-semibold text-amber-100">
                  <input
                    type="checkbox"
                    checked={allowRemovable}
                    onChange={(e) => setAllowRemovable(e.target.checked)}
                    className="accent-amber-400"
                  />
                  I understand this folder is on a removable drive and still want to use it.
                </label>
              )}
            </div>
          )}

          {errorMsg && (
            <div className="rounded-lg border border-rose-600/60 bg-rose-950/50 px-3 py-2 text-rose-200">
              {errorMsg}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={busy || (Boolean(probe?.drive.isRemovable) && !allowRemovable)}
              onClick={() => void handleConfirm()}
              className="rounded-lg bg-blue-600 px-5 py-2 text-xs font-bold text-white hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-45"
            >
              {busy
                ? "Connecting Library..."
                : probe?.hasExistingDb
                ? "Use Existing Library"
                : "Use This Library Folder"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

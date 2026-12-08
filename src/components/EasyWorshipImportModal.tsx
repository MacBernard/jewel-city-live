import React, { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  FileWarning,
  FolderOpen,
  Image as ImageIcon,
  Music,
  Play,
  ShieldAlert,
  Upload,
  X,
} from "lucide-react";
import { MediaAsset, Song } from "../types/domain";
import {
  buildMigrationReportMarkdown,
  DEFAULT_EW7_DATA_PATH,
  EwDryRunReport,
  EwExecuteImportResult,
  EwScanProgressEvent,
  normalizeSongTitleKey,
} from "../lib/ewImporter";
import {
  isTauriRuntime,
  tauriEwCheckProcess,
  tauriEwDryRun,
  tauriEwExecuteImport,
  tauriLibraryPickFolder,
} from "../lib/tauriBridge";

interface EasyWorshipImportModalProps {
  open: boolean;
  onClose: () => void;
  existingSongs: Song[];
  onCommitImport: (songs: Song[], media: MediaAsset[]) => void;
}

type PreviewTab = "songs" | "duplicates" | "media" | "presentations";

export const EasyWorshipImportModal: React.FC<EasyWorshipImportModalProps> = ({
  open,
  onClose,
  existingSongs,
  onCommitImport,
}) => {
  const [sourceDir, setSourceDir] = useState(DEFAULT_EW7_DATA_PATH);
  const [importSongs, setImportSongs] = useState(true);
  const [importMedia, setImportMedia] = useState(true);
  const [importPresentations, setImportPresentations] = useState(true);
  const [busy, setBusy] = useState(false);
  const [scanStartedAt, setScanStartedAt] = useState<number | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [scanProgress, setScanProgress] = useState<EwScanProgressEvent | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [dryRun, setDryRun] = useState<EwDryRunReport | null>(null);
  const [execResult, setExecResult] = useState<EwExecuteImportResult | null>(null);
  const [previewTab, setPreviewTab] = useState<PreviewTab>("songs");
  const [cliBundleSongs, setCliBundleSongs] = useState<Song[] | null>(null);

  useEffect(() => {
    if (!open || !isTauriRuntime()) return;
    let active = true;
    let unlisten: (() => void) | null = null;
    void listen<EwScanProgressEvent>("ew://scan-progress", (ev) => {
      if (active) setScanProgress(ev.payload);
    }).then((fn) => {
      if (active) unlisten = fn;
      else fn();
    });
    return () => {
      active = false;
      unlisten?.();
    };
  }, [open]);

  useEffect(() => {
    if (!busy || scanStartedAt === null) return;
    const timer = window.setInterval(() => {
      setElapsedSec(Math.max(0, (Date.now() - scanStartedAt) / 1000));
    }, 200);
    return () => window.clearInterval(timer);
  }, [busy, scanStartedAt]);

  if (!open) return null;

  const existingTitles = existingSongs.map((s) => s.title);

  const handleBrowseFolder = async () => {
    try {
      const picked = await tauriLibraryPickFolder(sourceDir);
      if (picked) {
        setSourceDir(picked);
        setErrorMsg(null);
      }
    } catch {
      // ignore picker cancellation
    }
  };

  const handleRunDryRun = async () => {
    setErrorMsg(null);
    setExecResult(null);
    setCliBundleSongs(null);
    setScanProgress(null);
    setScanStartedAt(Date.now());
    setElapsedSec(0);
    setBusy(true);
    try {
      const report = await tauriEwDryRun(sourceDir, existingTitles);
      setDryRun(report);
      setPreviewTab("songs");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err || "Dry-run failed."));
    } finally {
      setBusy(false);
      setScanStartedAt(null);
    }
  };

  const handleExecuteImport = async () => {
    setErrorMsg(null);
    setScanProgress(null);
    setScanStartedAt(Date.now());
    setElapsedSec(0);
    setBusy(true);
    try {
      // Browser CLI bundle path (when user loaded a bundle JSON in browser preview)
      if (!isTauriRuntime() && cliBundleSongs && dryRun) {
        const toCommit = importSongs ? cliBundleSongs : [];
        onCommitImport(toCommit, []);
        const md = buildMigrationReportMarkdown(dryRun, {
          songsImported: toCommit.length,
          mediaImported: 0,
          pptxImported: 0,
        });
        setExecResult({
          songsImported: toCommit,
          songsSkippedCount: dryRun.songsDuplicateSkipped,
          mediaImportedCount: 0,
          mediaCopiedDir: "(Native media copy runs in Windows Tauri .exe)",
          mediaAssets: [],
          pptxSlidesImportedCount: 0,
          manualFollowUpItems: dryRun.presentations.filter((p) => !p.importable),
          reportMarkdown: md,
        });
        return;
      }

      const running = await tauriEwCheckProcess();
      if (running) {
        setErrorMsg("EasyWorship is currently open. Close EasyWorship completely and retry.");
        return;
      }

      const result = await tauriEwExecuteImport({
        sourceDir,
        existingSongTitles: existingTitles,
        importSongs,
        importMedia,
        importPresentations,
      });

      const mappedMedia: MediaAsset[] = result.mediaAssets.map((m) => ({
        id: m.id,
        name: m.legacyWmv ? `${m.name} [WMV]` : m.name,
        folder: m.folder,
        tags: ["easyworship-import"],
        kind: m.kind,
        relativePath: m.filePath,
        thumbnailRelativePath: m.thumbnailPath ?? undefined,
        src: "",
        legacyWmv: m.legacyWmv,
        createdAt: new Date().toISOString(),
      }));

      onCommitImport(result.songsImported, mappedMedia);
      setExecResult(result);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err || "Import execution failed."));
    } finally {
      setBusy(false);
      setScanStartedAt(null);
    }
  };

  // Allows testing real JCC dry-run + song import in browser dev mode using scripts/import-easyworship.mjs
  const handleLoadCliBundle = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    setExecResult(null);
    try {
      const parsed = JSON.parse(await file.text()) as {
        dbVersion?: string;
        songs?: (Song & { sequence?: string[] })[];
        skippedDuplicates?: { title: string; reason: string }[];
        mediaItems?: EwDryRunReport["mediaItems"];
        presentations?: EwDryRunReport["presentations"];
      };
      if (!Array.isArray(parsed.songs)) {
        throw new Error("Invalid migration bundle JSON.");
      }

      const existingKeys = new Set(existingTitles.map(normalizeSongTitleKey));
      const readySongs: Song[] = [];
      const skipped = [...(parsed.skippedDuplicates ?? [])];

      for (const s of parsed.songs) {
        const key = normalizeSongTitleKey(s.title);
        if (existingKeys.has(key)) {
          skipped.push({ title: s.title, reason: "Already exists in Jewel City Presenter" });
          continue;
        }
        existingKeys.add(key);
        readySongs.push({
          id: s.id,
          title: s.title,
          author: s.author,
          copyright: s.copyright,
          tags: s.tags ?? ["easyworship-import"],
          sections: s.sections,
          updatedAt: s.updatedAt ?? new Date().toISOString(),
        });
      }

      const mediaItems = parsed.mediaItems ?? [];
      const presentations = parsed.presentations ?? [];
      setCliBundleSongs(readySongs);
      setDryRun({
        sourceDir: `${sourceDir} (CLI Bundle: ${file.name})`,
        ewProcessRunning: false,
        dbVersion: parsed.dbVersion ?? "7.4.1.3",
        totalSongsInDb: readySongs.length + skipped.length,
        songsToImport: readySongs.length,
        songsDuplicateSkipped: skipped.length,
        songSamples: readySongs.slice(0, 12).map((s) => ({
          rowid: s.id,
          title: s.title,
          author: s.author,
          copyright: s.copyright,
          tags: s.tags,
          sections: s.sections,
          sequence: s.sections.map((sec) => sec.label),
          duplicateSkipped: false,
        })),
        skippedDuplicates: skipped,
        mediaTotal: mediaItems.length,
        mediaImages: mediaItems.filter((m) => m.kind === "image").length,
        mediaVideos: mediaItems.filter((m) => m.kind === "video").length,
        mediaLegacyWmvCount: mediaItems.filter((m) => m.legacyWmv).length,
        mediaMissingCount: mediaItems.filter((m) => !m.exists).length,
        mediaItems,
        presentationsTotal: presentations.length,
        presentationsPptxImportable: presentations.filter((p) => p.importable).length,
        presentationsManualFollowUp: presentations.filter((p) => !p.importable).length,
        presentations,
        warnings: [
          "Loaded from offline CLI bundle in browser preview — songs import directly; native file copy for images/videos runs inside the Windows Tauri .exe.",
        ],
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Could not load CLI migration bundle.");
    }
    e.target.value = "";
  };

  const downloadReport = (md: string, name: string) => {
    const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-blue-500/50 bg-neutral-900 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-neutral-800 bg-neutral-900 px-5 py-3.5">
          <div>
            <h2 className="text-sm font-bold uppercase tracking-wider text-blue-300">
              EasyWorship 7 Migration Importer (PRD v1.4)
            </h2>
            <p className="text-[11px] text-neutral-400">
              100% Offline • Verified on EasyWorship 7 build 7.4.0.7 • Close EasyWorship before importing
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
          {/* Source folder + Bible exclusion note */}
          <div className="rounded-xl border border-neutral-800 bg-neutral-950/70 p-3.5 space-y-2.5">
            <label className="flex flex-col gap-1">
              <span className="flex items-center gap-1.5 font-semibold text-blue-300">
                <FolderOpen className="h-3.5 w-3.5" />
                EasyWorship 7 Data Folder (Editable)
              </span>
              <div className="flex gap-2">
                <input
                  value={sourceDir}
                  onChange={(e) => setSourceDir(e.target.value)}
                  className="flex-1 rounded-lg border border-neutral-700 bg-neutral-900 px-3 py-1.5 font-mono text-xs text-white"
                />
                {isTauriRuntime() && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleBrowseFolder()}
                    className="flex shrink-0 items-center gap-1 rounded-lg border border-neutral-700 bg-neutral-800 px-3 py-1.5 text-xs text-neutral-200 hover:bg-neutral-700 disabled:opacity-50"
                  >
                    <FolderOpen className="h-3.5 w-3.5 text-blue-400" />
                    Browse...
                  </button>
                )}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleRunDryRun()}
                  className="flex shrink-0 items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-blue-500 disabled:opacity-50"
                >
                  <Play className="h-3.5 w-3.5" />
                  {busy ? `Scanning (${elapsedSec.toFixed(1)}s)...` : "Dry-Run Preview"}
                </button>
                {!isTauriRuntime() && (
                  <label className="flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-neutral-700 bg-neutral-900 px-3 py-1.5 text-xs text-neutral-200 hover:border-blue-500/50">
                    <Upload className="h-3.5 w-3.5 text-blue-400" />
                    <span>Load CLI Bundle</span>
                    <input
                      type="file"
                      accept=".json"
                      onChange={(e) => void handleLoadCliBundle(e)}
                      className="hidden"
                    />
                  </label>
                )}
              </div>
            </label>

            <div className="flex flex-wrap items-center gap-4 pt-1 text-[11px] text-neutral-300">
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={importSongs}
                  onChange={(e) => setImportSongs(e.target.checked)}
                  className="accent-blue-500"
                />
                <span>Songs (duplicate-skip on title)</span>
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={importMedia}
                  onChange={(e) => setImportMedia(e.target.checked)}
                  className="accent-blue-500"
                />
                <span>Copy &amp; re-index Media (images &amp; videos)</span>
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={importPresentations}
                  onChange={(e) => setImportPresentations(e.target.checked)}
                  className="accent-blue-500"
                />
                <span>Render original .pptx presentations</span>
              </label>
            </div>

            <div className="rounded-lg border border-neutral-800 bg-neutral-900/70 px-3 py-1.5 text-[11px] text-neutral-400">
              <strong className="text-neutral-200">Note:</strong> Dry-run scan is strictly read-only (no media copying, no thumbnails, no PowerPoint rendering). Bible texts inside EasyWorship are always skipped.
            </div>
          </div>

          {/* Live Background Scan Progress Panel (never looks frozen) */}
          {busy && (
            <div className="rounded-xl border border-blue-500/50 bg-blue-950/50/35 p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-semibold text-blue-300">
                  <span className="h-2.5 w-2.5 rounded-full bg-blue-600 animate-ping" />
                  <span>{scanProgress?.message || "Starting read-only background scan..."}</span>
                </div>
                <span className="flex items-center gap-1 font-mono text-[11px] text-neutral-100">
                  <Clock className="h-3.5 w-3.5 text-blue-400" />
                  {elapsedSec.toFixed(1)}s
                </span>
              </div>
              {scanProgress && (
                <>
                  <div className="truncate font-mono text-[10px] text-neutral-300">
                    Current: {scanProgress.currentTarget}
                  </div>
                  <div className="flex flex-wrap items-center gap-4 text-[11px] text-neutral-200">
                    <span>
                      Songs found: <strong className="text-blue-300">{scanProgress.songsFound}</strong>
                    </span>
                    <span>
                      Media found: <strong className="text-blue-300">{scanProgress.mediaFound}</strong>
                    </span>
                    <span>
                      Presentations:{" "}
                      <strong className="text-blue-300">{scanProgress.presentationsFound}</strong>
                    </span>
                  </div>
                  {scanProgress.logPath && (
                    <div className="truncate text-[10px] text-neutral-400">
                      Diagnostic log: <span className="font-mono">{scanProgress.logPath}</span>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {errorMsg && (
            <div className="flex items-start gap-2 rounded-xl border border-red-700/60 bg-red-950/60 p-3 text-red-200">
              <ShieldAlert className="h-4 w-4 shrink-0 text-red-400 mt-0.5" />
              <div className="break-words">{errorMsg}</div>
            </div>
          )}

          {/* Dry-Run Preview Results */}
          {dryRun && (
            <div className="space-y-3">
              {(dryRun.logPath || dryRun.elapsedMs !== undefined) && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-neutral-800 bg-neutral-950/70 px-3 py-1.5 text-[10px] text-neutral-400">
                  <span>
                    DB Version: <strong className="text-blue-300">{dryRun.dbVersion}</strong>
                    {dryRun.elapsedMs !== undefined &&
                      ` • Scanned in ${(dryRun.elapsedMs / 1000).toFixed(2)}s (read-only)`}
                  </span>
                  {dryRun.logPath && (
                    <span className="truncate font-mono text-neutral-500">
                      Log: {dryRun.logPath}
                    </span>
                  )}
                </div>
              )}
              {dryRun.warnings.length > 0 && (
                <div className="rounded-xl border border-amber-700/50 bg-amber-950/40 p-3 space-y-1 text-amber-200">
                  {dryRun.warnings.map((w, i) => (
                    <div key={i} className="flex items-center gap-1.5 text-[11px]">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                      <span>{w}</span>
                    </div>
                  ))}
                </div>
              )}

              {/* Summary Count Cards */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                <div className="rounded-xl border border-emerald-800/50 bg-emerald-950/25 p-2.5">
                  <div className="text-[10px] uppercase text-emerald-300">Songs Ready</div>
                  <div className="text-xl font-extrabold text-white">{dryRun.songsToImport}</div>
                  <div className="text-[10px] text-neutral-400">of {dryRun.totalSongsInDb} in DB</div>
                </div>
                <div className="rounded-xl border border-neutral-800 bg-neutral-950/70 p-2.5">
                  <div className="text-[10px] uppercase text-neutral-400">Dup Skipped</div>
                  <div className="text-xl font-extrabold text-blue-300">{dryRun.songsDuplicateSkipped}</div>
                  <div className="text-[10px] text-neutral-500">by title match</div>
                </div>
                <div className="rounded-xl border border-neutral-800 bg-neutral-950/70 p-2.5">
                  <div className="text-[10px] uppercase text-neutral-400">Media Files</div>
                  <div className="text-xl font-extrabold text-white">{dryRun.mediaTotal}</div>
                  <div className="text-[10px] text-neutral-400">
                    {dryRun.mediaImages} img • {dryRun.mediaVideos} vid
                  </div>
                </div>
                <div className="rounded-xl border border-neutral-800 bg-neutral-950/70 p-2.5">
                  <div className="text-[10px] uppercase text-neutral-400">.pptx Ready</div>
                  <div className="text-xl font-extrabold text-sky-300">
                    {dryRun.presentationsPptxImportable}
                  </div>
                  <div className="text-[10px] text-neutral-500">original files</div>
                </div>
                <div className="rounded-xl border border-amber-800/50 bg-amber-950/25 p-2.5">
                  <div className="text-[10px] uppercase text-amber-300">Manual Follow-Up</div>
                  <div className="text-xl font-extrabold text-amber-200">
                    {dryRun.presentationsManualFollowUp}
                  </div>
                  <div className="text-[10px] text-neutral-400">EW-internal only</div>
                </div>
              </div>

              {/* Detail Tabs */}
              <div className="rounded-xl border border-neutral-800 bg-neutral-950/70 overflow-hidden">
                <div className="flex items-center justify-between border-b border-neutral-800 bg-neutral-900/70 px-2">
                  <div className="flex gap-1">
                    {(
                      [
                        ["songs", `Song Samples (${dryRun.songSamples.length})`, Music],
                        ["duplicates", `Skipped Duplicates (${dryRun.songsDuplicateSkipped})`, AlertTriangle],
                        ["media", `Media (${dryRun.mediaTotal})`, ImageIcon],
                        ["presentations", `Presentations (${dryRun.presentationsTotal})`, FileWarning],
                      ] as const
                    ).map(([id, label, Icon]) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setPreviewTab(id)}
                        className={`flex items-center gap-1 border-b-2 px-2.5 py-2 text-[11px] font-medium ${
                          previewTab === id
                            ? "border-blue-500 text-blue-300"
                            : "border-transparent text-neutral-400 hover:text-white"
                        }`}
                      >
                        <Icon className="h-3 w-3" />
                        {label}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      downloadReport(
                        buildMigrationReportMarkdown(dryRun),
                        `jewel-city-ew7-dryrun-${new Date().toISOString().slice(0, 10)}.md`
                      )
                    }
                    className="flex items-center gap-1 rounded bg-neutral-800 px-2 py-1 text-[10px] text-neutral-200 hover:bg-neutral-700"
                  >
                    <Download className="h-3 w-3" />
                    Dry-Run .md
                  </button>
                </div>

                <div className="max-h-56 overflow-y-auto p-3 space-y-1.5">
                  {previewTab === "songs" &&
                    dryRun.songSamples.map((s) => (
                      <div
                        key={s.rowid}
                        className="rounded-lg border border-neutral-800 bg-neutral-900/60 p-2 space-y-1"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-neutral-100">{s.title}</span>
                          <span className="text-[10px] text-neutral-400">
                            {s.author} • {s.copyright}
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-1">
                          {s.sequence.map((lbl, idx) => (
                            <span
                              key={idx}
                              className="rounded bg-blue-950/50 px-1.5 py-0.5 text-[9px] font-semibold text-blue-300"
                            >
                              {lbl}
                            </span>
                          ))}
                        </div>
                        {s.sections[0] && (
                          <div className="line-clamp-2 text-[11px] text-neutral-400 whitespace-pre-line">
                            {s.sections[0].lines}
                          </div>
                        )}
                      </div>
                    ))}

                  {previewTab === "duplicates" &&
                    (dryRun.skippedDuplicates.length === 0 ? (
                      <div className="text-neutral-500">No duplicate song titles detected.</div>
                    ) : (
                      dryRun.skippedDuplicates.map((d, i) => (
                        <div
                          key={i}
                          className="flex items-center justify-between rounded bg-neutral-900/60 px-2.5 py-1.5 text-[11px]"
                        >
                          <span className="font-medium text-neutral-200">{d.title}</span>
                          <span className="text-neutral-500">{d.reason}</span>
                        </div>
                      ))
                    ))}

                  {previewTab === "media" &&
                    dryRun.mediaItems.map((m) => (
                      <div
                        key={m.rowid}
                        className="flex items-center justify-between rounded bg-neutral-900/60 px-2.5 py-1.5 text-[11px]"
                      >
                        <div className="min-w-0 truncate">
                          <span className="font-medium text-neutral-200">{m.title}</span>
                          <span className="ml-2 font-mono text-[10px] text-neutral-500">
                            {m.filename}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {m.legacyWmv && (
                            <span className="rounded bg-amber-950 px-1.5 py-0.5 text-[9px] font-bold text-amber-300">
                              LEGACY WMV
                            </span>
                          )}
                          <span className="text-[10px] text-neutral-400">
                            {(m.sizeBytes / 1024 / 1024).toFixed(2)} MB
                          </span>
                        </div>
                      </div>
                    ))}

                  {previewTab === "presentations" &&
                    dryRun.presentations.map((p) => (
                      <div
                        key={p.rowid}
                        className="flex items-center justify-between gap-2 rounded bg-neutral-900/60 px-2.5 py-1.5 text-[11px]"
                      >
                        <div className="min-w-0">
                          <div className="truncate font-medium text-neutral-200">{p.title}</div>
                          <div className="truncate text-[10px] text-neutral-500">
                            {p.manualFollowUpReason || p.sourcePath}
                          </div>
                        </div>
                        <span
                          className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                            p.importable
                              ? "bg-emerald-950 text-emerald-300"
                              : "bg-amber-950 text-amber-300"
                          }`}
                        >
                          {p.importable ? "PPTX READY" : `MANUAL (${p.slideCount} slides)`}
                        </span>
                      </div>
                    ))}
                </div>
              </div>
            </div>
          )}

          {/* Completed Import Banner */}
          {execResult && (
            <div className="rounded-xl border border-emerald-700/60 bg-emerald-950/35 p-3.5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 font-bold text-emerald-300">
                  <CheckCircle2 className="h-4 w-4" />
                  EasyWorship Migration Complete!
                </span>
                <button
                  type="button"
                  onClick={() =>
                    downloadReport(
                      execResult.reportMarkdown,
                      `jewel-city-ew7-migration-report-${new Date().toISOString().slice(0, 10)}.md`
                    )
                  }
                  className="flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-1 text-[11px] font-bold text-white"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download Manual Follow-Up Report (.md)
                </button>
              </div>
              <div className="text-[11px] text-emerald-100">
                Imported <strong>{execResult.songsImported.length}</strong> songs ({execResult.songsSkippedCount} duplicates skipped),{" "}
                <strong>{execResult.mediaImportedCount}</strong> media files,{" "}
                <strong>{execResult.pptxSlidesImportedCount}</strong> PPTX slides, and logged{" "}
                <strong>{execResult.manualFollowUpItems.length}</strong> EW-internal presentations for manual follow-up.
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex items-center justify-between border-t border-neutral-800 bg-neutral-950/80 px-5 py-3">
          <span className="text-[11px] text-neutral-500">
            Source DB version: {dryRun?.dbVersion ?? "Run Dry-Run Preview first"}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg bg-neutral-800 px-3.5 py-1.5 text-xs text-neutral-300"
            >
              Close
            </button>
            {dryRun && !execResult && (
              <button
                type="button"
                disabled={busy || dryRun.ewProcessRunning}
                onClick={() => void handleExecuteImport()}
                className="rounded-lg bg-emerald-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-50"
              >
                {busy
                  ? "Importing..."
                  : `Execute Import (${importSongs ? dryRun.songsToImport : 0} songs${
                      importMedia && isTauriRuntime() ? `, ${dryRun.mediaTotal} media` : ""
                    })`}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

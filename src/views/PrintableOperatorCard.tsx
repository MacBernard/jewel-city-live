import React, { useEffect } from "react";
import { Printer } from "lucide-react";

/**
 * Printable 1-Page Volunteer Operator Card (`?view=card`).
 * Designed to print cleanly on one A4/Letter sheet for the Jewel City Church Gombe media booth.
 */
export const PrintableOperatorCard: React.FC = () => {
  useEffect(() => {
    document.title = "Jewel City Live — Volunteer Operator Card";
    document.documentElement.style.overflow = "auto";
    document.body.style.overflow = "auto";
  }, []);

  return (
    <div className="min-h-screen bg-white text-neutral-900 p-6 print:p-4 max-w-4xl mx-auto">
      <div className="mb-4 flex items-center justify-between border-b-4 border-[#4A0E1E] pb-3">
        <div>
          <div className="text-xs font-bold uppercase tracking-[0.2em] text-[#8A6610]">
            Jewel City Church, Gombe • Media Booth Quick Reference
          </div>
          <h1 className="text-2xl font-extrabold text-[#4A0E1E]">
            Jewel City Live — Operator Card
          </h1>
        </div>
        <button
          type="button"
          onClick={() => window.print()}
          className="print:hidden flex items-center gap-1.5 rounded-lg bg-[#4A0E1E] px-4 py-2 text-xs font-bold text-[#FBF7F0] hover:bg-[#65142B]"
        >
          <Printer className="h-4 w-4 text-[#D4AF37]" />
          Print 1-Page Card
        </button>
      </div>

      {/* 1. 3-Minute Pre-Service Setup */}
      <section className="mb-4 rounded-xl border border-neutral-300 p-3.5">
        <h2 className="mb-2 text-sm font-extrabold uppercase tracking-wider text-[#4A0E1E]">
          1. Before Service Starts (3 Minutes)
        </h2>
        <ol className="list-decimal pl-5 text-xs space-y-1 leading-relaxed">
          <li>Confirm the <strong>direct audio cable from the hall mixing desk</strong> is plugged into the booth USB interface (never use the laptop microphone).</li>
          <li>Open <strong>Jewel City Live</strong> and pick today's schedule template (e.g., <em>Sunday Service — 8:30 AM</em> or <em>Wednesday Revelation Hour</em>).</li>
          <li>Press <strong>F5</strong> (Main Screen) and <strong>F6</strong> (Stage Display). Confirm the <strong>Jewel City Logo</strong> is showing on the projector.</li>
          <li>Open <strong>AI Pipeline</strong> tab → check mixer level bar turns green (<strong>SPEECH GOOD</strong>) during mic check → click <strong>Listen</strong> right before the sermon begins.</li>
        </ol>
      </section>

      {/* 2. Core Keyboard Shortcuts */}
      <section className="mb-4">
        <h2 className="mb-2 text-sm font-extrabold uppercase tracking-wider text-[#4A0E1E]">
          2. Essential Keyboard Shortcuts
        </h2>
        <div className="grid grid-cols-2 gap-2 text-xs">
          {[
            ["→ / ↓ / Space", "Next slide (or Next Bible verse when live on Scripture)"],
            ["← / ↑", "Previous slide (or Previous Bible verse)"],
            ["Enter", "Send selected Preview slide directly to Live Output"],
            ["Ctrl + K", "Instant Jump: type \"Rom 8 28\" or song title → Enter → Live"],
            ["T / Shift + T", "Switch live Bible translation in one keystroke (KJV / ASV / BBE / etc.)"],
            ["Y / N", "Approve (Y) or Dismiss (N) AI-detected scripture toast"],
            ["F1 or B", "Toggle Black Screen"],
            ["F2 or C", "Clear Text (keep maroon & gold background)"],
            ["F3 or L", "Show Jewel City Church Logo screen"],
            ["Esc", "Clear active Urgent Alert (or clear slide text)"],
          ].map(([key, desc]) => (
            <div
              key={key}
              className="flex items-center gap-2.5 rounded-lg border border-neutral-200 bg-neutral-50 px-2.5 py-1.5"
            >
              <kbd className="min-w-[84px] rounded bg-[#4A0E1E] px-2 py-0.5 text-center font-mono text-[11px] font-bold text-[#F0D78C]">
                {key}
              </kbd>
              <span className="text-neutral-800">{desc}</span>
            </div>
          ))}
        </div>
      </section>

      {/* 3. Running Worship & Sermon */}
      <div className="mb-4 grid grid-cols-2 gap-3 text-xs">
        <div className="rounded-xl border border-neutral-300 p-3">
          <h3 className="mb-1.5 font-extrabold uppercase tracking-wider text-[#4A0E1E]">
            During Worship
          </h3>
          <ul className="list-disc pl-4 space-y-1">
            <li>Click the song in the left <strong>Service Schedule</strong>, double-click Slide 1 to go live.</li>
            <li>Use <strong>Space / →</strong> to advance stanzas (or turn on <em>Lyric Following</em> in Agentic Studio).</li>
            <li>Press <strong>C</strong> (Clear) during instrumental prayer interludes.</li>
          </ul>
        </div>
        <div className="rounded-xl border border-neutral-300 p-3">
          <h3 className="mb-1.5 font-extrabold uppercase tracking-wider text-[#4A0E1E]">
            During The Sermon
          </h3>
          <ul className="list-disc pl-4 space-y-1">
            <li>Click <strong>Listen</strong> in the top bar. When the preacher quotes a verse, a gold toast appears.</li>
            <li>Press <strong>Y</strong> to project it instantly, or <strong>N</strong> to dismiss.</li>
            <li>If AI misses a verse: press <strong>Ctrl+K</strong>, type e.g. <code>john 3 16</code>, hit <strong>Enter</strong> (takes &lt;2 seconds).</li>
          </ul>
        </div>
      </div>

      {/* 4. Emergency & Outage Recovery */}
      <section className="rounded-xl border-2 border-[#D4AF37] bg-[#FBF7F0] p-3 text-xs">
        <h2 className="mb-1.5 text-sm font-extrabold uppercase tracking-wider text-[#4A0E1E]">
          3. Emergency &amp; Outage Recovery (Never Panic)
        </h2>
        <div className="grid grid-cols-3 gap-3">
          <div>
            <strong>Internet Drops:</strong> Do nothing! KJV, ASV, BBE, songs, schedules, and Pass A spoken scripture detection keep running 100% offline.
          </div>
          <div>
            <strong>Power Flicker:</strong> Re-open Jewel City Live — your exact schedule auto-restores from SQLite. Press <strong>F5</strong> to re-launch Main Screen.
          </div>
          <div>
            <strong>Urgent Hall Alert:</strong> Open <strong>Alerts &amp; Stage</strong> tab, type the vehicle plate or nursery code, click <strong>Push</strong>. Press <strong>Esc</strong> to clear.
          </div>
        </div>
      </section>
    </div>
  );
};

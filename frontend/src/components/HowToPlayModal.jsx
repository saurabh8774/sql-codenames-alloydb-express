import React from 'react';
import { Brain, Crosshair, HelpCircle, ShieldAlert, Skull, Sparkles, X, Zap } from 'lucide-react';

export default function HowToPlayModal({ open, onClose }) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl rounded-2xl border border-slate-700/80 bg-[#0B1222] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between bg-slate-900/80">
          <div className="flex items-center gap-2.5">
            <HelpCircle className="w-5 h-5 text-cyan-400" />
            <div>
              <h2 className="text-base font-black text-white">
                How to Play SQL Codenames: GCP Databases Edition
              </h2>
              <p className="text-xs text-slate-400">
                25 Google Cloud Database cards · 2 ways to play · 5 live AlloyDB Express AI Search engines
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto text-xs text-slate-300">
          {/* Card Legend */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div className="rounded-xl border border-rose-500/40 bg-rose-950/30 p-2.5">
              <div className="font-extrabold text-rose-300 text-sm">9 Red Agents</div>
              <div className="text-[11px] text-slate-300">Your team. Find all 9 first to WIN!</div>
            </div>
            <div className="rounded-xl border border-sky-500/40 bg-sky-950/30 p-2.5">
              <div className="font-extrabold text-sky-300 text-sm">8 Blue Rival</div>
              <div className="text-[11px] text-slate-300">Picking one helps Blue &amp; ends turn.</div>
            </div>
            <div className="rounded-xl border border-stone-600/50 bg-stone-900/40 p-2.5">
              <div className="font-extrabold text-stone-300 text-sm">7 Neutral</div>
              <div className="text-[11px] text-slate-400">Safe bystander; ends your turn.</div>
            </div>
            <div className="rounded-xl border border-amber-500/50 bg-amber-950/35 p-2.5">
              <div className="font-extrabold text-amber-300 text-sm flex items-center gap-1">
                <Skull className="w-3.5 h-3.5" /> 1 Assassin
              </div>
              <div className="text-[11px] text-amber-200/80">
                e.g. FULL TABLE SCAN or DROP TABLE — Instant Loss!
              </div>
            </div>
          </div>

          {/* Mode 1 */}
          <div className="rounded-xl border border-cyan-500/35 bg-cyan-950/15 p-4 space-y-2">
            <div className="flex items-center gap-2 text-sm font-extrabold text-cyan-200">
              <Crosshair className="w-4 h-4 text-cyan-400" />
              Mode 1: 🧠 You = Spymaster · AlloyDB AI Search = Your Teammate
            </div>
            <ol className="list-decimal list-inside space-y-1.5 leading-relaxed">
              <li>
                Look at the top color bars on cards (<strong className="text-rose-300">Red</strong> =
                targets, <strong className="text-amber-300">Skull</strong> = avoid!).
              </li>
              <li>
                Enter a clue + count (e.g., <code className="text-cyan-300">&quot;Lakehouse analytics&quot; (2)</code>{' '}
                to link <strong>ICEBERG</strong> + <strong>COLUMNAR</strong>).
              </li>
              <li>
                Click <strong>Scan Heatmap</strong> or toggle the 5 engines (
                <code className="text-slate-200">BM25</code>, <code className="text-sky-300">RUM</code>,{' '}
                <code className="text-cyan-300">ScaNN</code>,{' '}
                <code className="text-emerald-300">Hybrid RRF</code>,{' '}
                <code className="text-violet-300">Hybrid + ai.rank()</code>) to watch the live board
                heatmap &amp; 2D Vector Radar shift!
              </li>
              <li>
                Optionally click <strong className="text-amber-300">Assassin Radar</strong> to check if
                Smart-Batched <code className="text-violet-300">ai.if()</code> flags danger, then hit{' '}
                <strong className="text-emerald-300">Execute Turn</strong> to flip your AI&apos;s top picks!
              </li>
            </ol>
          </div>

          {/* Mode 2 */}
          <div className="rounded-xl border border-violet-500/35 bg-violet-950/20 p-4 space-y-2">
            <div className="flex items-center gap-2 text-sm font-extrabold text-violet-200">
              <Brain className="w-4 h-4 text-violet-400" />
              Mode 2: 🤖 AlloyDB = Spymaster · YOU Click Cards to Guess!
            </div>
            <ol className="list-decimal list-inside space-y-1.5 leading-relaxed">
              <li>
                Switch to <strong>🤖 AlloyDB = Spymaster</strong> at the top-right. The Keycard hides so
                you play classic Codenames!
              </li>
              <li>
                AlloyDB clusters your hidden Red GCP Database cards via{' '}
                <code className="text-violet-300">AVG(embedding)</code> centroid math +{' '}
                <code className="text-cyan-300">ScaNN</code> safety margin +{' '}
                <code className="text-violet-300">ai.generate()</code> and transmits a 1-word clue.
              </li>
              <li>
                <strong>Click cards directly on the 5×5 board</strong> to guess! Hit{' '}
                <strong className="text-emerald-300">End Turn / Pass</strong> anytime you want to stop
                safely and get AlloyDB&apos;s next clue.
              </li>
            </ol>
          </div>

          {/* Mode 3: 2-Player Versus */}
          <div className="rounded-xl border border-rose-500/35 bg-gradient-to-r from-rose-950/20 to-sky-950/20 p-4 space-y-2">
            <div className="flex items-center gap-2 text-sm font-extrabold text-amber-200">
              ⚔️ Tab 2: 2-Player Versus (Red Team vs. Blue Team!)
            </div>
            <ol className="list-decimal list-inside space-y-1.5 leading-relaxed">
              <li>
                Pick <strong>1 to 8 Google Cloud Databases</strong> (AlloyDB, Cloud Spanner,
                BigQuery, Cloud SQL, Firestore, Cloud Bigtable, Memorystore, DMS &amp; Datastream) —
                AlloyDB Express deals a balanced <strong>54+ card deck</strong> strictly from your
                chosen databases (25 live + 29 reserve for Round 2).
              </li>
              <li>
                <strong>AlloyDB AI Spymaster</strong> automatically generates a clue for whichever
                team&apos;s banner glows neon (<strong className="text-rose-300">🔴 RED TURN</strong> or{' '}
                <strong className="text-sky-300">🔵 BLUE TURN</strong>) — no manual typing needed!
              </li>
              <li>
                <strong>Click cards directly on the 5×5 board</strong> to rack up{' '}
                <strong>Combo Streak</strong> points (+100 base, +50/streak, +150 sweep bonus!) — or
                use your <strong>AlloyDB AI Co-Pilot</strong> to auto-guess!
              </li>
              <li>
                Each player gets <strong>3 one-time Power-Ups</strong>: 📡 <em>ScaNN Radar Ping</em>,
                🛡️ <em>Assassin Shield (ai.if)</em>, and ❄️ <em>Time Freeze (+20s)</em>!
              </li>
            </ol>
          </div>

          {/* Pro Tips */}
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400 pt-1">
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-slate-900 border border-slate-800">
              <Zap className="w-3 h-3 text-amber-400" /> Tab 3 races all 5 engines simultaneously!
            </span>
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-slate-900 border border-slate-800">
              <ShieldAlert className="w-3 h-3 text-cyan-400" /> Expand the SQL drawer anytime for live EXPLAIN!
            </span>
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-slate-900 border border-slate-800">
              <Sparkles className="w-3 h-3 text-emerald-400" /> Try 🎲 Random Deal from 1,016 GCP DB cards!
            </span>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-slate-800 bg-slate-900/60 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-extrabold text-xs transition"
          >
            Got It — Let&apos;s Play!
          </button>
        </div>
      </div>
    </div>
  );
}

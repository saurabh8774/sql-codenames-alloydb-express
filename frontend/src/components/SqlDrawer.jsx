import React, { useState } from 'react';
import { Check, ChevronDown, ChevronUp, Copy, Cpu, Database, Terminal } from 'lucide-react';

export default function SqlDrawer({ telemetry, title = 'Live AlloyDB Express SQL & EXPLAIN Plan' }) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  if (!telemetry || !telemetry.sql) return null;

  const badges = telemetry.plan_badges || [];
  const explain = telemetry.explain || [];

  const handleCopy = (e) => {
    e.stopPropagation();
    navigator.clipboard?.writeText(telemetry.sql);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="rounded-xl border border-slate-800/90 bg-slate-950/85 backdrop-blur-md overflow-hidden shadow-lg">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-left hover:bg-slate-900/70 transition-colors"
      >
        <div className="flex flex-wrap items-center gap-2">
          <Terminal className="w-4 h-4 text-cyan-400 shrink-0" />
          <span className="text-xs font-semibold tracking-wide text-slate-200 uppercase">
            {title}
          </span>
          {telemetry.server_ms !== undefined && (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 border border-emerald-500/35 px-2.5 py-0.5 text-[11px] font-mono font-semibold text-emerald-300">
              <Database className="w-3 h-3" />
              {telemetry.server_ms} ms DB
            </span>
          )}
          {badges.map((b) => (
            <span
              key={b}
              className="inline-flex items-center gap-1 rounded-full bg-cyan-500/15 border border-cyan-500/35 px-2.5 py-0.5 text-[11px] font-mono text-cyan-300"
            >
              <Cpu className="w-3 h-3" />
              {b}
            </span>
          ))}
        </div>
        <div className="flex items-center gap-2 text-xs text-slate-400">
          <span className="hidden sm:inline">{open ? 'Hide SQL' : 'Inspect SQL & EXPLAIN'}</span>
          {open ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </div>
      </button>

      {open && (
        <div className="border-t border-slate-800/90 p-4 grid grid-cols-1 lg:grid-cols-2 gap-4 bg-[#050811]">
          <div className="flex flex-col">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[11px] font-mono uppercase tracking-wider text-cyan-400">
                Executed PostgreSQL 18 Query
              </span>
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-300 hover:text-white hover:border-cyan-500/50 transition"
              >
                {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                {copied ? 'Copied' : 'Copy SQL'}
              </button>
            </div>
            <pre className="text-[11px] leading-relaxed font-mono text-slate-200 bg-slate-950 border border-slate-800 rounded-lg p-3 overflow-x-auto max-h-72">
              {telemetry.sql}
            </pre>
          </div>

          <div className="flex flex-col">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[11px] font-mono uppercase tracking-wider text-amber-400">
                AlloyDB Express EXPLAIN Plan
              </span>
              <span className="text-[11px] font-mono text-slate-400">
                {explain.length} plan nodes
              </span>
            </div>
            <pre className="text-[11px] leading-relaxed font-mono text-amber-200/90 bg-slate-950 border border-slate-800 rounded-lg p-3 overflow-x-auto max-h-72">
              {explain.length > 0 ? explain.join('\n') : 'No EXPLAIN plan captured for this call.'}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
}

import React, { useState } from 'react';
import { Award, CheckCircle2, Cpu, Play, Skull, Sparkles, Trophy, XCircle, Zap } from 'lucide-react';
import SqlDrawer from './SqlDrawer';

const ENGINE_META = [
  {
    id: 'bm25',
    title: '1. BM25 Full-Text',
    tech: 'pg_textsearch (<@>)',
    desc: 'Pure lexical BM25 scoring. Blazing fast for exact words, blind to conceptual synonyms.',
  },
  {
    id: 'rum',
    title: '2. RUM Positional FTS',
    tech: 'rum_tsvector_ops (<=>)',
    desc: 'Positional proximity full-text index. Excels on multi-word phrases & idioms.',
  },
  {
    id: 'scann',
    title: '3. ScaNN Vector Search',
    tech: 'alloydb_scann (768d cosine)',
    desc: 'Google ScaNN semantic similarity. Captures conceptual links with zero keyword overlap.',
  },
  {
    id: 'hybrid',
    title: '4. Filtered Hybrid RRF',
    tech: 'ScaNN + BM25 + RUM CTE',
    desc: 'Reciprocal Rank Fusion over unrevealed board cards balancing exact + semantic signals.',
  },
  {
    id: 'hybrid_rerank',
    title: '5. Hybrid + ai.rank()',
    tech: 'Smart-Batched Gemini in SQL',
    desc: 'In-SQL Gemini 2.5 Flash reranking (AIFunctionApply) solving homonyms, puns & traps.',
  },
];

export default function ShowdownTab({
  gameState,
  showdownResult,
  showdownLoading,
  onRunShowdown,
  leaderboard = [],
}) {
  const suggested = gameState?.suggested_clues || [];
  const [clue, setClue] = useState(suggested[0]?.clue || 'Lakehouse analytics');
  const [count, setCount] = useState(suggested[0]?.count || 2);
  const [selectedEngine, setSelectedEngine] = useState('hybrid_rerank');

  const enginesData = showdownResult?.engines || {};
  const activeTelemetry = enginesData[selectedEngine]?.telemetry || null;

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!clue.trim()) return;
    onRunShowdown(clue.trim(), count);
  };

  return (
    <div className="space-y-4">
      {/* Control Banner */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-4 space-y-3 shadow-lg">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-extrabold text-white flex items-center gap-2">
              <Zap className="w-5 h-5 text-amber-400" />
              5-Engine AlloyDB Express AI Search Showdown
            </h2>
            <p className="text-xs text-slate-400">
              Fire the exact same Codenames clue simultaneously against BM25, RUM, ScaNN, Filtered
              Hybrid RRF, and Smart-Batched Hybrid + <code className="text-cyan-300">ai.rank()</code>{' '}
              on your active 5×5 board ({gameState?.game?.scenario_name}).
            </p>
          </div>
          {showdownResult?.winner && (
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-amber-500/20 border border-amber-400/60 text-amber-200 text-xs font-bold">
              <Trophy className="w-4 h-4 text-amber-300" />
              Showdown Winner:{' '}
              {ENGINE_META.find((e) => e.id === showdownResult.winner)?.title || showdownResult.winner}
            </div>
          )}
        </div>

        <form onSubmit={handleSubmit} className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={clue}
            onChange={(e) => setClue(e.target.value)}
            placeholder="Enter clue to race all 5 engines..."
            className="flex-1 min-w-[220px] px-3.5 py-2 rounded-lg bg-slate-950 border border-slate-700 text-sm font-semibold text-white focus:outline-none focus:border-cyan-400"
          />
          <div className="flex items-center gap-1.5 rounded-lg bg-slate-950 border border-slate-700 px-3 py-1.5">
            <span className="text-[11px] font-mono text-slate-400">TOP-K</span>
            <select
              value={count}
              onChange={(e) => setCount(Number(e.target.value))}
              className="bg-transparent text-sm font-mono font-bold text-cyan-300 focus:outline-none"
            >
              {[1, 2, 3, 4, 5].map((n) => (
                <option key={n} value={n} className="bg-slate-900">
                  {n}
                </option>
              ))}
            </select>
          </div>
          <button
            type="submit"
            disabled={showdownLoading}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-gradient-to-r from-cyan-500 to-violet-500 hover:from-cyan-400 hover:to-violet-400 text-slate-950 font-extrabold text-xs transition disabled:opacity-50"
          >
            <Play className={`w-3.5 h-3.5 fill-current ${showdownLoading ? 'animate-spin' : ''}`} />
            {showdownLoading ? 'Racing 5 Engines in AlloyDB...' : 'Run 5-Engine Race'}
          </button>
        </form>

        {suggested.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="text-slate-400">Preset Showdowns:</span>
            {suggested.map((sc) => (
              <button
                key={sc.clue}
                type="button"
                onClick={() => {
                  setClue(sc.clue);
                  setCount(sc.count);
                  onRunShowdown(sc.clue, sc.count);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-slate-950 border border-slate-700 hover:border-amber-400 text-amber-200 transition"
              >
                <Sparkles className="w-3 h-3" />
                &ldquo;{sc.clue}&rdquo; ({sc.count})
              </button>
            ))}
          </div>
        )}
      </div>

      {/* 5 Engine Result Cards */}
      {showdownResult ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-3">
          {ENGINE_META.map((meta) => {
            const res = enginesData[meta.id];
            if (!res) return null;
            const isWinner = showdownResult.winner === meta.id;
            const isSelected = selectedEngine === meta.id;
            const met = res.metrics;

            return (
              <button
                key={meta.id}
                type="button"
                onClick={() => setSelectedEngine(meta.id)}
                className={`text-left rounded-xl border p-3.5 flex flex-col justify-between gap-3 transition ${
                  isWinner
                    ? 'bg-gradient-to-b from-emerald-950/60 to-slate-950 border-emerald-400/80 shadow-lg shadow-emerald-950/50'
                    : isSelected
                      ? 'bg-slate-900 border-cyan-400/70'
                      : 'bg-slate-900/70 border-slate-800 hover:border-slate-600'
                }`}
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-1">
                    <div>
                      <div className="text-xs font-extrabold text-white">{meta.title}</div>
                      <div className="text-[10px] font-mono text-cyan-300">{meta.tech}</div>
                    </div>
                    {isWinner && (
                      <span className="px-1.5 py-0.5 rounded bg-amber-400 text-slate-950 text-[9px] font-black uppercase">
                        WINNER
                      </span>
                    )}
                  </div>

                  {/* Precision Bar */}
                  <div className="rounded-lg bg-slate-950/90 border border-slate-800 p-2.5 space-y-1.5">
                    <div className="flex items-baseline justify-between">
                      <span className="text-[10px] font-mono text-slate-400">PRECISION@{met.requested}</span>
                      <span
                        className={`text-lg font-mono font-black ${
                          met.precision_at_k >= 99
                            ? 'text-emerald-300'
                            : met.precision_at_k >= 50
                              ? 'text-cyan-300'
                              : 'text-rose-400'
                        }`}
                      >
                        {met.precision_at_k}%
                      </span>
                    </div>
                    <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          met.precision_at_k >= 99
                            ? 'bg-emerald-400'
                            : met.precision_at_k >= 50
                              ? 'bg-cyan-400'
                              : 'bg-rose-500'
                        }`}
                        style={{ width: `${Math.max(4, met.precision_at_k)}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-[10px] font-mono">
                      <span className="text-slate-300">
                        {met.red_hits}/{met.requested} Red Agents
                      </span>
                      <span className="text-slate-400">{res.telemetry.server_ms} ms</span>
                    </div>
                  </div>

                  {/* Top-K Picks */}
                  <div className="space-y-1">
                    <div className="text-[10px] font-mono uppercase text-slate-400">
                      Operative Picks
                    </div>
                    {res.top_picks.length === 0 ? (
                      <div className="rounded-lg border border-rose-500/40 bg-rose-950/30 px-2.5 py-2 text-[11px] text-rose-300 flex items-center gap-1.5">
                        <XCircle className="w-3.5 h-3.5 shrink-0" />0 Lexical Matches
                      </div>
                    ) : (
                      res.top_picks.map((p, idx) => (
                        <div
                          key={p.position}
                          className="flex items-center justify-between gap-1 rounded-md bg-slate-950/80 border border-slate-800/80 px-2 py-1 text-[11px]"
                        >
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="font-mono text-[10px] text-slate-500">#{idx + 1}</span>
                            <span className="font-bold text-slate-100 truncate">{p.word}</span>
                          </div>
                          <span
                            className={`px-1.5 py-0.5 rounded font-mono text-[9px] font-bold uppercase shrink-0 ${
                              p.team === 'red'
                                ? 'bg-rose-500/25 text-rose-200'
                                : p.team === 'blue'
                                  ? 'bg-sky-500/25 text-sky-200'
                                  : p.team === 'assassin'
                                    ? 'bg-amber-500/35 text-amber-100'
                                    : 'bg-stone-700/70 text-stone-300'
                            }`}
                          >
                            {p.team}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                {/* Footer Status + Badges */}
                <div className="pt-2 border-t border-slate-800/80 space-y-1.5">
                  <div className="flex items-center gap-1 text-[10px] font-mono">
                    {met.assassin_hit ? (
                      <span className="inline-flex items-center gap-1 text-amber-300 font-bold">
                        <Skull className="w-3 h-3" /> ASSASSIN HIT!
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-emerald-300">
                        <CheckCircle2 className="w-3 h-3" /> Assassin Dodged
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {(res.telemetry.plan_badges || []).slice(0, 2).map((b) => (
                      <span
                        key={b}
                        className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-cyan-500/10 border border-cyan-500/30 text-[9px] font-mono text-cyan-300"
                      >
                        <Cpu className="w-2.5 h-2.5" />
                        {b}
                      </span>
                    ))}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      ) : (
        <div className="rounded-xl border border-dashed border-slate-700 bg-slate-900/40 p-10 text-center space-y-2">
          <Zap className="w-8 h-8 text-amber-400 mx-auto" />
          <div className="text-sm font-bold text-slate-200">
            Click &ldquo;Run 5-Engine Race&rdquo; or pick a Preset Showdown above!
          </div>
          <p className="text-xs text-slate-400 max-w-lg mx-auto">
            Watch BM25, RUM, ScaNN, Filtered Hybrid RRF, and Smart-Batched Hybrid + ai.rank()
            compete head-to-head on AlloyDB Express and record live accuracy into PostgreSQL.
          </p>
        </div>
      )}

      {/* Selected Engine SQL & EXPLAIN */}
      {activeTelemetry && (
        <SqlDrawer
          telemetry={activeTelemetry}
          title={`Selected Engine SQL & EXPLAIN — ${
            ENGINE_META.find((e) => e.id === selectedEngine)?.title || selectedEngine
          }`}
        />
      )}

      {/* Cumulative AlloyDB-Persisted Search Leaderboard */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/75 p-4">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <Award className="w-4 h-4 text-amber-400" />
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-200">
              Cumulative AlloyDB Express Search Engine Leaderboard
            </h3>
          </div>
          <span className="text-[11px] font-mono text-slate-400">
            SQL GROUP BY engine · codenames.search_benchmarks
          </span>
        </div>

        {leaderboard.length === 0 ? (
          <div className="text-xs text-slate-500 py-3">
            No showdown benchmarks logged yet — run your first 5-Engine Race above!
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="text-[10px] font-mono uppercase text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="py-2 pr-3">Engine</th>
                  <th className="py-2 px-3">Runs</th>
                  <th className="py-2 px-3">Avg Precision@K</th>
                  <th className="py-2 px-3">Total Red Hits</th>
                  <th className="py-2 px-3">Assassin Hits</th>
                  <th className="py-2 pl-3 text-right">Avg AlloyDB SQL Latency</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70 font-mono">
                {leaderboard.map((row) => (
                  <tr key={row.engine} className="hover:bg-slate-800/30">
                    <td className="py-2 pr-3 font-bold text-white">{row.engine}</td>
                    <td className="py-2 px-3 text-slate-300">{row.runs}</td>
                    <td className="py-2 px-3">
                      <span
                        className={`font-bold ${
                          Number(row.avg_precision_pct) >= 75
                            ? 'text-emerald-300'
                            : Number(row.avg_precision_pct) >= 40
                              ? 'text-cyan-300'
                              : 'text-rose-400'
                        }`}
                      >
                        {row.avg_precision_pct}%
                      </span>
                    </td>
                    <td className="py-2 px-3 text-rose-300 font-bold">{row.total_red_hits}</td>
                    <td className="py-2 px-3 text-amber-300">{row.assassin_hits}</td>
                    <td className="py-2 pl-3 text-right text-slate-300">{row.avg_server_ms} ms</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

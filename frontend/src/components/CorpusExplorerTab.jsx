import React, { useState } from 'react';
import { Cpu, Database, Filter, Layers, Search, Sparkles } from 'lucide-react';
import SqlDrawer from './SqlDrawer';

const CORPUS_MODES = [
  { id: 'scann', label: 'ScaNN Vector', desc: 'idx_codenames_words_scann (cosine)' },
  { id: 'bm25', label: 'BM25 Full-Text', desc: 'idx_codenames_words_bm25 (<@>)' },
  { id: 'rum', label: 'RUM Positional', desc: 'idx_codenames_words_rum (<=>)' },
  { id: 'hybrid', label: 'Hybrid RRF', desc: 'ScaNN + BM25 Fusion' },
];

const PRESET_QUERIES = [
  { q: 'open table format lakehouse analytics', mode: 'scann', cat: 'All', diff: 'All' },
  { q: 'atomic clock global consensus', mode: 'hybrid', cat: 'Cloud Spanner', diff: 'All' },
  { q: 'vector index', mode: 'rum', cat: 'AlloyDB', diff: 'All' },
  { q: 'sub-millisecond in-memory cache eviction', mode: 'scann', cat: 'Memorystore', diff: 'All' },
  { q: 'zero downtime logical replication', mode: 'bm25', cat: 'DMS & Datastream', diff: 'All' },
];

export default function CorpusExplorerTab({
  overview,
  activeGameId,
  corpusResult,
  corpusLoading,
  onSearchCorpus,
}) {
  const categories = overview?.categories || [];
  const indexes = overview?.indexes || [];

  const [query, setQuery] = useState('open table format lakehouse analytics');
  const [mode, setMode] = useState('scann');
  const [category, setCategory] = useState('All');
  const [difficulty, setDifficulty] = useState('All');
  const [excludeActive, setExcludeActive] = useState(false);

  const handleSubmit = (e) => {
    e?.preventDefault();
    if (!query.trim()) return;
    onSearchCorpus({
      query: query.trim(),
      mode,
      category: category === 'All' ? null : category,
      difficulty: difficulty === 'All' ? null : difficulty,
      exclude_game_id: excludeActive ? activeGameId : null,
      limit: 12,
    });
  };

  const applyPreset = (p) => {
    setQuery(p.q);
    setMode(p.mode);
    setCategory(p.cat);
    setDifficulty(p.diff);
    onSearchCorpus({
      query: p.q,
      mode: p.mode,
      category: p.cat === 'All' ? null : p.cat,
      difficulty: p.diff === 'All' ? null : p.diff,
      exclude_game_id: excludeActive ? activeGameId : null,
      limit: 12,
    });
  };

  return (
    <div className="space-y-4">
      {/* Header + Index Inventory */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-4 space-y-3 shadow-lg">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-extrabold text-white flex items-center gap-2">
              <Layers className="w-5 h-5 text-cyan-400" />
              {overview?.stats?.total_words ?? 1016}-Card GCP Databases ScaNN &amp; Index Lab
            </h2>
            <p className="text-xs text-slate-400">
              Query all {overview?.stats?.total_words ?? 1016} 768-dim cards across the 8 Google Cloud
              Databases (AlloyDB, Cloud Spanner, BigQuery, Cloud SQL, Firestore, Cloud Bigtable,
              Memorystore, DMS &amp; Datastream) with live <code className="text-amber-300">EXPLAIN ANALYZE</code> proofs.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {indexes
              .filter((idx) => idx.indexname.startsWith('idx_codenames_words'))
              .map((idx) => (
                <span
                  key={idx.indexname}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-slate-950 border border-cyan-500/35 text-[10px] font-mono text-cyan-200"
                >
                  <Database className="w-3 h-3 text-cyan-400" />
                  {idx.indexname.replace('idx_codenames_words_', '').toUpperCase()} ({idx.index_size})
                </span>
              ))}
          </div>
        </div>

        {/* Search + Filter Controls */}
        <form onSubmit={handleSubmit} className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
          <div className="md:col-span-5 relative">
            <Search className="w-4 h-4 text-cyan-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search concepts, phrases, or keywords..."
              className="w-full pl-9 pr-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-sm text-white focus:outline-none focus:border-cyan-400"
            />
          </div>

          <div className="md:col-span-3">
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs font-medium text-slate-200 focus:outline-none focus:border-cyan-400"
            >
              <option value="All">All 8 GCP Databases</option>
              {categories.map((c) => (
                <option key={c.category} value={c.category}>
                  {c.category} ({c.cnt})
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <select
              value={difficulty}
              onChange={(e) => setDifficulty(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs font-medium text-slate-200 focus:outline-none focus:border-cyan-400"
            >
              <option value="All">All Difficulties</option>
              <option value="classic">Classic</option>
              <option value="tricky">Tricky</option>
              <option value="polysemous">Polysemous (Puns)</option>
            </select>
          </div>

          <div className="md:col-span-2">
            <button
              type="submit"
              disabled={corpusLoading}
              className="w-full py-2 px-3 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-extrabold text-xs transition disabled:opacity-50"
            >
              {corpusLoading ? 'Searching...' : 'Run Filtered Search'}
            </button>
          </div>
        </form>

        {/* Mode Switcher + Exclude Board Toggle */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800/80">
          <div className="flex flex-wrap items-center gap-1.5">
            {CORPUS_MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => {
                  setMode(m.id);
                  if (query.trim()) {
                    onSearchCorpus({
                      query: query.trim(),
                      mode: m.id,
                      category: category === 'All' ? null : category,
                      difficulty: difficulty === 'All' ? null : difficulty,
                      exclude_game_id: excludeActive ? activeGameId : null,
                      limit: 12,
                    });
                  }
                }}
                className={`px-2.5 py-1 rounded-lg border text-xs font-semibold transition ${
                  mode === m.id
                    ? 'bg-cyan-500/20 border-cyan-400 text-cyan-100'
                    : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={excludeActive}
              onChange={(e) => setExcludeActive(e.target.checked)}
              className="rounded border-slate-600 bg-slate-950 text-cyan-500 focus:ring-cyan-500"
            />
            <Filter className="w-3.5 h-3.5 text-cyan-400" />
            Exclude Active 5×5 Board Cards (SQL NOT IN subquery)
          </label>
        </div>

        {/* Presets */}
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="text-slate-400">Quick Index Proofs:</span>
          {PRESET_QUERIES.map((p) => (
            <button
              key={`${p.mode}-${p.q}`}
              type="button"
              onClick={() => applyPreset(p)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-slate-950 border border-slate-700 hover:border-cyan-400 text-slate-200 transition"
            >
              <Sparkles className="w-3 h-3 text-cyan-400" />
              <span className="font-mono uppercase text-[10px] text-cyan-300">{p.mode}:</span>
              <span>{p.q}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Results + Live EXPLAIN ANALYZE */}
      {corpusResult && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Left 7 cols: Ranked Word Cards */}
          <div className="lg:col-span-7 space-y-2.5">
            <div className="flex items-center justify-between text-xs text-slate-400 px-1">
              <span>
                Returned <strong className="text-white">{corpusResult.results.length}</strong> words
                via <strong className="text-cyan-300 uppercase">{corpusResult.mode}</strong>
              </span>
              <span className="font-mono text-emerald-300">
                {corpusResult.telemetry.server_ms} ms AlloyDB Express
              </span>
            </div>

            {corpusResult.results.length === 0 ? (
              <div className="rounded-xl border border-rose-500/40 bg-rose-950/20 p-6 text-center text-xs text-rose-200">
                0 exact matches in {corpusResult.mode.toUpperCase()} — try switching to{' '}
                <strong>ScaNN Vector</strong> or <strong>Hybrid RRF</strong>!
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {corpusResult.results.map((r, idx) => (
                  <div
                    key={r.word_id}
                    className="rounded-xl border border-slate-800 bg-slate-900/80 p-3 space-y-1.5 hover:border-cyan-500/50 transition"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="px-1.5 py-0.5 rounded bg-slate-950 font-mono text-[10px] text-slate-400">
                          #{idx + 1}
                        </span>
                        <span className="font-extrabold text-sm text-white">{r.word}</span>
                      </div>
                      <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/40 font-mono text-[11px] font-bold text-emerald-300">
                        {r.vector_sim != null
                          ? `cos ${Number(r.vector_sim).toFixed(4)}`
                          : `score ${Number(r.score).toFixed(3)}`}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 text-[10px] font-mono">
                      <span className="text-cyan-300">{r.category}</span>
                      <span className="text-slate-600">·</span>
                      <span
                        className={
                          r.difficulty === 'polysemous' ? 'text-amber-300' : 'text-slate-400'
                        }
                      >
                        {r.difficulty}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-300 leading-relaxed">{r.definition}</p>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Right 5 cols: Live EXPLAIN ANALYZE Proof */}
          <div className="lg:col-span-5 rounded-xl border border-amber-500/35 bg-[#050811] p-4 space-y-3 shadow-lg">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Cpu className="w-4 h-4 text-amber-400" />
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-amber-300">
                  Live EXPLAIN ANALYZE Proof
                </h3>
              </div>
              <span className="text-[10px] font-mono text-emerald-300">
                {corpusResult.telemetry.server_ms} ms DB
              </span>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {(corpusResult.telemetry.plan_badges || []).map((b) => (
                <span
                  key={b}
                  className="px-2 py-0.5 rounded-full bg-cyan-500/15 border border-cyan-400/40 text-[10px] font-mono text-cyan-200"
                >
                  ✓ {b}
                </span>
              ))}
            </div>

            <pre className="text-[11px] leading-relaxed font-mono text-amber-100/90 bg-slate-950 border border-slate-800 rounded-lg p-3 overflow-x-auto max-h-80">
              {(corpusResult.telemetry.explain || []).join('\n')}
            </pre>
          </div>
        </div>
      )}

      {corpusResult?.telemetry && (
        <SqlDrawer
          telemetry={corpusResult.telemetry}
          title="GCP Databases Filtered AI Search SQL"
        />
      )}
    </div>
  );
}

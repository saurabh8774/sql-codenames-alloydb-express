import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Brain,
  Crosshair,
  Eye,
  EyeOff,
  Flame,
  Play,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Shuffle,
  Skull,
  Sparkles,
  Trophy,
  Zap,
} from 'lucide-react';
import SemanticRadar from './SemanticRadar';
import SqlDrawer from './SqlDrawer';

const ENGINES = [
  { id: 'bm25', label: 'BM25', sub: 'Lexical <@>', color: 'slate' },
  { id: 'rum', label: 'RUM', sub: 'Phrase <=>', color: 'sky' },
  { id: 'scann', label: 'ScaNN', sub: '768d Vector', color: 'cyan' },
  { id: 'hybrid', label: 'Hybrid RRF', sub: 'Filtered Fusion', color: 'emerald' },
  { id: 'hybrid_rerank', label: 'Hybrid + ai.rank()', sub: 'Gemini Rerank', color: 'violet' },
];

const SCENARIO_PILLS = [
  { id: 'alloydb_express', label: '⚡ AlloyDB Express', sub: 'ScaNN vs BM25' },
  { id: 'spanner_vs_bigquery', label: '🌍 Spanner vs BigQuery', sub: 'OLTP vs OLAP' },
  { id: 'multimodel_datacloud', label: '🔥 Multi-Model Data Cloud', sub: 'NoSQL & Cache' },
  { id: 'random', label: '🎲 Random Deal', sub: '1,016 GCP DB Cards' },
];

function formatScore(mode, heat) {
  if (!heat) return null;
  if (mode === 'bm25') return `bm25 ${Number(heat.score).toFixed(2)}`;
  if (mode === 'rum') return `rum ${Number(heat.score).toFixed(1)}`;
  if (mode === 'scann') return `cos ${Number(heat.score).toFixed(3)}`;
  if (mode === 'hybrid') return `rrf ${Number(heat.score).toFixed(2)}`;
  return `rank ${Math.round(Number(heat.score))}`;
}

export default function BoardArenaTab({
  gameState,
  loadingGame,
  onNewGame,
  onSearchBoard,
  onExecuteTurn,
  onHumanGuess,
  onPassTurn,
  onGenerateAiClue,
  onRunAssassinRadar,
  onJumpShowdown,
  searchResult,
  searching,
  radarResult,
  radarLoading,
  turnBusy,
  lastTelemetry,
}) {
  const game = gameState?.game;
  const cards = gameState?.cards || [];
  const turns = gameState?.turns || [];
  const suggestedClues = gameState?.suggested_clues || [];

  const [clue, setClue] = useState('Lakehouse analytics');
  const [count, setCount] = useState(2);
  const [engine, setEngine] = useState('scann');
  const [showKeycard, setShowKeycard] = useState(true);
  const [selectedCard, setSelectedCard] = useState(null);
  const [showAiReasoning, setShowAiReasoning] = useState(false);

  // Sync sensible default clue & keycard visibility when scenario or role changes
  useEffect(() => {
    if (!game) return;
    setShowKeycard(game.role_mode === 'human_spymaster');
    setSelectedCard(null);
    setShowAiReasoning(false);
    if (suggestedClues.length > 0) {
      setClue(suggestedClues[0].clue);
      setCount(suggestedClues[0].count);
    } else {
      setClue('Cloud database');
      setCount(3);
    }
  }, [game?.game_id]);

  const heatmap = searchResult?.heatmap || {};
  const isHumanSpymaster = game?.role_mode !== 'ai_spymaster';
  const isActive = game?.status === 'active';

  const handleEngineSwitch = (nextEngine) => {
    setEngine(nextEngine);
    if (clue.trim() && game?.game_id && isActive) {
      onSearchBoard(clue.trim(), count, nextEngine);
    }
  };

  const handleSuggestedClick = (sc) => {
    setClue(sc.clue);
    setCount(sc.count);
    if (game?.game_id && isActive) {
      onSearchBoard(sc.clue, sc.count, engine);
    }
  };

  const handleScan = (e) => {
    e?.preventDefault();
    if (!clue.trim() || !game?.game_id) return;
    onSearchBoard(clue.trim(), count, engine);
  };

  const handleCardClick = (card) => {
    setSelectedCard(card);
    if (!isHumanSpymaster && isActive && !card.revealed && !turnBusy) {
      onHumanGuess(card.position);
    }
  };

  const teamBarStyle = (team) => {
    if (team === 'red') return 'bg-gradient-to-r from-rose-500 to-red-500';
    if (team === 'blue') return 'bg-gradient-to-r from-sky-400 to-blue-500';
    if (team === 'assassin') return 'bg-gradient-to-r from-amber-400 via-red-600 to-amber-400';
    return 'bg-stone-400/75';
  };

  const revealedCardClasses = (team) => {
    if (team === 'red')
      return 'bg-gradient-to-br from-rose-600/90 to-red-800/90 border-rose-400 text-white shadow-lg shadow-rose-950/60';
    if (team === 'blue')
      return 'bg-gradient-to-br from-sky-600/90 to-blue-800/90 border-sky-400 text-white shadow-lg shadow-blue-950/60';
    if (team === 'assassin')
      return 'assassin-stripe border-amber-400 text-amber-200 shadow-lg shadow-red-950/80 ring-2 ring-red-500';
    return 'bg-stone-800/80 border-stone-500/60 text-stone-300';
  };

  return (
    <div className="space-y-4">
      {/* Top Scenario & Role Strip */}
      <div className="rounded-xl border border-slate-800/90 bg-slate-900/70 p-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {SCENARIO_PILLS.map((sp) => {
            const active = game?.scenario_id === sp.id;
            return (
              <button
                key={sp.id}
                type="button"
                disabled={loadingGame}
                onClick={() => onNewGame(sp.id, game?.role_mode || 'human_spymaster')}
                className={`px-3 py-1.5 rounded-lg border text-xs font-semibold transition flex items-center gap-1.5 ${
                  active
                    ? 'bg-cyan-500/20 border-cyan-400/70 text-cyan-100 shadow-sm shadow-cyan-500/20'
                    : 'bg-slate-950/70 border-slate-800 text-slate-300 hover:border-slate-600 hover:text-white'
                }`}
              >
                <span>{sp.label}</span>
                <span className="hidden xl:inline text-[10px] font-normal text-slate-400">
                  · {sp.sub}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Role Switch */}
          <div className="inline-flex rounded-lg border border-slate-800 bg-slate-950 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => onNewGame(game?.scenario_id || 'alloydb_express', 'human_spymaster')}
              className={`px-2.5 py-1 rounded-md font-semibold transition ${
                isHumanSpymaster
                  ? 'bg-rose-500/25 text-rose-200 border border-rose-500/40'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              🧠 You = Spymaster
            </button>
            <button
              type="button"
              onClick={() => onNewGame(game?.scenario_id || 'alloydb_express', 'ai_spymaster')}
              className={`px-2.5 py-1 rounded-md font-semibold transition ${
                !isHumanSpymaster
                  ? 'bg-violet-500/25 text-violet-200 border border-violet-500/40'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              🤖 AlloyDB = Spymaster
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowKeycard((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition ${
              showKeycard
                ? 'bg-amber-500/15 border-amber-500/40 text-amber-200'
                : 'bg-slate-950 border-slate-700 text-slate-300 hover:text-white'
            }`}
          >
            {showKeycard ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            Keycard {showKeycard ? 'ON' : 'HIDDEN'}
          </button>

          <button
            type="button"
            disabled={loadingGame}
            onClick={() => onNewGame(game?.scenario_id || 'alloydb_express', game?.role_mode || 'human_spymaster')}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-700 bg-slate-950 text-xs font-semibold text-slate-200 hover:border-cyan-500/60 hover:text-cyan-200 transition"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingGame ? 'animate-spin' : ''}`} />
            Reset
          </button>
        </div>
      </div>

      {/* Main Two-Column Arena */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* LEFT (8 cols): Scoreboard + Clue Deck + 5x5 Board */}
        <div className="xl:col-span-8 space-y-3.5">
          {/* Scoreboard + Scenario Tagline */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/75 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex items-center gap-2 rounded-lg bg-rose-500/15 border border-rose-500/40 px-3 py-1.5">
                <span className="text-[11px] font-bold uppercase tracking-wider text-rose-300">
                  Red Agents
                </span>
                <span className="text-xl font-mono font-bold text-rose-100">
                  {game?.red_remaining ?? 9}
                </span>
              </div>
              <div className="flex items-center gap-2 rounded-lg bg-sky-500/15 border border-sky-500/40 px-3 py-1.5">
                <span className="text-[11px] font-bold uppercase tracking-wider text-sky-300">
                  Blue Rival
                </span>
                <span className="text-xl font-mono font-bold text-sky-100">
                  {game?.blue_remaining ?? 8}
                </span>
              </div>
              <div className="hidden sm:block pl-1">
                <div className="text-xs font-semibold text-slate-200">
                  {game?.scenario_name || 'Loading...'} · Turn {game?.turn_count ?? 0}
                </div>
                <div className="text-[11px] text-slate-400 max-w-md truncate">
                  {gameState?.scenario_tagline}
                </div>
              </div>
            </div>

            {game?.status && game.status !== 'active' && (
              <div
                className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg border text-xs font-bold ${
                  game.status === 'red_wins'
                    ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                    : 'bg-rose-600/25 border-rose-400 text-rose-100'
                }`}
              >
                {game.status === 'red_wins' ? (
                  <>
                    <Trophy className="w-4 h-4 text-emerald-300" /> RED TEAM VICTORY!
                  </>
                ) : game.status === 'assassin_loss' ? (
                  <>
                    <Skull className="w-4 h-4 text-amber-300" /> ASSASSIN TRIGGERED — GAME OVER
                  </>
                ) : (
                  <>BLUE RIVAL WON — DEAL AGAIN!</>
                )}
              </div>
            )}
          </div>

          {/* Clue Command Deck — Human Spymaster OR AI Spymaster */}
          {isHumanSpymaster ? (
            <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-3.5 space-y-3 shadow-lg">
              <form onSubmit={handleScan} className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="w-4 h-4 text-cyan-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={clue}
                    onChange={(e) => setClue(e.target.value)}
                    placeholder="Enter GCP DB Spymaster clue (e.g. Lakehouse analytics, Global consistency, In-memory cache)..."
                    className="w-full pl-9 pr-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-sm font-medium text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400"
                  />
                </div>

                <div className="flex items-center gap-1.5 rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5">
                  <span className="text-[11px] font-mono text-slate-400">COUNT</span>
                  <select
                    value={count}
                    onChange={(e) => setCount(Number(e.target.value))}
                    className="bg-transparent text-sm font-mono font-bold text-cyan-300 focus:outline-none cursor-pointer"
                  >
                    {[1, 2, 3, 4, 5].map((n) => (
                      <option key={n} value={n} className="bg-slate-900 text-white">
                        {n}
                      </option>
                    ))}
                  </select>
                </div>

                <button
                  type="submit"
                  disabled={searching || !isActive}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs transition disabled:opacity-50"
                >
                  <Crosshair className={`w-3.5 h-3.5 ${searching ? 'animate-spin' : ''}`} />
                  {searching ? 'Scanning...' : 'Scan Heatmap'}
                </button>

                <button
                  type="button"
                  disabled={searching || !clue.trim() || !isActive}
                  onClick={() => onJumpShowdown(clue.trim(), count)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white font-bold text-xs transition disabled:opacity-50"
                >
                  <Zap className="w-3.5 h-3.5" />
                  5-Way Showdown
                </button>

                <button
                  type="button"
                  disabled={radarLoading || !clue.trim() || !isActive}
                  onClick={() => onRunAssassinRadar(clue.trim())}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/50 text-amber-200 font-bold text-xs transition disabled:opacity-50"
                >
                  <ShieldAlert className={`w-3.5 h-3.5 ${radarLoading ? 'animate-pulse' : ''}`} />
                  Assassin Radar
                </button>

                <button
                  type="button"
                  disabled={turnBusy || !clue.trim() || !isActive}
                  onClick={() => onExecuteTurn(clue.trim(), count, engine)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs transition disabled:opacity-50"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  {turnBusy ? 'Playing...' : 'Execute Turn'}
                </button>
              </form>

              {/* Engine Switcher Row */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-800/80">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400 mr-1">
                    AI Operative Brain:
                  </span>
                  {ENGINES.map((eng) => {
                    const active = engine === eng.id;
                    return (
                      <button
                        key={eng.id}
                        type="button"
                        disabled={searching}
                        onClick={() => handleEngineSwitch(eng.id)}
                        className={`px-2.5 py-1 rounded-lg border text-xs font-semibold transition flex items-center gap-1.5 ${
                          active
                            ? 'bg-emerald-500/20 border-emerald-400 text-emerald-100 shadow-sm shadow-emerald-500/20'
                            : 'bg-slate-950/70 border-slate-800 text-slate-400 hover:text-white hover:border-slate-600'
                        }`}
                      >
                        <span>{eng.label}</span>
                        <span className="hidden md:inline text-[10px] font-mono opacity-75">
                          {eng.sub}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {searchResult && (
                  <div className="flex items-center gap-2 text-xs font-mono">
                    <span
                      className={`px-2 py-0.5 rounded-md font-bold ${
                        searchResult.metrics.zero_hits
                          ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                          : searchResult.metrics.assassin_hit
                            ? 'bg-amber-500/25 text-amber-200 border border-amber-400'
                            : 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/40'
                      }`}
                    >
                      {searchResult.metrics.red_hits}/{searchResult.metrics.requested} Red (
                      {searchResult.metrics.precision_at_k}%)
                    </span>
                    <span className="text-slate-400">{searchResult.telemetry.server_ms} ms</span>
                  </div>
                )}
              </div>

              {/* Suggested Demo Clues */}
              {suggestedClues.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="text-slate-400 font-medium">Try Demo Clues:</span>
                  {suggestedClues.map((sc) => (
                    <button
                      key={sc.clue}
                      type="button"
                      onClick={() => handleSuggestedClick(sc)}
                      title={sc.why}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-slate-950 border border-slate-700/80 hover:border-cyan-400/70 text-cyan-200 transition"
                    >
                      <Sparkles className="w-3 h-3 text-cyan-400" />
                      <span className="font-semibold">"{sc.clue}"</span>
                      <span className="font-mono text-slate-400">({sc.count})</span>
                    </button>
                  ))}
                </div>
              )}

              {/* Dramatic Lexical Blindness Callout when BM25 / RUM returns 0 hits */}
              {searchResult?.metrics?.zero_hits && (
                <div className="rounded-lg border border-rose-500/50 bg-rose-950/40 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-rose-200">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                    <span>
                      <strong>{engine.toUpperCase()} returned 0 hits</strong> for "{searchResult.clue}" —
                      lexical search is blind when the clue word isn&apos;t literally in card text!
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleEngineSwitch('scann')}
                    className="px-2.5 py-1 rounded-md bg-cyan-500 text-slate-950 font-bold text-[11px] hover:bg-cyan-400 transition"
                  >
                    Switch to ScaNN Vector →
                  </button>
                </div>
              )}
            </div>
          ) : (
            /* MODE B: AlloyDB IS THE SPYMASTER -> Human clicks cards */
            <div className="rounded-xl border border-violet-500/40 bg-violet-950/25 p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-violet-300">
                  <Brain className="w-4 h-4" />
                  AlloyDB AI Spymaster Transmission (AVG Centroid + ScaNN + ai.generate)
                </div>
                {game?.active_ai_clue ? (
                  <div className="flex flex-wrap items-baseline gap-3">
                    <span className="text-2xl font-black tracking-wide text-white">
                      &ldquo;{game.active_ai_clue.clue}&rdquo;
                    </span>
                    <span className="px-2.5 py-0.5 rounded-full bg-violet-500/30 border border-violet-400/60 font-mono text-sm font-bold text-violet-100">
                      COUNT: {game.active_ai_clue.count}
                    </span>
                    <span className="text-xs text-slate-300">
                      Click cards below to guess your Red Agents!
                    </span>
                  </div>
                ) : (
                  <div className="text-sm text-slate-300">
                    Click &ldquo;Generate AI Clue&rdquo; to compute a vector centroid clue in SQL!
                  </div>
                )}

                {showAiReasoning && game?.active_ai_clue && (
                  <div className="mt-2 rounded-lg bg-slate-950/80 border border-violet-500/30 p-2.5 text-xs text-slate-300 space-y-1">
                    <div>
                      <strong className="text-violet-300">Spymaster Reasoning:</strong>{' '}
                      {game.active_ai_clue.reasoning}
                    </div>
                    <div className="font-mono text-[11px] text-slate-400">
                      Target Cluster: {(game.active_ai_clue.target_words || []).join(', ')} · ScaNN
                      Safe Neighbors:{' '}
                      {(game.active_ai_clue.scann_neighbors || [])
                        .map((n) => `${n.candidate_concept} (+${n.safety_margin})`)
                        .join(', ')}
                    </div>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowAiReasoning((v) => !v)}
                  className="px-3 py-1.5 rounded-lg border border-violet-500/40 bg-slate-950 text-xs font-semibold text-violet-200 hover:bg-violet-950/60 transition"
                >
                  {showAiReasoning ? 'Hide X-Ray' : 'Peek ScaNN X-Ray'}
                </button>
                <button
                  type="button"
                  disabled={turnBusy || !isActive}
                  onClick={onPassTurn}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-500/50 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-200 font-bold text-xs transition disabled:opacity-50"
                >
                  End Turn / Pass
                </button>
                <button
                  type="button"
                  disabled={turnBusy || !isActive}
                  onClick={onGenerateAiClue}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-violet-500 hover:bg-violet-400 text-white font-bold text-xs transition disabled:opacity-50"
                >
                  <Sparkles className={`w-3.5 h-3.5 ${turnBusy ? 'animate-spin' : ''}`} />
                  {turnBusy ? 'Thinking...' : 'Next AI Clue'}
                </button>
              </div>
            </div>
          )}

          {/* 5x5 INTERACTIVE CODENAMES BOARD */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
            {cards.map((card) => {
              const heat = heatmap[String(card.position)];
              const intensity = heat ? heat.intensity : 0;
              const isTop = !card.revealed && heat?.is_top_pick;
              const scoreLabel = !card.revealed ? formatScore(engine, heat) : null;

              const isRunnerUp = !card.revealed && heat && !isTop && heat.rank <= count + 3 && intensity > 0.35;
              const dynamicStyle =
                !card.revealed && heat && intensity > 0
                  ? {
                      background: isTop
                        ? `linear-gradient(145deg, rgba(16,185,129,${0.22 + intensity * 0.28}), rgba(15,23,42,0.94))`
                        : isRunnerUp
                          ? `linear-gradient(145deg, rgba(56,189,248,${0.14 + intensity * 0.22}), rgba(15,23,42,0.95))`
                          : `linear-gradient(145deg, rgba(56,189,248,${0.03 + intensity * 0.1}), rgba(15,23,42,0.96))`,
                      borderColor: isTop
                        ? 'rgba(52, 211, 153, 0.95)'
                        : isRunnerUp
                          ? 'rgba(56, 189, 248, 0.65)'
                          : `rgba(56, 189, 248, ${0.15 + intensity * 0.25})`,
                    }
                  : undefined;

              return (
                <button
                  key={card.position}
                  type="button"
                  onClick={() => handleCardClick(card)}
                  style={dynamicStyle}
                  title={`${card.word} (${card.category}): ${card.definition}`}
                  className={`codename-card relative rounded-xl border text-left p-2.5 min-h-[104px] flex flex-col justify-between overflow-hidden ${
                    card.revealed
                      ? revealedCardClasses(card.team)
                      : `bg-slate-900/90 border-slate-700/80 hover:border-cyan-400/70 ${
                          isTop ? 'top-pick-glow' : ''
                        }`
                  } ${
                    selectedCard?.position === card.position && !card.revealed
                      ? 'ring-2 ring-cyan-400/80'
                      : ''
                  }`}
                >
                  {/* Spymaster Keycard Top Strip */}
                  {(showKeycard || card.revealed) && (
                    <div className={`absolute top-0 left-0 right-0 h-1.5 ${teamBarStyle(card.team)}`} />
                  )}

                  {/* Top Row: Rank Badge + Score */}
                  <div className="flex items-center justify-between gap-1 pt-0.5 min-h-[18px]">
                    {isTop ? (
                      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-400 text-slate-950 font-mono text-[10px] font-extrabold">
                        #{heat.rank} PICK
                      </span>
                    ) : heat && !card.revealed ? (
                      <span className="font-mono text-[10px] text-slate-400">#{heat.rank}</span>
                    ) : card.revealed ? (
                      <span className="font-mono text-[9px] uppercase tracking-wider opacity-85 font-bold">
                        {card.team === 'assassin' ? '☠ ASSASSIN' : card.team}
                      </span>
                    ) : (
                      <span className="font-mono text-[9px] text-slate-600">
                        {String(card.position + 1).padStart(2, '0')}
                      </span>
                    )}

                    {scoreLabel && (
                      <span
                        className={`font-mono text-[10px] px-1.5 py-0.5 rounded ${
                          isTop
                            ? 'bg-emerald-950/80 text-emerald-300 border border-emerald-500/40 font-bold'
                            : 'bg-slate-950/75 text-cyan-300/90'
                        }`}
                      >
                        {scoreLabel}
                      </span>
                    )}
                  </div>

                  {/* Center Codeword */}
                  <div className="my-1 text-center">
                    <div
                      className={`font-extrabold tracking-wide leading-tight break-words ${
                        card.word.length > 10 ? 'text-xs' : 'text-sm'
                      } ${card.revealed ? 'text-white' : 'text-slate-100'}`}
                    >
                      {card.word}
                    </div>
                  </div>

                  {/* Bottom Row: Category / Spymaster Icon */}
                  <div className="flex items-center justify-between gap-1">
                    <span
                      className={`text-[9px] truncate ${
                        card.revealed ? 'text-white/75' : 'text-slate-400'
                      }`}
                    >
                      {card.category.split('&')[0].trim()}
                    </span>
                    {showKeycard && !card.revealed && card.team === 'assassin' && (
                      <Skull className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    )}
                    {showKeycard && !card.revealed && card.team === 'red' && (
                      <span className="w-2 h-2 rounded-full bg-rose-500 shrink-0" />
                    )}
                    {showKeycard && !card.revealed && card.team === 'blue' && (
                      <span className="w-2 h-2 rounded-full bg-sky-400 shrink-0" />
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Selected Card Dossier Bar */}
          {selectedCard && (
            <div className="rounded-xl border border-slate-800 bg-slate-900/80 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="space-y-0.5">
                <div className="flex items-center gap-2">
                  <span className="font-extrabold text-white text-sm">{selectedCard.word}</span>
                  <span className="px-2 py-0.5 rounded-full bg-slate-800 text-cyan-300 text-[10px] font-mono">
                    {selectedCard.category} · {selectedCard.difficulty}
                  </span>
                </div>
                <p className="text-slate-300">{selectedCard.definition}</p>
              </div>
              {selectedCard.associations?.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {selectedCard.associations.slice(0, 4).map((a) => (
                    <span
                      key={a}
                      className="px-2 py-0.5 rounded bg-slate-950 border border-slate-800 text-[10px] font-mono text-slate-400"
                    >
                      {a}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* RIGHT (4 cols): 2D Semantic Radar + Assassin Radar + Turn History */}
        <div className="xl:col-span-4 space-y-3.5">
          <SemanticRadar
            points={gameState?.radar_points || []}
            cards={cards}
            clue2d={searchResult?.clue_2d || null}
            clueWord={searchResult?.clue || clue}
            heatmap={heatmap}
            showKeycard={showKeycard}
            assassinMargin={searchResult?.assassin_margin || null}
          />

          {/* Smart-Batched ai.if() Assassin Radar Result */}
          {radarResult && (
            <div
              className={`rounded-xl border p-3.5 space-y-2.5 shadow-lg ${
                radarResult.assassin_flagged
                  ? 'border-rose-500/70 bg-rose-950/35'
                  : 'border-emerald-500/45 bg-emerald-950/20'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  {radarResult.assassin_flagged ? (
                    <ShieldAlert className="w-4 h-4 text-rose-400" />
                  ) : (
                    <ShieldCheck className="w-4 h-4 text-emerald-400" />
                  )}
                  <span className="text-xs font-extrabold uppercase tracking-wide text-white">
                    {radarResult.verdict}
                  </span>
                </div>
                <span className="text-[10px] font-mono text-slate-300">
                  {radarResult.telemetry.server_ms} ms
                </span>
              </div>

              <div className="flex flex-wrap gap-1.5 text-[10px] font-mono">
                <span className="px-2 py-0.5 rounded bg-violet-500/20 border border-violet-400/40 text-violet-200">
                  {radarResult.uses_aifunctionapply
                    ? '✓ Smart Batching (AIFunctionApply)'
                    : 'Scalar ai.if()'}
                </span>
                <span className="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-slate-300">
                  Scanned {radarResult.candidates.length} risk cards
                </span>
              </div>

              <div className="space-y-1 max-h-44 overflow-y-auto pr-1">
                {radarResult.candidates.map((c) => (
                  <div
                    key={c.position}
                    className={`flex items-center justify-between px-2.5 py-1 rounded-lg text-[11px] font-mono ${
                      c.team === 'assassin'
                        ? 'bg-amber-500/20 border border-amber-400/50 text-amber-100'
                        : 'bg-slate-950/70 text-slate-300'
                    }`}
                  >
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`w-2 h-2 rounded-full ${
                          c.team === 'red'
                            ? 'bg-rose-500'
                            : c.team === 'blue'
                              ? 'bg-sky-400'
                              : c.team === 'assassin'
                                ? 'bg-amber-400'
                                : 'bg-stone-400'
                        }`}
                      />
                      <span className="font-bold">{c.word}</span>
                      <span className="text-slate-500">cos {c.vector_sim}</span>
                    </div>
                    <span
                      className={
                        c.ai_flagged_link
                          ? c.team === 'assassin'
                            ? 'text-rose-300 font-bold'
                            : 'text-emerald-300 font-bold'
                          : 'text-slate-500'
                      }
                    >
                      {c.ai_flagged_link ? 'ai.if = TRUE' : 'false'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Turn History Log */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/75 p-3.5">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-1.5">
                <Flame className="w-4 h-4 text-rose-400" />
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-200">
                  Mission Turn Log
                </h3>
              </div>
              <span className="text-[10px] font-mono text-slate-400">{turns.length} turns</span>
            </div>

            {turns.length === 0 ? (
              <div className="text-xs text-slate-500 py-4 text-center">
                Scan a clue to preview the AI Search heatmap, then click{' '}
                <strong className="text-emerald-400">Execute Turn</strong>!
              </div>
            ) : (
              <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                {turns.map((t) => (
                  <div
                    key={t.turn_id}
                    className="rounded-lg bg-slate-950/85 border border-slate-800/90 p-2.5 text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-white">
                        T{t.turn_number}: &ldquo;{t.clue_word}&rdquo; ({t.clue_count})
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 font-mono text-[10px]">
                        {t.engine_used} · {t.server_ms}ms
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-300">{t.outcome}</div>
                    {Array.isArray(t.guessed_words) && t.guessed_words.length > 0 && (
                      <div className="flex flex-wrap gap-1 pt-0.5">
                        {t.guessed_words.map((gw, i) => (
                          <span
                            key={`${t.turn_id}-${i}`}
                            className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold ${
                              gw.team === 'red'
                                ? 'bg-rose-500/25 text-rose-200'
                                : gw.team === 'blue'
                                  ? 'bg-sky-500/25 text-sky-200'
                                  : gw.team === 'assassin'
                                    ? 'bg-amber-500/30 text-amber-200'
                                    : 'bg-stone-700/60 text-stone-300'
                            }`}
                          >
                            {gw.word}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Collapsible Live SQL & EXPLAIN Drawer */}
      <SqlDrawer
        telemetry={lastTelemetry}
        title="Live AlloyDB Express Search SQL & EXPLAIN Plan"
      />
    </div>
  );
}

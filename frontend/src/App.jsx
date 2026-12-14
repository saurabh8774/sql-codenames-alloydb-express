import React, { useEffect, useState } from 'react';
import { Crosshair, Database, HelpCircle, Layers, Shield, Swords, Zap } from 'lucide-react';
import { api } from './api';
import BoardArenaTab from './components/BoardArenaTab';
import VersusTab from './components/VersusTab';
import ShowdownTab from './components/ShowdownTab';
import CorpusExplorerTab from './components/CorpusExplorerTab';
import HowToPlayModal from './components/HowToPlayModal';

export default function App() {
  const [activeTab, setActiveTab] = useState('arena'); // arena | showdown | corpus
  const [overview, setOverview] = useState(null);
  const [gameState, setGameState] = useState(null);
  const [loadingGame, setLoadingGame] = useState(true);

  const [searchResult, setSearchResult] = useState(null);
  const [searching, setSearching] = useState(false);

  const [radarResult, setRadarResult] = useState(null);
  const [radarLoading, setRadarLoading] = useState(false);

  const [showdownResult, setShowdownResult] = useState(null);
  const [showdownLoading, setShowdownLoading] = useState(false);

  const [corpusResult, setCorpusResult] = useState(null);
  const [corpusLoading, setCorpusLoading] = useState(false);

  const [turnBusy, setTurnBusy] = useState(false);
  const [lastTelemetry, setLastTelemetry] = useState(null);
  const [errorBanner, setErrorBanner] = useState(null);
  const [howToOpen, setHowToOpen] = useState(false);

  const refreshOverview = async () => {
    try {
      const ov = await api.getOverview();
      setOverview(ov);
    } catch (err) {
      console.error('Overview refresh error:', err);
    }
  };

  const startNewGame = async (scenarioId = 'alloydb_express', roleMode = 'human_spymaster') => {
    setLoadingGame(true);
    setErrorBanner(null);
    setSearchResult(null);
    setRadarResult(null);
    setShowdownResult(null);
    try {
      const state = await api.createGame(scenarioId, roleMode);
      setGameState(state);
      // Immediately scan the opening demo clue in ScaNN mode so judges see the heatmap alive!
      if (roleMode === 'human_spymaster' && state.suggested_clues?.length > 0) {
        const first = state.suggested_clues[0];
        setSearching(true);
        try {
          const sr = await api.searchBoard(state.game.game_id, {
            clue: first.clue,
            count: first.count,
            mode: 'scann',
            include_explain: true,
          });
          setSearchResult(sr);
          setLastTelemetry(sr.telemetry);
        } finally {
          setSearching(false);
        }
      }
      refreshOverview();
    } catch (err) {
      setErrorBanner(err?.response?.data?.detail || err.message);
    } finally {
      setLoadingGame(false);
    }
  };

  useEffect(() => {
    refreshOverview();
    startNewGame('alloydb_express', 'human_spymaster');
    // Pre-run one crisp ScaNN query in Tab 3 so Corpus Lab is instantly populated
    api
      .searchCorpus({ query: 'open table format lakehouse analytics', mode: 'scann', limit: 12 })
      .then((res) => setCorpusResult(res))
      .catch(() => {});
  }, []);

  const handleSearchBoard = async (clue, count, mode) => {
    if (!gameState?.game?.game_id) return;
    setSearching(true);
    setErrorBanner(null);
    try {
      const res = await api.searchBoard(gameState.game.game_id, {
        clue,
        count,
        mode,
        include_explain: true,
      });
      setSearchResult(res);
      setLastTelemetry(res.telemetry);
    } catch (err) {
      setErrorBanner(err?.response?.data?.detail || err.message);
    } finally {
      setSearching(false);
    }
  };

  const handleExecuteTurn = async (clue, count, mode) => {
    if (!gameState?.game?.game_id) return;
    setTurnBusy(true);
    setErrorBanner(null);
    try {
      const res = await api.executeTurn(gameState.game.game_id, {
        clue,
        count,
        mode,
        include_explain: true,
      });
      setGameState(res.state);
      setSearchResult(null);
      setRadarResult(null);
      setLastTelemetry(res.search?.telemetry || null);
      refreshOverview();
    } catch (err) {
      setErrorBanner(err?.response?.data?.detail || err.message);
    } finally {
      setTurnBusy(false);
    }
  };

  const handleHumanGuess = async (position) => {
    if (!gameState?.game?.game_id) return;
    setTurnBusy(true);
    setErrorBanner(null);
    try {
      const res = await api.humanGuess(gameState.game.game_id, position);
      setGameState(res.state);
    } catch (err) {
      setErrorBanner(err?.response?.data?.detail || err.message);
    } finally {
      setTurnBusy(false);
    }
  };

  const handlePassTurn = async () => {
    if (!gameState?.game?.game_id) return;
    setTurnBusy(true);
    setErrorBanner(null);
    try {
      const res = await api.passTurn(gameState.game.game_id);
      setGameState(res.state);
      if (res.telemetry) setLastTelemetry(res.telemetry);
    } catch (err) {
      setErrorBanner(err?.response?.data?.detail || err.message);
    } finally {
      setTurnBusy(false);
    }
  };

  const handleGenerateAiClue = async () => {
    if (!gameState?.game?.game_id) return;
    setTurnBusy(true);
    setErrorBanner(null);
    try {
      const res = await api.generateAiClue(gameState.game.game_id);
      const refreshed = await api.getGame(gameState.game.game_id);
      setGameState(refreshed);
      setLastTelemetry(res.telemetry);
    } catch (err) {
      setErrorBanner(err?.response?.data?.detail || err.message);
    } finally {
      setTurnBusy(false);
    }
  };

  const handleRunAssassinRadar = async (clue) => {
    if (!gameState?.game?.game_id) return;
    setRadarLoading(true);
    setErrorBanner(null);
    try {
      const res = await api.runAssassinRadar(gameState.game.game_id, {
        clue,
        smart_batching: true,
      });
      setRadarResult(res);
      setLastTelemetry(res.telemetry);
    } catch (err) {
      setErrorBanner(err?.response?.data?.detail || err.message);
    } finally {
      setRadarLoading(false);
    }
  };

  const handleRunShowdown = async (clue, count) => {
    if (!gameState?.game?.game_id) return;
    setShowdownLoading(true);
    setErrorBanner(null);
    try {
      const res = await api.runShowdown(gameState.game.game_id, { clue, count });
      setShowdownResult(res);
      refreshOverview();
    } catch (err) {
      setErrorBanner(err?.response?.data?.detail || err.message);
    } finally {
      setShowdownLoading(false);
    }
  };

  const handleJumpShowdown = (clue, count) => {
    setActiveTab('showdown');
    handleRunShowdown(clue, count);
  };

  const handleSearchCorpus = async (payload) => {
    setCorpusLoading(true);
    setErrorBanner(null);
    try {
      const res = await api.searchCorpus(payload);
      setCorpusResult(res);
    } catch (err) {
      setErrorBanner(err?.response?.data?.detail || err.message);
    } finally {
      setCorpusLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col">
      {/* Top Navbar */}
      <header className="sticky top-0 z-30 border-b border-slate-800/90 bg-[#070B14]/90 backdrop-blur-md">
        <div className="max-w-[1440px] mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          {/* Brand */}
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-rose-500 via-cyan-500 to-violet-600 p-[1.5px] shadow-lg shadow-cyan-500/20">
              <div className="w-full h-full rounded-[10px] bg-slate-950 flex items-center justify-center">
                <Crosshair className="w-5 h-5 text-cyan-300" />
              </div>
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base sm:text-lg font-black tracking-tight text-white">
                  SQL CODENAMES
                </h1>
                <span className="px-2 py-0.5 rounded-full bg-cyan-500/15 border border-cyan-400/40 text-[10px] font-mono font-bold text-cyan-200 uppercase">
                  GCP Databases Edition
                </span>
              </div>
              <div className="text-[11px] text-slate-400 flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 text-emerald-300 font-mono">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  AlloyDB Express PG 18.4
                </span>
                <span>·</span>
                <span className="font-mono">
                  {overview?.stats?.total_words ?? 1016} GCP DB Vectors · ScaNN · BM25 · RUM · ai.rank()
                </span>
              </div>
            </div>
          </div>

          {/* 4 Navigation Tabs */}
          <nav className="flex flex-wrap items-center gap-1.5 bg-slate-900/90 border border-slate-800 p-1 rounded-xl">
            <button
              type="button"
              onClick={() => setActiveTab('arena')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                activeTab === 'arena'
                  ? 'bg-cyan-500 text-slate-950 shadow-sm'
                  : 'text-slate-300 hover:text-white hover:bg-slate-800/70'
              }`}
            >
              <Crosshair className="w-3.5 h-3.5" />
              1. Solo Arena
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('versus')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                activeTab === 'versus'
                  ? 'bg-gradient-to-r from-rose-500 to-sky-500 text-white shadow-sm'
                  : 'text-slate-300 hover:text-white hover:bg-slate-800/70'
              }`}
            >
              <Swords className="w-3.5 h-3.5" />
              2. 2-Player Versus
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('showdown')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                activeTab === 'showdown'
                  ? 'bg-amber-400 text-slate-950 shadow-sm'
                  : 'text-slate-300 hover:text-white hover:bg-slate-800/70'
              }`}
            >
              <Zap className="w-3.5 h-3.5" />
              3. 5-Engine Showdown
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('corpus')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                activeTab === 'corpus'
                  ? 'bg-violet-400 text-slate-950 shadow-sm'
                  : 'text-slate-300 hover:text-white hover:bg-slate-800/70'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              4. GCP DB ScaNN Lab
            </button>
          </nav>

          {/* How to Play + Cluster Stat Badge */}
          <div className="flex items-center gap-2 text-[11px] font-mono text-slate-400">
            <button
              type="button"
              onClick={() => setHowToOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-500/15 border border-cyan-400/50 text-cyan-200 hover:bg-cyan-500/25 font-sans font-bold text-xs transition"
            >
              <HelpCircle className="w-3.5 h-3.5" />
              How to Play
            </button>
            <span className="hidden lg:inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-800">
              <Database className="w-3.5 h-3.5 text-cyan-400" />
              {overview?.stats?.corpus_size || '7.8 MB'}
            </span>
            <span className="hidden xl:inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-800">
              <Shield className="w-3.5 h-3.5 text-emerald-400" />
              codenames
            </span>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 py-4 space-y-4">
        {errorBanner && (
          <div className="rounded-xl border border-rose-500/60 bg-rose-950/50 px-4 py-2.5 text-xs text-rose-200 flex items-center justify-between gap-2">
            <span>
              <strong>AlloyDB Error:</strong> {errorBanner}
            </span>
            <button
              type="button"
              onClick={() => setErrorBanner(null)}
              className="text-rose-300 hover:text-white font-bold"
            >
              Dismiss
            </button>
          </div>
        )}

        {activeTab === 'arena' && (
          <BoardArenaTab
            gameState={gameState}
            loadingGame={loadingGame}
            onNewGame={startNewGame}
            onSearchBoard={handleSearchBoard}
            onExecuteTurn={handleExecuteTurn}
            onHumanGuess={handleHumanGuess}
            onPassTurn={handlePassTurn}
            onGenerateAiClue={handleGenerateAiClue}
            onRunAssassinRadar={handleRunAssassinRadar}
            onJumpShowdown={handleJumpShowdown}
            searchResult={searchResult}
            searching={searching}
            radarResult={radarResult}
            radarLoading={radarLoading}
            turnBusy={turnBusy}
            lastTelemetry={lastTelemetry}
          />
        )}

        {activeTab === 'versus' && <VersusTab overview={overview} />}

        {activeTab === 'showdown' && (
          <ShowdownTab
            gameState={gameState}
            showdownResult={showdownResult}
            showdownLoading={showdownLoading}
            onRunShowdown={handleRunShowdown}
            leaderboard={overview?.leaderboard || []}
          />
        )}

        {activeTab === 'corpus' && (
          <CorpusExplorerTab
            overview={overview}
            activeGameId={gameState?.game?.game_id}
            corpusResult={corpusResult}
            corpusLoading={corpusLoading}
            onSearchCorpus={handleSearchCorpus}
          />
        )}
      </main>

      {/* Subtle Footer */}
      <footer className="border-t border-slate-900/90 py-3 px-4 text-center text-[11px] font-mono text-slate-500">
        SQL Codenames: GCP Databases Edition · Powered by Google Cloud AlloyDB Express (PostgreSQL 18.4) ·{' '}
        <span className="text-cyan-400/80">alloydb_scann</span> +{' '}
        <span className="text-emerald-400/80">pg_textsearch (BM25)</span> +{' '}
        <span className="text-sky-400/80">RUM</span> +{' '}
        <span className="text-violet-400/80">ai.rank() &amp; Smart-Batched ai.if()</span>
      </footer>

      <HowToPlayModal open={howToOpen} onClose={() => setHowToOpen(false)} />
    </div>
  );
}

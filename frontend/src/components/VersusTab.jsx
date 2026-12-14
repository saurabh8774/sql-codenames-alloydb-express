import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRightLeft,
  BookOpen,
  Brain,
  Check,
  Clock,
  Database,
  Eye,
  EyeOff,
  Flame,
  Layers,
  Radio,
  RefreshCw,
  Rocket,
  ShieldAlert,
  ShieldCheck,
  Skull,
  Snowflake,
  Sparkles,
  Swords,
  Trophy,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react';
import { api } from '../api';
import { sfx } from '../utils/sounds';
import SqlDrawer from './SqlDrawer';

const GCP_DATABASE_OPTIONS = [
  {
    id: 'AlloyDB',
    icon: '⚡',
    tagline: 'ScaNN, Columnar, Iceberg, AI Functions',
    accent: 'cyan',
    fallbackCount: 136,
  },
  {
    id: 'Cloud Spanner',
    icon: '🌍',
    tagline: 'TrueTime, Paxos, Graph GQL, Multi-Region',
    accent: 'sky',
    fallbackCount: 136,
  },
  {
    id: 'BigQuery',
    icon: '📊',
    tagline: 'Dremel, Slots, BQML, BigLake, BI Engine',
    accent: 'indigo',
    fallbackCount: 136,
  },
  {
    id: 'Cloud SQL',
    icon: '🐘',
    tagline: 'Postgres, MySQL, SQL Server, Enterprise Plus',
    accent: 'blue',
    fallbackCount: 143,
  },
  {
    id: 'Firestore',
    icon: '🔥',
    tagline: 'Document DB, Mongo Compat, Realtime, Vector',
    accent: 'amber',
    fallbackCount: 118,
  },
  {
    id: 'Cloud Bigtable',
    icon: '📈',
    tagline: 'Wide-Column, LSM-Tree, Time Series, SQL',
    accent: 'emerald',
    fallbackCount: 115,
  },
  {
    id: 'Memorystore',
    icon: '🚀',
    tagline: 'Valkey, Redis, Sub-ms Cache, Vector RAM',
    accent: 'rose',
    fallbackCount: 114,
  },
  {
    id: 'DMS & Datastream',
    icon: '🔄',
    tagline: 'Zero-Downtime Migration, Serverless CDC',
    accent: 'violet',
    fallbackCount: 118,
  },
];

const ALL_GCP_DB_IDS = GCP_DATABASE_OPTIONS.map((d) => d.id);

const AI_ENGINES = [
  { id: 'scann', label: 'ScaNN' },
  { id: 'hybrid', label: 'Hybrid RRF' },
  { id: 'bm25', label: 'BM25' },
  { id: 'rum', label: 'RUM' },
  { id: 'hybrid_rerank', label: 'Hybrid + ai.rank()' },
];

export default function VersusTab({ overview }) {
  // Pre-Game Lobby State (Pure GCP Database Multi-Selection — 1..8 Databases!)
  const [selectedDbs, setSelectedDbs] = useState(['AlloyDB', 'Cloud Spanner', 'BigQuery']);
  const [p1Name, setP1Name] = useState('Player 1 · Red');
  const [p2Name, setP2Name] = useState('Player 2 · Blue');
  const [startingTeam, setStartingTeam] = useState('red');
  const [turnDuration, setTurnDuration] = useState(60); // 45 | 60 | 0
  const [muted, setMuted] = useState(false);

  // Active Match State
  const [vsState, setVsState] = useState(null);
  const [deckInfo, setDeckInfo] = useState(null);
  const [showDeckModal, setShowDeckModal] = useState(false);
  const [buildingDeck, setBuildingDeck] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  // Turn Controls (AI Spymaster drives clues automatically — zero manual blank inputs!)
  const [aiEngine, setAiEngine] = useState('hybrid');
  const [showAiXray, setShowAiXray] = useState(false);
  const [showKeycard, setShowKeycard] = useState(false);
  const [turnDebrief, setTurnDebrief] = useState(null);
  const [clueLoading, setClueLoading] = useState(false);
  const [timeLeft, setTimeLeft] = useState(60);
  const [bannerMsg, setBannerMsg] = useState('');
  const [pingCard, setPingCard] = useState(null);
  const [shieldRadar, setShieldRadar] = useState(null);
  const [lastTelemetry, setLastTelemetry] = useState(null);

  const game = vsState?.game;
  const cards = vsState?.cards || [];
  const turns = vsState?.turns || [];
  const activeTeam = game?.current_turn || 'red';
  const isRedTurn = activeTeam === 'red';
  const isActive = game?.status === 'active';
  const phase = game?.turn_phase || 'clue';
  const activeClue = game?.active_clue || null;
  const powerups = game?.powerups || {
    red: { scann_ping: 1, assassin_shield: 1, time_freeze: 1 },
    blue: { scann_ping: 1, assassin_shield: 1, time_freeze: 1 },
  };
  const teamPowerups = powerups[activeTeam] || { scann_ping: 0, assassin_shield: 0, time_freeze: 0 };
  const activePlayerName = isRedTurn
    ? game?.player1_name || p1Name
    : game?.player2_name || p2Name;

  const timerRef = useRef(null);

  const dbCountMap = {};
  for (const row of overview?.categories || []) {
    dbCountMap[row.category] = Number(row.cnt) || 0;
  }

  const getDbCardCount = (dbOpt) => dbCountMap[dbOpt.id] || dbOpt.fallbackCount;

  const selectedPoolSize = GCP_DATABASE_OPTIONS.filter((d) => selectedDbs.includes(d.id)).reduce(
    (sum, d) => sum + getDbCardCount(d),
    0
  );

  const toggleDb = (dbId) => {
    setSelectedDbs((prev) =>
      prev.includes(dbId) ? prev.filter((x) => x !== dbId) : [...prev, dbId]
    );
  };

  const selectAllDbs = () => setSelectedDbs([...ALL_GCP_DB_IDS]);

  const startDatabaseMatch = async (opts = {}) => {
    const chosenDbs = opts.databases ?? selectedDbs;
    if (!chosenDbs || chosenDbs.length === 0) {
      setError('Select at least 1 Google Cloud Database to build your match deck!');
      return;
    }
    setBuildingDeck(true);
    setError(null);
    setPingCard(null);
    setShieldRadar(null);
    setShowAiXray(false);
    setShowKeycard(false);
    setTurnDebrief(null);

    try {
      const starter = opts.starting_team ?? startingTeam;
      const data = await api.createVersusGame({
        databases: chosenDbs,
        player1_name: p1Name,
        player2_name: p2Name,
        starting_team: starter,
        reserve_word_ids: opts.reserve_word_ids || null,
        deck_word_ids: opts.deck_word_ids || null,
      });
      setVsState(data);
      setDeckInfo(data.deck || null);
      if (data.opening_clue_telemetry || data.deck_telemetry) {
        setLastTelemetry(data.opening_clue_telemetry || data.deck_telemetry);
      }
      setTimeLeft(turnDuration);
      sfx.lockClue(muted);
      const firstName = starter === 'red' ? data.game.player1_name : data.game.player2_name;
      const deckCnt = data.deck?.total_cards || 54;
      const openingClue = data.game?.active_clue;
      setBannerMsg(
        openingClue
          ? `🤖 AlloyDB Spymaster deals "${openingClue.clue}" (${openingClue.count}) for ${firstName} — Click cards below to guess!`
          : `⚔️ ${deckCnt}-card GCP Database deck ready! ${firstName} goes first!`
      );
    } catch (err) {
      setError(err?.response?.data?.detail || err.message);
    } finally {
      setBuildingDeck(false);
    }
  };

  // Auto-generate AlloyDB AI Spymaster clue whenever a turn flips into 'clue' phase!
  const fetchAutoAiClue = async (gameId, teamLabel) => {
    setClueLoading(true);
    setShowAiXray(false);
    setError(null);
    try {
      const res = await api.versusAiClue(gameId);
      setVsState(res.state);
      setLastTelemetry(res.telemetry);
      sfx.lockClue(muted);
      setBannerMsg(
        `🤖 AlloyDB Spymaster gave ${teamLabel} "${res.active_clue.clue}" (${res.active_clue.count}) — Click cards below!`
      );
    } catch (err) {
      setError(err?.response?.data?.detail || err.message);
    } finally {
      setClueLoading(false);
    }
  };

  useEffect(() => {
    if (vsState && isActive && phase === 'clue' && !clueLoading && !buildingDeck && game?.game_id) {
      fetchAutoAiClue(game.game_id, activePlayerName);
    }
  }, [game?.game_id, game?.current_turn, phase, isActive]);

  // Reset turn clock whenever active player or game changes
  useEffect(() => {
    if (turnDuration > 0 && vsState) {
      setTimeLeft(turnDuration);
    }
  }, [game?.game_id, game?.current_turn, turnDuration]);

  // Countdown tick
  useEffect(() => {
    if (timerRef.current) clearInterval(timerRef.current);
    if (!vsState || !isActive || turnDuration <= 0 || buildingDeck) return undefined;

    timerRef.current = setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          clearInterval(timerRef.current);
          if (game?.game_id) {
            api
              .versusEndTurn(game.game_id)
              .then((res) => {
                sfx.neutral(muted);
                setVsState(res.state);
                setShowAiXray(false);
                setPingCard(null);
                setShieldRadar(null);
                setBannerMsg(`⏱️ Time expired! ${res.outcome}`);
              })
              .catch(() => {});
          }
          return 0;
        }
        if (prev <= 9) sfx.tick(muted);
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timerRef.current);
  }, [vsState, isActive, turnDuration, buildingDeck, game?.game_id, game?.current_turn, muted]);

  const handleCardGuess = async (card) => {
    if (!game?.game_id || !isActive || card.revealed || busy || clueLoading) return;
    if (phase !== 'guess' || !activeClue) {
      setBannerMsg(`🤖 Waiting for AlloyDB AI Spymaster clue...`);
      return;
    }

    // 0 ms Optimistic UI Flip + Instant SFX + Clear Debrief while single AlloyDB ACID tx commits!
    const prevState = vsState;
    const prevClue = activeClue;
    const playerLabel = isRedTurn ? game.player1_name || p1Name : game.player2_name || p2Name;
    const oppLabel = isRedTurn ? game.player2_name || p2Name : game.player1_name || p1Name;
    const isHit = card.team === activeTeam;
    const isAssassin = card.team === 'assassin';
    const isOpp = !isHit && !isAssassin && card.team !== 'neutral';
    const eventType = isAssassin ? 'assassin' : isHit ? 'hit' : isOpp ? 'opponent' : 'neutral';

    if (isAssassin) sfx.assassin(muted);
    else if (isHit) {
      const nextStreak = (activeTeam === 'red' ? game.red_streak || 0 : game.blue_streak || 0) + 1;
      sfx.hit(muted, nextStreak);
    } else if (isOpp) sfx.opponent(muted);
    else sfx.neutral(muted);

    setTurnDebrief({
      type: eventType,
      cardWord: card.word,
      cardCategory: card.category,
      cardTeam: card.team,
      activeTeam,
      playerLabel,
      oppLabel,
      clueWord: prevClue?.clue || '',
      clueCount: prevClue?.count || 0,
      targetWords: prevClue?.target_words || [],
      reasoning: prevClue?.reasoning || '',
      pointsDelta: isHit ? 100 : 0,
      gameOver: isAssassin,
    });

    setVsState((cur) => {
      if (!cur) return cur;
      const nextCards = cur.cards.map((c) =>
        c.position === card.position ? { ...c, revealed: true } : c
      );
      return { ...cur, cards: nextCards };
    });
    setPingCard(null);
    setBusy(true);
    setError(null);

    try {
      const res = await api.versusGuess(game.game_id, card.position);
      setVsState(res.state);
      setBannerMsg(res.outcome);
      setTurnDebrief((cur) =>
        cur
          ? {
              ...cur,
              pointsDelta: res.points_delta ?? cur.pointsDelta,
              gameOver: res.status !== 'active',
            }
          : cur
      );
      if (res.status !== 'active' && !isAssassin) {
        sfx.victory(muted);
      }
      if (res.turn_ended) {
        setShowAiXray(false);
        setShieldRadar(null);
      }
    } catch (err) {
      setVsState(prevState);
      setTurnDebrief(null);
      setError(err?.response?.data?.detail || err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleAiAutoGuess = async () => {
    if (!game?.game_id || !isActive || phase !== 'guess' || busy || clueLoading) return;
    const prevClue = activeClue;
    const playerLabel = isRedTurn ? game.player1_name || p1Name : game.player2_name || p2Name;
    const oppLabel = isRedTurn ? game.player2_name || p2Name : game.player1_name || p1Name;
    setBusy(true);
    setError(null);
    try {
      const res = await api.versusAiGuess(game.game_id, aiEngine);
      setVsState(res.state);
      setPingCard(null);
      setShieldRadar(null);
      setShowAiXray(false);
      setLastTelemetry(res.search?.telemetry || null);
      setBannerMsg(res.outcome);
      const lastStep = res.steps?.[res.steps.length - 1];
      if (lastStep?.picked) {
        const pickedCard = cards.find((c) => c.position === lastStep.picked.position);
        setTurnDebrief({
          type: lastStep.event_type || 'neutral',
          cardWord: lastStep.picked.word,
          cardCategory: pickedCard?.category || '',
          cardTeam: lastStep.picked.team,
          activeTeam,
          playerLabel,
          oppLabel,
          clueWord: prevClue?.clue || '',
          clueCount: prevClue?.count || 0,
          targetWords: prevClue?.target_words || [],
          reasoning: prevClue?.reasoning || '',
          pointsDelta: lastStep.points_delta || 0,
          gameOver: res.state.game.status !== 'active',
        });
      }
      if (res.state.game.status !== 'active') sfx.victory(muted);
      else sfx.hit(muted, 2);
    } catch (err) {
      setError(err?.response?.data?.detail || err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleEndTurn = async () => {
    if (!game?.game_id || !isActive || busy || clueLoading) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.versusEndTurn(game.game_id);
      sfx.neutral(muted);
      setVsState(res.state);
      setShowAiXray(false);
      setPingCard(null);
      setShieldRadar(null);
      setBannerMsg(res.outcome);
    } catch (err) {
      setError(err?.response?.data?.detail || err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleRerollAiClue = () => {
    if (!game?.game_id || !isActive || busy || clueLoading) return;
    fetchAutoAiClue(game.game_id, activePlayerName);
  };

  const handlePowerup = async (powerupType) => {
    if (!game?.game_id || !isActive || busy || clueLoading) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.versusPowerup(game.game_id, {
        powerup_type: powerupType,
        clue_text: activeClue?.clue || null,
      });
      setVsState(res.state);
      sfx.powerup(muted);
      if (res.telemetry) setLastTelemetry(res.telemetry);

      if (powerupType === 'scann_ping' && res.ping_card) {
        setPingCard(res.ping_card);
        setBannerMsg(
          `📡 ScaNN Radar Ping locked onto ${res.ping_card.word} (cosine ${res.ping_card.vector_sim}) — pulsing in gold!`
        );
      } else if (powerupType === 'assassin_shield' && res.radar) {
        setShieldRadar(res.radar);
        setBannerMsg(
          `🛡️ Assassin Shield (${res.radar.uses_aifunctionapply ? 'Smart-Batched ai.if()' : 'ai.if()'}): ${res.radar.verdict}`
        );
      } else if (powerupType === 'time_freeze') {
        setTimeLeft((t) => t + (res.bonus_seconds || 20));
        setBannerMsg(`❄️ Time Freeze Activated! +${res.bonus_seconds || 20}s added to ${activePlayerName}'s clock!`);
      }
    } catch (err) {
      setError(err?.response?.data?.detail || err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleRound2Reserve = () => {
    const nextStarter = startingTeam === 'red' ? 'blue' : 'red';
    setStartingTeam(nextStarter);
    startDatabaseMatch({
      databases: deckInfo?.databases || selectedDbs,
      starting_team: nextStarter,
      reserve_word_ids: deckInfo?.reserve_word_ids || null,
      deck_word_ids: deckInfo?.deck_word_ids || null,
    });
  };

  const handleChangeTopic = () => {
    if (timerRef.current) clearInterval(timerRef.current);
    setVsState(null);
    setDeckInfo(null);
    setPingCard(null);
    setShieldRadar(null);
    setShowAiXray(false);
    setShowKeycard(false);
    setTurnDebrief(null);
    setError(null);
  };

  const teamBarStyle = (team) => {
    if (team === 'red') return 'bg-gradient-to-r from-rose-500 to-red-500';
    if (team === 'blue') return 'bg-gradient-to-r from-sky-400 to-blue-500';
    if (team === 'assassin') return 'bg-gradient-to-r from-amber-400 via-red-600 to-amber-400';
    return 'bg-stone-400/75';
  };

  const revealedCardClasses = (team) => {
    if (team === 'red')
      return 'bg-gradient-to-br from-rose-600/95 to-red-800/95 border-rose-400 text-white shadow-lg shadow-rose-950/60';
    if (team === 'blue')
      return 'bg-gradient-to-br from-sky-600/95 to-blue-800/95 border-sky-400 text-white shadow-lg shadow-blue-950/60';
    if (team === 'assassin')
      return 'assassin-stripe border-amber-400 text-amber-200 shadow-xl shadow-red-950/80 ring-2 ring-red-500';
    return 'bg-stone-800/85 border-stone-500/60 text-stone-300';
  };

  // =========================================================================
  // PRE-GAME LOBBY: Pure Google Cloud Database Multi-Selector (1..8 GCP DBs!)
  // =========================================================================
  if (!vsState) {
    const allSelected = selectedDbs.length === ALL_GCP_DB_IDS.length;
    return (
      <div className="max-w-4xl mx-auto py-3 space-y-4">
        <div className="rounded-2xl border border-cyan-500/35 bg-gradient-to-b from-slate-900/95 to-[#080D1B] p-6 sm:p-7 shadow-2xl space-y-6">
          {/* Header */}
          <div className="text-center space-y-2">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-gradient-to-r from-rose-500/20 to-sky-500/20 border border-cyan-400/40 text-xs font-mono font-bold text-cyan-200">
              <Database className="w-3.5 h-3.5 text-cyan-300" />
              2-Player Head-to-Head · 100% Google Cloud Databases Edition
            </div>
            <h2 className="text-2xl sm:text-3xl font-black text-white tracking-tight">
              Choose Your Google Cloud Databases
            </h2>
            <p className="text-xs sm:text-sm text-slate-400 max-w-2xl mx-auto">
              Select <strong className="text-slate-200">1 or more GCP Databases</strong> below —
              AlloyDB Express deals a balanced <strong className="text-cyan-300">54+ card deck</strong>{' '}
              strictly from your selected database features (25 live on the board + 29 in reserve for
              zero-repeat Round 2), driven by our automatic{' '}
              <code className="text-violet-300">AlloyDB AI Spymaster</code>!
            </p>
          </div>

          {error && (
            <div className="rounded-xl border border-rose-500/60 bg-rose-950/40 px-4 py-2.5 text-xs text-rose-200">
              {error}
            </div>
          )}

          {/* GCP Database Selection Form */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              startDatabaseMatch();
            }}
            className="space-y-5"
          >
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="block text-xs font-bold uppercase tracking-wider text-cyan-300">
                  1. Pick Google Cloud Databases ({selectedDbs.length}/8 selected ·{' '}
                  {selectedPoolSize.toLocaleString()}-card pool)
                </label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={selectAllDbs}
                    className={`inline-flex items-center gap-1 px-3 py-1 rounded-full border text-[11px] font-bold transition ${
                      allSelected
                        ? 'bg-amber-400/25 border-amber-300 text-amber-100'
                        : 'bg-amber-500/15 border-amber-400/50 text-amber-200 hover:bg-amber-500/25'
                    }`}
                  >
                    ★ Select All 8 GCP Databases
                  </button>
                  {selectedDbs.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedDbs([])}
                      className="text-[11px] font-mono text-slate-400 hover:text-rose-300 underline"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>

              {/* 8 Google Cloud Database Cards Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                {GCP_DATABASE_OPTIONS.map((dbOpt) => {
                  const isPicked = selectedDbs.includes(dbOpt.id);
                  const cardCnt = getDbCardCount(dbOpt);
                  return (
                    <button
                      key={dbOpt.id}
                      type="button"
                      onClick={() => toggleDb(dbOpt.id)}
                      className={`group relative rounded-xl border p-3.5 text-left transition-all ${
                        isPicked
                          ? 'bg-cyan-500/15 border-cyan-400 ring-1 ring-cyan-400/50 shadow-md shadow-cyan-950/50'
                          : 'bg-slate-950/80 border-slate-800 hover:border-slate-600'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="text-lg leading-none">{dbOpt.icon}</span>
                          <span
                            className={`text-sm font-black tracking-tight ${
                              isPicked ? 'text-white' : 'text-slate-200 group-hover:text-white'
                            }`}
                          >
                            {dbOpt.id}
                          </span>
                        </div>
                        <span
                          className={`w-5 h-5 rounded-md flex items-center justify-center border shrink-0 transition ${
                            isPicked
                              ? 'bg-cyan-400 border-cyan-300 text-slate-950'
                              : 'bg-slate-900 border-slate-700 text-transparent'
                          }`}
                        >
                          <Check className="w-3.5 h-3.5 stroke-[3]" />
                        </span>
                      </div>
                      <p className="mt-1.5 text-[11px] text-slate-400 leading-snug">
                        {dbOpt.tagline}
                      </p>
                      <div className="mt-2 flex items-center justify-between text-[10px] font-mono">
                        <span className={isPicked ? 'text-cyan-300 font-bold' : 'text-slate-500'}>
                          {cardCnt} feature cards
                        </span>
                        {isPicked && (
                          <span className="text-emerald-300 font-bold">INCLUDED</span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Balanced Deck Preview Strip */}
              <div className="rounded-xl bg-slate-950/75 border border-slate-800 px-3.5 py-2 text-[11px] font-mono text-slate-300 flex flex-wrap items-center justify-between gap-2">
                {selectedDbs.length === 0 ? (
                  <span className="text-amber-300">
                    👆 Click 1 or more Google Cloud Databases above to assemble your match deck.
                  </span>
                ) : (
                  <>
                    <span>
                      ✅ Dealing evenly from{' '}
                      <strong className="text-cyan-300">
                        {allSelected ? 'All 8 GCP Databases' : selectedDbs.join(' + ')}
                      </strong>
                    </span>
                    <span className="text-emerald-300">
                      54+ card deck · ~{Math.max(3, Math.floor(25 / selectedDbs.length))} cards/DB on
                      5×5 board
                    </span>
                  </>
                )}
              </div>
            </div>

            {/* Player Names, Starter & Timer */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
              <div>
                <label className="block text-[10px] font-mono uppercase text-rose-300 mb-1">
                  Player 1 (Red Team)
                </label>
                <input
                  type="text"
                  value={p1Name}
                  onChange={(e) => setP1Name(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-rose-500/40 text-xs font-bold text-white focus:outline-none focus:border-rose-400"
                />
              </div>
              <div>
                <label className="block text-[10px] font-mono uppercase text-sky-300 mb-1">
                  Player 2 (Blue Team)
                </label>
                <input
                  type="text"
                  value={p2Name}
                  onChange={(e) => setP2Name(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-sky-500/40 text-xs font-bold text-white focus:outline-none focus:border-sky-400"
                />
              </div>
              <div>
                <label className="block text-[10px] font-mono uppercase text-slate-400 mb-1">
                  Who Goes First?
                </label>
                <select
                  value={startingTeam}
                  onChange={(e) => setStartingTeam(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs font-semibold text-white"
                >
                  <option value="red">🔴 Red Starts (9 Cards)</option>
                  <option value="blue">🔵 Blue Starts (9 Cards)</option>
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-mono uppercase text-slate-400 mb-1">
                  Turn Countdown
                </label>
                <select
                  value={turnDuration}
                  onChange={(e) => setTurnDuration(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs font-semibold text-white"
                >
                  <option value={45}>⚡ Blitz (45s)</option>
                  <option value={60}>⏱️ Standard (60s)</option>
                  <option value={0}>∞ Unlimited</option>
                </select>
              </div>
            </div>

            {/* Submit CTA */}
            <button
              type="submit"
              disabled={buildingDeck || selectedDbs.length === 0}
              className="w-full py-3.5 px-5 rounded-xl bg-gradient-to-r from-rose-500 via-cyan-500 to-sky-500 hover:brightness-110 text-slate-950 font-black text-sm tracking-wide shadow-lg shadow-cyan-500/20 flex items-center justify-center gap-2 transition disabled:opacity-45"
            >
              {buildingDeck ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  Dealing 54+ Card GCP Database Deck &amp; Computing Opening AI Clue...
                </>
              ) : (
                <>
                  <Rocket className="w-4 h-4" />
                  Deal 54+ Card Match ({selectedDbs.length}{' '}
                  {selectedDbs.length === 1 ? 'GCP Database' : 'GCP Databases'}) &amp; Start!
                </>
              )}
            </button>
          </form>
        </div>
      </div>
    );
  }

  // =========================================================================
  // LIVE 2-PLAYER HEAD-TO-HEAD ARENA (Zero Hardcoded Scenario Tabs!)
  // =========================================================================
  const timerPct = turnDuration > 0 ? Math.min(100, Math.round((timeLeft / turnDuration) * 100)) : 100;

  return (
    <div className="space-y-4">
      {/* Clean Active Topic Header (NO hardcoded scenario pills!) */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/80 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          <span className="inline-flex items-center gap-1.5 text-xs font-black uppercase tracking-wider text-amber-300 shrink-0">
            <Swords className="w-4 h-4" />
            2-Player Match
          </span>
          <span className="px-3 py-1 rounded-full bg-cyan-500/15 border border-cyan-400/50 text-xs font-bold text-cyan-100 truncate max-w-xs sm:max-w-md">
            🗄️ GCP DBs: {deckInfo?.topic || game?.topic_prompt || game?.scenario_name}
          </span>
          {deckInfo && (
            <button
              type="button"
              onClick={() => setShowDeckModal(true)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-violet-500/15 border border-violet-400/45 hover:bg-violet-500/25 text-violet-200 text-xs font-mono font-bold transition"
            >
              <BookOpen className="w-3.5 h-3.5" />
              {deckInfo.total_cards}-Card Deck ({deckInfo.reserve_word_ids?.length || 0} Reserve)
              {deckInfo.new_cards_added > 0 && (
                <span className="px-1.5 py-0.2 rounded bg-emerald-500/25 text-emerald-300 text-[10px]">
                  +{deckInfo.new_cards_added} NEW
                </span>
              )}
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowKeycard((v) => !v)}
            title="Preview the hidden Red / Blue / Neutral / Assassin team colors underneath unrevealed cards (great for testing & demos)"
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-bold transition ${
              showKeycard
                ? 'bg-amber-400/20 border-amber-400 text-amber-200 shadow-sm shadow-amber-500/20'
                : 'bg-slate-950 border-slate-700 text-slate-300 hover:border-amber-400/60 hover:text-amber-200'
            }`}
          >
            {showKeycard ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            {showKeycard ? 'Hide Colors (Peek ON)' : 'Peek Hidden Colors'}
          </button>

          <button
            type="button"
            onClick={() => setMuted((m) => !m)}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-semibold transition ${
              muted
                ? 'bg-slate-950 border-slate-800 text-slate-500'
                : 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
            }`}
          >
            {muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
            {muted ? 'Muted' : 'SFX ON'}
          </button>

          {deckInfo?.reserve_word_ids?.length >= 25 && (
            <button
              type="button"
              disabled={buildingDeck}
              onClick={handleRound2Reserve}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-amber-500/50 bg-amber-500/15 hover:bg-amber-500/25 text-amber-200 text-xs font-bold transition"
            >
              <Layers className="w-3.5 h-3.5" />
              Round 2 (Next 25 Cards)
            </button>
          )}

          <button
            type="button"
            onClick={handleChangeTopic}
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg border border-cyan-500/50 bg-slate-950 hover:bg-cyan-500/15 text-cyan-200 text-xs font-bold transition"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Change Databases
          </button>
        </div>
      </div>

      {/* Subtle Deck Provenance Strip */}
      {deckInfo?.source && (
        <div className="px-3 py-1.5 rounded-lg bg-slate-950/80 border border-slate-800/80 text-[11px] font-mono text-slate-400 flex flex-wrap items-center justify-between gap-2">
          <span>✨ {deckInfo.source}</span>
          <span>25 active on board · {deckInfo.reserve_word_ids?.length || 0} held for zero-repeat Round 2</span>
        </div>
      )}

      {showKeycard && isActive && (
        <div className="px-3.5 py-2 rounded-xl bg-amber-950/35 border border-amber-400/50 text-xs text-amber-100 flex flex-wrap items-center justify-between gap-2">
          <span>
            👁️ <strong>Peek Hidden Colors ON (Demo / Spymaster Keycard):</strong> Top bars &amp;
            corner badges reveal each card&apos;s secret owner (🔴 Red · 🔵 Blue · ⚪ Neutral · ☠️
            Assassin). Click <strong>Hide Colors</strong> for normal blind play.
          </span>
          <button
            type="button"
            onClick={() => setShowKeycard(false)}
            className="px-2 py-0.5 rounded bg-amber-400/20 border border-amber-400/50 text-amber-200 font-bold text-[11px] hover:bg-amber-400/30"
          >
            Hide Now
          </button>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-rose-500/60 bg-rose-950/40 px-4 py-2 text-xs text-rose-200 flex items-center justify-between">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="font-bold text-rose-300">
            Dismiss
          </button>
        </div>
      )}

      {/* HEAD-TO-HEAD SCOREBOARD + ACTIVE PLAYER TURN INDICATOR */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-stretch">
        {/* Player 1 (Red) */}
        <div
          className={`lg:col-span-4 rounded-2xl border p-3.5 transition-all ${
            isActive && isRedTurn
              ? 'bg-gradient-to-br from-rose-950/80 via-slate-900 to-slate-950 border-rose-400 ring-2 ring-rose-500/50 shadow-xl shadow-rose-950/60'
              : 'bg-slate-900/60 border-slate-800 opacity-75'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-3 h-3 rounded-full bg-rose-500 shrink-0" />
              <span className="font-black text-sm text-white truncate">
                {game?.player1_name || p1Name}
              </span>
            </div>
            {isActive && isRedTurn && (
              <span className="px-2 py-0.5 rounded-full bg-rose-500 text-white font-mono text-[10px] font-black uppercase animate-pulse shrink-0">
                ● ACTIVE TURN
              </span>
            )}
          </div>
          <div className="mt-2.5 flex items-end justify-between">
            <div>
              <div className="text-[10px] font-mono uppercase text-rose-300/80">Agents Left</div>
              <div className="text-3xl font-mono font-black text-rose-200 leading-none">
                {game?.red_remaining ?? 9}
              </div>
            </div>
            <div className="text-right">
              <div className="text-[10px] font-mono uppercase text-slate-400">Arcade Score</div>
              <div className="text-xl font-mono font-black text-white leading-none">
                {game?.red_score ?? 0}{' '}
                <span className="text-[10px] font-normal text-slate-400">PTS</span>
              </div>
              {(game?.red_streak ?? 0) >= 2 && (
                <div className="mt-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-400/50 text-[10px] font-mono font-bold text-amber-300">
                  <Flame className="w-3 h-3" /> {game.red_streak}x COMBO!
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Center Active Turn & Timer Dial */}
        <div
          className={`lg:col-span-4 rounded-2xl border p-3.5 flex flex-col justify-between ${
            !isActive
              ? 'bg-gradient-to-b from-amber-950/60 to-slate-950 border-amber-400'
              : isRedTurn
                ? 'bg-slate-950/90 border-rose-500/60'
                : 'bg-slate-950/90 border-sky-500/60'
          }`}
        >
          {!isActive ? (
            <div className="text-center space-y-2 py-1">
              <div className="inline-flex items-center gap-2 text-amber-300 font-black text-base">
                <Trophy className="w-5 h-5" />
                {game?.winner_team === 'red'
                  ? `${game.player1_name} WINS!`
                  : `${game?.player2_name} WINS!`}
              </div>
              <div className="text-[11px] text-slate-300">{bannerMsg}</div>
              <div className="flex flex-wrap justify-center gap-2">
                {deckInfo?.reserve_word_ids?.length >= 25 && (
                  <button
                    type="button"
                    onClick={handleRound2Reserve}
                    className="px-3 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs transition"
                  >
                    ⚔️ Round 2 (Next 25 Cards)
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleChangeTopic}
                  className="px-3 py-1.5 rounded-lg border border-cyan-400/60 bg-slate-900 text-cyan-200 font-bold text-xs transition"
                >
                  🗄️ Pick New Databases
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`text-xs font-black uppercase tracking-wide ${
                    isRedTurn ? 'text-rose-300' : 'text-sky-300'
                  }`}
                >
                  {isRedTurn ? '🔴 RED TURN' : '🔵 BLUE TURN'} ·{' '}
                  {clueLoading ? 'AI Generating Clue...' : 'Click Cards to Guess!'}
                </span>
                {turnDuration > 0 && (
                  <span
                    className={`inline-flex items-center gap-1 font-mono text-sm font-black px-2 py-0.5 rounded-md ${
                      timeLeft <= 10
                        ? 'bg-rose-500/25 text-rose-300 animate-pulse'
                        : timeLeft <= 20
                          ? 'bg-amber-500/20 text-amber-300'
                          : 'bg-slate-900 text-cyan-300'
                    }`}
                  >
                    <Clock className="w-3.5 h-3.5" />
                    {timeLeft}s
                  </span>
                )}
              </div>

              {turnDuration > 0 && (
                <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden my-1.5">
                  <div
                    className={`h-full transition-all duration-700 ${
                      timeLeft <= 10
                        ? 'bg-rose-500'
                        : timeLeft <= 20
                          ? 'bg-amber-400'
                          : isRedTurn
                            ? 'bg-rose-400'
                            : 'bg-sky-400'
                    }`}
                    style={{ width: `${timerPct}%` }}
                  />
                </div>
              )}

              <div className="text-[11px] text-slate-300 leading-snug line-clamp-2">{bannerMsg}</div>
            </>
          )}
        </div>

        {/* Player 2 (Blue) */}
        <div
          className={`lg:col-span-4 rounded-2xl border p-3.5 transition-all ${
            isActive && !isRedTurn
              ? 'bg-gradient-to-br from-sky-950/80 via-slate-900 to-slate-950 border-sky-400 ring-2 ring-sky-500/50 shadow-xl shadow-sky-950/60'
              : 'bg-slate-900/60 border-slate-800 opacity-75'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-3 h-3 rounded-full bg-sky-400 shrink-0" />
              <span className="font-black text-sm text-white truncate">
                {game?.player2_name || p2Name}
              </span>
            </div>
            {isActive && !isRedTurn && (
              <span className="px-2 py-0.5 rounded-full bg-sky-500 text-slate-950 font-mono text-[10px] font-black uppercase animate-pulse shrink-0">
                ● ACTIVE TURN
              </span>
            )}
          </div>
          <div className="mt-2.5 flex items-end justify-between">
            <div>
              <div className="text-[10px] font-mono uppercase text-sky-300/80">Agents Left</div>
              <div className="text-3xl font-mono font-black text-sky-200 leading-none">
                {game?.blue_remaining ?? 8}
              </div>
            </div>
            <div className="text-right">
              <div className="text-[10px] font-mono uppercase text-slate-400">Arcade Score</div>
              <div className="text-xl font-mono font-black text-white leading-none">
                {game?.blue_score ?? 0}{' '}
                <span className="text-[10px] font-normal text-slate-400">PTS</span>
              </div>
              {(game?.blue_streak ?? 0) >= 2 && (
                <div className="mt-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-400/50 text-[10px] font-mono font-bold text-amber-300">
                  <Flame className="w-3 h-3" /> {game.blue_streak}x COMBO!
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* ACTIVE PLAYER AI CLUE COMMAND DECK + POWER-UPS (No manual blank input!) */}
      {isActive && (
        <div
          className={`rounded-xl border p-3.5 space-y-3 shadow-lg ${
            isRedTurn
              ? 'border-rose-500/45 bg-rose-950/15'
              : 'border-sky-500/45 bg-sky-950/15'
          }`}
        >
          {clueLoading || !activeClue ? (
            <div className="flex items-center justify-between gap-3 py-1">
              <div className="flex items-center gap-2.5 text-sm font-bold text-violet-200">
                <Brain className="w-5 h-5 text-violet-400 animate-spin" />
                <span>
                  AlloyDB AI Spymaster computing {activePlayerName}&apos;s clue via{' '}
                  <code className="text-cyan-300">AVG(embedding)</code> +{' '}
                  <code className="text-cyan-300">ScaNN</code> (~1s)...
                </span>
              </div>
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex items-center gap-2">
                    <Brain className="w-5 h-5 text-violet-400 shrink-0" />
                    <span className="text-[10px] font-mono uppercase tracking-wider text-violet-300 hidden sm:inline">
                      AlloyDB AI Clue:
                    </span>
                  </div>
                  <div
                    className={`px-4 py-1.5 rounded-xl border-2 font-black text-lg tracking-wide shadow-md ${
                      isRedTurn
                        ? 'bg-rose-500/20 border-rose-400 text-rose-100'
                        : 'bg-sky-500/20 border-sky-400 text-sky-100'
                    }`}
                  >
                    &ldquo;{activeClue.clue?.toUpperCase()}&rdquo; · COUNT {activeClue.count}
                  </div>
                  <div className="text-xs text-slate-300">
                    <strong className="text-white">{activePlayerName}:</strong> Click cards below!{' '}
                    <span className="font-mono text-cyan-300 font-bold">
                      ({(activeClue.max_guesses || 2) - (activeClue.guesses_made || 0)} guesses left)
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={busy || clueLoading}
                    onClick={handleRerollAiClue}
                    title="Ask AlloyDB AI Spymaster for a fresh clue"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-violet-500/45 bg-violet-500/15 hover:bg-violet-500/25 text-violet-200 font-bold text-xs transition disabled:opacity-50"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    New AI Clue
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowAiXray((v) => !v)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-700 bg-slate-950 hover:border-cyan-400/60 text-slate-300 text-xs font-semibold transition"
                  >
                    {showAiXray ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    {showAiXray ? 'Hide X-Ray' : 'AI X-Ray'}
                  </button>

                  <div className="inline-flex items-center gap-1 rounded-lg bg-slate-950 border border-slate-700 px-2 py-1">
                    <span className="text-[10px] font-mono text-slate-400">CO-PILOT:</span>
                    <select
                      value={aiEngine}
                      onChange={(e) => setAiEngine(e.target.value)}
                      className="bg-transparent text-xs font-mono font-bold text-emerald-300 focus:outline-none"
                    >
                      {AI_ENGINES.map((eng) => (
                        <option key={eng.id} value={eng.id} className="bg-slate-900">
                          {eng.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleAiAutoGuess}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-xs transition disabled:opacity-50"
                  >
                    <Zap className="w-3.5 h-3.5" />
                    AI Auto-Guess
                  </button>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleEndTurn}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-600 bg-slate-900 hover:border-amber-400 text-amber-200 font-bold text-xs transition"
                  >
                    <ArrowRightLeft className="w-3.5 h-3.5" />
                    End Turn → Hand Off
                  </button>
                </div>
              </div>

              {showAiXray && activeClue?.reasoning && (
                <div className="rounded-lg bg-slate-950/90 border border-violet-500/35 px-3 py-2 text-xs text-violet-200 flex flex-wrap items-center justify-between gap-2">
                  <span>
                    <strong>AlloyDB AI Reasoning:</strong> {activeClue.reasoning}
                    {showKeycard && activeClue.target_words?.length > 0 && (
                      <span className="ml-2 px-2 py-0.5 rounded bg-amber-400/15 border border-amber-400/40 font-mono text-[11px] text-amber-200">
                        🎯 Intended Targets: {activeClue.target_words.join(' + ')}
                      </span>
                    )}
                  </span>
                  {activeClue.scann_neighbors?.length > 0 && (
                    <span className="font-mono text-[10px] text-slate-400">
                      ScaNN Centroid Neighbors:{' '}
                      {activeClue.scann_neighbors.map((n) => n.candidate_concept).join(', ')}
                    </span>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Power-Ups */}
          <div className="pt-2.5 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400">
                {activePlayerName} Power-Ups:
              </span>

              <button
                type="button"
                disabled={busy || clueLoading || teamPowerups.scann_ping <= 0 || !activeClue?.clue}
                onClick={() => handlePowerup('scann_ping')}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-cyan-500/45 bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-200 text-[11px] font-bold transition disabled:opacity-35"
              >
                <Radio className="w-3.5 h-3.5" />
                ScaNN Radar Ping ({teamPowerups.scann_ping}×)
              </button>

              <button
                type="button"
                disabled={busy || clueLoading || teamPowerups.assassin_shield <= 0 || !activeClue?.clue}
                onClick={() => handlePowerup('assassin_shield')}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-amber-500/45 bg-amber-500/15 hover:bg-amber-500/25 text-amber-200 text-[11px] font-bold transition disabled:opacity-35"
              >
                <ShieldAlert className="w-3.5 h-3.5" />
                Assassin Shield ai.if ({teamPowerups.assassin_shield}×)
              </button>

              <button
                type="button"
                disabled={busy || teamPowerups.time_freeze <= 0 || turnDuration <= 0}
                onClick={() => handlePowerup('time_freeze')}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-sky-400/45 bg-sky-500/15 hover:bg-sky-500/25 text-sky-200 text-[11px] font-bold transition disabled:opacity-35"
              >
                <Snowflake className="w-3.5 h-3.5" />
                Time Freeze +20s ({teamPowerups.time_freeze}×)
              </button>
            </div>

            <span className="text-[10px] font-mono text-slate-400">
              Combo Scoring: +100 base · +50/streak · +150 sweep · +300 board win
            </span>
          </div>

          {shieldRadar && (
            <div
              className={`rounded-lg border px-3 py-2 text-xs flex flex-wrap items-center justify-between gap-2 ${
                shieldRadar.assassin_flagged
                  ? 'border-rose-500 bg-rose-950/50 text-rose-200'
                  : 'border-emerald-500/50 bg-emerald-950/30 text-emerald-200'
              }`}
            >
              <span className="flex items-center gap-1.5 font-bold">
                {shieldRadar.assassin_flagged ? (
                  <ShieldAlert className="w-4 h-4 text-rose-400" />
                ) : (
                  <ShieldCheck className="w-4 h-4 text-emerald-400" />
                )}
                {shieldRadar.verdict} (Assassin: {shieldRadar.assassin_card?.word} ·{' '}
                {shieldRadar.uses_aifunctionapply ? 'Smart Batching AIFunctionApply' : 'ai.if()'})
              </span>
              <span className="font-mono text-[10px]">{shieldRadar.telemetry.server_ms} ms</span>
            </div>
          )}
        </div>
      )}

      {/* MAIN 5x5 VERSUS BOARD + LIVE PLAY-BY-PLAY */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        <div className="xl:col-span-9 space-y-2.5">
          {/* Crystal-Clear Card Flip / Miss Debrief Banner */}
          {turnDebrief && (
            <div
              className={`rounded-xl border px-4 py-3 text-xs flex flex-wrap items-start justify-between gap-3 shadow-md ${
                turnDebrief.type === 'hit'
                  ? 'bg-emerald-950/40 border-emerald-400/60 text-emerald-100'
                  : turnDebrief.type === 'assassin'
                    ? 'bg-rose-950/65 border-amber-400 text-amber-100'
                    : turnDebrief.type === 'opponent'
                      ? 'bg-amber-950/45 border-amber-400/70 text-amber-100'
                      : 'bg-slate-900/95 border-slate-600 text-slate-200'
              }`}
            >
              <div className="space-y-1 flex-1 min-w-[240px]">
                <div className="font-black text-sm flex flex-wrap items-center gap-2">
                  {turnDebrief.type === 'hit' && (
                    <>
                      <span>
                        ✅ HIT! &ldquo;{turnDebrief.cardWord}&rdquo; was {turnDebrief.playerLabel}
                        &apos;s hidden card!
                      </span>
                      {turnDebrief.pointsDelta > 0 && (
                        <span className="px-2 py-0.5 rounded-full bg-emerald-400/20 border border-emerald-400/50 font-mono text-[11px] text-emerald-200">
                          +{turnDebrief.pointsDelta} PTS
                        </span>
                      )}
                    </>
                  )}
                  {turnDebrief.type === 'opponent' && (
                    <span>
                      😬 Why your turn ended: &ldquo;{turnDebrief.cardWord}&rdquo; was secretly{' '}
                      <strong className="underline">{turnDebrief.oppLabel}&apos;s card</strong>!
                    </span>
                  )}
                  {turnDebrief.type === 'neutral' && (
                    <span>
                      ⚪ Why your turn ended: &ldquo;{turnDebrief.cardWord}&rdquo; was secretly a{' '}
                      <strong className="underline">NEUTRAL bystander</strong>!
                    </span>
                  )}
                  {turnDebrief.type === 'assassin' && (
                    <span>
                      ☠️ INSTANT LOSS! &ldquo;{turnDebrief.cardWord}&rdquo; was hiding the{' '}
                      <strong className="underline">BLACK ASSASSIN</strong>!
                    </span>
                  )}
                </div>

                <p className="text-[11px] leading-relaxed opacity-90">
                  {turnDebrief.type === 'hit' && (
                    <>
                      Nice read on{' '}
                      <strong>&ldquo;{turnDebrief.clueWord}&rdquo;</strong>! Clicking a card reveals
                      its secret team color underneath — keep picking or click{' '}
                      <strong>End Turn → Hand Off</strong> to lock in your score safely.
                    </>
                  )}
                  {turnDebrief.type === 'opponent' && (
                    <>
                      Even though <strong>{turnDebrief.cardWord}</strong>
                      {turnDebrief.cardCategory ? ` (${turnDebrief.cardCategory})` : ''} relates to{' '}
                      <strong>&ldquo;{turnDebrief.clueWord}&rdquo;</strong>, every card is assigned
                      a random hidden team color at match start. Flipping it revealed{' '}
                      <strong>{turnDebrief.oppLabel}</strong>&apos;s card (+50 pts for them) and
                      passed the turn.
                    </>
                  )}
                  {turnDebrief.type === 'neutral' && (
                    <>
                      Even though <strong>{turnDebrief.cardWord}</strong>
                      {turnDebrief.cardCategory ? ` (${turnDebrief.cardCategory})` : ''} sounded
                      related to <strong>&ldquo;{turnDebrief.clueWord}&rdquo;</strong>, Neutral
                      cards belong to neither team. Flipping one safely ends your turn and hands
                      play to <strong>{turnDebrief.oppLabel}</strong>.
                    </>
                  )}
                  {turnDebrief.type === 'assassin' && (
                    <>
                      Even if <strong>{turnDebrief.cardWord}</strong> seemed connected to{' '}
                      <strong>&ldquo;{turnDebrief.clueWord}&rdquo;</strong>, touching the secret
                      Assassin immediately awards victory to <strong>{turnDebrief.oppLabel}</strong>.
                    </>
                  )}
                </p>

                {(turnDebrief.gameOver || showKeycard) &&
                  turnDebrief.type !== 'hit' &&
                  turnDebrief.targetWords?.length > 0 && (
                    <div className="pt-1 text-[11px] font-mono text-cyan-200">
                      🤖 For &ldquo;{turnDebrief.clueWord}&rdquo; ({turnDebrief.clueCount}),
                      AlloyDB Spymaster was actually aiming for:{' '}
                      <strong>{turnDebrief.targetWords.join(' + ')}</strong>
                      {turnDebrief.reasoning ? ` — ${turnDebrief.reasoning}` : ''}
                    </div>
                  )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {!showKeycard && isActive && turnDebrief.type !== 'hit' && (
                  <button
                    type="button"
                    onClick={() => setShowKeycard(true)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-400/20 hover:bg-amber-400/30 border border-amber-400/50 text-amber-100 text-[11px] font-bold transition"
                  >
                    <Eye className="w-3 h-3" />
                    Peek Hidden Colors
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setTurnDebrief(null)}
                  className="p-1 rounded-lg hover:bg-white/10 text-current opacity-75 hover:opacity-100"
                  aria-label="Dismiss debrief"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {isActive && activeClue && !clueLoading && (
            <div
              className={`rounded-lg border px-3.5 py-2 text-xs flex flex-wrap items-center justify-between gap-2 ${
                isRedTurn
                  ? 'bg-rose-950/35 border-rose-500/40 text-rose-100'
                  : 'bg-sky-950/35 border-sky-500/40 text-sky-100'
              }`}
            >
              <span>
                👉 <strong>{activePlayerName}</strong>: Click cards matching{' '}
                <strong className="underline">&ldquo;{activeClue.clue}&rdquo;</strong> ({activeClue.count}{' '}
                cards).{' '}
                <span className="opacity-85">
                  Every click flips a card to reveal its secret color: Your color ={' '}
                  <strong>+points &amp; keep going</strong> · Neutral/Opponent ={' '}
                  <strong>turn passes</strong> · Skull = <strong>instant loss</strong>.
                </span>
              </span>
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
          {cards.map((card) => {
            const isPinged = !card.revealed && pingCard && pingCard.position === card.position;
            const revealKey = card.revealed || !isActive || showKeycard;
            const peekBorder =
              showKeycard && !card.revealed
                ? card.team === 'red'
                  ? 'border-rose-500/60 bg-rose-950/20'
                  : card.team === 'blue'
                    ? 'border-sky-500/60 bg-sky-950/20'
                    : card.team === 'assassin'
                      ? 'border-amber-400/80 bg-amber-950/30'
                      : 'border-stone-600/70 bg-slate-900/90'
                : '';

            return (
              <button
                key={card.position}
                type="button"
                disabled={card.revealed || !isActive || busy}
                onClick={() => handleCardGuess(card)}
                title={`${card.word} (${card.category}): ${card.definition}`}
                className={`codename-card relative rounded-xl border text-left p-2.5 min-h-[106px] flex flex-col justify-between overflow-hidden ${
                  card.revealed
                    ? revealedCardClasses(card.team)
                    : isPinged
                      ? 'bg-gradient-to-br from-amber-500/25 to-slate-900 border-amber-400 ring-2 ring-amber-400/80 shadow-lg shadow-amber-500/25'
                      : peekBorder
                        ? `${peekBorder} cursor-pointer`
                        : phase === 'guess' && isActive
                          ? `bg-slate-900/90 border-slate-700/80 cursor-pointer ${
                              isRedTurn ? 'hover:border-rose-400' : 'hover:border-sky-400'
                            }`
                          : 'bg-slate-900/85 border-slate-800'
                }`}
              >
                {revealKey && (
                  <div className={`absolute top-0 left-0 right-0 h-1.5 ${teamBarStyle(card.team)}`} />
                )}

                <div className="flex items-center justify-between gap-1 pt-0.5 min-h-[18px]">
                  {isPinged ? (
                    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-400 text-slate-950 font-mono text-[9px] font-black animate-pulse">
                      📡 SCANN #1
                    </span>
                  ) : card.revealed ? (
                    <span className="font-mono text-[9px] uppercase font-bold opacity-95">
                      {card.team === 'assassin'
                        ? '☠ ASSASSIN'
                        : card.team === 'neutral'
                          ? '⚪ NEUTRAL'
                          : card.team === 'red'
                            ? '🔴 RED AGENT'
                            : '🔵 BLUE AGENT'}
                    </span>
                  ) : showKeycard ? (
                    <span
                      className={`font-mono text-[9px] uppercase font-extrabold ${
                        card.team === 'assassin'
                          ? 'text-amber-300'
                          : card.team === 'red'
                            ? 'text-rose-300'
                            : card.team === 'blue'
                              ? 'text-sky-300'
                              : 'text-stone-400'
                      }`}
                    >
                      {card.team === 'assassin'
                        ? '☠ ASSASSIN'
                        : card.team === 'neutral'
                          ? '⚪ NEUTRAL'
                          : card.team === 'red'
                            ? '🔴 RED'
                            : '🔵 BLUE'}
                    </span>
                  ) : (
                    <span className="font-mono text-[9px] text-slate-600">
                      {String(card.position + 1).padStart(2, '0')}
                    </span>
                  )}

                  {isPinged && (
                    <span className="font-mono text-[9px] text-amber-200">
                      cos {pingCard.vector_sim}
                    </span>
                  )}
                </div>

                <div className="my-1 text-center">
                  <div
                    className={`font-extrabold tracking-wide leading-tight break-words ${
                      card.word.length > 10 ? 'text-xs' : 'text-sm'
                    } ${card.revealed ? 'text-white' : 'text-slate-100'}`}
                  >
                    {card.word}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-1">
                  <span
                    className={`text-[9px] truncate ${
                      card.revealed ? 'text-white/75' : 'text-slate-400'
                    }`}
                  >
                    {card.category}
                  </span>
                  {revealKey && !card.revealed && card.team === 'assassin' && (
                    <Skull className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  )}
                  {revealKey && !card.revealed && card.team === 'red' && (
                    <span className="w-2 h-2 rounded-full bg-rose-500 shrink-0" />
                  )}
                  {revealKey && !card.revealed && card.team === 'blue' && (
                    <span className="w-2 h-2 rounded-full bg-sky-400 shrink-0" />
                  )}
                </div>
              </button>
            );
          })}
          </div>
        </div>

        {/* Right Side: Match Stats + Play-by-Play */}
        <div className="xl:col-span-3 space-y-3">
          <div className="rounded-xl border border-slate-800 bg-slate-900/75 p-3.5 space-y-2">
            <div className="text-[10px] font-mono uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-amber-400" />
              Match Stats
            </div>
            <div className="grid grid-cols-2 gap-2 text-center font-mono text-xs">
              <div className="rounded-lg bg-rose-950/30 border border-rose-500/30 p-2">
                <div className="text-[10px] text-rose-300">Red Best Streak</div>
                <div className="text-base font-black text-white">{game?.red_best_streak ?? 0}x</div>
              </div>
              <div className="rounded-lg bg-sky-950/30 border border-sky-500/30 p-2">
                <div className="text-[10px] text-sky-300">Blue Best Streak</div>
                <div className="text-base font-black text-white">{game?.blue_best_streak ?? 0}x</div>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/75 p-3.5">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-200">
                Play-by-Play Log
              </span>
              <span className="text-[10px] font-mono text-slate-400">{turns.length} plays</span>
            </div>
            {turns.length === 0 ? (
              <div className="text-xs text-slate-500 py-6 text-center">
                Lock in a clue above to kick off the match!
              </div>
            ) : (
              <div className="space-y-1.5 max-h-[380px] overflow-y-auto pr-1">
                {turns.map((t) => (
                  <div
                    key={t.turn_id}
                    className={`rounded-lg border p-2 text-[11px] ${
                      t.team === 'red'
                        ? 'bg-rose-950/20 border-rose-500/30'
                        : 'bg-sky-950/20 border-sky-500/30'
                    }`}
                  >
                    <div className="flex items-center justify-between font-mono text-[10px] text-slate-400 mb-0.5">
                      <span
                        className={
                          t.team === 'red' ? 'text-rose-300 font-bold' : 'text-sky-300 font-bold'
                        }
                      >
                        {t.team.toUpperCase()} · {t.clue_word}
                      </span>
                      <span>T{t.turn_number}</span>
                    </div>
                    <div className="text-slate-200 leading-snug">{t.outcome}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Live SQL & EXPLAIN Drawer */}
      <SqlDrawer
        telemetry={lastTelemetry}
        title="2-Player Versus Live AlloyDB Express SQL & EXPLAIN"
      />

      {/* 50+ Card Deck Inspector Modal */}
      {showDeckModal && deckInfo && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4"
          onClick={() => setShowDeckModal(false)}
        >
          <div
            className="w-full max-w-4xl rounded-2xl border border-slate-700 bg-[#0B1222] shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between bg-slate-900/90">
              <div>
                <h3 className="text-sm font-black text-white flex items-center gap-2">
                  <BookOpen className="w-4 h-4 text-violet-400" />
                  {deckInfo.total_cards}-Card GCP Database Deck: {deckInfo.topic}
                </h3>
                <p className="text-[11px] text-slate-400">{deckInfo.source}</p>
              </div>
              <button
                type="button"
                onClick={() => setShowDeckModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 max-h-[70vh] overflow-y-auto grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
              {(deckInfo.cards || []).map((c, idx) => (
                <div
                  key={c.word_id}
                  className={`rounded-lg border p-2.5 text-xs space-y-1 ${
                    c.on_board
                      ? 'bg-cyan-950/25 border-cyan-500/40'
                      : 'bg-slate-950/75 border-slate-800'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-extrabold text-white">
                      {idx + 1}. {c.word}
                    </span>
                    <span
                      className={`px-1.5 py-0.5 rounded font-mono text-[9px] font-bold ${
                        c.on_board
                          ? 'bg-cyan-500/20 text-cyan-200'
                          : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      {c.on_board ? 'ON BOARD' : 'RESERVE'}
                    </span>
                  </div>
                  <div className="text-[10px] font-mono text-cyan-300/85">{c.category}</div>
                  <p className="text-[11px] text-slate-400 leading-snug">{c.definition}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

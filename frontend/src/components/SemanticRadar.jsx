import React from 'react';
import { Compass, Skull } from 'lucide-react';

const TEAM_COLORS = {
  red: '#f43f5e',
  blue: '#38bdf8',
  neutral: '#c8b896',
  assassin: '#f59e0b',
};

export default function SemanticRadar({
  points = [],
  cards = [],
  clue2d = null,
  clueWord = '',
  heatmap = {},
  showKeycard = true,
  assassinMargin = null,
}) {
  const cardByPos = {};
  cards.forEach((c) => {
    cardByPos[c.position] = c;
  });

  // Map [-1.25, 1.25] -> [26, 294] in 320x240 SVG
  const toX = (x) => 160 + (Number(x) || 0) * 105;
  const toY = (y) => 120 - (Number(y) || 0) * 82;

  const topPicks = Object.values(heatmap)
    .filter((h) => h.is_top_pick)
    .map((h) => h.position);

  const assassinPoint = points.find((p) => p.team === 'assassin');

  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/75 p-3.5 shadow-lg">
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-2">
          <Compass className="w-4 h-4 text-cyan-400" />
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-200">
            2D Semantic Vector Radar
          </h3>
        </div>
        <span className="text-[10px] font-mono text-slate-400">768d → PCA 2D</span>
      </div>

      <div className="relative rounded-lg bg-[#050811] border border-slate-800/90 overflow-hidden">
        <svg viewBox="0 0 320 240" className="w-full h-52 block">
          {/* Concentric radar rings */}
          <circle cx="160" cy="120" r="35" fill="none" stroke="rgba(56,189,248,0.12)" strokeDasharray="3 3" />
          <circle cx="160" cy="120" r="70" fill="none" stroke="rgba(56,189,248,0.10)" strokeDasharray="3 3" />
          <circle cx="160" cy="120" r="105" fill="none" stroke="rgba(56,189,248,0.08)" />
          <line x1="160" y1="10" x2="160" y2="230" stroke="rgba(148,163,184,0.08)" />
          <line x1="12" y1="120" x2="308" y2="120" stroke="rgba(148,163,184,0.08)" />

          {/* Vector rays from Clue to Top-K picks */}
          {clue2d &&
            points
              .filter((p) => topPicks.includes(p.position))
              .map((p) => (
                <line
                  key={`ray-${p.position}`}
                  x1={toX(clue2d.x)}
                  y1={toY(clue2d.y)}
                  x2={toX(p.x)}
                  y2={toY(p.y)}
                  stroke="rgba(16,185,129,0.65)"
                  strokeWidth="1.5"
                  strokeDasharray="4 2"
                />
              ))}

          {/* Red dashed proximity line to Assassin when Keycard is visible */}
          {clue2d && showKeycard && assassinPoint && (
            <line
              x1={toX(clue2d.x)}
              y1={toY(clue2d.y)}
              x2={toX(assassinPoint.x)}
              y2={toY(assassinPoint.y)}
              stroke="rgba(245,158,11,0.55)"
              strokeWidth="1.2"
              strokeDasharray="2 3"
            />
          )}

          {/* 25 Card Vector Dots */}
          {points.map((p) => {
            const card = cardByPos[p.position];
            const revealed = card?.revealed;
            const heat = heatmap[String(p.position)];
            const isTop = heat?.is_top_pick;
            const visibleTeam = showKeycard || revealed ? p.team : null;
            const fill = visibleTeam ? TEAM_COLORS[visibleTeam] : '#64748b';
            const cx = toX(p.x);
            const cy = toY(p.y);

            return (
              <g key={p.position} opacity={revealed ? 0.35 : 1}>
                {isTop && (
                  <circle
                    cx={cx}
                    cy={cy}
                    r="9"
                    fill="rgba(16,185,129,0.18)"
                    stroke="#10b981"
                    strokeWidth="1.4"
                  />
                )}
                <circle
                  cx={cx}
                  cy={cy}
                  r={p.team === 'assassin' && showKeycard ? 5.2 : isTop ? 4.8 : 3.6}
                  fill={fill}
                  stroke={p.team === 'assassin' && showKeycard ? '#ef4444' : '#0f172a'}
                  strokeWidth={p.team === 'assassin' && showKeycard ? 1.6 : 1}
                />
                {(isTop || (p.team === 'assassin' && showKeycard)) && (
                  <text
                    x={cx}
                    y={cy - 9}
                    textAnchor="middle"
                    fontSize="8.5"
                    fontWeight="700"
                    fontFamily="JetBrains Mono, monospace"
                    fill={p.team === 'assassin' && showKeycard ? '#fbbf24' : '#e2e8f0'}
                  >
                    {p.word}
                  </text>
                )}
              </g>
            );
          })}

          {/* Live Clue Vector Star */}
          {clue2d && (
            <g>
              <circle
                cx={toX(clue2d.x)}
                cy={toY(clue2d.y)}
                r="10"
                fill="rgba(250,204,21,0.18)"
                stroke="#facc15"
                strokeWidth="1.2"
              />
              <circle cx={toX(clue2d.x)} cy={toY(clue2d.y)} r="4" fill="#facc15" />
              <text
                x={toX(clue2d.x)}
                y={toY(clue2d.y) + 17}
                textAnchor="middle"
                fontSize="9"
                fontWeight="700"
                fontFamily="JetBrains Mono, monospace"
                fill="#fde047"
              >
                ★ {clueWord.toUpperCase().slice(0, 14)}
              </text>
            </g>
          )}
        </svg>
      </div>

      {/* Legend + Assassin Margin Strip */}
      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono text-slate-400">
        <div className="flex items-center gap-2.5">
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-rose-500" /> Red
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-sky-400" /> Blue
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-amber-400" /> Assassin
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-yellow-300" /> Clue ★
          </span>
        </div>
      </div>

      {assassinMargin && showKeycard && (
        <div
          className={`mt-2.5 rounded-lg border px-2.5 py-2 text-[11px] flex items-center justify-between gap-2 ${
            assassinMargin.risk_level === 'DANGER'
              ? 'bg-rose-950/60 border-rose-500/60 text-rose-200'
              : assassinMargin.risk_level === 'CAUTION'
                ? 'bg-amber-950/50 border-amber-500/50 text-amber-200'
                : 'bg-emerald-950/40 border-emerald-500/40 text-emerald-200'
          }`}
        >
          <div className="flex items-center gap-1.5 min-w-0">
            <Skull className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate font-medium">
              Assassin <strong>{assassinMargin.assassin_word}</strong> (#{assassinMargin.assassin_vector_rank})
            </span>
          </div>
          <span className="font-mono font-bold shrink-0">
            Margin {assassinMargin.margin >= 0 ? '+' : ''}
            {assassinMargin.margin.toFixed(3)} · {assassinMargin.risk_level}
          </span>
        </div>
      )}
    </div>
  );
}

"""Core AlloyDB Express AI Search & Gameplay Services for SQL Codenames.

Showcases every AlloyDB Express (PG 18.4) AI Search capability in live SQL:
  1. BM25 Full-Text Search (pg_textsearch `<@>`)
  2. RUM Positional Full-Text Search (`rum_tsvector_ops` `<=>` + `websearch_to_tsquery`)
  3. ScaNN Vector Search (`alloydb_scann` cosine index over 1,131 768-dim embeddings)
  4. Filtered Hybrid Search (RRF blending Filtered ScaNN + BM25 + RUM)
  5. Hybrid + `ai.rank()` with PG 18 Smart Batching (`Custom Scan (AIFunctionApply)`)
  6. Bonus: Assassin Radar (`pgvector` safety margin + Smart-Batched `ai.if()`)
     & AI Spymaster (`AVG(embedding)` centroid + ScaNN candidate lookup + `ai.generate()`)
"""

from __future__ import annotations

import json
import math
import random
import re
import time
import urllib.request
import uuid
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any

import google.auth
import google.auth.transport.requests
import numpy as np

from config import (
    ALLOYDB_CLUSTER,
    ALLOYDB_INSTANCE,
    ALLOYDB_REGION,
    EMBEDDING_MODEL_ID,
    GCP_PROJECT_ID,
    LLM_MODEL_ID,
    SCHEMA_NAME,
)
from db import AlloyDBError, db, sql_bool, sql_num, sql_str, sql_text_array, sql_vector

DATA_DIR = Path(__file__).resolve().parent.parent / "data"
SCENARIOS: dict[str, Any] = json.loads((DATA_DIR / "scenarios.json").read_text(encoding="utf-8"))

GCP_DATABASES: list[str] = [
    "AlloyDB",
    "Cloud Spanner",
    "BigQuery",
    "Cloud SQL",
    "Firestore",
    "Cloud Bigtable",
    "Memorystore",
    "DMS & Datastream",
]

_DB_ALIAS_MAP: dict[str, str] = {
    "alloydb": "AlloyDB",
    "alloydb express": "AlloyDB",
    "alloydb & express": "AlloyDB",
    "spanner": "Cloud Spanner",
    "cloud spanner": "Cloud Spanner",
    "spanner & distributed": "Cloud Spanner",
    "bigquery": "BigQuery",
    "bigquery & lakehouse": "BigQuery",
    "bq": "BigQuery",
    "cloud sql": "Cloud SQL",
    "cloud sql & relational": "Cloud SQL",
    "cloudsql": "Cloud SQL",
    "firestore": "Firestore",
    "bigtable": "Cloud Bigtable",
    "cloud bigtable": "Cloud Bigtable",
    "memorystore": "Memorystore",
    "valkey": "Memorystore",
    "redis": "Memorystore",
    "dms": "DMS & Datastream",
    "datastream": "DMS & Datastream",
    "dms & datastream": "DMS & Datastream",
    "migrations & cdc": "DMS & Datastream",
}

_DB_UMBRELLA_TOKENS: dict[str, set[str]] = {
    "AlloyDB": {"ALLOYDB", "ALLOY"},
    "Cloud Spanner": {"SPANNER"},
    "BigQuery": {"BIGQUERY", "BQ"},
    "Cloud SQL": {"CLOUDSQL", "SQL"},
    "Firestore": {"FIRESTORE", "FIREBASE"},
    "Cloud Bigtable": {"BIGTABLE"},
    "Memorystore": {"MEMORYSTORE"},
    "DMS & Datastream": {"DMS", "DATASTREAM", "MIGRATION"},
}


def _resolve_gcp_databases(
    databases: list[str] | None = None,
    topics: list[str] | None = None,
    topic: str = "",
) -> list[str]:
    """Strictly resolve requested match targets to the 8 official Google Cloud Databases."""
    raw_items: list[str] = []
    for x in (databases or []):
        if str(x).strip():
            raw_items.append(str(x).strip())
    if not raw_items:
        for x in (topics or []):
            if str(x).strip():
                raw_items.append(str(x).strip())
    if not raw_items and topic and topic.strip():
        for part in re.split(r"[+,]+", topic):
            if part.strip():
                raw_items.append(part.strip())

    resolved: list[str] = []
    for item in raw_items:
        low = item.lower().strip()
        if low in ("all", "all gcp databases", "all 8 gcp databases", "all gcp databases & features", "google cloud databases"):
            return list(GCP_DATABASES)
        mapped = _DB_ALIAS_MAP.get(low)
        if not mapped:
            # Substring match against canonical names
            for db_name in GCP_DATABASES:
                if db_name.lower() in low or low in db_name.lower():
                    mapped = db_name
                    break
        if mapped and mapped not in resolved:
            resolved.append(mapped)

    return resolved if resolved else list(GCP_DATABASES)

_LAST_TOKEN_SYNC = 0.0
_EMBED_CACHE: dict[str, list[float]] = {}
_BOARD_PCA_CACHE: dict[str, dict[str, Any]] = {}
_CREDS, _ = google.auth.default(scopes=["https://www.googleapis.com/auth/cloud-platform"])


def _fresh_adc_token() -> str:
    if not _CREDS.valid:
        _CREDS.refresh(google.auth.transport.requests.Request())
    return _CREDS.token


def ensure_vertex_token_synced(force: bool = False) -> None:
    """Keep AlloyDB's internal Vertex header token fresh (every 30 min)."""
    global _LAST_TOKEN_SYNC
    now = time.time()
    if not force and (now - _LAST_TOKEN_SYNC) < 1800:
        return
    tok = _fresh_adc_token()
    db.query(
        f"""
        INSERT INTO public._vertex_auth_token (id, bearer_token, updated_at)
        VALUES (1, {sql_str(tok)}, NOW())
        ON CONFLICT (id) DO UPDATE
        SET bearer_token = EXCLUDED.bearer_token, updated_at = NOW();
        """
    )
    _LAST_TOKEN_SYNC = now


def embed_query_vector(query_text: str, use_in_db: bool = False) -> tuple[list[float], str]:
    """Generate 768-dim query embedding (cached for interactive engine toggling)."""
    key = query_text.strip().lower()
    if not use_in_db and key in _EMBED_CACHE:
        return _EMBED_CACHE[key], "cached_vertex_768d"

    if use_in_db:
        ensure_vertex_token_synced()
        r = db.query(
            f"SELECT ai.embedding({sql_str(EMBEDDING_MODEL_ID)}, {sql_str(query_text)})::text AS vec;",
            timeout=45.0,
        )
        raw = r["rows"][0]["vec"].strip("[]")
        vec = [float(x) for x in raw.split(",")]
        _EMBED_CACHE[key] = vec
        return vec, f"alloydb_sql_ai.embedding({EMBEDDING_MODEL_ID})"

    tok = _fresh_adc_token()
    url = (
        f"https://{ALLOYDB_REGION}-aiplatform.googleapis.com/v1/projects/{GCP_PROJECT_ID}"
        f"/locations/{ALLOYDB_REGION}/publishers/google/models/text-embedding-005:predict"
    )
    body = json.dumps(
        {"instances": [{"content": query_text, "task_type": "RETRIEVAL_QUERY"}]}
    ).encode()
    req = urllib.request.Request(
        url,
        data=body,
        headers={
            "Authorization": f"Bearer {tok}",
            "Content-Type": "application/json",
            "X-Goog-User-Project": GCP_PROJECT_ID,
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=20) as resp:
        vec = json.loads(resp.read().decode())["predictions"][0]["embeddings"]["values"]
    _EMBED_CACHE[key] = vec
    return vec, "vertex_text-embedding-005"


def _parse_pg_vector(vec_text: str) -> np.ndarray:
    s = vec_text.strip().strip("[]")
    return np.fromstring(s, sep=",", dtype=np.float32)


def _clean_explain(lines: list[str]) -> list[str]:
    return [
        re.sub(r"'\[[-0-9eE.,\s]+\]'::vector", "/* 768-dim query vector */", line)
        for line in lines
    ]


def _detect_plan_badges(explain_lines: list[str]) -> list[str]:
    joined = "\n".join(explain_lines)
    badges: list[str] = []
    if "idx_codenames_words_scann" in joined or "scann" in joined.lower():
        badges.append("ScaNN Index Scan")
    if "idx_codenames_words_bm25" in joined or "bm25" in joined.lower():
        badges.append("BM25 Index Scan")
    if "idx_codenames_words_rum" in joined or "rum" in joined.lower():
        badges.append("RUM Index Scan")
    if "AIFunctionApply" in joined:
        badges.append("Smart Batching (AIFunctionApply)")
    if "idx_codenames_board_active" in joined or "Index Only Scan" in joined or "Index Scan" in joined:
        if not any("Index" in b for b in badges):
            badges.append("Filtered Index Scan")
    if "embedding <=>" in joined:
        badges.append("pgvector Cosine Distance")
    if "search_tsv <=>" in joined or "rum" in joined.lower():
        if "RUM Index Scan" not in badges:
            badges.append("RUM Positional Distance (<=>)")
    if "<@>" in joined:
        badges.append("BM25 Operator (<@>)")
    if "ai.rank" in joined:
        badges.append("In-SQL ai.rank()")
    if "ai.if" in joined:
        badges.append("In-SQL ai.if()")
    return badges


# ---------------------------------------------------------------------------
# 2D Semantic Vector Radar (PCA projection of active 25 board cards + clue)
# ---------------------------------------------------------------------------
def _get_board_pca(game_id: str) -> dict[str, Any]:
    if game_id in _BOARD_PCA_CACHE:
        return _BOARD_PCA_CACHE[game_id]

    res = db.query(
        f"""
        SELECT bc.position, bc.team, w.word_id, w.word, w.embedding::text AS vec
        FROM {SCHEMA_NAME}.board_cards bc
        JOIN {SCHEMA_NAME}.words w ON w.word_id = bc.word_id
        WHERE bc.game_id = {sql_str(game_id)}
        ORDER BY bc.position ASC;
        """
    )
    rows = res["rows"]
    if not rows:
        return {"points": [], "mean": None, "components": None, "scale": 1.0}

    mat = np.stack([_parse_pg_vector(r["vec"]) for r in rows], axis=0)  # (25, 768)
    mean = mat.mean(axis=0)
    centered = mat - mean
    # Economy SVD -> top 2 principal components
    _, _, vt = np.linalg.svd(centered, full_matrices=False)
    comps = vt[:2]  # (2, 768)
    coords = centered @ comps.T  # (25, 2)
    max_abs = float(np.max(np.abs(coords))) or 1.0
    norm_coords = coords / max_abs

    points = []
    for idx, r in enumerate(rows):
        points.append({
            "position": r["position"],
            "word_id": r["word_id"],
            "word": r["word"],
            "team": r["team"],
            "x": round(float(norm_coords[idx, 0]), 4),
            "y": round(float(norm_coords[idx, 1]), 4),
        })

    bundle = {
        "points": points,
        "mean": mean,
        "components": comps,
        "scale": max_abs,
    }
    _BOARD_PCA_CACHE[game_id] = bundle
    return bundle


def _project_clue_2d(game_id: str, qvec: list[float]) -> dict[str, float] | None:
    pca = _get_board_pca(game_id)
    if pca["mean"] is None or pca["components"] is None:
        return None
    v = np.array(qvec, dtype=np.float32)
    xy = (v - pca["mean"]) @ pca["components"].T
    scale = pca["scale"] or 1.0
    # Clamp lightly so outlier clues stay nicely inside the radar viewport
    x = max(-1.25, min(1.25, float(xy[0]) / scale))
    y = max(-1.25, min(1.25, float(xy[1]) / scale))
    return {"x": round(x, 4), "y": round(y, 4)}


# ---------------------------------------------------------------------------
# Overview, Indexes & Engine Leaderboard
# ---------------------------------------------------------------------------
def get_overview() -> dict[str, Any]:
    stats_sql = f"""
    SELECT
        (SELECT COUNT(*) FROM {SCHEMA_NAME}.words) AS total_words,
        (SELECT COUNT(DISTINCT category) FROM {SCHEMA_NAME}.words) AS total_categories,
        (SELECT COUNT(*) FROM {SCHEMA_NAME}.words WHERE difficulty = 'polysemous') AS polysemous_words,
        (SELECT COUNT(*) FROM {SCHEMA_NAME}.games) AS total_games,
        (SELECT COUNT(*) FROM {SCHEMA_NAME}.search_benchmarks) AS total_benchmarks,
        pg_size_pretty(pg_total_relation_size('{SCHEMA_NAME}.words')) AS corpus_size;
    """
    stats = db.query(stats_sql)
    idxs = db.query(
        f"""
        SELECT indexname,
               pg_size_pretty(pg_relation_size(quote_ident(schemaname) || '.' || quote_ident(indexname))) AS index_size,
               indexdef
        FROM pg_indexes
        WHERE schemaname = {sql_str(SCHEMA_NAME)}
          AND tablename = 'words'
        ORDER BY indexname;
        """
    )
    cats = db.query(
        f"""
        SELECT category, COUNT(*) AS cnt
        FROM {SCHEMA_NAME}.words
        GROUP BY category
        ORDER BY category ASC;
        """
    )
    lb = db.query(
        f"""
        SELECT
            engine,
            COUNT(*) AS runs,
            ROUND((100.0 * AVG(precision_at_k))::numeric, 1) AS avg_precision_pct,
            SUM(red_hits) AS total_red_hits,
            SUM(CASE WHEN assassin_hit THEN 1 ELSE 0 END) AS assassin_hits,
            ROUND(AVG(server_ms)::numeric, 1) AS avg_server_ms
        FROM {SCHEMA_NAME}.search_benchmarks
        GROUP BY engine
        ORDER BY avg_precision_pct DESC, avg_server_ms ASC;
        """
    )
    return {
        "cluster": {
            "edition": "AlloyDB Express (PG 18.4 · 2 vCPU / 8 GB RAM)",
            "region": ALLOYDB_REGION,
            "cluster_id": ALLOYDB_CLUSTER,
            "instance_id": ALLOYDB_INSTANCE,
            "schema": SCHEMA_NAME,
            "embedding_model": EMBEDDING_MODEL_ID,
            "llm_model": LLM_MODEL_ID,
            "extensions": ["alloydb_scann", "vector", "pg_textsearch (BM25)", "rum", "google_ml_integration"],
        },
        "stats": stats["rows"][0] if stats["rows"] else {},
        "indexes": idxs["rows"],
        "categories": cats["rows"],
        "gcp_databases": GCP_DATABASES,
        "scenarios": list(SCENARIOS.values()),
        "leaderboard": lb["rows"],
        "telemetry": {
            "server_ms": stats["server_ms"],
            "wall_ms": stats["wall_ms"],
        },
    }


# ---------------------------------------------------------------------------
# Game Lifecycle (Create / Read / Reset)
# ---------------------------------------------------------------------------
def create_game(scenario_id: str = "alloydb_express", role_mode: str = "human_spymaster") -> dict[str, Any]:
    game_id = f"cn-{uuid.uuid4().hex[:8]}"
    role_mode = "ai_spymaster" if role_mode == "ai_spymaster" else "human_spymaster"

    if scenario_id in SCENARIOS:
        sc = SCENARIOS[scenario_id]
        scenario_name = sc["name"]
        word_team_pairs: list[tuple[str, str]] = (
            [(w, "red") for w in sc["red"]]
            + [(w, "blue") for w in sc["blue"]]
            + [(w, "neutral") for w in sc["neutral"]]
            + [(sc["assassin"], "assassin")]
        )
        words_in = ", ".join(sql_str(w) for w, _ in word_team_pairs)
        wres = db.query(
            f"SELECT word_id, word FROM {SCHEMA_NAME}.words WHERE word IN ({words_in});"
        )
        wmap = {r["word"]: r["word_id"] for r in wres["rows"]}
        cards = [(wmap[w], team) for w, team in word_team_pairs if w in wmap]
        if len(cards) != 25:
            raise AlloyDBError(f"Scenario {scenario_id} resolved only {len(cards)}/25 words")
    else:
        scenario_id = "random"
        scenario_name = "Random Deal (1,016 GCP DB Cards)"
        # Draw 25 diverse random words directly in SQL
        wres = db.query(
            f"""
            SELECT word_id, word
            FROM {SCHEMA_NAME}.words
            ORDER BY RANDOM()
            LIMIT 25;
            """
        )
        teams = ["red"] * 9 + ["blue"] * 8 + ["neutral"] * 7 + ["assassin"]
        random.shuffle(teams)
        cards = [(r["word_id"], teams[i]) for i, r in enumerate(wres["rows"])]

    # Shuffle board positions so team clusters are interspersed visually
    random.shuffle(cards)

    db.query(
        f"""
        INSERT INTO {SCHEMA_NAME}.games
            (game_id, scenario_id, scenario_name, role_mode, status, current_turn, red_remaining, blue_remaining, turn_count)
        VALUES
            ({sql_str(game_id)}, {sql_str(scenario_id)}, {sql_str(scenario_name)},
             {sql_str(role_mode)}, 'active', 'red', 9, 8, 0);
        """
    )

    vals = [
        f"({sql_str(game_id)}, {pos}, {wid}, {sql_str(team)}, FALSE)"
        for pos, (wid, team) in enumerate(cards)
    ]
    db.query(
        f"INSERT INTO {SCHEMA_NAME}.board_cards (game_id, position, word_id, team, revealed) VALUES "
        + ", ".join(vals)
        + ";"
    )

    # If AI is Spymaster, immediately generate Turn 1 clue via Vector Centroid + ScaNN + ai.generate()
    if role_mode == "ai_spymaster":
        try:
            generate_ai_spymaster_clue(game_id)
        except Exception as exc:
            print(f"[AI Spymaster] initial clue warning: {exc}")

    return get_game_state(game_id)


def get_game_state(game_id: str) -> dict[str, Any]:
    g = db.query(f"SELECT * FROM {SCHEMA_NAME}.games WHERE game_id = {sql_str(game_id)};")
    if not g["rows"]:
        raise AlloyDBError(f"Game '{game_id}' not found.")
    game = g["rows"][0]

    cards = db.query(
        f"""
        SELECT
            bc.position, bc.team, bc.revealed, bc.revealed_by, bc.revealed_turn,
            w.word_id, w.word, w.category, w.difficulty, w.definition, w.associations
        FROM {SCHEMA_NAME}.board_cards bc
        JOIN {SCHEMA_NAME}.words w ON w.word_id = bc.word_id
        WHERE bc.game_id = {sql_str(game_id)}
        ORDER BY bc.position ASC;
        """
    )

    turns = db.query(
        f"""
        SELECT turn_id, turn_number, team, clue_word, clue_count, engine_used,
               guessed_words, red_hits, outcome, server_ms, created_at
        FROM {SCHEMA_NAME}.turn_history
        WHERE game_id = {sql_str(game_id)}
        ORDER BY turn_id DESC
        LIMIT 20;
        """
    )

    pca = _get_board_pca(game_id)
    scenario_meta = SCENARIOS.get(game["scenario_id"])

    return {
        "game": game,
        "cards": cards["rows"],
        "turns": turns["rows"],
        "radar_points": pca["points"],
        "suggested_clues": scenario_meta["suggested_clues"] if scenario_meta else [],
        "scenario_tagline": scenario_meta["tagline"] if scenario_meta else "25 random Google Cloud Database cards dealt live from 1,016 ScaNN-indexed cards across 8 GCP Databases.",
    }


# ---------------------------------------------------------------------------
# Core Category 1 Pillar: Live 5-Engine AI Search on the 5×5 Board
# Modes: bm25 | rum | scann | hybrid | hybrid_rerank
# ---------------------------------------------------------------------------
def search_board(
    game_id: str,
    clue: str,
    count: int = 3,
    mode: str = "hybrid",
    include_explain: bool = True,
) -> dict[str, Any]:
    clue_clean = clue.strip()
    if not clue_clean:
        raise AlloyDBError("Clue cannot be empty.")
    count = max(1, min(6, int(count)))

    # Fetch all 25 board cards to build complete heatmap + assassin safety margin
    board_res = db.query(
        f"""
        SELECT bc.position, bc.team, bc.revealed, w.word_id, w.word, w.category, w.difficulty, w.definition
        FROM {SCHEMA_NAME}.board_cards bc
        JOIN {SCHEMA_NAME}.words w ON w.word_id = bc.word_id
        WHERE bc.game_id = {sql_str(game_id)}
        ORDER BY bc.position ASC;
        """
    )
    if not board_res["rows"]:
        raise AlloyDBError(f"Game '{game_id}' not found.")
    board_rows = board_res["rows"]
    unrevealed_count = sum(1 for r in board_rows if not r["revealed"])
    if unrevealed_count == 0:
        raise AlloyDBError("No unrevealed cards remain on this board.")

    # Always compute query vector for Semantic Radar + Assassin Margin (cached after 1st call!)
    qvec, emb_src = embed_query_vector(clue_clean)
    vec_lit = sql_vector(qvec)
    clue_2d = _project_clue_2d(game_id, qvec)

    explain_lines: list[str] = []
    display_sql = ""
    scored_rows: list[dict[str, Any]] = []
    server_ms = 0.0
    wall_ms = 0.0

    if mode == "bm25":
        sql = f"""
SELECT
    bc.position, bc.team, w.word_id, w.word, w.category, w.difficulty, w.definition,
    ROUND((-(w.search_text <@> {sql_str(clue_clean)}))::numeric, 4) AS score,
    ROUND((-(w.search_text <@> {sql_str(clue_clean)}))::numeric, 4) AS bm25_score,
    NULL::numeric AS rum_score,
    NULL::numeric AS vector_sim,
    NULL::numeric AS ai_rank_score
FROM {SCHEMA_NAME}.board_cards bc
JOIN {SCHEMA_NAME}.words w ON w.word_id = bc.word_id
WHERE bc.game_id = {sql_str(game_id)}
  AND bc.revealed = FALSE
  AND (w.search_text <@> {sql_str(clue_clean)}) < 0
ORDER BY w.search_text <@> {sql_str(clue_clean)} ASC;
""".strip()
        res = db.query(sql)
        scored_rows = res["rows"]
        server_ms, wall_ms = res["server_ms"], res["wall_ms"]
        display_sql = sql
        if include_explain:
            explain_lines = db.explain(sql.rstrip(";"))

    elif mode == "rum":
        sql = f"""
WITH q AS (
    SELECT websearch_to_tsquery('english', {sql_str(clue_clean)}) AS tsq
)
SELECT
    bc.position, bc.team, w.word_id, w.word, w.category, w.difficulty, w.definition,
    ROUND((100.0 / (1.0 + (w.search_tsv <=> q.tsq)))::numeric, 4) AS score,
    NULL::numeric AS bm25_score,
    ROUND((100.0 / (1.0 + (w.search_tsv <=> q.tsq)))::numeric, 4) AS rum_score,
    ROUND((w.search_tsv <=> q.tsq)::numeric, 4) AS rum_dist,
    NULL::numeric AS vector_sim,
    NULL::numeric AS ai_rank_score
FROM {SCHEMA_NAME}.board_cards bc
JOIN {SCHEMA_NAME}.words w ON w.word_id = bc.word_id
CROSS JOIN q
WHERE bc.game_id = {sql_str(game_id)}
  AND bc.revealed = FALSE
  AND w.search_tsv @@ q.tsq
ORDER BY w.search_tsv <=> q.tsq ASC;
""".strip()
        res = db.query(sql)
        scored_rows = res["rows"]
        server_ms, wall_ms = res["server_ms"], res["wall_ms"]
        display_sql = sql
        if include_explain:
            explain_lines = db.explain(sql.rstrip(";"))

    elif mode == "scann":
        sql = f"""
SELECT
    bc.position, bc.team, w.word_id, w.word, w.category, w.difficulty, w.definition,
    ROUND((1 - (w.embedding <=> {vec_lit}))::numeric, 4) AS score,
    NULL::numeric AS bm25_score,
    NULL::numeric AS rum_score,
    ROUND((1 - (w.embedding <=> {vec_lit}))::numeric, 4) AS vector_sim,
    NULL::numeric AS ai_rank_score
FROM {SCHEMA_NAME}.board_cards bc
JOIN {SCHEMA_NAME}.words w ON w.word_id = bc.word_id
WHERE bc.game_id = {sql_str(game_id)}
  AND bc.revealed = FALSE
ORDER BY w.embedding <=> {vec_lit} ASC;
""".strip()
        res = db.query(sql)
        scored_rows = res["rows"]
        server_ms, wall_ms = res["server_ms"], res["wall_ms"]
        display_sql = sql.replace(vec_lit, f"ai.embedding('{EMBEDDING_MODEL_ID}', {sql_str(clue_clean)})::vector")
        if include_explain:
            explain_lines = _clean_explain(db.explain(sql.rstrip(";")))

    elif mode == "hybrid":
        sql = f"""
WITH vec_ranks AS (
    SELECT bc.position, bc.team, w.word_id, w.word, w.category, w.difficulty, w.definition,
           ROW_NUMBER() OVER (ORDER BY w.embedding <=> {vec_lit} ASC) AS v_rank,
           (1 - (w.embedding <=> {vec_lit})) AS vector_sim
    FROM {SCHEMA_NAME}.board_cards bc
    JOIN {SCHEMA_NAME}.words w ON w.word_id = bc.word_id
    WHERE bc.game_id = {sql_str(game_id)} AND bc.revealed = FALSE
),
bm25_ranks AS (
    SELECT w.word_id,
           ROW_NUMBER() OVER (ORDER BY w.search_text <@> {sql_str(clue_clean)} ASC) AS b_rank,
           (-(w.search_text <@> {sql_str(clue_clean)})) AS bm25_score
    FROM {SCHEMA_NAME}.board_cards bc
    JOIN {SCHEMA_NAME}.words w ON w.word_id = bc.word_id
    WHERE bc.game_id = {sql_str(game_id)}
      AND bc.revealed = FALSE
      AND (w.search_text <@> {sql_str(clue_clean)}) < 0
),
rum_ranks AS (
    SELECT w.word_id,
           ROW_NUMBER() OVER (ORDER BY w.search_tsv <=> websearch_to_tsquery('english', {sql_str(clue_clean)}) ASC) AS r_rank,
           (100.0 / (1.0 + (w.search_tsv <=> websearch_to_tsquery('english', {sql_str(clue_clean)})))) AS rum_score
    FROM {SCHEMA_NAME}.board_cards bc
    JOIN {SCHEMA_NAME}.words w ON w.word_id = bc.word_id
    WHERE bc.game_id = {sql_str(game_id)}
      AND bc.revealed = FALSE
      AND w.search_tsv @@ websearch_to_tsquery('english', {sql_str(clue_clean)})
)
SELECT
    v.position, v.team, v.word_id, v.word, v.category, v.difficulty, v.definition,
    ROUND((100.0 * (
        COALESCE(0.60 / (10.0 + v.v_rank), 0)
        + COALESCE(0.25 / (10.0 + b.b_rank), 0)
        + COALESCE(0.15 / (10.0 + r.r_rank), 0)
    ))::numeric, 3) AS score,
    ROUND(COALESCE(b.bm25_score, 0)::numeric, 4) AS bm25_score,
    ROUND(COALESCE(r.rum_score, 0)::numeric, 4) AS rum_score,
    ROUND(v.vector_sim::numeric, 4) AS vector_sim,
    v.v_rank AS vector_rank,
    b.b_rank AS bm25_rank,
    r.r_rank AS rum_rank,
    NULL::numeric AS ai_rank_score
FROM vec_ranks v
LEFT JOIN bm25_ranks b ON b.word_id = v.word_id
LEFT JOIN rum_ranks r ON r.word_id = v.word_id
ORDER BY score DESC, v.vector_sim DESC;
""".strip()
        res = db.query(sql)
        scored_rows = res["rows"]
        server_ms, wall_ms = res["server_ms"], res["wall_ms"]
        display_sql = sql.replace(vec_lit, f"ai.embedding('{EMBEDDING_MODEL_ID}', {sql_str(clue_clean)})::vector")
        if include_explain:
            explain_lines = _clean_explain(db.explain(sql.rstrip(";")))

    else:  # hybrid_rerank: Stage 1 Filtered Hybrid RRF -> Stage 2 Smart-Batched ai.rank() on top 7 (>=6 rows!)
        ensure_vertex_token_synced()
        rerank_k = min(max(7, count + 4), unrevealed_count)
        rank_prompt = (
            f"SQL Codenames (GCP Databases Edition) AI Operative. Rate 0 to 100 how strongly this Google Cloud "
            f"database/data card matches the Spymaster clue {clue_clean!r} (considering architecture, PostgreSQL/Spanner/BigQuery/NoSQL "
            f"concepts, idioms, and database puns). Return a crisp integer score. Card: "
        )
        core_sql = f"""
WITH vec_ranks AS (
    SELECT bc.position, bc.team, w.word_id, w.word, w.category, w.difficulty, w.definition,
           ROW_NUMBER() OVER (ORDER BY w.embedding <=> {vec_lit} ASC) AS v_rank,
           (1 - (w.embedding <=> {vec_lit})) AS vector_sim
    FROM {SCHEMA_NAME}.board_cards bc
    JOIN {SCHEMA_NAME}.words w ON w.word_id = bc.word_id
    WHERE bc.game_id = {sql_str(game_id)} AND bc.revealed = FALSE
),
bm25_ranks AS (
    SELECT w.word_id,
           ROW_NUMBER() OVER (ORDER BY w.search_text <@> {sql_str(clue_clean)} ASC) AS b_rank,
           (-(w.search_text <@> {sql_str(clue_clean)})) AS bm25_score
    FROM {SCHEMA_NAME}.board_cards bc
    JOIN {SCHEMA_NAME}.words w ON w.word_id = bc.word_id
    WHERE bc.game_id = {sql_str(game_id)}
      AND bc.revealed = FALSE
      AND (w.search_text <@> {sql_str(clue_clean)}) < 0
),
shortlist AS (
    SELECT
        v.position, v.team, v.word_id, v.word, v.category, v.difficulty, v.definition,
        v.vector_sim, v.v_rank,
        COALESCE(b.bm25_score, 0) AS bm25_score, b.b_rank,
        (COALESCE(0.65 / (10.0 + v.v_rank), 0) + COALESCE(0.35 / (10.0 + b.b_rank), 0)) AS rrf_score
    FROM vec_ranks v
    LEFT JOIN bm25_ranks b ON b.word_id = v.word_id
    ORDER BY rrf_score DESC, v.vector_sim DESC
    LIMIT {sql_num(rerank_k)}
)
SELECT
    s.position, s.team, s.word_id, s.word, s.category, s.difficulty, s.definition,
    ROUND(s.bm25_score::numeric, 4) AS bm25_score,
    NULL::numeric AS rum_score,
    ROUND(s.vector_sim::numeric, 4) AS vector_sim,
    s.v_rank AS vector_rank,
    s.b_rank AS bm25_rank,
    ROUND(ai.rank(
        {sql_str(rank_prompt)} || s.word || ' — ' || s.definition,
        model_id => {sql_str(LLM_MODEL_ID)}
    )::numeric, 2) AS ai_rank_score
FROM shortlist s
ORDER BY ai_rank_score DESC NULLS LAST, s.rrf_score DESC
""".strip()
        prefix = "SET google_ml_integration.enable_ai_function_acceleration = on;"
        res = db.query(f"{prefix}\n{core_sql};", timeout=90.0)
        scored_rows = res["rows"]
        for r in scored_rows:
            r["score"] = r.get("ai_rank_score") if r.get("ai_rank_score") is not None else 0.0
        server_ms, wall_ms = res["server_ms"], res["wall_ms"]
        display_sql = (
            f"{prefix}\n"
            + core_sql.replace(vec_lit, f"ai.embedding('{EMBEDDING_MODEL_ID}', {sql_str(clue_clean)})::vector")
            + ";"
        )
        if include_explain:
            explain_lines = _clean_explain(db.explain(core_sql, prefix=prefix))

    # Normalize heatmap intensities (0.0 .. 1.0) cleanly across returned rows
    scores_list = [float(r.get("score") or 0.0) for r in scored_rows]
    max_s = max(scores_list) if scores_list else 0.0
    min_s = min(scores_list) if scores_list else 0.0

    # Also compute true ScaNN vector similarity for ALL unrevealed cards so Assassin Margin is always accurate!
    margin_res = db.query(
        f"""
        SELECT bc.position, bc.team, w.word,
               ROUND((1 - (w.embedding <=> {vec_lit}))::numeric, 4) AS sim
        FROM {SCHEMA_NAME}.board_cards bc
        JOIN {SCHEMA_NAME}.words w ON w.word_id = bc.word_id
        WHERE bc.game_id = {sql_str(game_id)} AND bc.revealed = FALSE
        ORDER BY w.embedding <=> {vec_lit} ASC;
        """
    )
    margin_rows = margin_res["rows"]
    assassin_row = next((r for r in margin_rows if r["team"] == "assassin"), None)
    assassin_rank = next((i + 1 for i, r in enumerate(margin_rows) if r["team"] == "assassin"), None)
    red_sims = [float(r["sim"]) for r in margin_rows if r["team"] == "red"]
    top_red_sim = red_sims[0] if red_sims else 0.0
    kth_red_sim = red_sims[min(count - 1, len(red_sims) - 1)] if red_sims else 0.0
    assassin_sim = float(assassin_row["sim"]) if assassin_row else 0.0
    safety_margin = round(kth_red_sim - assassin_sim, 4)

    if assassin_rank is not None and assassin_rank <= count:
        risk_level = "DANGER"
    elif assassin_rank is not None and (assassin_rank <= count + 2 or safety_margin < 0.04):
        risk_level = "CAUTION"
    else:
        risk_level = "SAFE"

    # Build position-indexed heatmap map
    heatmap: dict[str, dict[str, Any]] = {}
    for rank_idx, r in enumerate(scored_rows, start=1):
        val = float(r.get("score") or 0.0)
        if mode in ("bm25", "rum"):
            intensity = (val / max_s) if max_s > 0 else 0.0
        elif mode == "hybrid_rerank":
            intensity = max(0.0, min(1.0, val / 100.0))
        else:
            span = (max_s - min_s) if (max_s - min_s) > 1e-6 else 1.0
            intensity = max(0.05, min(1.0, (val - min_s) / span))
        heatmap[str(r["position"])] = {
            "position": r["position"],
            "word": r["word"],
            "team": r["team"],
            "rank": rank_idx,
            "score": val,
            "intensity": round(intensity, 3),
            "is_top_pick": rank_idx <= count,
            "bm25_score": r.get("bm25_score"),
            "rum_score": r.get("rum_score"),
            "vector_sim": r.get("vector_sim"),
            "ai_rank_score": r.get("ai_rank_score"),
        }

    top_picks = scored_rows[:count]
    red_hits = sum(1 for r in top_picks if r["team"] == "red")
    assassin_hit = any(r["team"] == "assassin" for r in top_picks)
    precision = round(red_hits / count, 4) if count > 0 else 0.0

    return {
        "game_id": game_id,
        "clue": clue_clean,
        "count": count,
        "mode": mode,
        "matched_cards": len(scored_rows),
        "top_picks": top_picks,
        "all_ranked": scored_rows,
        "heatmap": heatmap,
        "clue_2d": clue_2d,
        "metrics": {
            "red_hits": red_hits,
            "requested": count,
            "precision_at_k": round(precision * 100.0, 1),
            "assassin_hit": assassin_hit,
            "zero_hits": len(scored_rows) == 0,
        },
        "assassin_margin": {
            "assassin_word": assassin_row["word"] if assassin_row else None,
            "assassin_sim": assassin_sim,
            "assassin_vector_rank": assassin_rank,
            "top_red_sim": top_red_sim,
            "kth_red_sim": kth_red_sim,
            "margin": safety_margin,
            "risk_level": risk_level,
        },
        "telemetry": {
            "sql": display_sql,
            "server_ms": server_ms,
            "wall_ms": wall_ms,
            "embedding_source": emb_src,
            "explain": explain_lines,
            "plan_badges": _detect_plan_badges(explain_lines),
        },
    }


# ---------------------------------------------------------------------------
# 5-Engine Side-by-Side Search Showdown (Persists to Leaderboard!)
# ---------------------------------------------------------------------------
def run_showdown(game_id: str, clue: str, count: int = 3) -> dict[str, Any]:
    clue_clean = clue.strip()
    # Pre-warm embedding cache + Vertex token once before parallel fanout
    embed_query_vector(clue_clean)
    ensure_vertex_token_synced()

    modes = ["bm25", "rum", "scann", "hybrid", "hybrid_rerank"]
    results: dict[str, Any] = {}

    with ThreadPoolExecutor(max_workers=5) as pool:
        futures = {
            m: pool.submit(search_board, game_id, clue_clean, count, m, True)
            for m in modes
        }
        for m, fut in futures.items():
            results[m] = fut.result()

    # Persist benchmark telemetry into AlloyDB for the cumulative Engine Leaderboard
    vals = []
    for m in modes:
        r = results[m]
        met = r["metrics"]
        vals.append(
            f"({sql_str(game_id)}, {sql_str(clue_clean)}, {sql_num(count)}, {sql_str(m)}, "
            f"{sql_num(met['red_hits'])}, {sql_bool(met['assassin_hit'])}, "
            f"{sql_num(met['precision_at_k'] / 100.0)}, {sql_num(r['telemetry']['server_ms'])})"
        )
    db.query(
        f"""
        INSERT INTO {SCHEMA_NAME}.search_benchmarks
            (game_id, clue_word, clue_count, engine, red_hits, assassin_hit, precision_at_k, server_ms)
        VALUES {", ".join(vals)};
        """
    )

    # Determine winner (highest red_hits, dodging assassin, fastest tie-break)
    def _rank_key(m: str) -> tuple:
        met = results[m]["metrics"]
        return (
            0 if met["assassin_hit"] else 1,
            met["red_hits"],
            1 if m == "hybrid_rerank" else 0,
            -results[m]["telemetry"]["server_ms"],
        )

    winner = max(modes, key=_rank_key)

    return {
        "game_id": game_id,
        "clue": clue_clean,
        "count": count,
        "winner": winner,
        "clue_2d": results["scann"]["clue_2d"],
        "assassin_margin": results["scann"]["assassin_margin"],
        "engines": results,
    }


# ---------------------------------------------------------------------------
# Bonus: Assassin Radar (Vector Safety Margin + Smart-Batched ai.if())
# ---------------------------------------------------------------------------
def run_assassin_radar(game_id: str, clue: str, smart_batching: bool = True) -> dict[str, Any]:
    clue_clean = clue.strip()
    ensure_vertex_token_synced()
    qvec, _ = embed_query_vector(clue_clean)
    vec_lit = sql_vector(qvec)

    # Evaluate top 8 closest unrevealed cards + ALWAYS include the Assassin (>= 6 rows triggers AIFunctionApply!)
    ai_prompt = (
        f"In SQL Codenames (GCP Databases Edition), could a cloud engineer reasonably guess this card for the clue {clue_clean!r} "
        f"(even via database architecture failures, acronyms, idioms, or puns)? Card: "
    )
    prefix = (
        "SET google_ml_integration.enable_ai_function_acceleration = on;"
        if smart_batching
        else "SET google_ml_integration.enable_ai_function_acceleration = off;"
    )
    core_sql = f"""
WITH active_board AS (
    SELECT bc.position, bc.team, w.word_id, w.word, w.definition,
           ROUND((1 - (w.embedding <=> {vec_lit}))::numeric, 4) AS vector_sim
    FROM {SCHEMA_NAME}.board_cards bc
    JOIN {SCHEMA_NAME}.words w ON w.word_id = bc.word_id
    WHERE bc.game_id = {sql_str(game_id)} AND bc.revealed = FALSE
),
risk_candidates AS (
    SELECT * FROM active_board
    ORDER BY (CASE WHEN team = 'assassin' THEN 0 ELSE 1 END), vector_sim DESC
    LIMIT 8
)
SELECT
    r.position, r.team, r.word, r.definition, r.vector_sim,
    ai.if(
        {sql_str(ai_prompt)} || r.word || ' — ' || r.definition,
        model_id => {sql_str(LLM_MODEL_ID)}
    ) AS ai_flagged_link
FROM risk_candidates r
ORDER BY (CASE WHEN r.team = 'assassin' THEN 0 ELSE 1 END), r.vector_sim DESC
""".strip()

    res = db.query(f"{prefix}\n{core_sql};", timeout=90.0)
    explain_lines = _clean_explain(db.explain(core_sql, prefix=prefix))
    rows = res["rows"]
    assassin_row = next((r for r in rows if r["team"] == "assassin"), None)
    red_flagged = [r for r in rows if r["team"] == "red" and r["ai_flagged_link"]]
    blue_flagged = [r for r in rows if r["team"] == "blue" and r["ai_flagged_link"]]
    assassin_flagged = bool(assassin_row and assassin_row.get("ai_flagged_link"))

    verdict = (
        "ABORT CLUE — ASSASSIN TRIGGERED!"
        if assassin_flagged
        else ("RISKY — RIVAL BLUE CARDS FLAGGED" if len(blue_flagged) >= 2 else "CLEARED FOR TRANSMISSION")
    )

    return {
        "game_id": game_id,
        "clue": clue_clean,
        "smart_batching": smart_batching,
        "uses_aifunctionapply": any("AIFunctionApply" in l for l in explain_lines),
        "assassin_flagged": assassin_flagged,
        "assassin_card": assassin_row,
        "red_flagged_count": len(red_flagged),
        "blue_flagged_count": len(blue_flagged),
        "verdict": verdict,
        "candidates": rows,
        "telemetry": {
            "sql": f"{prefix}\n" + core_sql.replace(vec_lit, f"ai.embedding('{EMBEDDING_MODEL_ID}', {sql_str(clue_clean)})::vector") + ";",
            "server_ms": res["server_ms"],
            "wall_ms": res["wall_ms"],
            "explain": explain_lines,
            "plan_badges": _detect_plan_badges(explain_lines),
        },
    }


# ---------------------------------------------------------------------------
# Gameplay Execution (AI Operative plays turn OR Human Operative clicks card)
# ---------------------------------------------------------------------------
def _advance_blue_rival(game_id: str, turn_num: int) -> dict[str, Any] | None:
    """Rival Blue team reveals 1 remaining Blue card to keep match tension alive."""
    blue = db.query(
        f"""
        SELECT bc.position, w.word
        FROM {SCHEMA_NAME}.board_cards bc
        JOIN {SCHEMA_NAME}.words w ON w.word_id = bc.word_id
        WHERE bc.game_id = {sql_str(game_id)} AND bc.team = 'blue' AND bc.revealed = FALSE
        ORDER BY RANDOM()
        LIMIT 1;
        """
    )
    if not blue["rows"]:
        return None
    pick = blue["rows"][0]
    db.query(
        f"""
        UPDATE {SCHEMA_NAME}.board_cards
        SET revealed = TRUE, revealed_by = 'blue_rival', revealed_turn = {sql_num(turn_num)}
        WHERE game_id = {sql_str(game_id)} AND position = {sql_num(pick['position'])};
        """
    )
    return pick


def _sync_game_counters(game_id: str, assassin_triggered: bool = False) -> dict[str, Any]:
    counts = db.query(
        f"""
        SELECT
            COUNT(*) FILTER (WHERE team = 'red' AND revealed = FALSE) AS red_rem,
            COUNT(*) FILTER (WHERE team = 'blue' AND revealed = FALSE) AS blue_rem
        FROM {SCHEMA_NAME}.board_cards
        WHERE game_id = {sql_str(game_id)};
        """
    )["rows"][0]
    red_rem = int(counts["red_rem"])
    blue_rem = int(counts["blue_rem"])
    if assassin_triggered:
        status = "assassin_loss"
    elif red_rem == 0:
        status = "red_wins"
    elif blue_rem == 0:
        status = "blue_wins"
    else:
        status = "active"

    db.query(
        f"""
        UPDATE {SCHEMA_NAME}.games
        SET red_remaining = {sql_num(red_rem)},
            blue_remaining = {sql_num(blue_rem)},
            status = {sql_str(status)}
        WHERE game_id = {sql_str(game_id)};
        """
    )
    return {"red_remaining": red_rem, "blue_remaining": blue_rem, "status": status}


def execute_operative_turn(game_id: str, clue: str, count: int = 3, mode: str = "hybrid") -> dict[str, Any]:
    """Run the chosen AlloyDB Search Engine and reveal cards sequentially per Codenames rules."""
    g_res = db.query(f"SELECT * FROM {SCHEMA_NAME}.games WHERE game_id = {sql_str(game_id)};")
    if not g_res["rows"]:
        raise AlloyDBError(f"Game '{game_id}' not found.")
    game = g_res["rows"][0]
    if game["status"] != "active":
        raise AlloyDBError(f"Game is already over ({game['status']}). Deal a new board!")

    search_res = search_board(game_id, clue, count, mode, include_explain=True)
    picks = search_res["top_picks"]
    turn_num = int(game["turn_count"]) + 1

    revealed_seq: list[dict[str, Any]] = []
    red_hits = 0
    assassin_hit = False
    outcome = "NO_HITS"

    if not picks:
        outcome = f"{mode.upper()} found 0 matching cards — Turn Wasted!"
    else:
        for pick in picks:
            db.query(
                f"""
                UPDATE {SCHEMA_NAME}.board_cards
                SET revealed = TRUE, revealed_by = {sql_str(f'ai_{mode}')}, revealed_turn = {sql_num(turn_num)}
                WHERE game_id = {sql_str(game_id)} AND position = {sql_num(pick['position'])};
                """
            )
            revealed_seq.append({
                "position": pick["position"],
                "word": pick["word"],
                "team": pick["team"],
                "score": pick.get("score"),
            })
            if pick["team"] == "red":
                red_hits += 1
            elif pick["team"] == "assassin":
                assassin_hit = True
                outcome = f"ASSASSIN HIT ({pick['word']}) — MISSION FAILED!"
                break
            elif pick["team"] == "blue":
                outcome = f"Hit Rival Blue ({pick['word']}) — Turn Ended ({red_hits}/{count} Red)"
                break
            else:
                outcome = f"Hit Neutral ({pick['word']}) — Turn Ended ({red_hits}/{count} Red)"
                break
        else:
            outcome = f"PERFECT SWEEP! {red_hits}/{len(picks)} Red Agents Identified!"

    counters = _sync_game_counters(game_id, assassin_triggered=assassin_hit)
    blue_move = None
    if counters["status"] == "active":
        blue_move = _advance_blue_rival(game_id, turn_num)
        counters = _sync_game_counters(game_id, assassin_triggered=False)

    db.query(
        f"""
        UPDATE {SCHEMA_NAME}.games
        SET turn_count = {sql_num(turn_num)}
        WHERE game_id = {sql_str(game_id)};
        """
    )

    db.query(
        f"""
        INSERT INTO {SCHEMA_NAME}.turn_history
            (game_id, turn_number, team, clue_word, clue_count, engine_used, guessed_words, red_hits, outcome, server_ms)
        VALUES
            ({sql_str(game_id)}, {sql_num(turn_num)}, 'red', {sql_str(clue.strip())}, {sql_num(count)},
             {sql_str(mode)}, {sql_str(json.dumps(revealed_seq))}::jsonb, {sql_num(red_hits)},
             {sql_str(outcome)}, {sql_num(search_res['telemetry']['server_ms'])});
        """
    )

    state = get_game_state(game_id)
    return {
        "turn_number": turn_num,
        "revealed_sequence": revealed_seq,
        "blue_rival_reveal": blue_move,
        "outcome": outcome,
        "search": search_res,
        "state": state,
    }


def human_guess_card(game_id: str, position: int) -> dict[str, Any]:
    """Mode B: Human Operative clicks a tile to solve AlloyDB's AI Spymaster clue."""
    g_res = db.query(f"SELECT * FROM {SCHEMA_NAME}.games WHERE game_id = {sql_str(game_id)};")
    if not g_res["rows"]:
        raise AlloyDBError("Game not found.")
    game = g_res["rows"][0]
    if game["status"] != "active":
        raise AlloyDBError("Game already finished.")

    card_res = db.query(
        f"""
        SELECT bc.position, bc.team, bc.revealed, w.word
        FROM {SCHEMA_NAME}.board_cards bc
        JOIN {SCHEMA_NAME}.words w ON w.word_id = bc.word_id
        WHERE bc.game_id = {sql_str(game_id)} AND bc.position = {sql_num(position)};
        """
    )
    if not card_res["rows"]:
        raise AlloyDBError("Card position not found.")
    card = card_res["rows"][0]
    if card["revealed"]:
        return {"already_revealed": True, "state": get_game_state(game_id)}

    turn_num = int(game["turn_count"]) + 1
    db.query(
        f"""
        UPDATE {SCHEMA_NAME}.board_cards
        SET revealed = TRUE, revealed_by = 'human_operative', revealed_turn = {sql_num(turn_num)}
        WHERE game_id = {sql_str(game_id)} AND position = {sql_num(position)};
        """
    )

    assassin_hit = card["team"] == "assassin"
    counters = _sync_game_counters(game_id, assassin_triggered=assassin_hit)
    blue_move = None
    ended_turn = card["team"] != "red"

    if ended_turn and counters["status"] == "active":
        blue_move = _advance_blue_rival(game_id, turn_num)
        counters = _sync_game_counters(game_id, assassin_triggered=False)

    active_clue = game.get("active_ai_clue") or {}
    clue_word = active_clue.get("clue", "Manual")
    clue_count = int(active_clue.get("count", 1))
    outcome = (
        f"Correct! {card['word']} is a Red Agent!"
        if card["team"] == "red"
        else (f"ASSASSIN ({card['word']}) — Game Over!" if assassin_hit else f"{card['word']} was {card['team'].upper()} — Rival Blue advances!")
    )

    db.query(
        f"UPDATE {SCHEMA_NAME}.games SET turn_count = {sql_num(turn_num)} WHERE game_id = {sql_str(game_id)};"
    )
    db.query(
        f"""
        INSERT INTO {SCHEMA_NAME}.turn_history
            (game_id, turn_number, team, clue_word, clue_count, engine_used, guessed_words, red_hits, outcome, server_ms)
        VALUES
            ({sql_str(game_id)}, {sql_num(turn_num)}, 'red', {sql_str(clue_word)}, {sql_num(clue_count)},
             'human_operative', {sql_str(json.dumps([card]))}::jsonb, {1 if card['team'] == 'red' else 0},
             {sql_str(outcome)}, 0);
        """
    )

    return {
        "picked": card,
        "ended_turn": ended_turn,
        "blue_rival_reveal": blue_move,
        "outcome": outcome,
        "state": get_game_state(game_id),
    }


def pass_human_turn(game_id: str) -> dict[str, Any]:
    """Mode B: Human Operative ends their guessing turn safely, Rival Blue moves 1 card,
    and AlloyDB generates the next AI Spymaster clue automatically."""
    g_res = db.query(f"SELECT * FROM {SCHEMA_NAME}.games WHERE game_id = {sql_str(game_id)};")
    if not g_res["rows"]:
        raise AlloyDBError("Game not found.")
    game = g_res["rows"][0]
    if game["status"] != "active":
        raise AlloyDBError("Game already finished.")

    turn_num = int(game["turn_count"]) + 1
    blue_move = _advance_blue_rival(game_id, turn_num)
    counters = _sync_game_counters(game_id, assassin_triggered=False)
    db.query(
        f"UPDATE {SCHEMA_NAME}.games SET turn_count = {sql_num(turn_num)} WHERE game_id = {sql_str(game_id)};"
    )
    outcome = (
        f"Passed turn safely — Rival Blue revealed {blue_move['word']}."
        if blue_move
        else "Passed turn safely."
    )
    db.query(
        f"""
        INSERT INTO {SCHEMA_NAME}.turn_history
            (game_id, turn_number, team, clue_word, clue_count, engine_used, guessed_words, red_hits, outcome, server_ms)
        VALUES
            ({sql_str(game_id)}, {sql_num(turn_num)}, 'red', 'PASS', 0,
             'human_operative', '[]'::jsonb, 0, {sql_str(outcome)}, 0);
        """
    )
    next_clue = None
    if counters["status"] == "active":
        try:
            next_clue = generate_ai_spymaster_clue(game_id)
        except Exception as exc:
            print(f"[Pass Turn] next AI clue warning: {exc}")

    return {
        "blue_rival_reveal": blue_move,
        "outcome": outcome,
        "next_ai_clue": next_clue["ai_clue"] if next_clue else None,
        "telemetry": next_clue["telemetry"] if next_clue else None,
        "state": get_game_state(game_id),
    }


# ---------------------------------------------------------------------------
# Mode B: AI Spymaster Clue Generator (pgvector Cluster + AVG Centroid + ScaNN + ai.generate)
# ---------------------------------------------------------------------------
def _fast_vertex_json(prompt: str, temperature: float = 0.35) -> dict[str, Any]:
    """Low-latency Vertex AI Global Gemini 2.5 Flash JSON call (~500-700 ms, thinkingBudget=0)."""
    tok = _fresh_adc_token()
    url = (
        f"https://aiplatform.googleapis.com/v1/projects/{GCP_PROJECT_ID}"
        f"/locations/global/publishers/google/models/gemini-2.5-flash:generateContent"
    )
    payload = {
        "contents": [{"role": "user", "parts": [{"text": prompt}]}],
        "generationConfig": {
            "temperature": temperature,
            "responseMimeType": "application/json",
            "thinkingConfig": {"thinkingBudget": 0},
        },
    }
    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode(),
        headers={
            "Authorization": f"Bearer {tok}",
            "Content-Type": "application/json",
            "X-Goog-User-Project": GCP_PROJECT_ID,
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=20) as resp:
        data = json.loads(resp.read().decode())
    raw = data["candidates"][0]["content"]["parts"][0]["text"]
    return json.loads(raw)


_BANNED_GENERIC_CLUES = {
    "DATABASE", "DATABASES", "CLOUD", "GCP", "GOOGLE", "DATA", "SQL", "STORAGE",
    "SYSTEM", "SYSTEMS", "PLATFORM", "SERVICE", "SERVICES", "ENGINE", "ENGINES",
    "TECH", "TECHNOLOGY", "DIGITAL", "COMPUTE", "SERVER", "SERVERS", "NETWORK",
    "DB", "QUERY", "QUERIES", "TABLE", "TABLES", "INFRASTRUCTURE", "TOOL", "TOOLS",
    "FEATURE", "FEATURES", "ARCHITECTURE", "SOFTWARE", "ANALYTICS", "MANAGED",
    "ENTERPRISE", "MODERN", "SOLUTION", "SOLUTIONS", "PRODUCT", "PRODUCTS",
}


def _fast_spymaster_clue_core(game_id: str, forced_team: str | None = None) -> tuple[dict[str, Any], dict[str, Any]]:
    """Ultra-fast (~1.2s) Contrastive AlloyDB Express Spymaster clue engine:
    1 single AlloyDB CTE fetches all unrevealed team cards + contrastive pgvector pair scores
    + AVG(embedding) ScaNN centroid neighbors + ALL other board cards + previously used clues.
    Strictly bans generic umbrella clues ('DATABASE', 'CLOUD', 'SQL', etc.) and never repeats!
    """
    t0 = time.perf_counter()
    team_expr = sql_str(forced_team) if forced_team else "g.current_turn"
    scann_prefix = "SET scann.num_leaves_to_search = 6;"
    single_sql = f"""
WITH active_game AS (
    SELECT g.game_id, {team_expr} AS active_team,
           CASE WHEN ({team_expr}) = 'red' THEN 'blue' ELSE 'red' END AS opp_team,
           g.active_clue->>'clue' AS current_clue
    FROM {SCHEMA_NAME}.games g
    WHERE g.game_id = {sql_str(game_id)}
),
board_unrevealed AS (
    SELECT bc.team, w.word_id, w.word, w.category, w.definition, w.embedding
    FROM {SCHEMA_NAME}.board_cards bc
    JOIN {SCHEMA_NAME}.words w ON w.word_id = bc.word_id
    WHERE bc.game_id = {sql_str(game_id)} AND bc.revealed = FALSE
),
team_cards AS (
    SELECT b.* FROM board_unrevealed b
    JOIN active_game ag ON b.team = ag.active_team
),
non_team_cards AS (
    SELECT b.* FROM board_unrevealed b
    JOIN active_game ag ON b.team <> ag.active_team
),
assassin_card AS (
    SELECT w.word AS assassin_word, w.embedding AS avec
    FROM {SCHEMA_NAME}.board_cards bc
    JOIN {SCHEMA_NAME}.words w ON w.word_id = bc.word_id
    WHERE bc.game_id = {sql_str(game_id)} AND bc.team = 'assassin'
    LIMIT 1
),
pair_scores AS (
    SELECT a.word_id AS id1, a.word AS w1, b.word_id AS id2, b.word AS w2,
           ROUND((1 - (a.embedding <=> b.embedding))::numeric, 4) AS sim,
           ROUND(GREATEST(1 - (a.embedding <=> ac.avec), 1 - (b.embedding <=> ac.avec))::numeric, 4) AS assn_risk
    FROM team_cards a
    JOIN team_cards b ON a.word_id < b.word_id
    CROSS JOIN assassin_card ac
    ORDER BY (1 - (a.embedding <=> b.embedding)) - 0.35 * GREATEST(1 - (a.embedding <=> ac.avec), 1 - (b.embedding <=> ac.avec)) DESC
    LIMIT 8
),
top_centroid AS (
    SELECT AVG(w.embedding) AS cvec
    FROM {SCHEMA_NAME}.words w
    WHERE w.word_id IN (
        SELECT id1 FROM (SELECT id1, id2 FROM pair_scores LIMIT 1) p
        UNION
        SELECT id2 FROM (SELECT id1, id2 FROM pair_scores LIMIT 1) p
        UNION
        SELECT word_id FROM team_cards WHERE NOT EXISTS (SELECT 1 FROM pair_scores)
    )
),
scann_neighbors AS (
    SELECT w.word AS candidate_concept,
           w.category,
           ROUND((1 - (w.embedding <=> tc.cvec))::numeric, 4) AS team_sim,
           ROUND((1 - (w.embedding <=> ac.avec))::numeric, 4) AS assassin_sim,
           ROUND(((1 - (w.embedding <=> tc.cvec)) - (1 - (w.embedding <=> ac.avec)))::numeric, 4) AS safety_margin
    FROM {SCHEMA_NAME}.words w
    CROSS JOIN top_centroid tc
    CROSS JOIN assassin_card ac
    WHERE w.word_id NOT IN (
        SELECT word_id FROM {SCHEMA_NAME}.board_cards WHERE game_id = {sql_str(game_id)}
    )
    ORDER BY w.embedding <=> tc.cvec ASC
    LIMIT 14
),
used_clues AS (
    SELECT ARRAY_AGG(DISTINCT UPPER(clue_word)) AS past
    FROM {SCHEMA_NAME}.turn_history
    WHERE game_id = {sql_str(game_id)}
      AND clue_word NOT IN ('HANDOFF', 'PASS', 'DIRECT')
)
SELECT
    (SELECT active_team FROM active_game) AS team,
    (SELECT opp_team FROM active_game) AS opp_team,
    (SELECT UPPER(current_clue) FROM active_game) AS current_clue,
    (SELECT assassin_word FROM assassin_card) AS assassin_word,
    COALESCE((SELECT past FROM used_clues), '{{}}'::text[]) AS past_clues,
    COALESCE((SELECT jsonb_agg(jsonb_build_object('word', word, 'category', category, 'definition', definition)) FROM team_cards), '[]'::jsonb) AS team_cards_json,
    COALESCE((SELECT jsonb_agg(jsonb_build_object('word', word, 'team', team, 'category', category)) FROM non_team_cards), '[]'::jsonb) AS avoid_cards_json,
    COALESCE((SELECT jsonb_agg(ps) FROM pair_scores ps), '[]'::jsonb) AS top_pairs,
    COALESCE((SELECT jsonb_agg(sn ORDER BY sn.safety_margin DESC) FROM scann_neighbors sn), '[]'::jsonb) AS neighbors;
""".strip()

    res = db.query(f"{scann_prefix}\n{single_sql}")
    if not res["rows"] or not res["rows"][0].get("team_cards_json"):
        raise AlloyDBError("No unrevealed team cards remaining for clue generation.")

    row = res["rows"][0]
    team = row["team"] or "red"
    other = row["opp_team"] or ("blue" if team == "red" else "red")
    assassin_word = row["assassin_word"] or "NONE"
    team_cards_list = row["team_cards_json"] or []
    avoid_cards_list = row["avoid_cards_json"] or []
    top_pairs = row["top_pairs"] or []
    raw_neighbors = row["neighbors"] or []

    past_clues = {str(x).upper() for x in (row.get("past_clues") or []) if x}
    if row.get("current_clue"):
        past_clues.add(str(row["current_clue"]).upper())
    # Ban umbrella GCP DB names whenever >= 2 avoid cards belong to that DB (forces crisp feature-level clues!)
    avoid_cat_counts: dict[str, int] = {}
    for c in avoid_cards_list:
        cat = str(c.get("category") or "")
        if cat:
            avoid_cat_counts[cat] = avoid_cat_counts.get(cat, 0) + 1
    db_umbrella_ban: set[str] = set()
    for cat_name, cnt in avoid_cat_counts.items():
        if cnt >= 2:
            db_umbrella_ban |= _DB_UMBRELLA_TOKENS.get(cat_name, set())
    forbidden_clues = _BANNED_GENERIC_CLUES | past_clues | db_umbrella_ban

    all_board_words = [c["word"] for c in team_cards_list] + [c["word"] for c in avoid_cards_list]
    board_tokens = {
        tok for w in all_board_words for tok in re.split(r"[^A-Z0-9]+", str(w).upper()) if len(tok) >= 3
    }

    safe_concepts = [
        c for c in raw_neighbors
        if str(c.get("candidate_concept", "")).upper() not in forbidden_clues
        and not any(tok in str(c.get("candidate_concept", "")).upper() for tok in board_tokens)
    ][:6]

    # Pick a varied pair hint when rerolling so consecutive clues explore fresh clusters!
    pair_hints = [f"{p['w1']} + {p['w2']} (cos {p['sim']})" for p in top_pairs[:6]]
    if row.get("current_clue") and len(pair_hints) > 1:
        random.shuffle(pair_hints)

    team_lines = "\n".join(
        f"  - {c['word']}: {c['definition']}" for c in team_cards_list
    )
    avoid_words = [f"{c['word']} ({c['team'].upper()})" for c in avoid_cards_list]

    def _is_valid_clue(cand_raw: str) -> tuple[bool, str]:
        cand = re.sub(r"[^A-Za-z0-9\- ]", "", cand_raw).strip().upper()
        parts = cand.split()
        if not parts or len(parts) > 2:
            return False, cand
        cand_clean = " ".join(parts)
        if cand_clean in forbidden_clues or any(p in forbidden_clues for p in parts):
            return False, cand_clean
        if any(tok in cand_clean or cand_clean in tok for tok in board_tokens if len(tok) >= 4):
            return False, cand_clean
        return True, cand_clean

    base_prompt = (
        f"You are a Grandmaster Codenames Spymaster for the {team.upper()} team on a Google Cloud Databases board.\n"
        f"YOUR UNREVEALED {team.upper()} CARDS (pick 2 or 3 that share a LASER-SPECIFIC concept — prefer 2 cards if 3 would be vague!):\n"
        f"{team_lines}\n\n"
        f"OTHER UNREVEALED CARDS ON THE BOARD YOU MUST NOT ACCIDENTALLY MATCH:\n"
        f"  - BLACK ASSASSIN (INSTANT LOSS!): {assassin_word}\n"
        f"  - AVOID ({other.upper()} & NEUTRAL): {', '.join(avoid_words)}\n\n"
        f"HIGH-COHESION PGVECTOR PAIRS AMONG YOUR CARDS: {', '.join(pair_hints) or 'Single card left'}\n"
        f"ALLOYDB SCANN NEIGHBOR IDEAS: {', '.join(c['candidate_concept'] for c in safe_concepts)}\n\n"
        f"STRICT RULES:\n"
        f"1. NEVER use generic umbrella words that describe all cards on a database board! "
        f"FORBIDDEN WORDS: {', '.join(sorted(list(past_clues))[:12])}, DATABASE, CLOUD, GCP, GOOGLE, DATA, SQL, STORAGE, ENGINE, PLATFORM, SERVICE, SYSTEM, QUERY, TABLE, ANALYTICS, INFRASTRUCTURE.\n"
        f"2. NEVER contain or share a root word with ANY card on the board (e.g. do not say 'SPAN' if SPANNER is on board, do not say 'PROXY' if AUTH PROXY is on board).\n"
        f"3. Pick a SHARP, SPECIFIC 1-word clue (like RAM, CLOCK, QUORUM, PARQUET, EMBEDDING, TUNNEL, REPLICATION, GRAPH, SHARD, BLOB, FAILOVER, JSON, VECTOR, LATENCY, STREAM, BACKUP, AUDIT) that clearly points ONLY to your chosen 2-3 target_words and steers AWAY from {assassin_word} and the avoid list!\n"
        f'Return STRICT JSON ONLY: {{"clue":"ONEWORD","count":2,"target_words":["WORD1","WORD2"],"reasoning":"1 short sentence explaining why ONLY those cards match"}}'
    )

    chosen_targets = (
        [top_pairs[0]["w1"], top_pairs[0]["w2"]]
        if top_pairs
        else [team_cards_list[0]["word"]]
    )
    fallback_clue = next(
        (c["candidate_concept"].split()[0].upper() for c in safe_concepts if _is_valid_clue(c["candidate_concept"].split()[0])[0]),
        "CLUSTER",
    )
    clue_obj: dict[str, Any] = {
        "team": team,
        "clue": fallback_clue,
        "count": len(chosen_targets),
        "reasoning": "Picked from contrastive AlloyDB ScaNN centroid neighbors steering away from rival & Assassin cards.",
        "target_words": chosen_targets,
        "scann_neighbors": safe_concepts[:4],
        "assassin_word": assassin_word,
    }

    team_word_set = {c["word"] for c in team_cards_list}
    prompt_to_send = base_prompt
    for attempt in range(2):
        try:
            parsed = _fast_vertex_json(prompt_to_send, temperature=0.55 if attempt == 0 else 0.8)
            raw_cand = str(parsed.get("clue", ""))
            ok, cand_clean = _is_valid_clue(raw_cand)
            if ok:
                t_words = [w for w in (parsed.get("target_words") or []) if w in team_word_set]
                cnt = len(t_words) if t_words else max(1, min(len(team_cards_list), int(parsed.get("count", 2))))
                clue_obj["clue"] = cand_clean
                clue_obj["count"] = max(1, min(4, cnt))
                clue_obj["target_words"] = t_words or chosen_targets
                clue_obj["reasoning"] = str(parsed.get("reasoning", clue_obj["reasoning"]))
                break
            else:
                # Auto-retry with explicit rejection of the invalid/generic clue!
                prompt_to_send = (
                    base_prompt
                    + f"\n\nREJECTED ATTEMPT: '{raw_cand}' was rejected because it is too generic, repeated, or overlaps a board word. "
                    f"Pick a COMPLETELY DIFFERENT, hyper-specific 1-word clue for a tight 2-card pair!"
                )
        except Exception:
            break

    wall_ms = round((time.perf_counter() - t0) * 1000.0, 1)
    clue_obj["server_ms"] = res["server_ms"]
    clue_obj["wall_ms"] = wall_ms
    telemetry = {
        "sql": f"{scann_prefix}\n{single_sql}",
        "server_ms": res["server_ms"],
        "wall_ms": wall_ms,
        "plan_badges": [
            "Contrastive pgvector Clustering",
            "AVG(embedding) ScaNN Centroid",
            "Anti-Generic + No-Repeat Guard",
        ],
        "explain": [
            f"Single-CTE Contrastive pgvector pair margin + ScaNN centroid + used-clue check: {res['server_ms']} ms DB",
            f"Vertex AI Gemini 2.5 Flash (thinkingBudget=0) + anti-generic validator: {wall_ms} ms total",
        ],
    }
    return clue_obj, telemetry


def generate_ai_spymaster_clue(game_id: str) -> dict[str, Any]:
    """Mode B (Solo Arena): Fast AlloyDB pgvector centroid + ScaNN + Gemini Spymaster clue (~1.2s)."""
    clue_obj, telemetry = _fast_spymaster_clue_core(game_id, forced_team="red")
    db.query(
        f"""
        UPDATE {SCHEMA_NAME}.games
        SET active_ai_clue = {sql_str(json.dumps(clue_obj))}::jsonb
        WHERE game_id = {sql_str(game_id)};
        """
    )
    return {
        "game_id": game_id,
        "ai_clue": clue_obj,
        "telemetry": telemetry,
    }


# ---------------------------------------------------------------------------
# Tab 3: 1,131-Word Corpus Explorer (Proving Native ScaNN / BM25 / RUM Index Scans!)
# ---------------------------------------------------------------------------
def search_corpus(
    query: str,
    mode: str = "scann",
    category: str | None = None,
    difficulty: str | None = None,
    exclude_game_id: str | None = None,
    limit: int = 12,
) -> dict[str, Any]:
    q = query.strip()
    if not q:
        raise AlloyDBError("Search query cannot be empty.")
    limit = max(3, min(30, int(limit)))

    filters = ["1=1"]
    if category and category != "All":
        filters.append(f"w.category = {sql_str(category)}")
    if difficulty and difficulty != "All":
        filters.append(f"w.difficulty = {sql_str(difficulty)}")
    if exclude_game_id:
        filters.append(
            f"w.word_id NOT IN (SELECT word_id FROM {SCHEMA_NAME}.board_cards WHERE game_id = {sql_str(exclude_game_id)})"
        )
    where_clause = " AND ".join(filters)

    explain_lines: list[str] = []
    display_sql = ""

    if mode == "bm25":
        sql = f"""
SELECT
    w.word_id, w.word, w.category, w.difficulty, w.definition, w.associations,
    ROUND((-(w.search_text <@> {sql_str(q)}))::numeric, 4) AS score,
    ROUND((-(w.search_text <@> {sql_str(q)}))::numeric, 4) AS bm25_score,
    NULL::numeric AS vector_sim
FROM {SCHEMA_NAME}.words w
WHERE {where_clause}
  AND (w.search_text <@> {sql_str(q)}) < 0
ORDER BY w.search_text <@> {sql_str(q)} ASC
LIMIT {sql_num(limit)};
""".strip()
        res = db.query(sql)
        display_sql = sql
        explain_lines = db.explain(sql.rstrip(";"), analyze=True)

    elif mode == "rum":
        sql = f"""
SELECT
    w.word_id, w.word, w.category, w.difficulty, w.definition, w.associations,
    ROUND((100.0 / (1.0 + (w.search_tsv <=> websearch_to_tsquery('english', {sql_str(q)}))))::numeric, 4) AS score,
    ROUND((w.search_tsv <=> websearch_to_tsquery('english', {sql_str(q)}))::numeric, 4) AS rum_dist,
    NULL::numeric AS vector_sim
FROM {SCHEMA_NAME}.words w
WHERE {where_clause}
  AND w.search_tsv @@ websearch_to_tsquery('english', {sql_str(q)})
ORDER BY w.search_tsv <=> websearch_to_tsquery('english', {sql_str(q)}) ASC
LIMIT {sql_num(limit)};
""".strip()
        res = db.query(sql)
        display_sql = sql
        explain_lines = db.explain(sql.rstrip(";"), analyze=True)

    elif mode == "scann":
        qvec, _ = embed_query_vector(q)
        vec_lit = sql_vector(qvec)
        sql = f"""
SELECT
    w.word_id, w.word, w.category, w.difficulty, w.definition, w.associations,
    ROUND((1 - (w.embedding <=> {vec_lit}))::numeric, 4) AS score,
    NULL::numeric AS bm25_score,
    ROUND((1 - (w.embedding <=> {vec_lit}))::numeric, 4) AS vector_sim
FROM {SCHEMA_NAME}.words w
WHERE {where_clause}
ORDER BY w.embedding <=> {vec_lit} ASC
LIMIT {sql_num(limit)};
""".strip()
        res = db.query(sql)
        display_sql = sql.replace(vec_lit, f"ai.embedding('{EMBEDDING_MODEL_ID}', {sql_str(q)})::vector")
        explain_lines = _clean_explain(db.explain(sql.rstrip(";"), analyze=True))

    else:  # hybrid across full 1,131-word corpus
        qvec, _ = embed_query_vector(q)
        vec_lit = sql_vector(qvec)
        sql = f"""
WITH vec_hits AS (
    SELECT w.word_id,
           ROW_NUMBER() OVER (ORDER BY w.embedding <=> {vec_lit} ASC) AS v_rank,
           (1 - (w.embedding <=> {vec_lit})) AS vector_sim
    FROM {SCHEMA_NAME}.words w
    WHERE {where_clause}
    ORDER BY w.embedding <=> {vec_lit} ASC
    LIMIT 40
),
bm25_hits AS (
    SELECT w.word_id,
           ROW_NUMBER() OVER (ORDER BY w.search_text <@> {sql_str(q)} ASC) AS b_rank,
           (-(w.search_text <@> {sql_str(q)})) AS bm25_score
    FROM {SCHEMA_NAME}.words w
    WHERE {where_clause}
      AND (w.search_text <@> {sql_str(q)}) < 0
    ORDER BY w.search_text <@> {sql_str(q)} ASC
    LIMIT 40
)
SELECT
    w.word_id, w.word, w.category, w.difficulty, w.definition, w.associations,
    ROUND((100.0 * (COALESCE(0.6 / (20.0 + v.v_rank), 0) + COALESCE(0.4 / (20.0 + b.b_rank), 0)))::numeric, 3) AS score,
    ROUND(COALESCE(b.bm25_score, 0)::numeric, 4) AS bm25_score,
    ROUND(COALESCE(v.vector_sim, 0)::numeric, 4) AS vector_sim,
    v.v_rank AS vector_rank,
    b.b_rank AS bm25_rank
FROM vec_hits v
FULL OUTER JOIN bm25_hits b ON v.word_id = b.word_id
JOIN {SCHEMA_NAME}.words w ON w.word_id = COALESCE(v.word_id, b.word_id)
ORDER BY score DESC
LIMIT {sql_num(limit)};
""".strip()
        res = db.query(sql)
        display_sql = sql.replace(vec_lit, f"ai.embedding('{EMBEDDING_MODEL_ID}', {sql_str(q)})::vector")
        explain_lines = _clean_explain(db.explain(sql.rstrip(";"), analyze=True))

    return {
        "query": q,
        "mode": mode,
        "filters": {"category": category or "All", "difficulty": difficulty or "All", "exclude_game_id": exclude_game_id},
        "results": res["rows"],
        "telemetry": {
            "sql": display_sql,
            "server_ms": res["server_ms"],
            "wall_ms": res["wall_ms"],
            "explain": explain_lines,
            "plan_badges": _detect_plan_badges(explain_lines),
        },
    }


# ---------------------------------------------------------------------------
# 2-Player Versus Mode (Red Team vs. Blue Team Head-to-Head + Power-Ups!)
# ---------------------------------------------------------------------------
_DEFAULT_POWERUPS = {
    "red": {"scann_ping": 1, "assassin_shield": 1, "time_freeze": 1},
    "blue": {"scann_ping": 1, "assassin_shield": 1, "time_freeze": 1},
}


def _hydrate_bundle(bundle: dict[str, Any]) -> dict[str, Any]:
    """Attach scenario metadata to a fast single-round-trip codenames.get_game_bundle() payload."""
    game = bundle["game"]
    sc = SCENARIOS.get(game.get("scenario_id"))
    bundle["radar_points"] = []
    bundle["suggested_clues"] = sc["suggested_clues"] if sc else []
    bundle["scenario_tagline"] = (
        sc["tagline"]
        if sc
        else "25 Google Cloud Database cards dealt live from 1,016 ScaNN-indexed cards across 8 GCP Databases."
    )
    return bundle


def create_versus_game(
    databases: list[str] | None = None,
    topic: str = "",
    topics: list[str] | None = None,
    player1_name: str = "Player 1 · Red",
    player2_name: str = "Player 2 · Blue",
    starting_team: str = "red",
    reserve_word_ids: list[int] | None = None,
    deck_word_ids: list[int] | None = None,
) -> dict[str, Any]:
    """Build a strictly Google-Cloud-Database-specific 54+ card deck for 1..8 chosen
    GCP Databases directly from AlloyDB Express (codenames.words), deal 25 balanced cards
    onto the 5x5 board, keep 29+ reserve cards for zero-repeat Round 2, and auto-lock the
    opening AlloyDB AI Spymaster clue!
    """
    game_id = f"vs-{uuid.uuid4().hex[:8]}"
    starting_team = "blue" if starting_team == "blue" else "red"
    p1 = (player1_name or "Player 1 · Red").strip()[:28]
    p2 = (player2_name or "Player 2 · Blue").strip()[:28]

    selected_dbs = _resolve_gcp_databases(databases=databases, topics=topics, topic=topic)
    if len(selected_dbs) == len(GCP_DATABASES):
        topic_clean = "All 8 GCP Databases"
    else:
        topic_clean = " + ".join(selected_dbs)[:120]

    red_cnt = 9 if starting_team == "red" else 8
    blue_cnt = 9 if starting_team == "blue" else 8

    deck_cards: list[dict[str, Any]] = []
    deck_source = ""
    deck_telemetry: dict[str, Any] | None = None

    # Round 2 Rematch path: use the reserve cards from the already-built 54+ card GCP DB deck!
    if reserve_word_ids and len(reserve_word_ids) >= 25:
        all_ids = list(dict.fromkeys([int(x) for x in (deck_word_ids or reserve_word_ids)]))
        id_csv = ", ".join(str(x) for x in all_ids)
        rows = db.query(
            f"SELECT word_id, word, category, definition FROM {SCHEMA_NAME}.words WHERE word_id IN ({id_csv});"
        )["rows"]
        by_id = {int(r["word_id"]): r for r in rows}
        board_pick = [by_id[int(x)] for x in reserve_word_ids if int(x) in by_id][:25]
        random.shuffle(board_pick)
        board_id_set = {int(c["word_id"]) for c in board_pick}
        deck_cards = [by_id[x] for x in all_ids if x in by_id]
        next_reserve_ids = [int(c["word_id"]) for c in deck_cards if int(c["word_id"]) not in board_id_set]
        deck_source = f"Round 2 Reserve Deal (25 fresh cards from your {len(deck_cards)}-card '{topic_clean}' deck)"
    else:
        # Strict Stratified GCP-Database Deck Draw via AlloyDB Filtered ScaNN + pgvector
        num_dbs = len(selected_dbs)
        per_db_quota = max(7, math.ceil(54 / num_dbs))
        target_deck_size = max(54, min(60, per_db_quota * num_dbs))
        db_in_sql = ", ".join(sql_str(d) for d in selected_dbs)

        embed_prompt = f"Google Cloud {', '.join(selected_dbs)} database architecture, indexing, storage, and features"
        qvec, _ = embed_query_vector(embed_prompt)
        vec_lit = sql_vector(qvec)

        deck_sql = f"""
WITH ranked AS (
    SELECT
        w.word_id, w.word, w.category, w.definition,
        ROUND((1 - (w.embedding <=> {vec_lit}))::numeric, 4) AS topic_sim,
        ROW_NUMBER() OVER (
            PARTITION BY w.category
            ORDER BY (CASE WHEN w.word_id <= 70 THEN 0.14 ELSE 0.0 END)
                     + (1 - (w.embedding <=> {vec_lit}))
                     + (RANDOM() * 0.22) DESC
        ) AS db_rank
    FROM {SCHEMA_NAME}.words w
    WHERE w.category IN ({db_in_sql})
)
SELECT word_id, word, category, definition, topic_sim, db_rank
FROM ranked
WHERE db_rank <= {per_db_quota}
ORDER BY db_rank ASC, RANDOM()
LIMIT {target_deck_size};
""".strip()

        deck_res = db.query(deck_sql)
        deck_cards = deck_res["rows"]
        if len(deck_cards) < 25:
            raise AlloyDBError(f"Selected GCP databases returned only {len(deck_cards)} cards.")

        explain_lines = _clean_explain(db.explain(deck_sql.rstrip(";"), analyze=True))

        # Rows are already interleaved round-robin across selected_dbs (db_rank 1, 2, 3...)!
        board_pick = list(deck_cards[:25])
        random.shuffle(board_pick)
        board_id_set = {int(c["word_id"]) for c in board_pick}
        next_reserve_ids = [int(c["word_id"]) for c in deck_cards[25:]]

        # Per-DB counts on the active 25-card board for clear provenance
        board_db_counts: dict[str, int] = {}
        for c in board_pick:
            cat = c.get("category", "")
            board_db_counts[cat] = board_db_counts.get(cat, 0) + 1
        breakdown = ", ".join(f"{d}: {board_db_counts.get(d, 0)}" for d in selected_dbs)
        deck_source = (
            f"Filtered AlloyDB Vector Deck ({len(deck_cards)} cards across {num_dbs} GCP "
            f"{'Database' if num_dbs == 1 else 'Databases'} · Board split: {breakdown} · {deck_res['server_ms']} ms DB)"
        )

        deck_telemetry = {
            "sql": deck_sql.replace(
                vec_lit, f"ai.embedding('{EMBEDDING_MODEL_ID}', {sql_str(embed_prompt)})::vector"
            ),
            "server_ms": deck_res["server_ms"],
            "wall_ms": deck_res["wall_ms"],
            "explain": explain_lines,
            "plan_badges": _detect_plan_badges(explain_lines)
            + [f"Strict {num_dbs}-GCP-DB Filter", "Balanced Stratified Deal"],
        }

    # Assign 9 starting-team + 8 second-team + 7 neutral + 1 assassin
    teams = ["red"] * red_cnt + ["blue"] * blue_cnt + ["neutral"] * 7 + ["assassin"]
    random.shuffle(teams)
    all_deck_ids = [int(c["word_id"]) for c in deck_cards]
    deck_arr_sql = "ARRAY[" + ", ".join(str(x) for x in all_deck_ids) + "]::int[]"
    values_clause = ", ".join(
        f"({pos}, {int(card['word_id'])}, {sql_str(teams[pos])})"
        for pos, card in enumerate(board_pick)
    )

    sql = f"""
    INSERT INTO {SCHEMA_NAME}.games (
        game_id, scenario_id, scenario_name, role_mode, status, current_turn,
        red_remaining, blue_remaining, turn_count,
        player1_name, player2_name, red_score, blue_score,
        red_streak, blue_streak, red_best_streak, blue_best_streak,
        turn_phase, active_clue, powerups, winner_team,
        topic_prompt, deck_word_ids, deck_source
    ) VALUES (
        {sql_str(game_id)}, 'gcp_databases', {sql_str(topic_clean)},
        'two_player', 'active', {sql_str(starting_team)},
        {sql_num(red_cnt)}, {sql_num(blue_cnt)}, 0,
        {sql_str(p1)}, {sql_str(p2)}, 0, 0,
        0, 0, 0, 0,
        'clue', NULL, {sql_str(json.dumps(_DEFAULT_POWERUPS))}::jsonb, NULL,
        {sql_str(topic_clean)}, {deck_arr_sql}, {sql_str(deck_source)}
    );
    INSERT INTO {SCHEMA_NAME}.board_cards (game_id, position, word_id, team, revealed)
    SELECT {sql_str(game_id)}, v.pos, v.wid, v.team, FALSE
    FROM (VALUES {values_clause}) AS v(pos, wid, team);
    SELECT {SCHEMA_NAME}.get_game_bundle({sql_str(game_id)}) AS bundle;
    """
    res = db.query(sql)
    out = _hydrate_bundle(res["rows"][0]["bundle"])

    # Automatically generate & lock opening AI Spymaster clue so players jump straight into guessing!
    try:
        opening = versus_ai_spymaster_clue(game_id)
        out = opening["state"]
        out["opening_clue_telemetry"] = opening["telemetry"]
    except Exception as exc:
        print(f"[Versus] Opening AI clue warning: {exc}")

    out["deck"] = {
        "topic": topic_clean,
        "databases": selected_dbs,
        "total_cards": len(deck_cards),
        "new_cards_added": 0,
        "source": deck_source,
        "deck_word_ids": all_deck_ids,
        "reserve_word_ids": next_reserve_ids,
        "cards": [
            {
                "word_id": int(c["word_id"]),
                "word": c["word"],
                "category": c.get("category", ""),
                "definition": c.get("definition", ""),
                "on_board": int(c["word_id"]) in board_id_set,
            }
            for c in deck_cards
        ],
    }
    if deck_telemetry:
        out["deck_telemetry"] = deck_telemetry
    return out


def versus_submit_clue(game_id: str, clue: str, count: int = 2, engine: str = "hybrid") -> dict[str, Any]:
    clue_clean = clue.strip()
    if not clue_clean:
        raise AlloyDBError("Clue cannot be empty.")
    count = max(1, min(6, int(count)))

    res = db.query(
        f"SELECT {SCHEMA_NAME}.versus_submit_clue_tx({sql_str(game_id)}, {sql_str(clue_clean)}, {sql_num(count)}, {sql_str(engine)}) AS out;"
    )
    out = res["rows"][0]["out"]
    out["state"] = _hydrate_bundle(out["state"])
    return out


def versus_guess_card(game_id: str, position: int) -> dict[str, Any]:
    res = db.query(
        f"SELECT {SCHEMA_NAME}.versus_guess_tx({sql_str(game_id)}, {sql_num(position)}, NULL) AS out;"
    )
    out = res["rows"][0]["out"]
    out["state"] = _hydrate_bundle(out["state"])
    out["server_ms"] = res["server_ms"]
    return out


def versus_ai_guess(game_id: str, engine: str = "hybrid") -> dict[str, Any]:
    """Let the active player's chosen AlloyDB Search Engine auto-play their locked clue!"""
    g = db.query(f"SELECT * FROM {SCHEMA_NAME}.games WHERE game_id = {sql_str(game_id)};")["rows"]
    if not g:
        raise AlloyDBError("Versus game not found.")
    game = g[0]
    if game["status"] != "active":
        raise AlloyDBError("Match is already over.")
    ac = game.get("active_clue")
    if not ac or not ac.get("clue"):
        raise AlloyDBError("Submit a Spymaster clue first before AI Auto-Guess!")

    remaining_to_guess = max(1, int(ac["count"]) - int(ac.get("guesses_made", 0)))
    sr = search_board(game_id, ac["clue"], remaining_to_guess, engine, include_explain=True)
    picks = sr["top_picks"]

    steps: list[dict[str, Any]] = []
    if not picks:
        end = versus_end_turn(game_id, reason=f"{engine.upper()} found 0 hits — Turn forfeited!")
        return {"steps": [], "search": sr, "outcome": end["outcome"], "state": end["state"]}

    actor = f"{game['current_turn']}_ai_{engine}"
    last_state = None
    for pick in picks:
        out = db.query(
            f"SELECT {SCHEMA_NAME}.versus_guess_tx({sql_str(game_id)}, {sql_num(pick['position'])}, {sql_str(actor)}) AS out;"
        )["rows"][0]["out"]
        last_state = _hydrate_bundle(out["state"])
        steps.append(out)
        if out.get("turn_ended") or out.get("status") != "active":
            break

    if last_state and last_state["game"]["status"] == "active" and last_state["game"]["current_turn"] == game["current_turn"]:
        end = versus_end_turn(game_id, reason=f"AI ({engine.upper()}) finished clean sweep!")
        last_state = end["state"]

    return {
        "steps": steps,
        "search": sr,
        "outcome": steps[-1]["outcome"] if steps else "Turn complete.",
        "state": last_state,
    }


def versus_end_turn(game_id: str, reason: str | None = None) -> dict[str, Any]:
    res = db.query(
        f"SELECT {SCHEMA_NAME}.versus_end_turn_tx({sql_str(game_id)}, {sql_str(reason)}) AS out;"
    )
    out = res["rows"][0]["out"]
    out["state"] = _hydrate_bundle(out["state"])
    return out


def versus_use_powerup(game_id: str, powerup_type: str, clue_text: str | None = None) -> dict[str, Any]:
    if powerup_type not in ("scann_ping", "assassin_shield", "time_freeze"):
        raise AlloyDBError(f"Unknown powerup '{powerup_type}'.")

    g = db.query(f"SELECT * FROM {SCHEMA_NAME}.games WHERE game_id = {sql_str(game_id)};")["rows"]
    if not g:
        raise AlloyDBError("Versus game not found.")
    game = g[0]
    if game["status"] != "active":
        raise AlloyDBError("Match is already finished.")

    team = game["current_turn"]
    pups = game.get("powerups") or json.loads(json.dumps(_DEFAULT_POWERUPS))
    rem = int(pups.get(team, {}).get(powerup_type, 0))
    if rem <= 0:
        raise AlloyDBError(f"No {powerup_type} charges remaining for {team.upper()} team!")

    target_clue = (clue_text or (game.get("active_clue") or {}).get("clue") or "").strip()
    payload: dict[str, Any] = {"powerup": powerup_type, "team": team}

    if powerup_type == "scann_ping":
        if not target_clue:
            raise AlloyDBError("Enter or lock a clue before firing ScaNN Radar Ping!")
        sr = search_board(game_id, target_clue, 1, "scann", include_explain=True)
        top = sr["top_picks"][0] if sr["top_picks"] else None
        payload["ping_card"] = (
            {"position": top["position"], "word": top["word"], "vector_sim": top.get("vector_sim")}
            if top
            else None
        )
        payload["telemetry"] = sr["telemetry"]
    elif powerup_type == "assassin_shield":
        if not target_clue:
            raise AlloyDBError("Enter a clue before firing Assassin Shield!")
        rad = run_assassin_radar(game_id, target_clue, smart_batching=True)
        payload["radar"] = rad
        payload["telemetry"] = rad["telemetry"]
    else:  # time_freeze
        payload["bonus_seconds"] = 20

    pups[team][powerup_type] = rem - 1
    up = db.query(
        f"""
        UPDATE {SCHEMA_NAME}.games SET powerups = {sql_str(json.dumps(pups))}::jsonb WHERE game_id = {sql_str(game_id)};
        SELECT {SCHEMA_NAME}.get_game_bundle({sql_str(game_id)}) AS bundle;
        """
    )
    payload["state"] = _hydrate_bundle(up["rows"][0]["bundle"])
    return payload


def versus_ai_spymaster_clue(game_id: str) -> dict[str, Any]:
    """Generate AND immediately lock a fast (~1.1s) team-aware AlloyDB AI Spymaster clue
    for WHICHEVER team's turn it is (Red OR Blue!), ready for immediate card guessing!
    """
    suggestion, telemetry = _fast_spymaster_clue_core(game_id, forced_team=None)
    clue_payload = {
        "team": suggestion["team"],
        "clue": suggestion["clue"],
        "count": suggestion["count"],
        "guesses_made": 0,
        "correct_this_turn": 0,
        "max_guesses": int(suggestion["count"]) + 1,
        "engine": "hybrid",
        "reasoning": suggestion.get("reasoning", ""),
        "target_words": suggestion.get("target_words", []),
        "scann_neighbors": suggestion.get("scann_neighbors", []),
    }
    up = db.query(
        f"""
        UPDATE {SCHEMA_NAME}.games
        SET turn_phase = 'guess',
            active_clue = {sql_str(json.dumps(clue_payload))}::jsonb
        WHERE game_id = {sql_str(game_id)};
        SELECT {SCHEMA_NAME}.get_game_bundle({sql_str(game_id)}) AS bundle;
        """
    )
    state = _hydrate_bundle(up["rows"][0]["bundle"])
    return {
        "suggestion": suggestion,
        "active_clue": clue_payload,
        "state": state,
        "telemetry": telemetry,
    }

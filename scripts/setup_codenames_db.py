#!/usr/bin/env python3
"""Initialize the isolated `codenames` schema on AlloyDB Express (PG 18.4),
embed all 1,000+ pure GCP Database Codenames cards via Vertex AI text-embedding-005,
build native ScaNN, BM25, RUM, and Filtered B-Tree indexes, and install the atomic
single-round-trip PL/pgSQL transaction functions.
"""

from __future__ import annotations

import json
import sys
import time
import urllib.request
from pathlib import Path

import google.auth
import google.auth.transport.requests

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "backend"))

from config import ALLOYDB_REGION, GCP_PROJECT_ID, SCHEMA_NAME  # noqa: E402
from db import AlloyDBError, db, sql_num, sql_str, sql_text_array, sql_vector  # noqa: E402

DATA_DIR = ROOT / "data"
CACHE_PATH = DATA_DIR / "embeddings_cache.json"


def get_vertex_embeddings(texts: list[str], location: str = ALLOYDB_REGION) -> list[list[float]]:
    """Batch-generate 768-dim embeddings via Vertex AI text-embedding-005."""
    creds, _ = google.auth.default(scopes=["https://www.googleapis.com/auth/cloud-platform"])
    creds.refresh(google.auth.transport.requests.Request())
    url = (
        f"https://{location}-aiplatform.googleapis.com/v1/projects/{GCP_PROJECT_ID}"
        f"/locations/{location}/publishers/google/models/text-embedding-005:predict"
    )
    headers = {
        "Authorization": f"Bearer {creds.token}",
        "Content-Type": "application/json",
        "X-Goog-User-Project": GCP_PROJECT_ID,
    }
    all_vecs: list[list[float]] = []
    batch_size = 50
    for i in range(0, len(texts), batch_size):
        chunk = texts[i : i + batch_size]
        body = json.dumps(
            {"instances": [{"content": t, "task_type": "RETRIEVAL_DOCUMENT"} for t in chunk]}
        ).encode()
        req = urllib.request.Request(url, data=body, headers=headers, method="POST")
        with urllib.request.urlopen(req, timeout=45) as resp:
            data = json.loads(resp.read().decode())
            for pred in data["predictions"]:
                all_vecs.append(pred["embeddings"]["values"])
        if (i // batch_size + 1) % 5 == 0 or i + batch_size >= len(texts):
            print(f"   Embedded {min(i + batch_size, len(texts))}/{len(texts)} words...")
    return all_vecs


def create_schema() -> None:
    print(f"1. Creating isolated `{SCHEMA_NAME}` schema & tables on AlloyDB Express...")
    ddl = f"""
    CREATE EXTENSION IF NOT EXISTS alloydb_scann CASCADE;
    CREATE EXTENSION IF NOT EXISTS pg_textsearch;
    CREATE EXTENSION IF NOT EXISTS rum;
    CREATE EXTENSION IF NOT EXISTS google_ml_integration CASCADE;

    CREATE SCHEMA IF NOT EXISTS {SCHEMA_NAME};

    DROP TABLE IF EXISTS {SCHEMA_NAME}.search_benchmarks CASCADE;
    DROP TABLE IF EXISTS {SCHEMA_NAME}.turn_history CASCADE;
    DROP TABLE IF EXISTS {SCHEMA_NAME}.board_cards CASCADE;
    DROP TABLE IF EXISTS {SCHEMA_NAME}.games CASCADE;
    DROP TABLE IF EXISTS {SCHEMA_NAME}.words CASCADE;

    CREATE TABLE {SCHEMA_NAME}.words (
        word_id INT PRIMARY KEY,
        word TEXT UNIQUE NOT NULL,
        category TEXT NOT NULL,
        difficulty TEXT NOT NULL CHECK (difficulty IN ('classic', 'tricky', 'polysemous')),
        definition TEXT NOT NULL,
        associations TEXT[] NOT NULL DEFAULT '{{}}',
        search_text TEXT NOT NULL,
        search_tsv tsvector GENERATED ALWAYS AS (to_tsvector('english', search_text)) STORED,
        embedding vector(768) NOT NULL
    );

    CREATE TABLE {SCHEMA_NAME}.games (
        game_id TEXT PRIMARY KEY,
        scenario_id TEXT NOT NULL,
        scenario_name TEXT NOT NULL,
        role_mode TEXT NOT NULL DEFAULT 'human_spymaster' CHECK (role_mode IN ('human_spymaster', 'ai_spymaster', 'two_player')),
        status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'red_wins', 'blue_wins', 'assassin_loss')),
        current_turn TEXT NOT NULL DEFAULT 'red',
        red_remaining INT NOT NULL DEFAULT 9,
        blue_remaining INT NOT NULL DEFAULT 8,
        turn_count INT NOT NULL DEFAULT 0,
        active_ai_clue JSONB,
        player1_name TEXT NOT NULL DEFAULT 'Red Team',
        player2_name TEXT NOT NULL DEFAULT 'Blue Team',
        red_score INT NOT NULL DEFAULT 0,
        blue_score INT NOT NULL DEFAULT 0,
        red_streak INT NOT NULL DEFAULT 0,
        blue_streak INT NOT NULL DEFAULT 0,
        red_best_streak INT NOT NULL DEFAULT 0,
        blue_best_streak INT NOT NULL DEFAULT 0,
        turn_phase TEXT NOT NULL DEFAULT 'clue',
        active_clue JSONB,
        powerups JSONB NOT NULL DEFAULT '{{"red":{{"scann_ping":1,"assassin_shield":1,"time_freeze":1}},"blue":{{"scann_ping":1,"assassin_shield":1,"time_freeze":1}}}}'::jsonb,
        winner_team TEXT,
        topic_prompt TEXT,
        deck_word_ids INT[] NOT NULL DEFAULT '{{}}',
        deck_source TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE {SCHEMA_NAME}.board_cards (
        game_id TEXT NOT NULL REFERENCES {SCHEMA_NAME}.games(game_id) ON DELETE CASCADE,
        position INT NOT NULL CHECK (position BETWEEN 0 AND 24),
        word_id INT NOT NULL REFERENCES {SCHEMA_NAME}.words(word_id),
        team TEXT NOT NULL CHECK (team IN ('red', 'blue', 'neutral', 'assassin')),
        revealed BOOLEAN NOT NULL DEFAULT FALSE,
        revealed_by TEXT,
        revealed_turn INT,
        PRIMARY KEY (game_id, position)
    );

    CREATE TABLE {SCHEMA_NAME}.turn_history (
        turn_id SERIAL PRIMARY KEY,
        game_id TEXT NOT NULL REFERENCES {SCHEMA_NAME}.games(game_id) ON DELETE CASCADE,
        turn_number INT NOT NULL,
        team TEXT NOT NULL,
        clue_word TEXT NOT NULL,
        clue_count INT NOT NULL,
        engine_used TEXT NOT NULL,
        guessed_words JSONB NOT NULL DEFAULT '[]'::jsonb,
        red_hits INT NOT NULL DEFAULT 0,
        outcome TEXT NOT NULL,
        server_ms DOUBLE PRECISION NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE {SCHEMA_NAME}.search_benchmarks (
        bench_id SERIAL PRIMARY KEY,
        game_id TEXT REFERENCES {SCHEMA_NAME}.games(game_id) ON DELETE SET NULL,
        clue_word TEXT NOT NULL,
        clue_count INT NOT NULL,
        engine TEXT NOT NULL,
        red_hits INT NOT NULL,
        assassin_hit BOOLEAN NOT NULL DEFAULT FALSE,
        precision_at_k DOUBLE PRECISION NOT NULL,
        server_ms DOUBLE PRECISION NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    """
    res = db.query(ddl)
    print(f"   Schema created in {res['server_ms']} ms.")


def load_words() -> None:
    words = json.loads((DATA_DIR / "words.json").read_text(encoding="utf-8"))
    print(f"2. Preparing 768-dim embeddings for {len(words)} words...")

    vecs: list[list[float]] | None = None
    if CACHE_PATH.is_file():
        cached = json.loads(CACHE_PATH.read_text(encoding="utf-8"))
        if len(cached) == len(words):
            vecs = cached
            print(f"   Loaded {len(vecs)} cached embeddings from {CACHE_PATH.name}.")

    if vecs is None:
        t0 = time.perf_counter()
        vecs = get_vertex_embeddings([w["embedding_text"] for w in words])
        CACHE_PATH.write_text(json.dumps(vecs), encoding="utf-8")
        print(f"   Generated {len(vecs)} embeddings ({len(vecs[0])}d) in {time.perf_counter() - t0:.2f}s.")

    print(f"3. Bulk-inserting {len(words)} words into {SCHEMA_NAME}.words...")
    t0 = time.perf_counter()
    batch_size = 40
    for i in range(0, len(words), batch_size):
        rows_sql = []
        for w, v in zip(words[i : i + batch_size], vecs[i : i + batch_size]):
            rows_sql.append(
                f"({sql_num(w['word_id'])}, {sql_str(w['word'])}, {sql_str(w['category'])}, "
                f"{sql_str(w['difficulty'])}, {sql_str(w['definition'])}, "
                f"{sql_text_array(w['associations'])}, {sql_str(w['search_text'])}, {sql_vector(v)})"
            )
        sql = (
            f"INSERT INTO {SCHEMA_NAME}.words "
            "(word_id, word, category, difficulty, definition, associations, search_text, embedding) VALUES "
            + ",\n".join(rows_sql)
            + ";"
        )
        db.query(sql, timeout=60.0)
        if (i // batch_size + 1) % 6 == 0 or i + batch_size >= len(words):
            print(f"   Inserted {min(i + batch_size, len(words))}/{len(words)} words...")
    print(f"   Bulk insert finished in {time.perf_counter() - t0:.2f}s.")


def build_indexes() -> None:
    print("4. Building AlloyDB Express AI Search Indexes (ScaNN, BM25, RUM, Composite Filter)...")
    idx_sql = f"""
    CREATE INDEX idx_codenames_words_filter ON {SCHEMA_NAME}.words (category, difficulty);
    CREATE INDEX idx_codenames_board_active ON {SCHEMA_NAME}.board_cards (game_id, revealed, word_id);
    CREATE INDEX idx_codenames_words_bm25 ON {SCHEMA_NAME}.words USING bm25 (search_text) WITH (text_config = 'english');
    CREATE INDEX idx_codenames_words_rum ON {SCHEMA_NAME}.words USING rum (search_tsv rum_tsvector_ops);
    ANALYZE {SCHEMA_NAME}.words;
    """
    r1 = db.query(idx_sql, timeout=90.0)
    print(f"   BM25, RUM, and B-Tree indexes created in {r1['server_ms']} ms.")

    try:
        r2 = db.query(
            f"CREATE INDEX idx_codenames_words_scann ON {SCHEMA_NAME}.words "
            "USING scann (embedding cosine) WITH (num_leaves = 25);",
            timeout=90.0,
        )
        print(f"   Native ScaNN index (num_leaves=25) created in {r2['server_ms']} ms!")
    except AlloyDBError as exc:
        print(f"   Note: {exc} -> retrying with insufficient_data=on...")
        r2 = db.query(
            "SET scann.enable_index_with_insufficient_data = on; "
            f"CREATE INDEX idx_codenames_words_scann ON {SCHEMA_NAME}.words "
            "USING scann (embedding cosine) WITH (num_leaves = 25);",
            timeout=90.0,
        )
        print(f"   ScaNN index created in {r2['server_ms']} ms.")

    db.query(f"ANALYZE {SCHEMA_NAME}.words;")


def install_functions() -> None:
    print("4b. Installing atomic single-round-trip PL/pgSQL gameplay functions...")
    fn_sql = f"""
    CREATE OR REPLACE FUNCTION {SCHEMA_NAME}.get_game_bundle(p_game_id text)
     RETURNS jsonb
     LANGUAGE plpgsql
    AS $function$
    DECLARE
        v_game JSONB;
        v_cards JSONB;
        v_turns JSONB;
    BEGIN
        SELECT to_jsonb(g.*) INTO v_game
        FROM {SCHEMA_NAME}.games g
        WHERE g.game_id = p_game_id;

        IF v_game IS NULL THEN
            RAISE EXCEPTION 'Game % not found', p_game_id;
        END IF;

        SELECT COALESCE(jsonb_agg(row_obj ORDER BY pos), '[]'::jsonb)
        INTO v_cards
        FROM (
            SELECT bc.position AS pos,
                   jsonb_build_object(
                       'position', bc.position,
                       'team', bc.team,
                       'revealed', bc.revealed,
                       'revealed_by', bc.revealed_by,
                       'revealed_turn', bc.revealed_turn,
                       'word_id', w.word_id,
                       'word', w.word,
                       'category', w.category,
                       'difficulty', w.difficulty,
                       'definition', w.definition,
                       'associations', w.associations
                   ) AS row_obj
            FROM {SCHEMA_NAME}.board_cards bc
            JOIN {SCHEMA_NAME}.words w ON w.word_id = bc.word_id
            WHERE bc.game_id = p_game_id
        ) s;

        SELECT COALESCE(jsonb_agg(t_obj ORDER BY tid DESC), '[]'::jsonb)
        INTO v_turns
        FROM (
            SELECT turn_id AS tid,
                   jsonb_build_object(
                       'turn_id', turn_id,
                       'turn_number', turn_number,
                       'team', team,
                       'clue_word', clue_word,
                       'clue_count', clue_count,
                       'engine_used', engine_used,
                       'guessed_words', guessed_words,
                       'red_hits', red_hits,
                       'outcome', outcome,
                       'server_ms', server_ms,
                       'created_at', created_at
                   ) AS t_obj
            FROM {SCHEMA_NAME}.turn_history
            WHERE game_id = p_game_id
            ORDER BY turn_id DESC
            LIMIT 20
        ) t;

        RETURN jsonb_build_object('game', v_game, 'cards', v_cards, 'turns', v_turns);
    END;
    $function$;

    CREATE OR REPLACE FUNCTION {SCHEMA_NAME}.versus_submit_clue_tx(p_game_id text, p_clue text, p_count integer, p_engine text DEFAULT 'hybrid'::text)
     RETURNS jsonb
     LANGUAGE plpgsql
    AS $function$
    DECLARE
        v_g {SCHEMA_NAME}.games%ROWTYPE;
        v_clue JSONB;
    BEGIN
        SELECT * INTO v_g FROM {SCHEMA_NAME}.games WHERE game_id = p_game_id FOR UPDATE;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Versus game % not found', p_game_id;
        END IF;
        IF v_g.status <> 'active' THEN
            RAISE EXCEPTION 'Match is already finished';
        END IF;

        v_clue := jsonb_build_object(
            'team', v_g.current_turn,
            'clue', p_clue,
            'count', p_count,
            'guesses_made', 0,
            'correct_this_turn', 0,
            'max_guesses', p_count + 1,
            'engine', p_engine
        );

        UPDATE {SCHEMA_NAME}.games
        SET turn_phase = 'guess',
            active_clue = v_clue
        WHERE game_id = p_game_id;

        RETURN jsonb_build_object(
            'active_clue', v_clue,
            'state', {SCHEMA_NAME}.get_game_bundle(p_game_id)
        );
    END;
    $function$;

    CREATE OR REPLACE FUNCTION {SCHEMA_NAME}.versus_end_turn_tx(p_game_id text, p_reason text DEFAULT NULL::text)
     RETURNS jsonb
     LANGUAGE plpgsql
    AS $function$
    DECLARE
        v_g {SCHEMA_NAME}.games%ROWTYPE;
        v_other TEXT;
        v_team_label TEXT;
        v_other_label TEXT;
        v_turn_num INT;
        v_outcome TEXT;
    BEGIN
        SELECT * INTO v_g FROM {SCHEMA_NAME}.games WHERE game_id = p_game_id FOR UPDATE;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Versus game % not found', p_game_id;
        END IF;
        IF v_g.status <> 'active' THEN
            RETURN jsonb_build_object('outcome', 'Match already finished.', 'state', {SCHEMA_NAME}.get_game_bundle(p_game_id));
        END IF;

        v_other := CASE WHEN v_g.current_turn = 'red' THEN 'blue' ELSE 'red' END;
        v_team_label := CASE WHEN v_g.current_turn = 'red' THEN v_g.player1_name ELSE v_g.player2_name END;
        v_other_label := CASE WHEN v_g.current_turn = 'red' THEN v_g.player2_name ELSE v_g.player1_name END;
        v_turn_num := v_g.turn_count + 1;
        v_outcome := COALESCE(p_reason, '🔄 ' || v_team_label || ' ended turn → Now ' || v_other_label || '''s turn!');

        UPDATE {SCHEMA_NAME}.games
        SET current_turn = v_other,
            turn_phase = 'clue',
            active_clue = NULL,
            turn_count = v_turn_num,
            red_streak = CASE WHEN v_g.current_turn = 'red' THEN 0 ELSE red_streak END,
            blue_streak = CASE WHEN v_g.current_turn = 'blue' THEN 0 ELSE blue_streak END
        WHERE game_id = p_game_id;

        INSERT INTO {SCHEMA_NAME}.turn_history
            (game_id, turn_number, team, clue_word, clue_count, engine_used, guessed_words, red_hits, outcome, server_ms)
        VALUES
            (p_game_id, v_turn_num, v_g.current_turn, 'HANDOFF', 0, 'turn_handoff', '[]'::jsonb, 0, v_outcome, 0);

        RETURN jsonb_build_object(
            'outcome', v_outcome,
            'state', {SCHEMA_NAME}.get_game_bundle(p_game_id)
        );
    END;
    $function$;

    CREATE OR REPLACE FUNCTION {SCHEMA_NAME}.versus_guess_tx(p_game_id text, p_position integer, p_actor text DEFAULT NULL::text)
     RETURNS jsonb
     LANGUAGE plpgsql
    AS $function$
    DECLARE
        v_g {SCHEMA_NAME}.games%ROWTYPE;
        v_card_team TEXT;
        v_card_revealed BOOLEAN;
        v_word TEXT;
        v_team TEXT;
        v_other TEXT;
        v_actor TEXT;
        v_team_label TEXT;
        v_other_label TEXT;
        v_ac JSONB;
        v_turn_num INT;
        v_red_rem INT;
        v_blue_rem INT;
        v_red_score INT;
        v_blue_score INT;
        v_red_streak INT;
        v_blue_streak INT;
        v_red_best INT;
        v_blue_best INT;
        v_guesses_made INT;
        v_correct_turn INT;
        v_clue_cnt INT;
        v_max_guesses INT;
        v_pts INT := 0;
        v_event TEXT := 'neutral';
        v_turn_ended BOOLEAN := FALSE;
        v_next_turn TEXT;
        v_next_phase TEXT := 'guess';
        v_winner TEXT := NULL;
        v_status TEXT := 'active';
        v_outcome TEXT;
        v_picked JSONB;
    BEGIN
        SELECT * INTO v_g FROM {SCHEMA_NAME}.games WHERE game_id = p_game_id FOR UPDATE;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Versus game % not found', p_game_id;
        END IF;
        IF v_g.status <> 'active' THEN
            RAISE EXCEPTION 'Match is already over';
        END IF;

        SELECT bc.team, bc.revealed, w.word
        INTO v_card_team, v_card_revealed, v_word
        FROM {SCHEMA_NAME}.board_cards bc
        JOIN {SCHEMA_NAME}.words w ON w.word_id = bc.word_id
        WHERE bc.game_id = p_game_id AND bc.position = p_position
        FOR UPDATE OF bc;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Card position % not found', p_position;
        END IF;

        IF v_card_revealed THEN
            RETURN jsonb_build_object('already_revealed', TRUE, 'state', {SCHEMA_NAME}.get_game_bundle(p_game_id));
        END IF;

        v_team := v_g.current_turn;
        v_other := CASE WHEN v_team = 'red' THEN 'blue' ELSE 'red' END;
        v_actor := COALESCE(p_actor, v_team || '_human');
        v_team_label := CASE WHEN v_team = 'red' THEN v_g.player1_name ELSE v_g.player2_name END;
        v_other_label := CASE WHEN v_team = 'red' THEN v_g.player2_name ELSE v_g.player1_name END;
        v_next_turn := v_team;
        v_turn_num := v_g.turn_count + 1;

        v_ac := COALESCE(
            v_g.active_clue,
            jsonb_build_object('team', v_team, 'clue', 'DIRECT', 'count', 1, 'guesses_made', 0, 'correct_this_turn', 0, 'max_guesses', 2)
        );
        v_clue_cnt := COALESCE((v_ac->>'count')::int, 1);
        v_guesses_made := COALESCE((v_ac->>'guesses_made')::int, 0) + 1;
        v_correct_turn := COALESCE((v_ac->>'correct_this_turn')::int, 0);
        v_max_guesses := COALESCE((v_ac->>'max_guesses')::int, v_clue_cnt + 1);

        UPDATE {SCHEMA_NAME}.board_cards
        SET revealed = TRUE, revealed_by = v_actor, revealed_turn = v_turn_num
        WHERE game_id = p_game_id AND position = p_position;

        SELECT
            COUNT(*) FILTER (WHERE team = 'red' AND revealed = FALSE),
            COUNT(*) FILTER (WHERE team = 'blue' AND revealed = FALSE)
        INTO v_red_rem, v_blue_rem
        FROM {SCHEMA_NAME}.board_cards
        WHERE game_id = p_game_id;

        v_red_score := v_g.red_score;
        v_blue_score := v_g.blue_score;
        v_red_streak := v_g.red_streak;
        v_blue_streak := v_g.blue_streak;
        v_red_best := v_g.red_best_streak;
        v_blue_best := v_g.blue_best_streak;

        IF v_card_team = v_team THEN
            v_event := 'hit';
            v_correct_turn := v_correct_turn + 1;
            IF v_team = 'red' THEN
                v_red_streak := v_red_streak + 1;
                v_red_best := GREATEST(v_red_best, v_red_streak);
                v_pts := 100 + (v_red_streak - 1) * 50 + CASE WHEN v_correct_turn = v_clue_cnt THEN 150 ELSE 0 END;
                v_red_score := v_red_score + v_pts;
            ELSE
                v_blue_streak := v_blue_streak + 1;
                v_blue_best := GREATEST(v_blue_best, v_blue_streak);
                v_pts := 100 + (v_blue_streak - 1) * 50 + CASE WHEN v_correct_turn = v_clue_cnt THEN 150 ELSE 0 END;
                v_blue_score := v_blue_score + v_pts;
            END IF;
            v_outcome := '🎯 ' || v_team_label || ' nailed ' || v_word || ' (+' || v_pts || ' pts)!';
            IF v_guesses_made >= v_max_guesses THEN
                v_turn_ended := TRUE;
                v_next_turn := v_other;
                v_next_phase := 'clue';
                v_outcome := v_outcome || ' Max guesses reached → ' || v_other_label || '''s turn!';
            END IF;
        ELSIF v_card_team = 'assassin' THEN
            v_event := 'assassin';
            v_turn_ended := TRUE;
            v_winner := v_other;
            v_status := CASE WHEN v_other = 'blue' THEN 'blue_wins' ELSE 'red_wins' END;
            v_next_phase := 'clue';
            IF v_team = 'red' THEN
                v_red_streak := 0;
                v_blue_score := v_blue_score + 500;
            ELSE
                v_blue_streak := 0;
                v_red_score := v_red_score + 500;
            END IF;
            v_outcome := '☠️ ' || v_team_label || ' hit ASSASSIN (' || v_word || ')! ' || v_other_label || ' WINS INSTANTLY!';
        ELSIF v_card_team = v_other THEN
            v_event := 'opponent';
            v_turn_ended := TRUE;
            v_next_turn := v_other;
            v_next_phase := 'clue';
            IF v_team = 'red' THEN
                v_red_streak := 0;
                v_blue_score := v_blue_score + 50;
            ELSE
                v_blue_streak := 0;
                v_red_score := v_red_score + 50;
            END IF;
            v_outcome := '😬 ' || v_team_label || ' revealed ' || v_other_label || '''s card (' || v_word || ')! Turn passes to ' || v_other_label || '.';
        ELSE
            v_event := 'neutral';
            v_turn_ended := TRUE;
            v_next_turn := v_other;
            v_next_phase := 'clue';
            IF v_team = 'red' THEN v_red_streak := 0; ELSE v_blue_streak := 0; END IF;
            v_outcome := '⚪ ' || v_word || ' is Neutral — Turn passes to ' || v_other_label || '.';
        END IF;

        IF v_status = 'active' THEN
            IF v_red_rem = 0 THEN
                v_status := 'red_wins';
                v_winner := 'red';
                v_red_score := v_red_score + 300;
                v_turn_ended := TRUE;
                v_outcome := '🏆 ' || v_g.player1_name || ' CLEARED ALL RED AGENTS AND WINS!';
            ELSIF v_blue_rem = 0 THEN
                v_status := 'blue_wins';
                v_winner := 'blue';
                v_blue_score := v_blue_score + 300;
                v_turn_ended := TRUE;
                v_outcome := '🏆 ' || v_g.player2_name || ' CLEARED ALL BLUE AGENTS AND WINS!';
            END IF;
        END IF;

        v_ac := v_ac || jsonb_build_object('guesses_made', v_guesses_made, 'correct_this_turn', v_correct_turn);

        UPDATE {SCHEMA_NAME}.games
        SET red_remaining = v_red_rem,
            blue_remaining = v_blue_rem,
            status = v_status,
            current_turn = v_next_turn,
            turn_phase = v_next_phase,
            turn_count = v_turn_num,
            red_score = v_red_score,
            blue_score = v_blue_score,
            red_streak = v_red_streak,
            blue_streak = v_blue_streak,
            red_best_streak = v_red_best,
            blue_best_streak = v_blue_best,
            active_clue = CASE WHEN v_turn_ended OR v_status <> 'active' THEN NULL ELSE v_ac END,
            winner_team = v_winner
        WHERE game_id = p_game_id;

        v_picked := jsonb_build_object('position', p_position, 'team', v_card_team, 'word', v_word);

        INSERT INTO {SCHEMA_NAME}.turn_history
            (game_id, turn_number, team, clue_word, clue_count, engine_used, guessed_words, red_hits, outcome, server_ms)
        VALUES
            (p_game_id, v_turn_num, v_team, COALESCE(v_ac->>'clue', 'DIRECT'), v_clue_cnt,
             v_actor, jsonb_build_array(v_picked), CASE WHEN v_event = 'hit' THEN 1 ELSE 0 END, v_outcome, 0);

        RETURN jsonb_build_object(
            'picked', v_picked,
            'event_type', v_event,
            'points_delta', v_pts,
            'turn_ended', v_turn_ended,
            'outcome', v_outcome,
            'status', v_status,
            'winner_team', v_winner,
            'state', {SCHEMA_NAME}.get_game_bundle(p_game_id)
        );
    END;
    $function$;
    """
    r = db.query(fn_sql, timeout=60.0)
    print(f"   4 PL/pgSQL functions installed in {r['server_ms']} ms.")


def verify_indexes() -> None:
    print("5. Verifying all 4 indexes & EXPLAIN plans on 1,131 words...")
    idxs = db.query(
        f"SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = '{SCHEMA_NAME}' ORDER BY indexname;"
    )
    for row in idxs["rows"]:
        print(f"   - {row['indexname']}: {row['indexdef'][:100]}...")

    # Test BM25 vs ScaNN vs RUM on 'Lakehouse analytics' and 'vector index'
    q_bm25 = f"""
    SELECT word, ROUND((-(search_text <@> 'Lakehouse analytics'))::numeric, 4) AS score
    FROM {SCHEMA_NAME}.words
    WHERE (search_text <@> 'Lakehouse analytics') < 0
    ORDER BY search_text <@> 'Lakehouse analytics' ASC LIMIT 5;
    """
    print("   BM25('Lakehouse analytics') hits:", db.query(q_bm25)["rows"])

    q_rum = f"""
    SELECT word, ROUND((search_tsv <=> websearch_to_tsquery('english', 'vector index'))::numeric, 4) AS dist
    FROM {SCHEMA_NAME}.words
    WHERE search_tsv @@ websearch_to_tsquery('english', 'vector index')
    ORDER BY search_tsv <=> websearch_to_tsquery('english', 'vector index') ASC LIMIT 5;
    """
    print("   RUM('vector index') hits:", db.query(q_rum)["rows"])
    print("   RUM EXPLAIN:", db.explain(q_rum.rstrip(";")))

    plan_scann = db.explain(
        f"""
        SELECT word, embedding <=> (SELECT embedding FROM {SCHEMA_NAME}.words WHERE word = 'SCANN') AS dist
        FROM {SCHEMA_NAME}.words
        ORDER BY embedding <=> (SELECT embedding FROM {SCHEMA_NAME}.words WHERE word = 'SCANN') ASC
        LIMIT 8
        """
    )
    print("   ScaNN EXPLAIN (subquery):", plan_scann)


if __name__ == "__main__":
    create_schema()
    load_words()
    build_indexes()
    install_functions()
    verify_indexes()
    print("\nSQL CODENAMES DATABASE READY!")

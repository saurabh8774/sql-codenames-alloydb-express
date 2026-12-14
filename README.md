# SQL Codenames: GCP Databases Edition — AlloyDB Express AI Search Arena

> **Category 1: AI Search** — A playable 5×5 **Google Cloud Databases** word-board game and live **AI Search benchmark arena** powered end-to-end by **one Google Cloud AlloyDB Express (PostgreSQL 18.4)** database: **ScaNN (`alloydb_scann`)**, **pgvector**, **BM25 (`pg_textsearch`)**, **RUM**, **Filtered Hybrid RRF**, and **PostgreSQL 18 Smart-Batched `ai.rank()` & `ai.if()` (`Custom Scan (AIFunctionApply)`)**.

---

## 4-Minute Narrated Demo Video (1080p)

Watch or download the full narrated walkthrough directly from this repository:
- **Video (`1920×1080`, 4m 17s)**: [`demo_video/sql_codenames_4min_demo.mp4`](demo_video/sql_codenames_4min_demo.mp4)
- **Subtitles (SRT)**: [`demo_video/sql_codenames_4min_demo.srt`](demo_video/sql_codenames_4min_demo.srt)
- **Full Transcript**: [`demo_video/sql_codenames_4min_demo_transcript.txt`](demo_video/sql_codenames_4min_demo_transcript.txt)
- **Chaptered Web Player** (when running locally): `http://localhost:8001/demo_video/watch.html`

| Timestamp | Chapter |
| :--- | :--- |
| `00:00` | What We Built — 1,016 Pure GCP Database Cards on AlloyDB Express PG 18.4 |
| `00:23` | Game Rules & How to Play (Why Cards Flip & Secret Team Ownership) |
| `00:49` | Live Demo — Tab 1: Solo Arena (`BM25` vs. `ScaNN` vs. `Hybrid RRF` + 2D Vector Radar) |
| `01:14` | Smart-Batched `ai.if()` Assassin Radar (`AIFunctionApply`) & Live SQL Drawer |
| `01:36` | Live Demo — Tab 2: 2-Player Versus 8-GCP-Database Picker & 54-Card Deck |
| `02:00` | Live 2-Player Gameplay, Miss Debrief, Peek Hidden Colors & ScaNN Radar Ping |
| `02:29` | Live Demo — Tab 3: 5-Engine Showdown & Persistent PostgreSQL Leaderboard |
| `02:54` | Live Demo — Tab 4: 1,016-Card GCP DB ScaNN Lab (`EXPLAIN ANALYZE` Index Proofs) |
| `03:16` | Architecture Comparison — AlloyDB Express vs. Other Databases |
| `03:50` | Closing Recap — One Database, Five Search Engines, Zero Silos |

---

## What We Built: 1,016 Pure Google Cloud Database Cards

Every card in `codenames.words` represents an authentic Google Cloud Database feature, architecture concept, or SQL operator across all **8 Google Cloud Databases**, embedded with Vertex AI `text-embedding-005` (`768d`) and indexed natively inside AlloyDB Express:

| Google Cloud Database | Cards | Example Cards |
| :--- | ---: | :--- |
| **AlloyDB** | 136 | `SCANN`, `COLUMNAR`, `ICEBERG`, `PGVECTOR`, `AI.RANK`, `AI.IF`, `BM25`, `RUM`, `SMART BATCH` |
| **Cloud Spanner** | 136 | `TRUETIME`, `PAXOS`, `INTERLEAVED`, `MULTI-REGION`, `SPANNER GRAPH`, `GQL`, `ACTIVE-ACTIVE` |
| **BigQuery** | 136 | `DREMEL`, `CAPACITOR`, `SLOTS`, `BQML`, `BIGFRAMES`, `BI ENGINE`, `BIGLAKE`, `TIMESFM` |
| **Cloud SQL** | 143 | `ENTERPRISE PLUS`, `DATA CACHE`, `PITR`, `MVCC`, `AUTOVACUUM`, `B-TREE INDEX`, `BINLOG` |
| **Firestore** | 118 | `MONGO COMPAT`, `SUBCOLLECTION`, `REALTIME SYNC`, `FIND_NEAREST`, `OFFLINE CACHE`, `APP CHECK` |
| **Cloud Bigtable** | 115 | `WIDE COLUMN`, `LSM TREE`, `BLOOM FILTER`, `SSTABLE`, `COMPACTION`, `BIGTABLE SQL`, `APP PROFILE` |
| **Memorystore** | 114 | `VALKEY`, `REDIS`, `SUB-MS LATENCY`, `HASH SLOTS`, `LRU EVICTION`, `LUA SCRIPT`, `MEMORYSTORE VEC` |
| **DMS & Datastream** | 118 | `LOGICAL REPL`, `PG_OUTPUT`, `BACKFILL`, `CUTOVER`, `ZERO DOWNTIME`, `DVT TOOL`, `DATAFLOW` |
| **Total Corpus** | **1,016** | **4 Native Indexes (`ScaNN`, `BM25`, `RUM`, Composite Filter B-Tree)** |

---

## Game Rules & How to Play

Every 5×5 board deals **25 face-down GCP Database cards**, each secretly assigned one of four hidden roles before Turn 1:

| Hidden Role | Count | What Happens When You Click It |
| :--- | :---: | :--- |
| **🔴 Red Agents** | **9** | Red's secret targets. Reveal all 9 first to win! (`+100` base, `+50` per combo streak, `+150` sweep, `+300` win) |
| **🔵 Blue Agents** | **8** | Blue's secret targets. Revealing your opponent's card awards them `+50 pts` and immediately ends your turn. |
| **⚪ Neutral Bystanders** | **7** | Belong to neither team. Safe to touch, but ends your turn and passes play to the opponent. |
| **☠️ Black Assassin** | **1** | Instant-loss trap (e.g., `FULL TABLE SCAN`, `SPLIT BRAIN`, `DROP TABLE`) — touching it loses immediately! |

> **Why can a related-sounding card still end your turn?**
> Codenames is a hidden-teams game, not an open-ended quiz. Even if `SPLIT BRAIN` conceptually relates to a clue like `"REPLICATION"`, it may secretly belong to your opponent or Neutral. Clicking **any** card flips it over to reveal its hidden owner — and our **Miss Debrief Banner** explains exactly why the turn ended, while the optional **`👁️ Peek Hidden Colors`** toggle lets presenters preview the secret Red/Blue/Neutral/Assassin map during live demos.

---

## The 4 Interactive Tabs

### 1. Solo Arena (`1. Solo Arena`)
- **3 Curated GCP Database Showcases + Random Deal**: `AlloyDB Express`, `Spanner vs. BigQuery`, `Multi-Model Data Cloud`, and `Random Deal (1,016 cards)`.
- **Dual Modes**: Play as **`🧠 You = Spymaster`** (watch AlloyDB's 5 AI Search engines light up the live board heatmap & 2D PCA Semantic Vector Radar) OR flip to **`🤖 AlloyDB = Spymaster`** (AlloyDB clusters hidden Red cards via `AVG(embedding)` + `ScaNN` and gives you clues to click!).
- **Smart-Batched `ai.if()` Assassin Radar**: Tests clues for hidden Assassin traps via PostgreSQL 18 `Custom Scan (AIFunctionApply)` before committing a turn.

### 2. 2-Player Versus (`2. 2-Player Versus`)
- **8-GCP-Database Multi-Selector Lobby**: Choose **1 to 8 specific Google Cloud Databases** (or **`★ Select All 8 GCP Databases`**) — AlloyDB runs a stratified vector query to deal a balanced **54–56 card deck** (`25` live on the board + `29–31` fresh reserve cards for zero-repeat Round 2).
- **Automatic Contrastive AI Spymaster**: Computes high-cohesion `pgvector` pairs, bans generic umbrella terms and repeated clues, and delivers sharp clues in ~1.2s.
- **0 ms Optimistic Flips + 1-RTT ACID PL/pgSQL**: Single atomic transaction (`codenames.versus_guess_tx`) commits board flips, streak math, win detection, and turn history in one round-trip.
- **Gamification & Demo Controls**: Turn countdown clock (`45s`/`60s`/`∞`), Web Audio arcade SFX, 3 tactical Power-Ups (`📡 ScaNN Radar Ping`, `🛡️ Assassin Shield ai.if`, `❄️ Time Freeze +20s`), **Miss Debrief**, and **`👁️ Peek Hidden Colors`**.

### 3. 5-Engine Showdown (`3. 5-Engine Showdown`)
Fires the exact same clue simultaneously against all **5 AlloyDB Express AI Search engines**:
1. **BM25 Full-Text** (`pg_textsearch` `<@>`)
2. **RUM Positional FTS** (`rum_tsvector_ops` `<=>`)
3. **ScaNN Vector Search** (`alloydb_scann` 768d cosine)
4. **Filtered Hybrid RRF** (ScaNN + BM25 + RUM Reciprocal Rank Fusion over active unrevealed cards)
5. **Hybrid + `ai.rank()`** (Smart-Batched in-SQL Gemini reranking via `AIFunctionApply`)

Every showdown crowns a winner, exposes the live SQL & `EXPLAIN` plan per engine, and persists benchmarks to `codenames.search_benchmarks` for a cumulative PostgreSQL leaderboard.

### 4. GCP DB ScaNN Lab (`4. GCP DB ScaNN Lab`)
Full-corpus filtered search across all **1,016 pure GCP Database cards** with category/difficulty filters, `NOT IN` active-board exclusion subquery, and live **`EXPLAIN ANALYZE`** proofs showing:
- `Index Scan using idx_codenames_words_scann`
- `Index Scan using idx_codenames_words_bm25`
- `Bitmap Index Scan on idx_codenames_words_rum`

---

## Comparison: AlloyDB Express vs. Other Databases

| Capability | ⚡ AlloyDB Express (PG 18.4) | Standalone Vector DBs *(Pinecone · Qdrant · Milvus)* | Search Engines *(Elasticsearch · OpenSearch)* | Vanilla Postgres *(pgvector HNSW · Cloud SQL)* | OLAP Warehouses *(BigQuery · Snowflake)* |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **ACID OLTP Game State & Joins** | **✓ Native PG 18 ACID** (1-RTT PL/pgSQL) | ✗ None (requires separate OLTP DB + sync) | ✗ Eventual (no multi-table ACID tx) | ✓ Native ACID | ✗ Batch OLAP (not ms OLTP clicks) |
| **Vector Search Index** | **✓ Google ScaNN** (4–10× faster, inline filter) | ✓ HNSW / DiskANN (isolated silo) | ◐ HNSW (high JVM RAM overhead) | ◐ pgvector HNSW | ◐ Batch `VECTOR_SEARCH` |
| **BM25 + RUM Full-Text** | **✓ Native BM25 `<@>` & RUM `<=>`** | ◐ Sparse only (no SQL joins) | ✓ Native BM25 (separate index sync) | ◐ Basic `tsvector`/GIN | ◐ Log Search Index |
| **In-SQL AI Rerank & Guard** | **✓ `ai.rank()` + `ai.if()` Smart Batching** | ✗ External app glue code | ◐ External inference pipeline | ✗ Not built-in | ✓ BQML / `AI.GENERATE` (batch) |
| **Zero-ETL Sync** | **✓ 1 Database · 0 Sync Lag** | ✗ Dual-write / CDC drift risk | ✗ Dual-write / CDC ops burden | ✓ Single DB | ◐ Seconds-to-minutes CDC lag |
| **Serverless & Scale Path** | **✓ Zero-VPC Data API → 99.99% HA in-place** | ◐ Separate vendor/billing | ✗ Heavy cluster/shard ops | ◐ VPC / Auth Proxy | ✓ Serverless OLAP |

---

## Architecture & Project Structure

```text
sql-codenames-alloydb-express/
├── backend/
│   ├── config.py             # Environment-driven AlloyDB Express & Vertex config
│   ├── db.py                 # AlloyDB Data API HTTPS client + EXPLAIN runner
│   ├── services.py           # 5 AI Search engines, Assassin Radar, AI Spymaster, Versus logic
│   ├── main.py               # FastAPI server + SPA & /demo_video static mounts
│   └── requirements.txt
├── frontend/
│   └── src/
│       ├── App.jsx
│       ├── api.js
│       ├── utils/sounds.js   # Web Audio synthesized arcade SFX
│       └── components/       # BoardArenaTab, VersusTab, ShowdownTab, CorpusExplorerTab, SemanticRadar, SqlDrawer, HowToPlayModal
├── scripts/
│   ├── generate_corpus.py    # Generates 1,016 pure cards across 8 GCP Databases
│   └── setup_codenames_db.py # Creates `codenames` schema, embeds 768d vectors, builds ScaNN/BM25/RUM indexes & PL/pgSQL functions
├── data/
│   ├── words.json            # 1,016 GCP Database cards (definitions & tags)
│   └── scenarios.json        # 3 curated Solo Arena boards
├── demo_video/
│   ├── sql_codenames_4min_demo.mp4
│   ├── sql_codenames_4min_demo.srt
│   ├── sql_codenames_4min_demo_transcript.txt
│   └── watch.html
├── .env.example
└── run_demo.sh
```

---

## Quickstart (Run on Your Own AlloyDB Express Cluster)

### Prerequisites
- A Google Cloud project with **AlloyDB Express (PostgreSQL 18.4)** and **Vertex AI** enabled.
- Application Default Credentials configured locally:
  ```bash
  gcloud auth application-default login
  ```
- Python 3.11+ and Node.js 20+.

### 1. Configure Environment
```bash
cp .env.example .env
# Edit .env with your own GCP_PROJECT_ID, ALLOYDB_REGION, ALLOYDB_CLUSTER, ALLOYDB_INSTANCE, and model IDs
```

### 2. Provision the `codenames` Schema, 1,016 Embeddings & Native Indexes
```bash
python3 -m venv backend/.venv
source backend/.venv/bin/activate
pip install -r backend/requirements.txt

# Generates embeddings via Vertex AI text-embedding-005 and builds ScaNN, BM25, RUM, B-Tree & PL/pgSQL functions
python3 scripts/setup_codenames_db.py
```

*(Note: To use in-SQL `ai.rank()` and `ai.if()`, register your Gemini model in `google_ml_integration` matching `LLM_MODEL_ID` in `.env` and enable `google_ml_integration.enable_ai_function_acceleration = on`.)*

### 3. Build Frontend & Launch
```bash
cd frontend && npm install && npm run build && cd ..
./run_demo.sh
```
Open **`http://localhost:8001`** to play, or **`http://localhost:8001/demo_video/watch.html`** to watch the chaptered 4-minute demo.

---

## License

MIT — see [`LICENSE`](LICENSE).

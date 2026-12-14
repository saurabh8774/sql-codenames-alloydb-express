"""FastAPI application for SQL Codenames — AlloyDB Express AI Search Arena."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

import services
from db import AlloyDBError

app = FastAPI(
    title="SQL Codenames — AlloyDB Express AI Search Arena",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("startup")
def _startup() -> None:
    try:
        services.ensure_vertex_token_synced(force=True)
    except Exception as exc:
        print(f"[Startup] Token sync warning: {exc}")


def _handle_err(exc: Exception) -> None:
    if isinstance(exc, AlloyDBError):
        raise HTTPException(status_code=500, detail=str(exc))
    raise HTTPException(status_code=500, detail=f"{type(exc).__name__}: {exc}")


# ---------------------------------------------------------------------------
# Request Models
# ---------------------------------------------------------------------------
class CreateGameRequest(BaseModel):
    scenario_id: str = Field(default="alloydb_express")  # alloydb_express | spanner_vs_bigquery | multimodel_datacloud | random
    role_mode: str = Field(default="human_spymaster")  # human_spymaster | ai_spymaster


class BoardSearchRequest(BaseModel):
    clue: str = Field(..., min_length=1)
    count: int = Field(default=3, ge=1, le=6)
    mode: str = Field(default="hybrid")  # bm25 | rum | scann | hybrid | hybrid_rerank
    include_explain: bool = True


class ShowdownRequest(BaseModel):
    clue: str = Field(..., min_length=1)
    count: int = Field(default=3, ge=1, le=6)


class AssassinRadarRequest(BaseModel):
    clue: str = Field(..., min_length=1)
    smart_batching: bool = True


class HumanGuessRequest(BaseModel):
    position: int = Field(..., ge=0, le=24)


class CorpusSearchRequest(BaseModel):
    query: str = Field(..., min_length=1)
    mode: str = Field(default="scann")  # bm25 | rum | scann | hybrid
    category: str | None = None
    difficulty: str | None = None
    exclude_game_id: str | None = None
    limit: int = Field(default=12, ge=3, le=30)


class CreateVersusRequest(BaseModel):
    databases: list[str] = Field(default_factory=list)
    topic: str = Field(default="")
    topics: list[str] = Field(default_factory=list)
    player1_name: str = Field(default="Player 1 · Red")
    player2_name: str = Field(default="Player 2 · Blue")
    starting_team: str = Field(default="red")
    reserve_word_ids: list[int] | None = None
    deck_word_ids: list[int] | None = None


class VersusClueRequest(BaseModel):
    clue: str = Field(..., min_length=1)
    count: int = Field(default=2, ge=1, le=6)
    engine: str = Field(default="hybrid")


class VersusAiGuessRequest(BaseModel):
    engine: str = Field(default="hybrid")


class VersusPowerupRequest(BaseModel):
    powerup_type: str = Field(...)  # scann_ping | assassin_shield | time_freeze
    clue_text: str | None = None


# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------
@app.get("/api/health")
def health() -> dict[str, str]:
    return {"status": "ok", "service": "sql-codenames-alloydb-express"}


@app.get("/api/overview")
def overview() -> dict[str, Any]:
    try:
        return services.get_overview()
    except Exception as exc:
        _handle_err(exc)


@app.post("/api/games")
def create_game(req: CreateGameRequest) -> dict[str, Any]:
    try:
        return services.create_game(scenario_id=req.scenario_id, role_mode=req.role_mode)
    except Exception as exc:
        _handle_err(exc)


@app.get("/api/games/{game_id}")
def get_game(game_id: str) -> dict[str, Any]:
    try:
        return services.get_game_state(game_id)
    except Exception as exc:
        _handle_err(exc)


@app.post("/api/games/{game_id}/search")
def search_board(game_id: str, req: BoardSearchRequest) -> dict[str, Any]:
    try:
        return services.search_board(
            game_id=game_id,
            clue=req.clue,
            count=req.count,
            mode=req.mode,
            include_explain=req.include_explain,
        )
    except Exception as exc:
        _handle_err(exc)


@app.post("/api/games/{game_id}/showdown")
def showdown(game_id: str, req: ShowdownRequest) -> dict[str, Any]:
    try:
        return services.run_showdown(game_id=game_id, clue=req.clue, count=req.count)
    except Exception as exc:
        _handle_err(exc)


@app.post("/api/games/{game_id}/assassin-radar")
def assassin_radar(game_id: str, req: AssassinRadarRequest) -> dict[str, Any]:
    try:
        return services.run_assassin_radar(
            game_id=game_id,
            clue=req.clue,
            smart_batching=req.smart_batching,
        )
    except Exception as exc:
        _handle_err(exc)


@app.post("/api/games/{game_id}/execute-turn")
def execute_turn(game_id: str, req: BoardSearchRequest) -> dict[str, Any]:
    try:
        return services.execute_operative_turn(
            game_id=game_id,
            clue=req.clue,
            count=req.count,
            mode=req.mode,
        )
    except Exception as exc:
        _handle_err(exc)


@app.post("/api/games/{game_id}/guess")
def human_guess(game_id: str, req: HumanGuessRequest) -> dict[str, Any]:
    try:
        return services.human_guess_card(game_id=game_id, position=req.position)
    except Exception as exc:
        _handle_err(exc)


@app.post("/api/games/{game_id}/pass")
def pass_turn(game_id: str) -> dict[str, Any]:
    try:
        return services.pass_human_turn(game_id=game_id)
    except Exception as exc:
        _handle_err(exc)


@app.post("/api/games/{game_id}/ai-clue")
def ai_clue(game_id: str) -> dict[str, Any]:
    try:
        return services.generate_ai_spymaster_clue(game_id=game_id)
    except Exception as exc:
        _handle_err(exc)


@app.post("/api/corpus/search")
def corpus_search(req: CorpusSearchRequest) -> dict[str, Any]:
    try:
        return services.search_corpus(
            query=req.query,
            mode=req.mode,
            category=req.category,
            difficulty=req.difficulty,
            exclude_game_id=req.exclude_game_id,
            limit=req.limit,
        )
    except Exception as exc:
        _handle_err(exc)


# ---------------------------------------------------------------------------
# 2-Player Versus Endpoints
# ---------------------------------------------------------------------------
@app.post("/api/versus/games")
def create_versus_game(req: CreateVersusRequest) -> dict[str, Any]:
    try:
        return services.create_versus_game(
            databases=req.databases,
            topic=req.topic,
            topics=req.topics,
            player1_name=req.player1_name,
            player2_name=req.player2_name,
            starting_team=req.starting_team,
            reserve_word_ids=req.reserve_word_ids,
            deck_word_ids=req.deck_word_ids,
        )
    except Exception as exc:
        _handle_err(exc)


@app.post("/api/versus/{game_id}/clue")
def versus_clue(game_id: str, req: VersusClueRequest) -> dict[str, Any]:
    try:
        return services.versus_submit_clue(
            game_id=game_id, clue=req.clue, count=req.count, engine=req.engine
        )
    except Exception as exc:
        _handle_err(exc)


@app.post("/api/versus/{game_id}/guess")
def versus_guess(game_id: str, req: HumanGuessRequest) -> dict[str, Any]:
    try:
        return services.versus_guess_card(game_id=game_id, position=req.position)
    except Exception as exc:
        _handle_err(exc)


@app.post("/api/versus/{game_id}/ai-guess")
def versus_ai_guess(game_id: str, req: VersusAiGuessRequest) -> dict[str, Any]:
    try:
        return services.versus_ai_guess(game_id=game_id, engine=req.engine)
    except Exception as exc:
        _handle_err(exc)


@app.post("/api/versus/{game_id}/end-turn")
def versus_end_turn(game_id: str) -> dict[str, Any]:
    try:
        return services.versus_end_turn(game_id=game_id)
    except Exception as exc:
        _handle_err(exc)


@app.post("/api/versus/{game_id}/powerup")
def versus_powerup(game_id: str, req: VersusPowerupRequest) -> dict[str, Any]:
    try:
        return services.versus_use_powerup(
            game_id=game_id, powerup_type=req.powerup_type, clue_text=req.clue_text
        )
    except Exception as exc:
        _handle_err(exc)


@app.post("/api/versus/{game_id}/ai-clue")
def versus_ai_clue(game_id: str) -> dict[str, Any]:
    try:
        return services.versus_ai_spymaster_clue(game_id=game_id)
    except Exception as exc:
        _handle_err(exc)


# ---------------------------------------------------------------------------
# Serve Demo Video Assets & Built Frontend Static Assets (SPA fallback)
# ---------------------------------------------------------------------------
DEMO_VIDEO_DIR = Path(__file__).resolve().parent.parent / "demo_video"
if DEMO_VIDEO_DIR.is_dir():
    app.mount("/demo_video", StaticFiles(directory=str(DEMO_VIDEO_DIR)), name="demo_video")

FRONTEND_DIST = Path(__file__).resolve().parent.parent / "frontend" / "dist"
if FRONTEND_DIST.is_dir():
    assets_dir = FRONTEND_DIST / "assets"
    if assets_dir.is_dir():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

    @app.get("/{full_path:path}")
    def serve_spa(full_path: str) -> Any:
        target = FRONTEND_DIST / full_path
        if full_path and target.is_file():
            return FileResponse(str(target))
        return FileResponse(str(FRONTEND_DIST / "index.html"))

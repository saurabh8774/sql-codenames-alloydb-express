"""AlloyDB Express Data API client with typed result parsing, safe SQL literal
formatting, and execution telemetry (server duration + EXPLAIN plan capture).
"""

from __future__ import annotations

import json
import threading
import time
from typing import Any

import google.auth
import google.auth.transport.requests
import httpx

from config import ALLOYDB_DATABASE, ALLOYDB_INSTANCE_RESOURCE, GCP_PROJECT_ID

_EXECUTE_SQL_URL = f"https://alloydb.googleapis.com/v1beta/{ALLOYDB_INSTANCE_RESOURCE}:executeSql"


class AlloyDBError(RuntimeError):
    """Raised when AlloyDB returns an HTTP or PostgreSQL error."""


class AlloyDBClient:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._creds, _ = google.auth.default(
            scopes=["https://www.googleapis.com/auth/cloud-platform"]
        )
        self._http = httpx.Client(timeout=120.0)

    def _get_token(self) -> str:
        with self._lock:
            if not self._creds.valid:
                self._creds.refresh(google.auth.transport.requests.Request())
            return self._creds.token

    @staticmethod
    def _parse_value(cell: dict[str, Any], col_type: str) -> Any:
        if cell.get("nullValue"):
            return None
        val = cell.get("value")
        if val is None:
            return None
        t = (col_type or "").upper()
        if t in ("INT2", "INT4", "INT8", "OID"):
            try:
                return int(val)
            except (ValueError, TypeError):
                return val
        if t in ("FLOAT4", "FLOAT8", "NUMERIC"):
            try:
                return float(val)
            except (ValueError, TypeError):
                return val
        if t == "BOOL":
            if isinstance(val, bool):
                return val
            return str(val).lower() in ("true", "t", "1")
        if t in ("JSON", "JSONB"):
            if isinstance(val, (dict, list)):
                return val
            try:
                return json.loads(val)
            except Exception:
                return val
        if t == "_TEXT" or t == "TEXT[]":
            if isinstance(val, list):
                return val
            s = str(val)
            if s.startswith("{") and s.endswith("}"):
                inner = s[1:-1]
                if not inner:
                    return []
                # Basic PG text[] split respecting quotes
                out: list[str] = []
                cur = []
                in_q = False
                i = 0
                while i < len(inner):
                    ch = inner[i]
                    if ch == '"' and (i == 0 or inner[i - 1] != "\\"):
                        in_q = not in_q
                    elif ch == "," and not in_q:
                        out.append("".join(cur))
                        cur = []
                    else:
                        cur.append(ch)
                    i += 1
                out.append("".join(cur))
                return [x.replace('\\"', '"') for x in out]
            return [s]
        return val

    @staticmethod
    def _parse_duration_ms(dur_str: str | None) -> float:
        if not dur_str:
            return 0.0
        s = dur_str.strip()
        if s.endswith("s"):
            try:
                return round(float(s[:-1]) * 1000.0, 2)
            except ValueError:
                return 0.0
        return 0.0

    def execute_raw(self, sql: str, timeout: float = 90.0) -> dict[str, Any]:
        """Execute SQL via AlloyDB Data API and return parsed results + telemetry."""
        t0 = time.perf_counter()
        headers = {
            "Authorization": f"Bearer {self._get_token()}",
            "Content-Type": "application/json",
            "X-Goog-User-Project": GCP_PROJECT_ID,
        }
        payload = {"database": ALLOYDB_DATABASE, "sqlStatement": sql}
        resp = self._http.post(_EXECUTE_SQL_URL, headers=headers, json=payload, timeout=timeout)
        wall_ms = round((time.perf_counter() - t0) * 1000.0, 2)

        if resp.status_code >= 400:
            raise AlloyDBError(f"AlloyDB HTTP {resp.status_code}: {resp.text[:500]}")

        data = resp.json()
        meta = data.get("metadata", {})
        if meta.get("status") == "ERROR":
            raise AlloyDBError(meta.get("message", "Unknown PostgreSQL error"))

        server_ms = self._parse_duration_ms(meta.get("sqlStatementExecutionDuration"))
        results = data.get("sqlResults", [])
        rows: list[dict[str, Any]] = []
        columns: list[str] = []
        for rs in results:
            cols = rs.get("columns", [])
            if cols:
                columns = [c["name"] for c in cols]
                col_types = [c.get("type", "TEXT") for c in cols]
                parsed_rows = []
                for row in rs.get("rows", []):
                    vals = row.get("values", [])
                    item = {}
                    for idx, cname in enumerate(columns):
                        cell = vals[idx] if idx < len(vals) else {"nullValue": True}
                        item[cname] = self._parse_value(cell, col_types[idx])
                    parsed_rows.append(item)
                rows = parsed_rows

        return {
            "rows": rows,
            "columns": columns,
            "row_count": len(rows),
            "server_ms": server_ms,
            "wall_ms": wall_ms,
            "sql": sql.strip(),
        }

    def query(self, sql: str, timeout: float = 90.0) -> dict[str, Any]:
        return self.execute_raw(sql, timeout=timeout)

    def explain(self, sql: str, analyze: bool = False, prefix: str = "") -> list[str]:
        """Return PostgreSQL EXPLAIN plan lines for a query."""
        opts = "ANALYZE, COSTS OFF" if analyze else "COSTS OFF"
        full_sql = f"{prefix}\nEXPLAIN ({opts})\n{sql}" if prefix else f"EXPLAIN ({opts})\n{sql}"
        res = self.execute_raw(full_sql, timeout=90.0)
        return [str(next(iter(r.values()))) for r in res["rows"]]


def sql_str(value: str | None) -> str:
    if value is None:
        return "NULL"
    cleaned = value.replace("\x00", "")
    return "'" + cleaned.replace("'", "''") + "'"


def sql_num(value: int | float | None) -> str:
    if value is None:
        return "NULL"
    return str(value)


def sql_bool(value: bool) -> str:
    return "TRUE" if value else "FALSE"


def sql_text_array(values: list[str]) -> str:
    inner = ", ".join(sql_str(v) for v in values)
    return f"ARRAY[{inner}]::text[]"


def sql_vector(values: list[float]) -> str:
    inner = ",".join(f"{v:.6f}" for v in values)
    return f"'[{inner}]'::vector"


db = AlloyDBClient()

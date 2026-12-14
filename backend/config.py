"""Central configuration for SQL Codenames on AlloyDB Express (PG 18.4)."""

import os
from pathlib import Path


def _load_dotenv() -> None:
    env_path = Path(__file__).resolve().parent.parent / ".env"
    if not env_path.is_file():
        return
    for raw in env_path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


_load_dotenv()

GCP_PROJECT_ID = os.environ.get("GCP_PROJECT_ID", "your-gcp-project-id")
GCP_PROJECT_NUMBER = os.environ.get("GCP_PROJECT_NUMBER", "your-gcp-project-number")
ALLOYDB_REGION = os.environ.get("ALLOYDB_REGION", "us-central1")
ALLOYDB_CLUSTER = os.environ.get("ALLOYDB_CLUSTER", "your-alloydb-express-cluster")
ALLOYDB_INSTANCE = os.environ.get("ALLOYDB_INSTANCE", "your-alloydb-express-instance")
ALLOYDB_DATABASE = os.environ.get("ALLOYDB_DATABASE", "postgres")

ALLOYDB_INSTANCE_RESOURCE = (
    f"projects/{GCP_PROJECT_ID}/locations/{ALLOYDB_REGION}"
    f"/clusters/{ALLOYDB_CLUSTER}/instances/{ALLOYDB_INSTANCE}"
)

EMBEDDING_MODEL_ID = os.environ.get("EMBEDDING_MODEL_ID", "codenames-embed")
LLM_MODEL_ID = os.environ.get("LLM_MODEL_ID", "codenames-gemini")
SCHEMA_NAME = "codenames"

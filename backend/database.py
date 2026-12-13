"""MongoDB Atlas connection with a clearly-labelled local demo fallback."""
from __future__ import annotations

import os
from typing import Any
import time

import mongomock
from pymongo import MongoClient, ASCENDING, DESCENDING

from .seed import seed_database

_client: Any = None
_db: Any = None
_mode = "memory-demo"
_indexes_ready = False
_last_ping_at = 0.0


def get_db() -> Any:
    global _client, _db, _mode, _indexes_ready, _last_ping_at
    uri = os.getenv("MONGODB_URI", "").strip()
    db_name = os.getenv("MONGODB_DB", "dineflow_ai").strip() or "dineflow_ai"

    if uri:
        if _client is None or _mode != "atlas":
            _client = MongoClient(uri, serverSelectionTimeoutMS=5000, connectTimeoutMS=5000, appname="DineFlowAI")
            _mode = "atlas"
            _db = _client[db_name]
            _indexes_ready = False
            _last_ping_at = 0.0
        try:
            if time.time() - _last_ping_at > 45:
                _client.admin.command("ping")
                _last_ping_at = time.time()
        except Exception as exc:
            raise RuntimeError(
                "Could not connect to MongoDB Atlas. Check MONGODB_URI, the database user, and Atlas Network Access."
            ) from exc
    else:
        if os.getenv("VERCEL") == "1":
            raise RuntimeError("MONGODB_URI must be configured in the Vercel project environment.")
        if _client is None or _mode != "memory-demo":
            _client = mongomock.MongoClient()
            _db = _client[db_name]
            _mode = "memory-demo"
            _indexes_ready = False

    if not _indexes_ready:
        _db["users"].create_index([("email", ASCENDING)], unique=True)
        _db["orders"].create_index([("created_at", DESCENDING)])
        _db["orders"].create_index([("invoice_number", ASCENDING)], unique=True)
        _db["menu_items"].create_index([("category", ASCENDING)])
        _db["inventory"].create_index([("name", ASCENDING)])
        seed_database(_db)
        _indexes_ready = True
    return _db


def database_mode() -> str:
    return _mode

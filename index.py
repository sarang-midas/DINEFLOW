"""Vercel FastAPI entrypoint. Local development: uvicorn index:app --reload."""
from backend.main import app

__all__ = ["app"]

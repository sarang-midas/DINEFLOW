"""Smoke tests. Install requirements-dev.txt, then run: pytest -q"""
import mongomock
import pytest
from fastapi.testclient import TestClient

from index import app
from backend.database import get_db
from backend.seed import seed_database
from backend.security import create_access_token

client = TestClient(app)


def auth_headers():
    response = client.post("/api/auth/login", json={
        "email": "admin@dineflow.demo",
        "password": "DineFlow@2026!",
    })
    assert response.status_code == 200, response.text
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


def test_health_and_dashboard():
    assert client.get("/api/health").status_code == 200
    headers = auth_headers()
    dashboard = client.get("/api/dashboard", headers=headers)
    assert dashboard.status_code == 200
    assert "sales_today" in dashboard.json()["metrics"]


def test_order_kitchen_and_stock_restore():
    headers = auth_headers()
    menu = client.get("/api/menu", headers=headers).json()["items"]
    ingredient = next(x for x in client.get("/api/inventory", headers=headers).json()["items"] if x["name"] == "Paneer")
    item = next(x for x in menu if x["name"] == "Smoky Paneer Tikka")
    before = ingredient["quantity"]

    response = client.post("/api/orders", headers=headers, json={
        "items": [{"menu_item_id": item["id"], "quantity": 1}],
        "table_number": 12,
        "customer_name": "Test Guest",
        "payment_method": "upi",
    })
    assert response.status_code == 200, response.text
    order = response.json()["order"]
    assert order["invoice_number"].startswith("DF-")
    assert order["status"] == "new"

    updated = next(x for x in client.get("/api/inventory", headers=headers).json()["items"] if x["name"] == "Paneer")
    assert updated["quantity"] < before

    ready = client.patch(f"/api/orders/{order['id']}/status", headers=headers, json={"status": "ready"})
    assert ready.status_code == 200
    cancelled = client.patch(f"/api/orders/{order['id']}/status", headers=headers, json={"status": "cancelled"})
    assert cancelled.status_code == 200
    restored = next(x for x in client.get("/api/inventory", headers=headers).json()["items"] if x["name"] == "Paneer")
    assert abs(restored["quantity"] - before) < 0.001


def test_vercel_requires_production_signing_secret(monkeypatch):
    monkeypatch.setenv("VERCEL", "1")
    monkeypatch.delenv("SECRET_KEY", raising=False)

    with pytest.raises(RuntimeError, match="SECRET_KEY"):
        create_access_token("admin@example.com", "admin", "Admin")


def test_vercel_requires_mongodb_uri(monkeypatch):
    monkeypatch.setenv("VERCEL", "1")
    monkeypatch.delenv("MONGODB_URI", raising=False)

    with pytest.raises(RuntimeError, match="MONGODB_URI"):
        get_db()


def test_vercel_seed_requires_production_admin_password(monkeypatch):
    monkeypatch.setenv("VERCEL", "1")
    monkeypatch.setenv("SEED_DEMO_DATA", "true")
    monkeypatch.delenv("DEMO_ADMIN_PASSWORD", raising=False)
    db = mongomock.MongoClient().get_database("dineflow_test")

    with pytest.raises(RuntimeError, match="DEMO_ADMIN_PASSWORD"):
        seed_database(db)

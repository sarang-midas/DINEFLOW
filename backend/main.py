"""DineFlow AI REST API. The business logic stays on the Python server."""
from __future__ import annotations

import csv
import io
import json
import os
import urllib.error
import urllib.request
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any, Literal

from bson import ObjectId
from fastapi import Depends, FastAPI, Header, HTTPException, Query
from fastapi.responses import FileResponse, HTMLResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from .database import database_mode, get_db
from .security import create_access_token, decode_access_token, verify_password

ROOT = Path(__file__).resolve().parent.parent
FRONTEND = ROOT / "frontend"
ASSETS = FRONTEND / "assets"

app = FastAPI(
    title="DineFlow AI API",
    version="1.0.0",
    description="Restaurant billing, order operations, inventory and data-aware business insights.",
)
app.mount("/assets", StaticFiles(directory=str(ASSETS)), name="assets")


# ---------- Shared helpers ----------

def utcnow() -> datetime:
    return datetime.utcnow()


def get_database() -> Any:
    try:
        return get_db()
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


def serialize(value: Any) -> Any:
    if isinstance(value, ObjectId):
        return str(value)
    if isinstance(value, datetime):
        return value.isoformat(timespec="seconds") + ("Z" if value.tzinfo is None else "")
    if isinstance(value, list):
        return [serialize(item) for item in value]
    if isinstance(value, dict):
        result = {}
        for key, item in value.items():
            if key == "_id":
                result["id"] = str(item)
            elif key not in {"password_hash"}:
                result[key] = serialize(item)
        return result
    return value


def object_id(value: str) -> ObjectId:
    if not ObjectId.is_valid(value):
        raise HTTPException(status_code=404, detail="Record not found")
    return ObjectId(value)


def current_user(authorization: str | None = Header(default=None), db: Any = Depends(get_database)) -> dict[str, Any]:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status_code=401, detail="Please sign in to continue")
    payload = decode_access_token(authorization.split(" ", 1)[1].strip())
    if not payload:
        raise HTTPException(status_code=401, detail="Your session expired. Please sign in again.")
    user = db["users"].find_one({"email": payload["sub"].lower()})
    if not user:
        raise HTTPException(status_code=401, detail="Account not found")
    return {"email": user["email"], "name": user.get("name", "Team member"), "role": user.get("role", "staff")}


def require_admin(user: dict[str, Any] = Depends(current_user)) -> dict[str, Any]:
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Administrator access is required")
    return user


def collection_docs(collection: Any, query: dict | None = None, sort: list | None = None, limit: int = 200) -> list[dict]:
    cursor = collection.find(query or {})
    if sort:
        cursor = cursor.sort(sort)
    return [serialize(doc) for doc in cursor.limit(limit)]


def order_window(db: Any, days: int = 1) -> list[dict]:
    since = utcnow() - timedelta(days=days)
    return list(db["orders"].find({"created_at": {"$gte": since}, "status": {"$ne": "cancelled"}}))


def make_invoice_number() -> str:
    return f"DF-{utcnow().strftime('%y%m%d')}-{ObjectId().binary.hex()[-6:].upper()}"


# ---------- Request models ----------
class LoginBody(BaseModel):
    email: str = Field(min_length=3, max_length=180)
    password: str = Field(min_length=1, max_length=200)


class RecipePart(BaseModel):
    inventory_id: str
    quantity: float = Field(gt=0, le=10000)


class MenuBody(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    category: str = Field(min_length=2, max_length=40)
    price: float = Field(gt=0, le=100000)
    description: str = Field(default="", max_length=220)
    icon: str = Field(default="🍽️", max_length=8)
    color: str = Field(default="#E7E8C9", max_length=20)
    available: bool = True
    popular: bool = False
    recipe: list[RecipePart] = Field(default_factory=list, max_length=30)


class MenuPatch(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=80)
    category: str | None = Field(default=None, min_length=2, max_length=40)
    price: float | None = Field(default=None, gt=0, le=100000)
    description: str | None = Field(default=None, max_length=220)
    available: bool | None = None
    popular: bool | None = None


class OrderLine(BaseModel):
    menu_item_id: str
    quantity: int = Field(ge=1, le=30)


class OrderBody(BaseModel):
    items: list[OrderLine] = Field(min_length=1, max_length=40)
    table_number: int | None = Field(default=None, ge=1, le=100)
    customer_name: str = Field(default="Walk-in Guest", max_length=100)
    customer_phone: str = Field(default="", max_length=30)
    discount_percent: float = Field(default=0, ge=0, le=100)
    payment_method: Literal["cash", "upi", "card", "pending"] = "upi"
    notes: str = Field(default="", max_length=300)


class OrderStatusBody(BaseModel):
    status: Literal["new", "preparing", "ready", "served", "cancelled"]


class InventoryBody(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    unit: str = Field(default="pcs", max_length=20)
    quantity: float = Field(ge=0, le=1_000_000)
    low_stock_threshold: float = Field(default=5, ge=0, le=1_000_000)
    unit_cost: float = Field(default=0, ge=0, le=1_000_000)


class RestockBody(BaseModel):
    quantity: float = Field(gt=0, le=1_000_000)
    note: str = Field(default="Stock received", max_length=160)


class CustomerBody(BaseModel):
    name: str = Field(min_length=2, max_length=100)
    phone: str = Field(default="", max_length=30)
    email: str = Field(default="", max_length=180)


class AssistantBody(BaseModel):
    question: str = Field(min_length=2, max_length=500)


# ---------- Public / authentication ----------
@app.get("/", response_class=HTMLResponse, include_in_schema=False)
def home() -> FileResponse:
    return FileResponse(FRONTEND / "index.html")


@app.get("/favicon.svg", include_in_schema=False)
def favicon() -> FileResponse:
    return FileResponse(ASSETS / "favicon.svg", media_type="image/svg+xml")


@app.get("/api/health")
def health(db: Any = Depends(get_database)) -> dict:
    return {
        "ok": True,
        "service": "DineFlow AI",
        "database": database_mode(),
        "database_configured": bool(os.getenv("MONGODB_URI")),
        "timestamp": utcnow().isoformat() + "Z",
    }


@app.post("/api/auth/login")
def login(body: LoginBody, db: Any = Depends(get_database)) -> dict:
    email = body.email.strip().lower()
    user = db["users"].find_one({"email": email})
    if not user or not verify_password(body.password, user.get("password_hash", "")):
        raise HTTPException(status_code=401, detail="Email or password is incorrect")
    token = create_access_token(email, user.get("role", "staff"), user.get("name", "Team member"))
    return {"access_token": token, "token_type": "bearer", "user": {
        "name": user.get("name", "Team member"), "email": email, "role": user.get("role", "staff")
    }}


@app.get("/api/auth/me")
def me(user: dict = Depends(current_user)) -> dict:
    return {"user": user}


# ---------- Dashboard and analytics ----------
@app.get("/api/dashboard")
def dashboard(db: Any = Depends(get_database), user: dict = Depends(current_user)) -> dict:
    today = utcnow().replace(hour=0, minute=0, second=0, microsecond=0)
    orders_today = list(db["orders"].find({"created_at": {"$gte": today}, "status": {"$ne": "cancelled"}}))
    paid_today = [o for o in orders_today if o.get("payment_status") == "paid"]
    total_sales = round(sum(float(o.get("total", 0)) for o in paid_today), 2)
    active_orders = db["orders"].count_documents({"status": {"$in": ["new", "preparing", "ready"]}})
    low_stock = [item for item in db["inventory"].find({}) if float(item.get("quantity", 0)) <= float(item.get("low_stock_threshold", 0))]
    recent = list(db["orders"].find({}).sort("created_at", -1).limit(6))

    # Last seven calendar days, in UTC, for a compact revenue chart.
    chart = []
    for offset in range(6, -1, -1):
        day_start = today - timedelta(days=offset)
        day_end = day_start + timedelta(days=1)
        day_orders = db["orders"].find({
            "created_at": {"$gte": day_start, "$lt": day_end},
            "payment_status": "paid", "status": {"$ne": "cancelled"},
        })
        value = round(sum(float(x.get("total", 0)) for x in day_orders), 2)
        chart.append({"date": day_start.strftime("%a"), "full_date": day_start.strftime("%d %b"), "revenue": value})

    counts: dict[str, int] = {}
    for order in db["orders"].find({"created_at": {"$gte": today - timedelta(days=30)}, "status": {"$ne": "cancelled"}}):
        for item in order.get("items", []):
            name = item.get("name", "Menu item")
            counts[name] = counts.get(name, 0) + int(item.get("quantity", 0))
    top_items = [{"name": name, "quantity": quantity} for name, quantity in sorted(counts.items(), key=lambda item: item[1], reverse=True)[:5]]

    return {
        "metrics": {
            "sales_today": total_sales,
            "orders_today": len(orders_today),
            "average_order": round(total_sales / max(len(paid_today), 1), 2),
            "active_orders": active_orders,
            "low_stock_count": len(low_stock),
            "paid_orders_today": len(paid_today),
        },
        "chart": chart,
        "top_items": top_items,
        "low_stock": [serialize(x) for x in low_stock[:5]],
        "recent_orders": [serialize(x) for x in recent],
        "restaurant": os.getenv("RESTAURANT_NAME", "The Lime & Ladle"),
        "tax_rate": float(os.getenv("DEFAULT_TAX_RATE", "5")),
        "database_mode": database_mode(),
        "ai_mode": "openai" if os.getenv("OPENAI_API_KEY") else "smart-insights",
    }


@app.get("/api/analytics")
def analytics(
    days: int = Query(default=7, ge=7, le=90),
    db: Any = Depends(get_database),
    user: dict = Depends(current_user),
) -> dict:
    start = utcnow() - timedelta(days=days - 1)
    orders = list(db["orders"].find({"created_at": {"$gte": start}, "status": {"$ne": "cancelled"}}))
    paid_orders = [o for o in orders if o.get("payment_status") == "paid"]
    sales = round(sum(float(o.get("total", 0)) for o in paid_orders), 2)
    methods: dict[str, float] = {}
    categories: dict[str, float] = {}
    hourly: dict[int, int] = {}
    for order in paid_orders:
        method = str(order.get("payment_method", "other")).upper()
        methods[method] = methods.get(method, 0) + float(order.get("total", 0))
        created = order.get("created_at")
        if isinstance(created, datetime):
            hourly[created.hour] = hourly.get(created.hour, 0) + 1
        for line in order.get("items", []):
            category = line.get("category", "Other")
            categories[category] = categories.get(category, 0) + float(line.get("line_total", 0))
    daily = []
    base = utcnow().replace(hour=0, minute=0, second=0, microsecond=0)
    for offset in range(days - 1, -1, -1):
        day = base - timedelta(days=offset)
        amount = sum(float(o.get("total", 0)) for o in paid_orders if isinstance(o.get("created_at"), datetime) and o["created_at"].date() == day.date())
        daily.append({"date": day.strftime("%d %b"), "revenue": round(amount, 2)})
    return {
        "summary": {"revenue": sales, "orders": len(orders), "average_order": round(sales / max(len(paid_orders), 1), 2), "paid_orders": len(paid_orders)},
        "daily": daily,
        "payment_methods": [{"name": k, "value": round(v, 2)} for k, v in sorted(methods.items())],
        "categories": [{"name": k, "value": round(v, 2)} for k, v in sorted(categories.items(), key=lambda x: x[1], reverse=True)],
        "peak_hour": max(hourly, key=hourly.get) if hourly else None,
    }


@app.get("/api/reports/sales.csv")
def sales_csv(db: Any = Depends(get_database), user: dict = Depends(require_admin)) -> Response:
    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(["Invoice", "Date", "Customer", "Table", "Subtotal", "Discount", "Tax", "Total", "Payment", "Status"])
    for order in db["orders"].find({}).sort("created_at", -1).limit(1000):
        writer.writerow([
            order.get("invoice_number", ""), order.get("created_at", ""), order.get("customer_name", ""),
            order.get("table_number", ""), order.get("subtotal", 0), order.get("discount_amount", 0),
            order.get("tax_amount", 0), order.get("total", 0), order.get("payment_method", ""), order.get("status", ""),
        ])
    return Response(output.getvalue(), media_type="text/csv", headers={"Content-Disposition": "attachment; filename=dineflow-sales.csv"})


# ---------- Menu ----------
@app.get("/api/menu")
def list_menu(db: Any = Depends(get_database), user: dict = Depends(current_user)) -> dict:
    items = collection_docs(db["menu_items"], sort=[("category", 1), ("name", 1)])
    categories = sorted({item.get("category", "Other") for item in items})
    return {"items": items, "categories": categories}


@app.post("/api/menu")
def create_menu(body: MenuBody, db: Any = Depends(get_database), user: dict = Depends(require_admin)) -> dict:
    if db["menu_items"].find_one({"name": {"$regex": f"^{body.name.strip()}$", "$options": "i"}}):
        raise HTTPException(status_code=409, detail="A menu item with this name already exists")
    data = body.model_dump()
    data["name"] = data["name"].strip()
    data["category"] = data["category"].strip()
    recipe = data.get("recipe", [])
    for part in recipe:
        inventory_id = part["inventory_id"]
        inventory_doc = db["inventory"].find_one({"_id": object_id(inventory_id)})
        if not inventory_doc:
            raise HTTPException(status_code=404, detail="A recipe ingredient could not be found")
    data["recipe"] = recipe
    data["created_at"] = utcnow()
    result = db["menu_items"].insert_one(data)
    return {"item": serialize(db["menu_items"].find_one({"_id": result.inserted_id}))}


@app.patch("/api/menu/{item_id}")
def update_menu(item_id: str, body: MenuPatch, db: Any = Depends(get_database), user: dict = Depends(require_admin)) -> dict:
    updates = {k: v for k, v in body.model_dump(exclude_unset=True).items() if v is not None}
    if not updates:
        raise HTTPException(status_code=400, detail="No changes were supplied")
    result = db["menu_items"].update_one({"_id": object_id(item_id)}, {"$set": updates})
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Menu item not found")
    return {"item": serialize(db["menu_items"].find_one({"_id": ObjectId(item_id)}))}


@app.delete("/api/menu/{item_id}")
def delete_menu(item_id: str, db: Any = Depends(get_database), user: dict = Depends(require_admin)) -> dict:
    result = db["menu_items"].delete_one({"_id": object_id(item_id)})
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Menu item not found")
    return {"ok": True}


# ---------- Orders / billing ----------
@app.get("/api/orders")
def list_orders(
    status: str | None = None,
    limit: int = Query(default=100, ge=1, le=300),
    db: Any = Depends(get_database),
    user: dict = Depends(current_user),
) -> dict:
    query = {"status": status} if status and status != "all" else {}
    return {"orders": collection_docs(db["orders"], query, sort=[("created_at", -1)], limit=limit)}


@app.post("/api/orders")
def create_order(body: OrderBody, db: Any = Depends(get_database), user: dict = Depends(current_user)) -> dict:
    # Resolve all items from the database; never trust browser-supplied prices.
    menu_ids = [object_id(line.menu_item_id) for line in body.items]
    menu_docs = list(db["menu_items"].find({"_id": {"$in": menu_ids}, "available": True}))
    by_id = {str(doc["_id"]): doc for doc in menu_docs}
    if len(by_id) != len(set(body_line.menu_item_id for body_line in body.items)):
        raise HTTPException(status_code=400, detail="One or more menu items are unavailable")

    lines = []
    subtotal = 0.0
    required_stock: dict[str, float] = {}
    for requested in body.items:
        item = by_id[requested.menu_item_id]
        line_total = round(float(item["price"]) * requested.quantity, 2)
        subtotal += line_total
        lines.append({
            "menu_item_id": str(item["_id"]), "name": item["name"], "category": item.get("category", "Other"),
            "price": float(item["price"]), "quantity": requested.quantity, "line_total": line_total,
        })
        for ingredient in item.get("recipe", []):
            inventory_id = ingredient.get("inventory_id")
            required_stock[inventory_id] = required_stock.get(inventory_id, 0) + float(ingredient.get("quantity", 0)) * requested.quantity

    # Validate the table and every ingredient before changing stock.
    table = db["tables"].find_one({"number": body.table_number}) if body.table_number else None
    if body.table_number and not table:
        raise HTTPException(status_code=404, detail="Selected table does not exist")
    if table and table.get("status") == "reserved":
        raise HTTPException(status_code=409, detail="This table is reserved. Choose an available table.")

    stock_docs: dict[str, dict] = {}
    for inventory_id, amount in required_stock.items():
        doc = db["inventory"].find_one({"_id": object_id(inventory_id)})
        if not doc:
            continue
        if float(doc.get("quantity", 0)) < amount:
            raise HTTPException(status_code=409, detail=f"Not enough {doc.get('name', 'ingredient')} in stock")
        stock_docs[inventory_id] = doc

    subtotal = round(subtotal, 2)
    discount_amount = round(subtotal * body.discount_percent / 100, 2)
    taxable = max(0, subtotal - discount_amount)
    tax_rate = float(os.getenv("DEFAULT_TAX_RATE", "5"))
    tax_amount = round(taxable * tax_rate / 100, 2)
    total = round(taxable + tax_amount, 2)
    created = utcnow()
    stock_usage = []
    for inventory_id, amount in required_stock.items():
        if inventory_id not in stock_docs:
            continue
        before = float(stock_docs[inventory_id].get("quantity", 0))
        after = round(before - amount, 3)
        db["inventory"].update_one({"_id": ObjectId(inventory_id)}, {"$set": {"quantity": after, "updated_at": created}})
        usage = {"inventory_id": inventory_id, "quantity": amount}
        stock_usage.append(usage)
        db["stock_movements"].insert_one({"inventory_id": inventory_id, "item_name": stock_docs[inventory_id]["name"], "change": -amount, "reason": "Order consumption", "created_at": created})

    if table and table.get("status") == "occupied":
        # Multiple courses can be added to a table; the table remains occupied.
        pass

    order = {
        "invoice_number": make_invoice_number(),
        "customer_name": body.customer_name.strip() or "Walk-in Guest",
        "customer_phone": body.customer_phone.strip(),
        "table_number": body.table_number,
        "items": lines, "subtotal": subtotal,
        "discount_percent": body.discount_percent, "discount_amount": discount_amount,
        "tax_rate": tax_rate, "tax_amount": tax_amount, "total": total,
        "payment_method": body.payment_method,
        "payment_status": "pending" if body.payment_method == "pending" else "paid",
        "status": "new", "notes": body.notes.strip(),
        "stock_deducted": bool(stock_usage), "stock_reversed": False, "stock_usage": stock_usage,
        "created_by": user["email"], "created_at": created, "updated_at": created,
    }
    result = db["orders"].insert_one(order)
    if table:
        db["tables"].update_one({"_id": table["_id"]}, {"$set": {"status": "occupied", "current_order_id": str(result.inserted_id)}})
    if body.customer_name.strip() and body.customer_name.strip().lower() != "walk-in guest":
        db["customers"].update_one(
            {"name": {"$regex": f"^{body.customer_name.strip()}$", "$options": "i"}},
            {"$inc": {"visits": 1, "total_spend": total if body.payment_method != "pending" else 0}, "$set": {"phone": body.customer_phone.strip(), "last_visit": created}},
            upsert=True,
        )
    saved = db["orders"].find_one({"_id": result.inserted_id})
    return {"order": serialize(saved), "message": "Order created and added to the kitchen queue"}


@app.patch("/api/orders/{order_id}/status")
def update_order_status(order_id: str, body: OrderStatusBody, db: Any = Depends(get_database), user: dict = Depends(current_user)) -> dict:
    oid = object_id(order_id)
    order = db["orders"].find_one({"_id": oid})
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")
    now = utcnow()
    if body.status == "cancelled" and order.get("stock_deducted") and not order.get("stock_reversed"):
        for usage in order.get("stock_usage", []):
            inventory_id = usage.get("inventory_id")
            if ObjectId.is_valid(inventory_id):
                db["inventory"].update_one({"_id": ObjectId(inventory_id)}, {"$inc": {"quantity": float(usage.get("quantity", 0))}, "$set": {"updated_at": now}})
                db["stock_movements"].insert_one({"inventory_id": inventory_id, "change": float(usage.get("quantity", 0)), "reason": f"Restored from cancelled {order.get('invoice_number', 'order')}", "created_at": now})
        db["orders"].update_one({"_id": oid}, {"$set": {"stock_reversed": True}})
    db["orders"].update_one({"_id": oid}, {"$set": {"status": body.status, "updated_at": now}})
    if order.get("table_number") and body.status in {"served", "cancelled"}:
        db["tables"].update_one({"number": order["table_number"], "current_order_id": str(oid)}, {"$set": {"status": "available", "current_order_id": None}})
    return {"order": serialize(db["orders"].find_one({"_id": oid}))}


# ---------- Tables ----------
@app.get("/api/tables")
def list_tables(db: Any = Depends(get_database), user: dict = Depends(current_user)) -> dict:
    return {"tables": collection_docs(db["tables"], sort=[("number", 1)], limit=100)}


@app.patch("/api/tables/{table_id}")
def update_table(table_id: str, status: Literal["available", "reserved"] = Query(...), db: Any = Depends(get_database), user: dict = Depends(current_user)) -> dict:
    oid = object_id(table_id)
    result = db["tables"].update_one({"_id": oid, "status": {"$ne": "occupied"}}, {"$set": {"status": status}})
    if not result.matched_count:
        raise HTTPException(status_code=409, detail="Table is occupied or could not be found")
    return {"table": serialize(db["tables"].find_one({"_id": oid}))}


# ---------- Inventory ----------
@app.get("/api/inventory")
def list_inventory(db: Any = Depends(get_database), user: dict = Depends(current_user)) -> dict:
    items = collection_docs(db["inventory"], sort=[("name", 1)], limit=500)
    for item in items:
        item["is_low"] = float(item.get("quantity", 0)) <= float(item.get("low_stock_threshold", 0))
        item["stock_value"] = round(float(item.get("quantity", 0)) * float(item.get("unit_cost", 0)), 2)
    return {"items": items, "low_stock_count": sum(1 for x in items if x["is_low"])}


@app.post("/api/inventory")
def create_inventory(body: InventoryBody, db: Any = Depends(get_database), user: dict = Depends(require_admin)) -> dict:
    if db["inventory"].find_one({"name": {"$regex": f"^{body.name.strip()}$", "$options": "i"}}):
        raise HTTPException(status_code=409, detail="An inventory item with this name already exists")
    data = body.model_dump()
    data["name"] = data["name"].strip()
    data["updated_at"] = utcnow()
    result = db["inventory"].insert_one(data)
    return {"item": serialize(db["inventory"].find_one({"_id": result.inserted_id}))}


@app.post("/api/inventory/{item_id}/restock")
def restock_inventory(item_id: str, body: RestockBody, db: Any = Depends(get_database), user: dict = Depends(current_user)) -> dict:
    oid = object_id(item_id)
    result = db["inventory"].update_one({"_id": oid}, {"$inc": {"quantity": body.quantity}, "$set": {"updated_at": utcnow()}})
    if not result.matched_count:
        raise HTTPException(status_code=404, detail="Inventory item not found")
    item = db["inventory"].find_one({"_id": oid})
    db["stock_movements"].insert_one({"inventory_id": item_id, "item_name": item["name"], "change": body.quantity, "reason": body.note, "created_at": utcnow()})
    return {"item": serialize(item)}


# ---------- Customers ----------
@app.get("/api/customers")
def list_customers(db: Any = Depends(get_database), user: dict = Depends(current_user)) -> dict:
    return {"customers": collection_docs(db["customers"], sort=[("total_spend", -1)], limit=500)}


@app.post("/api/customers")
def create_customer(body: CustomerBody, db: Any = Depends(get_database), user: dict = Depends(current_user)) -> dict:
    if body.phone and db["customers"].find_one({"phone": body.phone}):
        raise HTTPException(status_code=409, detail="A customer with this phone number already exists")
    result = db["customers"].insert_one({**body.model_dump(), "visits": 0, "total_spend": 0, "created_at": utcnow()})
    return {"customer": serialize(db["customers"].find_one({"_id": result.inserted_id}))}


# ---------- Data-aware assistant ----------
def assistant_context(db: Any) -> dict[str, Any]:
    since = utcnow() - timedelta(days=30)
    orders = list(db["orders"].find({"created_at": {"$gte": since}, "status": {"$ne": "cancelled"}}))
    paid = [o for o in orders if o.get("payment_status") == "paid"]
    revenue = round(sum(float(o.get("total", 0)) for o in paid), 2)
    item_counts: dict[str, int] = {}
    category_sales: dict[str, float] = {}
    for order in paid:
        for line in order.get("items", []):
            item_counts[line["name"]] = item_counts.get(line["name"], 0) + int(line.get("quantity", 0))
            category = line.get("category", "Other")
            category_sales[category] = category_sales.get(category, 0) + float(line.get("line_total", 0))
    low_stock = [x for x in db["inventory"].find({}) if float(x.get("quantity", 0)) <= float(x.get("low_stock_threshold", 0))]
    return {
        "period": "last 30 days",
        "revenue": revenue,
        "paid_orders": len(paid),
        "average_order_value": round(revenue / max(len(paid), 1), 2),
        "best_selling_items": sorted([{"name": k, "quantity": v} for k, v in item_counts.items()], key=lambda x: x["quantity"], reverse=True)[:5],
        "category_sales": sorted([{"category": k, "sales": round(v, 2)} for k, v in category_sales.items()], key=lambda x: x["sales"], reverse=True),
        "low_stock_items": [{"name": x["name"], "quantity": x.get("quantity", 0), "unit": x.get("unit", ""), "threshold": x.get("low_stock_threshold", 0)} for x in low_stock],
    }


def local_answer(question: str, context: dict[str, Any]) -> str:
    q = question.lower()
    best = context["best_selling_items"]
    low = context["low_stock_items"]
    categories = context["category_sales"]
    if any(word in q for word in ["low stock", "stock", "inventory", "reorder", "ingredient"]):
        if not low:
            return "Stock Guard check: no ingredients are currently below their configured reorder thresholds. Keep reviewing stock after busy service periods."
        names = ", ".join(f"{x['name']} ({x['quantity']} {x['unit']} left; threshold {x['threshold']})" for x in low[:5])
        return f"Stock Guard found {len(low)} ingredient(s) at or below their reorder threshold: {names}. Review these before the next purchasing cycle."
    if any(word in q for word in ["top", "best", "popular", "selling"]):
        if not best:
            return "There is not enough paid-order history yet to identify a best seller. Create a few orders and ask again."
        return "Your top-selling items over the last 30 days are " + "; ".join(f"{x['name']} ({x['quantity']} sold)" for x in best[:3]) + ". Consider keeping these items prominent on the menu."
    if any(word in q for word in ["category", "which section", "food type"]):
        if not categories:
            return "There is not enough sales history to compare menu categories yet."
        return f"Your strongest category by recorded sales is {categories[0]['category']} at ₹{categories[0]['sales']:,.0f}. The next category is {categories[1]['category']} at ₹{categories[1]['sales']:,.0f}." if len(categories) > 1 else f"Your leading category is {categories[0]['category']} at ₹{categories[0]['sales']:,.0f}."
    if any(word in q for word in ["revenue", "sales", "earning", "made", "turnover"]):
        return f"Across the last 30 days, the database records ₹{context['revenue']:,.2f} in paid sales from {context['paid_orders']} paid orders. Average paid order value is ₹{context['average_order_value']:,.2f}. These figures are calculated from stored orders, excluding cancelled and unpaid orders."
    return (
        f"Here is your 30-day snapshot: ₹{context['revenue']:,.2f} paid sales across {context['paid_orders']} paid orders, "
        f"with an average order value of ₹{context['average_order_value']:,.2f}. "
        f"Your strongest seller is {best[0]['name']} ({best[0]['quantity']} sold). "
        f"There are {len(low)} ingredient(s) at or below their reorder threshold. Ask me about revenue, top sellers, categories or stock."
    )


def openai_answer(question: str, context: dict[str, Any]) -> str | None:
    api_key = os.getenv("OPENAI_API_KEY", "").strip()
    if not api_key:
        return None
    model = os.getenv("OPENAI_MODEL", "gpt-4o-mini")
    payload = {
        "model": model,
        "temperature": 0.2,
        "max_tokens": 280,
        "messages": [
            {"role": "system", "content": "You are DineFlow's restaurant operations analyst. Use only the supplied JSON business data. Never invent figures, dates, costs, stock or trends. If the data does not answer a question, say what is missing. Give concise, practical recommendations and clearly state the 30-day period when relevant."},
            {"role": "user", "content": f"Business data: {json.dumps(context, ensure_ascii=False)}\nQuestion: {question}"},
        ],
    }
    request = urllib.request.Request(
        "https://api.openai.com/v1/chat/completions",
        data=json.dumps(payload).encode("utf-8"),
        headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=12) as response:
            result = json.loads(response.read().decode("utf-8"))
        return result["choices"][0]["message"]["content"].strip()
    except (urllib.error.URLError, TimeoutError, KeyError, IndexError, json.JSONDecodeError):
        return None


@app.post("/api/assistant")
def ask_assistant(body: AssistantBody, db: Any = Depends(get_database), user: dict = Depends(current_user)) -> dict:
    context = assistant_context(db)
    answer = openai_answer(body.question, context)
    mode = "openai" if answer else "smart-insights"
    if not answer:
        answer = local_answer(body.question, context)
    return {"answer": answer, "mode": mode, "based_on": "Live MongoDB order and inventory records", "context": context}

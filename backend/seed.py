"""Creates realistic, clearly-labelled demo data on a fresh database."""
from __future__ import annotations

import os
from datetime import datetime, timedelta
from typing import Any

from .security import hash_password


def utcnow() -> datetime:
    return datetime.utcnow()


def seed_database(db: Any) -> None:
    if os.getenv("SEED_DEMO_DATA", "true").lower() not in {"1", "true", "yes"}:
        return

    users = db["users"]
    email = os.getenv("DEMO_ADMIN_EMAIL", "admin@dineflow.demo").strip().lower()
    password = os.getenv("DEMO_ADMIN_PASSWORD", "DineFlow@2026!")
    if os.getenv("VERCEL") == "1" and not os.getenv("DEMO_ADMIN_PASSWORD", "").strip():
        raise RuntimeError("DEMO_ADMIN_PASSWORD must be configured in the Vercel project environment.")
    if not users.find_one({"email": email}):
        users.insert_one({
            "name": "Sarang Patil",
            "email": email,
            "role": "admin",
            "password_hash": hash_password(password),
            "created_at": utcnow(),
        })

    if db["settings"].find_one({"key": "dineflow_seed_v1"}):
        return

    now = utcnow()
    inventory_rows = [
        ("Paneer", "kg", 8.5, 2.0, 340),
        ("Tomatoes", "kg", 14.0, 4.0, 42),
        ("Onions", "kg", 18.0, 5.0, 34),
        ("Basmati Rice", "kg", 22.0, 5.0, 115),
        ("Fresh Cream", "litre", 1.2, 1.5, 210),
        ("Burger Buns", "pcs", 36, 12, 18),
        ("Potatoes", "kg", 12.0, 3.0, 31),
        ("Mozzarella", "kg", 3.2, 1.0, 520),
        ("Chicken", "kg", 7.0, 2.0, 290),
        ("Coffee Beans", "kg", 0.6, 0.8, 760),
        ("Lettuce", "kg", 0.5, 0.7, 95),
        ("Cooking Oil", "litre", 9.0, 2.0, 155),
    ]
    inventory_docs = []
    for name, unit, quantity, threshold, unit_cost in inventory_rows:
        inventory_docs.append({
            "name": name, "unit": unit, "quantity": quantity,
            "low_stock_threshold": threshold, "unit_cost": unit_cost,
            "updated_at": now,
        })
    inventory_result = db["inventory"].insert_many(inventory_docs)
    inv = {doc["name"]: str(oid) for doc, oid in zip(inventory_docs, inventory_result.inserted_ids)}

    menu_rows = [
        ("Smoky Paneer Tikka", "Starters", 289, "Charred paneer, mint yoghurt, pickled onion", "🌶️", "#F6D7C8", [("Paneer", .18), ("Onions", .05), ("Tomatoes", .08)]),
        ("Crispy Lotus Bites", "Starters", 249, "Crisp lotus stem, sesame chilli glaze", "🥢", "#E7E8C9", [("Cooking Oil", .03)]),
        ("Loaded Masala Fries", "Starters", 189, "Golden fries, house masala, herb aioli", "🍟", "#F7E4B6", [("Potatoes", .22), ("Cooking Oil", .04)]),
        ("Garden Harvest Salad", "Starters", 219, "Greens, tomato, crunchy seeds, citrus", "🥗", "#DDEBDD", [("Lettuce", .12), ("Tomatoes", .08)]),
        ("Truffle Mushroom Pizza", "Mains", 429, "Wild mushroom, mozzarella, thyme", "🍕", "#F4D9CA", [("Mozzarella", .15), ("Onions", .04)]),
        ("Butter Paneer Bowl", "Mains", 349, "Silky tomato gravy, paneer, steamed rice", "🍛", "#F4D8B0", [("Paneer", .16), ("Tomatoes", .12), ("Fresh Cream", .06), ("Basmati Rice", .10)]),
        ("Smash House Burger", "Mains", 379, "Double patty, lettuce, house sauce", "🍔", "#E9D6BF", [("Burger Buns", 1), ("Lettuce", .05), ("Onions", .04)]),
        ("Charcoal Chicken Bowl", "Mains", 399, "Grilled chicken, herbed rice, greens", "🍗", "#EBCFC0", [("Chicken", .18), ("Basmati Rice", .12), ("Lettuce", .04)]),
        ("Saffron Biryani", "Mains", 369, "Dum-style rice, aromatic spices, raita", "🍚", "#F2E3B8", [("Basmati Rice", .18), ("Onions", .06), ("Fresh Cream", .02)]),
        ("Rose & Pistachio Kulfi", "Desserts", 159, "Slow-set kulfi, rose, crushed pistachio", "🍨", "#E9D9E9", [("Fresh Cream", .04)]),
        ("Dark Chocolate Torte", "Desserts", 199, "Rich cocoa, soft centre, sea salt", "🍰", "#D9C6BC", [("Fresh Cream", .03)]),
        ("Cold Brew Tonic", "Drinks", 169, "Slow-steep coffee, citrus tonic", "🧊", "#D2E5E2", [("Coffee Beans", .025)]),
        ("Mango Basil Cooler", "Drinks", 149, "Mango, fresh basil, sparkling water", "🥭", "#F4E3A7", []),
        ("House Filter Coffee", "Drinks", 119, "Freshly pulled, served with a little warmth", "☕", "#E5D8C8", [("Coffee Beans", .02), ("Fresh Cream", .02)]),
    ]
    menu_docs = []
    for idx, (name, category, price, description, icon, color, recipe) in enumerate(menu_rows):
        menu_docs.append({
            "name": name, "category": category, "price": price,
            "description": description, "icon": icon, "color": color,
            "available": True, "popular": idx in {0, 5, 8, 11},
            "recipe": [{"inventory_id": inv[ingredient], "quantity": amount} for ingredient, amount in recipe],
            "created_at": now,
        })
    menu_result = db["menu_items"].insert_many(menu_docs)
    menu_ids = [str(x) for x in menu_result.inserted_ids]
    menu_lookup = {doc["name"]: str(oid) for doc, oid in zip(menu_docs, menu_result.inserted_ids)}

    table_docs = []
    for number in range(1, 13):
        table_docs.append({
            "number": number,
            "seats": 2 if number in {1, 2, 3, 4} else (4 if number in {5, 6, 7, 8, 9, 10} else 6),
            "status": "available",
            "zone": "Patio" if number >= 11 else ("Window" if number <= 4 else "Main hall"),
            "current_order_id": None,
        })
    db["tables"].insert_many(table_docs)

    customer_docs = [
        {"name": name, "phone": phone, "visits": visits, "total_spend": spend, "created_at": now - timedelta(days=visits * 2)}
        for name, phone, visits, spend in [
            ("Aarav Mehta", "+91 98765 10001", 12, 8420),
            ("Isha Kulkarni", "+91 98765 10002", 8, 5260),
            ("Rohan Shah", "+91 98765 10003", 5, 3180),
            ("Mira Joshi", "+91 98765 10004", 4, 2740),
            ("Kabir Nair", "+91 98765 10005", 3, 1920),
            ("Anaya Deshmukh", "+91 98765 10006", 2, 1460),
        ]
    ]
    db["customers"].insert_many(customer_docs)

    # Historical sample orders are marked as demo data and never deduct stock.
    sample_orders = [
        ("Aarav Mehta", "Smoky Paneer Tikka", 2, 289, 1, "UPI", 18, 20),
        ("Isha Kulkarni", "Butter Paneer Bowl", 2, 349, 2, "Card", 16, 19),
        ("Rohan Shah", "Truffle Mushroom Pizza", 1, 429, 3, "UPI", 14, 18),
        ("Mira Joshi", "Cold Brew Tonic", 3, 169, 4, "Cash", 12, 17),
        ("Kabir Nair", "Saffron Biryani", 2, 369, 5, "UPI", 10, 20),
        ("Anaya Deshmukh", "Smash House Burger", 1, 379, 6, "Card", 9, 19),
        ("Aarav Mehta", "Loaded Masala Fries", 2, 189, 7, "UPI", 8, 18),
        ("Isha Kulkarni", "Mango Basil Cooler", 2, 149, 8, "Cash", 6, 20),
        ("Rohan Shah", "Butter Paneer Bowl", 1, 349, 9, "UPI", 5, 19),
        ("Mira Joshi", "Dark Chocolate Torte", 2, 199, 10, "Card", 4, 18),
        ("Kabir Nair", "Charcoal Chicken Bowl", 1, 399, 11, "UPI", 3, 20),
        ("Aarav Mehta", "House Filter Coffee", 2, 119, 12, "Cash", 2, 17),
        ("Isha Kulkarni", "Smoky Paneer Tikka", 1, 289, 1, "UPI", 1, 19),
        ("Mira Joshi", "Truffle Mushroom Pizza", 1, 429, 2, "Card", 0, 20),
        ("Rohan Shah", "Cold Brew Tonic", 2, 169, 3, "UPI", 0, 18),
        ("Kabir Nair", "Saffron Biryani", 1, 369, 4, "Cash", 0, 19),
    ]
    order_docs = []
    for index, (customer, item_name, quantity, price, table_no, method, days_ago, hour) in enumerate(sample_orders):
        subtotal = quantity * price
        tax = round(subtotal * 0.05, 2)
        created = (now - timedelta(days=days_ago)).replace(hour=hour, minute=(index * 7) % 60, second=0, microsecond=0)
        order_docs.append({
            "invoice_number": f"DF-DEMO-{created.strftime('%m%d')}-{index + 1:03d}",
            "customer_name": customer,
            "table_number": table_no,
            "items": [{"menu_item_id": menu_lookup[item_name], "name": item_name, "category": next(x[1] for x in menu_rows if x[0] == item_name), "price": price, "quantity": quantity, "line_total": subtotal}],
            "subtotal": subtotal, "discount_amount": 0, "tax_rate": 5, "tax_amount": tax,
            "total": round(subtotal + tax, 2), "payment_method": method.lower(),
            "payment_status": "paid",
            "status": ("preparing" if index == 14 else ("ready" if index == 15 else "served")),
            "stock_deducted": False,
            "is_demo": True, "created_at": created, "updated_at": created,
        })
    order_result = db["orders"].insert_many(order_docs)
    for order_doc, order_id in zip(order_docs, order_result.inserted_ids):
        if order_doc.get("status") in {"new", "preparing", "ready"} and order_doc.get("table_number"):
            db["tables"].update_one(
                {"number": order_doc["table_number"]},
                {"$set": {"status": "occupied", "current_order_id": str(order_id)}},
            )

    db["settings"].insert_one({"key": "dineflow_seed_v1", "created_at": now, "description": "Initial DineFlow demo data"})

# DineFlow AI — Restaurant Billing & Operations

**A distinctive, working restaurant POS and operations demo** built for the GURU AI TECHNOLOGIES technical assessment.

- **Frontend:** HTML5, CSS3, vanilla JavaScript
- **Backend:** Python + FastAPI
- **Database:** MongoDB Atlas (PyMongo)
- **Deployment:** Vercel
- **Optional AI:** OpenAI API for data-grounded natural-language responses. Without an API key, the assistant uses deterministic insights from the live order and inventory records.

## 1. What is included

| Module | Working capability |
|---|---|
| Overview | Revenue metrics, recent bills, seven-day chart, best sellers and low-stock watch |
| POS & Billing | Search menu, categories, cart quantity controls, table/customer details, discount, tax calculation, invoice creation and print-ready receipt |
| Orders & Kitchen | New → Preparing → Ready → Served workflow; cancellation restores recipe-linked stock |
| Floor & Tables | Available, occupied and reserved table states |
| Menu Studio | Add menu items and show/hide items from the POS |
| Inventory | Ingredient levels, reorder thresholds, restocking and automatic recipe-based stock deduction |
| Customers | Guest book, visit count and spend tracking |
| Insights & AI | Seven-day revenue, category/payment analysis, CSV export and data-aware business assistant |
| Authentication | Signed bearer sessions, PBKDF2 password hashes and admin-only management actions |

### Differentiators

1. **Recipe-aware stock movement:** menu items can reference ingredients. Creating an order deducts the relevant ingredient quantities; cancelling the order restores them.
2. **Kitchen handoff:** orders move through a visible operational board instead of ending at a payment screen.
3. **Grounded AI assistant:** answers are calculated from stored sales and inventory records. Add an `OPENAI_API_KEY` to enable LLM-written explanations; the key stays on the server.
4. **Distinctive design:** Midnight Teal, Electric Lime, Coral, Warm Ivory and Sage palette rather than a conventional blue/purple admin template.

## 2. Run locally (Windows PowerShell)

Use Python 3.11 or 3.12.

```powershell
cd path\to\DineFlow_AI
py -3.12 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install -r requirements.txt
Copy-Item .env.example .env
```

Open `.env` and fill in your MongoDB Atlas connection string. You can leave `MONGODB_URI` blank for a temporary local preview. The preview uses an in-memory MongoDB-compatible store; its changes are not persistent and should not be used for the final evaluation deployment.

Then start the application:

```powershell
python -m uvicorn index:app --reload --env-file .env
```

Open **http://127.0.0.1:8000**. Interactive API documentation is at **http://127.0.0.1:8000/docs**.

If PowerShell blocks activation, run this once in the current terminal and activate again:

```powershell
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
.\.venv\Scripts\Activate.ps1
```

## 3. Configure MongoDB Atlas

1. Create a free/shared cluster in MongoDB Atlas.
2. Create a database user with a strong password. Give it read/write access to the `dineflow_ai` database (or the database name you select).
3. In **Connect → Drivers**, copy the Python connection string. Replace the username, password and cluster placeholders. URL-encode special characters in the password.
4. In **Network Access**, allow the network from which your app connects. For a quick assessment demo, Atlas may require a broad allow-list entry such as `0.0.0.0/0`; only use that with a dedicated least-privilege database user and a strong password. Prefer a restricted/static egress IP option where your hosting plan supports it.
5. Add the URI to `.env`:

```env
MONGODB_URI=mongodb+srv://DB_USER:DB_PASSWORD@YOUR_CLUSTER.mongodb.net/?retryWrites=true&w=majority&appName=DineFlowAI
MONGODB_DB=dineflow_ai
```

On the first request, the app creates the required collections, indexes and labelled demo data if they are not already present. Existing records are not overwritten when the seed marker is present.

## 4. Demo login

When no demo-specific environment variables are supplied, the seeded demo administrator is:

- **Email:** `admin@dineflow.demo`
- **Password:** `DineFlow@2026!`

For a deployment, set your own `DEMO_ADMIN_EMAIL` and `DEMO_ADMIN_PASSWORD` in Vercel before the first database seed. The password is hashed before storage. Keep `SEED_DEMO_DATA=true` for the first setup so the demo account and sample restaurant records are created.

> The built-in demo credentials are intended for evaluation only. Change them before sharing a public deployment. Change `SECRET_KEY` to a long, random value as well.

## 5. Deploy to Vercel

This project exports a FastAPI `app` from the root `index.py` entrypoint and serves the HTML/CSS/JavaScript from the same application origin.

1. Push the complete `DineFlow_AI` folder to a new GitHub repository.
2. In Vercel, choose **Add New → Project** and import that repository.
3. Keep the project root at the repository root. Vercel should detect the FastAPI/Python application from `index.py` and install Python dependencies from `pyproject.toml` / `requirements.txt`.
4. In **Project → Settings → Environment Variables**, add:

| Name | Value |
|---|---|
| `MONGODB_URI` | Your MongoDB Atlas connection string |
| `MONGODB_DB` | `dineflow_ai` |
| `SECRET_KEY` | A long random secret, not this example text |
| `DEMO_ADMIN_EMAIL` | The evaluator login email you choose |
| `DEMO_ADMIN_PASSWORD` | A strong evaluator demo password |
| `SEED_DEMO_DATA` | `true` for initial setup |
| `RESTAURANT_NAME` | `The Lime & Ladle` or your demo restaurant name |
| `DEFAULT_TAX_RATE` | `5` (editable demo default) |

Optional:

| Name | Value |
|---|---|
| `OPENAI_API_KEY` | Your server-side API key, if you want LLM assistant responses |
| `OPENAI_MODEL` | `gpt-4o-mini` or another model enabled for your key |

5. Deploy. Open `/api/health` on the deployed domain. Confirm `database_configured` is `true` and `database` is `atlas`.
6. Sign in with the evaluator account and test one order end to end. Confirm the order appears on the kitchen board, inventory changes, the invoice prints and analytics update.
7. After the first successful seed, you can set `SEED_DEMO_DATA=false` to prevent automatic demo seeding on future fresh environments. Do not delete the seed marker unless you intentionally want a new demo database seeded.

On Vercel, configure `MONGODB_URI`, `SECRET_KEY` and `DEMO_ADMIN_PASSWORD` before the first request. The app fails closed instead of using in-memory storage or development credentials when these production settings are missing.

If Vercel reports that it cannot find the FastAPI entrypoint, confirm the project root is the folder containing `index.py` and `pyproject.toml`; do not set the project root to `frontend/`.

## 6. Important notes before evaluation

- The supplied assignment calls for a complete working restaurant billing web application, a publicly accessible URL, evaluator login credentials, accessible source code and basic documentation. This repository provides the code and setup documentation; you still need to connect your own Atlas cluster, push the repository and deploy it in your Vercel account.
- The 5% tax rate is a configurable demo value, not tax/legal advice. Set the correct rate and invoice details for the intended restaurant scenario.
- Historical seeded bills are explicitly marked as demo data and do not deduct current inventory. Newly created orders do.
- The app's local in-memory fallback is for preview only. Vercel instances can restart or scale independently, so configure Atlas before submitting.
- The AI assistant never invents figures intentionally: without an API key it responds using deterministic calculations; with an API key, the prompt instructs the model to use only the supplied database summary.
- Protect your `.env`, MongoDB credentials, `SECRET_KEY` and AI key. Never commit these values to GitHub.

## 7. Project structure

```text
DineFlow_AI/
├── index.py                  # Vercel FastAPI entrypoint
├── backend/
│   ├── main.py               # REST endpoints and business workflows
│   ├── database.py           # Atlas connection / in-memory preview fallback
│   ├── seed.py               # Demo data and first-run setup
│   └── security.py           # Password hashing and signed sessions
├── frontend/
│   ├── index.html            # Vanilla HTML shell
│   └── assets/
│       ├── styles.css        # Responsive design system and layouts
│       ├── app.js            # Frontend behaviour and API integration
│       └── favicon.svg
├── tests/
├── .env.example
├── .python-version
├── pyproject.toml
├── requirements.txt
├── vercel.json
└── README.md
```

## 8. Main API routes

| Method | Route | Purpose |
|---|---|---|
| GET | `/api/health` | API and database mode |
| POST | `/api/auth/login` | Create a signed session |
| GET | `/api/auth/me` | Current authenticated user |
| GET | `/api/dashboard` | Dashboard metrics |
| GET | `/api/menu` | Menu catalogue |
| POST/PATCH/DELETE | `/api/menu` | Admin menu management |
| GET/POST | `/api/orders` | List and create bills/orders |
| PATCH | `/api/orders/{id}/status` | Kitchen and service workflow |
| GET/PATCH | `/api/tables` | Table management |
| GET/POST | `/api/inventory` | Inventory management |
| POST | `/api/inventory/{id}/restock` | Receive stock |
| GET/POST | `/api/customers` | Customer records |
| GET | `/api/analytics` | Sales and category insights |
| POST | `/api/assistant` | Data-aware assistant |
| GET | `/api/reports/sales.csv` | Admin CSV export |

---

**Assessment alignment:** DineFlow AI addresses the Restaurant Billing Software brief with a working application rather than a static UI. It also includes deployment instructions, demo credentials, source-code structure and project documentation required by the assignment.

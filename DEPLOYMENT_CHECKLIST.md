# DineFlow AI — Deployment & Demo Checklist

## Before Vercel deployment
- [ ] Atlas cluster is active.
- [ ] Dedicated database user created with a strong password.
- [ ] Atlas Network Access allows the Vercel function to connect.
- [ ] GitHub repository contains the project (not `.env`).
- [ ] Vercel root is the folder containing `index.py`.
- [ ] All required environment variables are set.
- [ ] `SECRET_KEY` and evaluator password are changed from defaults.

## After deployment
- [ ] Open `/api/health`; confirm `database` is `atlas`.
- [ ] Sign in with the evaluator account.
- [ ] Confirm overview cards and charts render.
- [ ] Add one menu item and confirm it appears in POS.
- [ ] Create an order with a table, discount and payment method.
- [ ] Confirm invoice number, tax and total are calculated server-side.
- [ ] Confirm the order appears in Orders & Kitchen.
- [ ] Move it from Preparing → Ready → Served.
- [ ] Confirm inventory decreases when recipe-linked ingredients are used.
- [ ] Cancel a test order and confirm consumed stock is restored.
- [ ] Print the receipt.
- [ ] Ask DineFlow Intelligence about revenue, top sellers and low-stock items.
- [ ] Download the sales CSV.
- [ ] Verify the public URL and login details from a private/incognito browser.

## Evaluator handoff
- Application URL: ______________________________________
- Login URL: ____________________________________________
- Username / Email: _____________________________________
- Password: ____________________________________________
- GitHub Repository: ____________________________________

Use dedicated demo credentials only. Never share personal account passwords, Atlas admin credentials or API keys.

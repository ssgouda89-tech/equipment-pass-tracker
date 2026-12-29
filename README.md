# Equipment Pass Tracker

Full-stack web app for registering equipment, generating printable QR labels, transferring custody with recipient acceptance, confirming returns, and auditing handover history.

## Stack
- **Frontend:** React 18, Vite, Tailwind CSS, `qrcode.react`, `html5-qrcode`, `lucide-react`
- **Backend:** Node.js 22 + Express, Helmet, CORS, rate limiting, JWT auth, bcrypt hashing
- **Database:** SQLite (`better-sqlite3`) with WAL mode and indexed tables
- **Hosting:** Single-origin production mode (Express serves `frontend/dist` and `/api/*` on the same HTTPS domain — required for mobile camera QR scanning)

## Features
- Account registration, sign-in, and display-name editing
- Equipment registration, editing, search, filter chips (`All`, `With me`, `Owned by me`, `Pending`), and deletion with confirmation
- Unique equipment ID (`EQ-XXXXXXXXXX`) and QR code with **Copy ID**, **Download PNG**, and **Print Label** support
- Camera QR scanner + manual code lookup + deep-link support (`/?equipment=EQ-...`)
- Two-step custody transfers (recipient must accept/reject; sender can cancel pending requests)
- Two-step return confirmations (owner must confirm receipt; requester can track and cancel pending returns)
- Unified activity ledger and per-equipment custody timeline
- Real-time notifications with unread indicator and **Mark all read**

## Run Locally

### Option A: Single server (production-style)
```bash
npm run install:all
cp backend/.env.example backend/.env   # set JWT_SECRET (and optionally SEED_DEMO=true)
npm run build
npm start
```
Open `http://localhost:4000`.

### Option B: Separate dev servers
```bash
# Terminal 1 (API on :4000)
cd backend && cp .env.example .env && npm install && npm run dev

# Terminal 2 (Vite on :5173, proxies /api -> :4000)
cd frontend && cp .env.example .env && npm install && npm run dev
```

### Demo Accounts (when `SEED_DEMO=true`)
- `alex@demo.local` / `demo1234`
- `maya@demo.local` / `demo1234`
- `sam@demo.local` / `demo1234`

## Deploy with a Free HTTPS Domain

Camera QR scanning requires **HTTPS**, and this repository is preconfigured to run both frontend and backend on **one free HTTPS subdomain**:

### 1. Render (Recommended — Free `.onrender.com` domain)

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/ssgouda89-tech/equipment-pass-tracker)

1. Click **Deploy to Render** above (or sign in at [render.com](https://render.com) → **New** → **Blueprint** and pick `ssgouda89-tech/equipment-pass-tracker`).
2. Render detects `render.yaml` automatically, pins Node 22, builds the frontend + backend, generates `JWT_SECRET`, and deploys to `https://<your-service>.onrender.com`.
3. (Set `SEED_DEMO=false` in the Render dashboard once you want to remove demo login pills.)

### 2. Koyeb / Railway / Fly.io (Free subdomain via `Dockerfile`)
- Connect the same GitHub repository; the included `Dockerfile` builds `frontend/dist` and serves the complete full-stack app on port `4000` with health check `/api/health`.

### 3. Optional: Free Custom Domain
- You can attach a free subdomain (for example via [nic.eu.org](https://nic.eu.org) or your own domain managed on Cloudflare) as a Custom Domain inside Render/Koyeb. Render automatically provisions a free TLS certificate.

> **Database persistence note:** Free container tiers use ephemeral filesystems, so SQLite data resets on redeploys/restarts. For permanent production data on a free tier, switch `backend/db.js` to a free PostgreSQL database (such as Neon or Supabase) or attach a persistent disk via `DATABASE_PATH=/data/equipment.db`.

## API Endpoints
- `GET /api/health`, `GET /api/config`
- `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`, `PATCH /api/auth/me`
- `GET /api/equipment`, `POST /api/equipment`, `GET /api/equipment/:id`, `PATCH /api/equipment/:id`, `DELETE /api/equipment/:id`
- `POST /api/transfers`, `GET /api/transfers/inbox`, `GET /api/transfers/outbox`, `POST /api/transfers/:id/respond`, `POST /api/transfers/:id/cancel`
- `POST /api/returns`, `GET /api/returns/inbox`, `GET /api/returns/outbox`, `POST /api/returns/:id/respond`, `POST /api/returns/:id/cancel`
- `GET /api/equipment/:id/history`, `GET /api/activity`
- `GET /api/notifications`, `POST /api/notifications/:id/read`, `POST /api/notifications/read-all`

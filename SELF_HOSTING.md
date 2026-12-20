# Self-Hosting Guide — UK Ledger Pro v2

This guide covers everything needed to host **UK Ledger Pro v2** securely on your own Linux server or VPS.

## 1. Server Requirements
- A Linux VPS (e.g., Ubuntu 22.04/24.04) with **1 vCPU, 1 GB RAM, 10+ GB disk** (Docker makes setup easiest).
- A domain name pointing to your server's IP (e.g., `ledger.yourdomain.co.uk`) for HTTPS.
- Ports **80** and **443** open in your firewall (keep port **3000** bound to `127.0.0.1` only).

## 2. Quick Start with Docker Compose
```bash
# 1. Copy the environment template
cp .env.example .env

# 2. Generate a strong session secret
openssl rand -hex 32
# Paste the output into SESSION_SECRET in .env

# 3. Start the container
docker compose up -d --build
```

## 3. Reverse Proxy & HTTPS (Caddy — easiest)
Install Caddy on the host and create `/etc/caddy/Caddyfile`:
```caddy
ledger.yourdomain.co.uk {
    reverse_proxy 127.0.0.1:3000
}
```
Reload Caddy (`sudo systemctl reload caddy`). Caddy automatically obtains and renews Let's Encrypt TLS certificates.

*(Alternatively, with Nginx: proxy to `http://127.0.0.1:3000`, set `client_max_body_size 20M;`, and use `certbot --nginx`.)*

Set `COOKIE_SECURE=true` in `.env` once HTTPS is active so session cookies are only sent over TLS.

## 4. First-Run Setup
Open `https://ledger.yourdomain.co.uk` in your browser.
Because the database starts with zero users, you will be prompted to create the **initial administrator account** (password ≥ 10 characters, hashed with `scrypt`). Once created, public setup locks permanently.

## 5. Backups (SQLite + Receipts)
All persistent state lives in the `uk_ledger_data` Docker volume (`/app/data`):
- `/app/data/ukledger.db` (SQLite database in WAL mode)
- `/app/data/uploads/receipts/` (VAT payment receipt attachments)

You can:
1. Download an in-app **JSON Backup** from **Settings → Backup & Restore** (covers all 13 ledger tables), and/or
2. Schedule a daily host cron job to back up the Docker volume (using `sqlite3 .backup` for WAL-safe snapshots).

## 6. Optional: AI PDF Bank Statement Extraction
CSV and Excel (`.xlsx`) imports work completely offline with no external APIs.
To enable PDF statement parsing via Google Gemini, set `GEMINI_API_KEY` in `.env` on the server (it is **never** sent to the browser).

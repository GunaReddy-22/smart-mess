# Mess Pass — College Mess Management System (Complete Build: Phases 1–4)

Complete QR-based dining access control, Office of the Chief Warden (OCW) roster governance, mobile vendor scanner PWA, and billing reconciliation system covering **Mess A** and **Mess B**.

## What Is Included

### Phase 1 — Foundation
- **Database Schema (`backend/prisma/schema.prisma`)**: PostgreSQL schema with `students`, `meal_logs` (compound unique index on `(rollNumber, date, mealType)`), `mess_config`, `staff_users`, and `audit_logs`.
- **RBAC & Auth**: `bcrypt` staff login, HTTP-only signed JWT cookies embedding `{ role, assignedMess }`, and role guards.
- **OCW Roster Bulk Upload & Preview**: `.xlsx`/`.csv` validation preview, downloadable CSV error list, transactional upsert preserving existing QR passes on mess switches.
- **Student Passwordless Email OTP**: Registry-matched OTP with Redis 5-min TTL, 60s resend cooldown, 5/hr & IP rate limits, 3-attempt lockout, and HTTP-only session cookie.

### Phase 2 — Core Operations
- **Student Mess Pass & PNG Export (`frontend/src/pages/student/MessPassCard.tsx`)**: Level-H error-correction QR code encoding **only** the opaque `qrToken` UUID, wide white quiet zone, solid-border PNG download via `html2canvas`.
- **Six-Step Scan Validation API (`POST /api/vendor/scan`)**: Meal window check → token/roll lookup → `ACTIVE` status check → mess-scoped allotment check → atomic Redis + PostgreSQL duplicate check (15s jitter → `RECENTLY_SCANNED`, otherwise `409 ALREADY_EATEN`) → commit + live headcount increment + WebSocket broadcast.
- **Mobile Vendor Scanner PWA (`/vendor`)**: Continuous rear-camera scanning (`html5-qrcode`) with 4-second client debounce, full-screen 4-second auto-clearing colour + icon + word + Web Audio API tone + vibration result overlays, and `Manual entry` tab with 5% OCW review tracker.

### Phase 3 — Governance & Offline Resilience
- **OCW Live Overview (`/admin/overview`)**: Side-by-side Mess A (teal) and Mess B (plum) counts, unified-scale 5-minute histograms, real-time `/ws/live-headcount` WebSocket updates, latest entries, and Needs Review alerts.
- **OCW Student Management (`/admin/students`)**: Split-pane search & filter, instant mess transfer & `Active / Rebate / Suspended` segmented controls, and confirmation-gated `Regenerate QR` with audit logging.
- **OCW Meal Timings (`/admin/timings`)**: Editable meal windows with a visual 6 AM–11 PM day preview taking effect on the next scan.
- **OCW Billing Reports & Excel Export (`/admin/reports`)**: Daily plate reconciliation (`Verified QR`, `Manual`, `Guest`, `Payable plates`, `Rebate deducted`), anomaly flags (>5% manual or burst scans), and formatted `.xlsx` download via `exceljs`.
- **Offline-First Vendor IndexedDB Cache**: Pre-meal roster snapshot (`/api/vendor/roster-snapshot`), offline local validation, and chronological conflict-logging sync (`/api/vendor/sync-offline`).

### Phase 4 — Hardening & Load Testing
- `backend/tests/load-test-scans.mjs`: Simulates 50 concurrent scans/sec against `POST /api/vendor/scan` and reports `p50`, `p95`, and `p99` latency against the 150 ms server budget.

## Quick Start

```bash
# 1. Start PostgreSQL 16 and Redis 7 (with AOF persistence)
cp .env.example .env
docker compose up -d

# 2. Install, migrate, seed, and start backend
cd backend
npm install
npm run prisma:generate
npm run prisma:migrate
npm run prisma:seed
npm run dev

# 3. Install and start frontend (in a second terminal)
cd frontend
npm install
npm run dev
```

### Portals & Default Dev Credentials

- **Student Portal**: `http://localhost:5173/student`
- **Vendor Scanner**: `http://localhost:5173/vendor`
- **OCW Admin Console**: `http://localhost:5173/admin/login`
- **Sample Roster CSV**: `sample-data/hostel_allotment_sample.csv`

| Role | Username | Password | Scope |
| :--- | :--- | :--- | :--- |
| OCW Admin | `ocw_admin` | `ocw_admin_dev123` | `ALL` |
| Mess A Vendor | `MESS_A_VENDOR` | `vendor_a_dev123` | `MESS_A` |
| Mess B Vendor | `MESS_B_VENDOR` | `vendor_b_dev123` | `MESS_B` |

# Secret Santa, Sorted

A real-world, multi-user Secret Santa web application styled with a warm Christmas Post Office editorial aesthetic. Friends and family living in different cities can register independent accounts, create or join private gift exchanges, maintain private wishlists, set a private exclusion, reveal their match privately, and handle late dropouts safely without exposing anyone else's assignment.

## Application Pages

1. Landing Page (`The Christmas Post Office` theme)
2. Sign Up (username + password + confirm password)
3. Login (username + password + Remember me)
4. User Dashboard
5. Create Exchange
6. Join Exchange
7. Exchange Details
8. Participants
9. My Wishlist
10. Pairing Restrictions ("People I don't want to draw", private, max 1 exclusion per participant)
11. Secret Santa Draw (with live feasibility diagnostics and safe redraws)
12. My Assignment (wax-sealed private reveal + authorized recipient wishlist)
13. Notifications (joining, draw ready, assignment changed after dropout, budget/date updates)
14. Manage Exchange
15. Profile & Account Settings

The main application starts clean with no fictional exchanges, no demo labels, and no participant-switching dropdown. Real accounts and exchanges are strictly isolated from one another.

## Local Architecture

- **Frontend**: React 19, Vite, Tailwind CSS v4 (`Playfair Display`, `DM Sans`, and `Caveat`)
- **Backend**: Node.js + Express REST API (`server.ts`)
- **Database**: SQLite via `better-sqlite3` (`./data/secret-santa.db`, persisted across restarts)
- **AWS Open-Source Tool (Local)**: AWS SAM template + zero-dependency Node.js 20 Lambda matching engine (`aws-sam/`)

> **Important distinction**: The live web app runs locally on Express + SQLite and is **not** deployed to AWS Cloud. No AWS account, payment card, or paid API is needed. The `aws-sam/` folder packages the matching and late-dropout redraw engine so it can be validated, invoked, and tested locally using **AWS SAM CLI**.

## Quick Start

```bash
npm install
npm run dev
```

Open `http://localhost:3000`. The SQLite database is created automatically at `./data/secret-santa.db`.

### Production build

```bash
npm run build
npm start
```

### Automated end-to-end tests

```bash
npm test
```

Verifies the complete multi-user and Lambda-parity suite:
- Independent username + password registration (`bcryptjs` hashing, `confirmPassword` validation, `rememberMe` cookie persistence)
- Creating `Christmas Together 2026`, invalid code rejection, duplicate join blocking, and joining notifications
- Private wishlists with unsafe link rejection and strict backend authorization
- Private per-user exclusions enforcing the max-1 exclusion limit, duplicate blocking, self-exclusion rejection, and zero leakage of who excluded whom
- Atomic draw generation, duplicate-draw protection, and zero leakage of the full assignment list
- Late dropout redraws recalculating valid draws, blocking withdrawn access, and notifying only affected participants
- Exact 10-person exchange persistence across full server restarts
- Exchange budget/date update notifications, profile updates, and password changes
- Cross-exchange isolation preventing outsiders from reading private data
- AWS SAM Lambda handler compatibility across all sample events, exact parity with `server/matcher.ts`, HTTP method/route validation, CORS headers, required `previousAssignments` on `POST /redraw`, exclusion limits, privacy-safe errors, and complex multi-dropout scenarios

## Testing the Lambda Locally with AWS SAM CLI (Windows PowerShell)

No AWS cloud credentials, account, or paid services are required for local testing.

### Prerequisites on Windows

1. **Node.js 20+** installed.
2. **Docker Desktop for Windows** installed and **running** before invoking SAM locally.
   - Open Docker Desktop and wait until the engine status shows running.
   - Enable the **WSL 2 backend** in Docker Desktop settings (**Settings → General → Use the WSL 2 based engine**).
3. **AWS SAM CLI** installed (`winget install Amazon.SAM-CLI` or the official AWS SAM CLI MSI installer).

Verify prerequisites in PowerShell:

```powershell
sam --version
docker info
```

### 1. Validate the SAM Template

```powershell
Set-Location aws-sam
sam validate
sam validate --lint
```

### 2. Run Local Lambda Invocations

```powershell
# Valid 6-person draw with couple, sibling, and one-way exclusions (HTTP 200)
sam local invoke SecretSantaMatcherFunction --event events/valid-draw.json

# Impossible 3-person draw respecting the max-1 exclusion rule (HTTP 422, privacy-safe message)
sam local invoke SecretSantaMatcherFunction --event events/impossible-draw.json

# Late-dropout redraw minimizing assignment changes (HTTP 200)
sam local invoke SecretSantaMatcherFunction --event events/late-dropout-redraw.json
```

### 3. Start the Local API Gateway Emulator (Port 3001)

`aws-sam/samconfig.toml` and `aws-sam/template.yaml` both use **port 3001** (`http://127.0.0.1:3001`) so the local Lambda API does not conflict with the main Express web app on port `3000`.

```powershell
sam local start-api --port 3001
```

Leave that PowerShell window running, then open a **second PowerShell window** inside the `aws-sam` folder to test the HTTP endpoints.

### 4. Test Local API Endpoints with PowerShell

```powershell
Set-Location aws-sam

# POST /match — valid draw (200 OK)
$validBody = Get-Content -Raw -Path .\events\valid-draw.json
Invoke-RestMethod -Method Post `
  -Uri "http://127.0.0.1:3001/match" `
  -ContentType "application/json" `
  -Headers @{ Origin = "http://localhost:3000" } `
  -Body $validBody

# POST /redraw — late-dropout minimal-change redraw (200 OK)
$redrawBody = Get-Content -Raw -Path .\events\late-dropout-redraw.json
Invoke-RestMethod -Method Post `
  -Uri "http://127.0.0.1:3001/redraw" `
  -ContentType "application/json" `
  -Body $redrawBody

# POST /match — impossible draw returns HTTP 422 with privacy-safe message (no participant names)
try {
  $impossibleBody = Get-Content -Raw -Path .\events\impossible-draw.json
  Invoke-WebRequest -Method Post `
    -Uri "http://127.0.0.1:3001/match" `
    -ContentType "application/json" `
    -Body $impossibleBody
} catch {
  $_.Exception.Response.StatusCode.value__
  $reader = New-Object System.IO.StreamReader($_.Exception.Response.GetResponseStream())
  $reader.ReadToEnd()
}

# POST /redraw without previousAssignments returns HTTP 400 validation error
try {
  Invoke-WebRequest -Method Post `
    -Uri "http://127.0.0.1:3001/redraw" `
    -ContentType "application/json" `
    -Body $validBody
} catch {
  $_.Exception.Response.StatusCode.value__
  $reader = New-Object System.IO.StreamReader($_.Exception.Response.GetResponseStream())
  $reader.ReadToEnd()
}

# GET /match returns HTTP 405 Method Not Allowed
try {
  Invoke-WebRequest -Method Get -Uri "http://127.0.0.1:3001/match"
} catch {
  $_.Exception.Response.StatusCode.value__
  $_.Exception.Response.Headers["Allow"]
}

# OPTIONS /match CORS preflight returns HTTP 204 for allowed local origins
$corsResp = Invoke-WebRequest -Method Options `
  -Uri "http://127.0.0.1:3001/match" `
  -Headers @{ Origin = "http://localhost:3000" }
$corsResp.StatusCode
$corsResp.Headers["Access-Control-Allow-Origin"]
```

### API Validation & Parity Rules

- **Port consistency**: `aws-sam/template.yaml` outputs, `aws-sam/samconfig.toml`, and the commands above all use `http://127.0.0.1:3001`.
- **Supported routes & methods**: `POST /match`, `POST /redraw`, plus `OPTIONS` CORS preflight (`http://localhost:3000`, `http://127.0.0.1:3000`, `http://localhost:3001`, `http://127.0.0.1:3001`). Other HTTP methods return `405` with `Allow: POST, OPTIONS`; unknown routes return `404`.
- **`POST /redraw` requirement**: Requires a non-empty `previousAssignments` object (`400` if missing, empty, or malformed).
- **Exclusion limit**: Enforces a maximum of **1** outgoing exclusion per participant (expanding mutual rules into both directions), rejects duplicate exclusions (`409`), rejects self-exclusions (`400`), and validates that referenced participants exist (`400`).
- **Privacy & error parity**: Failure responses (`422`) return the exact same sanitized wording and suggestions as `server.ts`, with `blockedParticipantIds: []` and zero participant names or IDs leaked.

## Security & Privacy Protections

- Passwords salted and hashed with `bcryptjs` (`$2a$/$2b$`) with backward-compatible verification support.
- Session tokens stored in HttpOnly cookies (30-day persistence when **Remember me** is checked, session-only otherwise) and supported via `Authorization: Bearer` headers; tokens are SHA-256 hashed in SQLite.
- Parameterized SQLite queries across every database operation.
- Strict `zod` request validation on the Express API and explicit schema validation in the Lambda handler; gift links restricted to `http://` and `https://`.
- No API endpoint returns the complete list of pairings — not even for organizers.
- Private exclusions are strictly capped at 1 per participant and never exposed to other members or organizers.
- Private wishlists are served only to the owner and their actively assigned Secret Santa.
- Draw and late-dropout redraw operations run in atomic SQLite transactions so a failed redraw preserves the previous valid draw without partial or duplicate records.
- Optional API-only demo helper routes (`/api/demo/*`) remain strictly separated from real user accounts (`is_demo = 0`).

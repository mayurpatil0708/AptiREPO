# Vercel Production Deployment & Authentication Guide

This application uses **server-side authentication** exclusively for two authorized users (**Mayur** and **Sakshi**), with zero public registration or guest access.

- Credentials are **never** stored in source code, Git history, test fixtures, or frontend bundles.
- Passwords are stored strictly as salted `scrypt` hashes in environment variables.
- Sessions use an `HttpOnly`, `SameSite=Lax`, HMAC-SHA256 signed cookie (`ccpp_session`) with `Secure` enforced in production on Vercel (and over HTTPS).
- Every `/data/*` request rewrites to `/api/data`, which verifies the session cookie and serves files from `public/data/**` (included in the serverless bundle via `includeFiles`). Static `dist/data` is removed by `scripts/prepare-vercel.mjs` during builds.
- Study progress is stored **locally on each student's device** in isolated IndexedDB databases (`ccpp:<base>:mayur` vs `ccpp:<base>:sakshi`).

---

## 1. Required Vercel Project Settings

Configure the project in **Vercel Dashboard → Project Settings → General / Build & Development Settings** (matching `vercel.json`):

| Setting | Value |
| --- | --- |
| **Framework Preset** | `Vite` |
| **Node.js Version** | `24.x` |
| **Install Command** | `npm ci` |
| **Build Command** | `npm run build && node scripts/prepare-vercel.mjs` |
| **Output Directory** | `dist` |

---

## 2. Required Environment Variable Names

Add all 5 required variables under **Project Settings → Environment Variables** (mark them Sensitive):

| Variable | Purpose |
| --- | --- |
| `AUTH_SECRET` | 64-character hex secret (≥ 32 chars) used for HMAC-SHA256 session signing |
| `AUTH_MAYUR_EMAIL` | Authorized email address for Mayur |
| `AUTH_MAYUR_PASSWORD_HASH` | Salted `scrypt` password hash for Mayur |
| `AUTH_SAKSHI_EMAIL` | Authorized email address for Sakshi |
| `AUTH_SAKSHI_PASSWORD_HASH` | Salted `scrypt` password hash for Sakshi |

If any variable is missing, malformed, or uses identical emails for both accounts, `/api/login`, `/api/me`, and `/api/data` **fail closed** (`500`).

### Optional Distributed Rate Limiting Variables
| Variable | Purpose |
| --- | --- |
| `UPSTASH_REDIS_REST_URL` | Optional HTTPS Upstash Redis REST endpoint for cross-instance login throttling |
| `UPSTASH_REDIS_REST_TOKEN` | Optional Upstash Redis REST bearer token |

Without Upstash variables, the API does **not** pretend to enforce persistent rate limiting with in-memory serverless counters — configure **Vercel Firewall Rate Limiting** (Section 6) as the primary edge protection.

---

## 3. Generate Credentials Locally

Run these commands locally (never commit generated values to Git):

```bash
# 1. Generate a fresh random signing secret
node scripts/hash-password.mjs --secret

# 2. Generate salted scrypt hashes safely via stdin (avoids shell history exposure)
printf "%s" "REPLACE_WITH_STRONG_PASSWORD" | node scripts/hash-password.mjs --stdin
```

Repeat step 2 with a distinct strong password for each authorized user.

---

## 4. Preview Environment Configuration

- Set separate **Preview** environment variables (or dedicated test credentials) if you want preview deployments accessible for QA.
- Keep **Vercel Deployment Protection** (Standard Protection / Vercel Authentication) enabled on Preview deployments so unauthenticated external visitors cannot reach preview URLs.
- Remember: Preview deployments run over HTTPS, so `Secure` cookies work identically to Production.

---

## 5. Production Environment Configuration

- Populate all 5 required variables in **Production**.
- Use strong, unique passwords not shared with any other service.
- After adding or rotating any variable, trigger a **Redeploy** so the new environment variables take effect.
- Note: Rotating `AUTH_SECRET` or changing a user's email immediately invalidates existing session cookies for that secret/email.

---

## 6. Recommended Vercel Firewall & Dashboard Settings *(Manual Dashboard Action)*

Because serverless functions run across stateless distributed instances, configure edge rate limiting in the **Vercel Dashboard** (available per plan):

1. Open **Project → Firewall → Rules → New Rule**.
2. Create a rule matching:
   - **Request Path** equals `/api/login`
   - **Method** equals `POST`
3. Set **Action** to **Rate Limit** (for example: `10 requests` per `600 seconds` keyed by **IP Address**; HTTP `429`).
4. Optionally enable **Attack Challenge Mode** / **Bot Protection** if exposed to automated traffic.
5. Verify **SSL/TLS** is enabled (default on Vercel) so HSTS (`max-age=63072000; includeSubDomains; preload`) applies cleanly.

*(Repository-level config already applies CSP with SHA-256 inline-script hash, HSTS, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, `Cross-Origin-Opener-Policy`, `frame-ancestors 'none'`, immutable asset caching, `no-cache` HTML, and `no-store` / `Vary: Cookie` API headers.)*

---

## 7. Post-Deployment Verification Steps

1. **Unauthenticated gate**:
   - `curl -i https://<your-domain>/api/me` → `401`, `Cache-Control: no-store`, `Vary: Cookie`.
   - `curl -i https://<your-domain>/data/manifest.json` → `401`, `Cache-Control: no-store`, `Vary: Cookie`.
   - Confirm no raw question JSON is accessible without a cookie.
2. **Security headers**:
   - `curl -sI https://<your-domain>/` → confirm `Content-Security-Policy`, `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`.
3. **Browser sign-in & isolation**:
   - Sign in as Mayur → confirm dashboard loads, `DevTools → Application → Cookies` shows `ccpp_session` with `HttpOnly`, `Secure`, `SameSite=Lax`.
   - Open Practice, verify question file requests return `200` with `Cache-Control: private, max-age=31536000, immutable` and `Vary: Cookie`.
   - Sign out → verify `/data/manifest.json` returns `401` again.
   - Sign in as Sakshi on the same browser → confirm separate workspace (`Daily goal`, progress, notes are independent).
4. **CSP check**:
   - Open Analytics (Recharts), Practice Scratchpad, Print Report, and Backup Export with Browser DevTools Console open → confirm zero CSP violations.

---

## 8. Rollback Instructions

If a production deployment introduces an issue:

1. Open **Vercel Dashboard → Deployments**.
2. Locate the last known-good **Production** deployment.
3. Click **`…` → Instant Rollback** (restores traffic immediately without rebuilding).
4. Remember: Local student progress lives in IndexedDB (schema versions are additive only), so rolling back frontend code does not delete saved progress. Keep backups exported from Settings before major changes.

---

## 9. Repository Privacy Recommendations *(Manual GitHub Action)*

The validated question bank (`public/data/**`) is currently tracked in the Git repository so Vercel can bundle it into `/api/data`. If the GitHub repository is **public**, anyone can clone or browse the raw JSON files directly, bypassing the login gate.

**Recommended actions:**
1. In **GitHub → Repository Settings → General → Danger Zone**, change repository visibility to **Private** (manual action — requires repository owner authorization).
2. Enable **Secret scanning** and **Push protection** in GitHub Security settings.
3. Never commit `.env` or `.env.local` (already ignored by `.gitignore`).

---

## Summary: Implemented in Repository vs Manual Dashboard Actions

| Item | Status |
| --- | --- |
| `scrypt` + HMAC-SHA256 `HttpOnly`/`Secure`/`SameSite=Lax` auth | Implemented in repo (`api/_auth.ts`) |
| CSRF (`Origin` / `Referer` / `Sec-Fetch-Site`), JSON `Content-Type`, body size caps, 405 restrictions | Implemented in repo (`api/*.ts`) |
| Optional Upstash Redis REST distributed rate limiter | Implemented in repo (`api/_auth.ts`) |
| CSP (hashed inline script), HSTS, Permissions/Referrer/COOP/nosniff/frame-ancestors | Implemented in repo (`vercel.json`) |
| Protected `/data/*` rewrite + `dist/data` removal + verification script | Implemented in repo (`vercel.json`, `scripts/`) |
| Cross-tab logout, session revalidation, in-place expired-session recovery | Implemented in repo (`src/app/auth.tsx`) |
| Adding the 5 production/preview env vars | **Manual Vercel Dashboard** |
| Configuring Vercel Firewall Rate Limit rule on `/api/login` | **Manual Vercel Dashboard** |
| Changing GitHub repository visibility to Private | **Manual GitHub Settings** |

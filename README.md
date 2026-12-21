# CCPP Aptitude Studio

Private CDAC CCPP Campus Placement Aptitude Preparation Platform built with **8,400 MCQs** across **28 topics** (84 JSON files) — local progress storage in IndexedDB with Vercel server-side authentication, protected question delivery, and isolated per-user workspaces (see [VERCEL_AUTH_SETUP.md](VERCEL_AUTH_SETUP.md)).

## Tech Stack
- **UI**: React 19, TypeScript (strict), Tailwind CSS 4 (Light, Dark, System, and High Contrast themes)
- **Routing**: React Router (Hash Router — zero SPA fallback rewrites required)
- **Local Storage**: Dexie / IndexedDB (progress, sessions, snapshots, bookmarks, notes, mistake tags, daily plans, spaced-repetition queue, custom presets)
- **Charts & Icons**: Recharts (lazy-loaded on Analytics only), Lucide React
- **Validation**: Zod runtime validation + SHA-256 question-file integrity checks
- **Hosting & Auth**: Vercel Serverless Functions (`api/`), `scrypt` password hashing, HMAC-SHA256 `HttpOnly` session cookies
- **Quality**: Node.js 24, Vitest, Playwright + axe-core, GitHub Actions, Dependabot

## Local Commands
```sh
npm run data            # Validate ../APTI WEBSITE & regenerate public/data/manifest.json
node scripts/build-data.mjs --flexible <src> <out>  # Allow variable topic/question counts for future expansions
npm run dev             # Ensure dataset exists + start Vite dev server with local /api/* auth handlers
npm run typecheck       # Strict TypeScript check across app, node/api, and reference modules
npm run typecheck:ref   # Strict TypeScript check for src/domain and src/data reference modules
npm run test:reference  # Run Node.js reference tests (15 tests)
npm run test:unit       # Run Vitest unit, security, and component tests
npm run build           # Ensure dataset + type-check + Vite build + initial JS/CSS/manifest gzip budget check
node scripts/prepare-vercel.mjs && npm run verify:vercel  # Remove static dist/data & verify deployment output
npm run audit:content   # Read-only question bank quality audit (duplicates, options, metadata, explanations)
npm run preview         # Preview production dist/ locally with /api/* handlers
npm run test:e2e        # Run Playwright E2E + axe-core accessibility suite against dist/
```

## Deploy to Vercel
This repository includes the validated `public/data/` bundle and `vercel.json`.

1. Go to Vercel → **Add New…** → **Project** → import this repository.
2. Confirm the settings detected from `vercel.json`:
   - **Framework Preset**: `Vite`
   - **Install Command**: `npm ci`
   - **Build Command**: `npm run build && node scripts/prepare-vercel.mjs`
   - **Output Directory**: `dist`
   - **Node.js Version**: `24.x`
3. Configure the required server-side environment variables documented in [VERCEL_AUTH_SETUP.md](VERCEL_AUTH_SETUP.md).
4. Click **Deploy**.

During builds, `scripts/prepare-vercel.mjs` removes `dist/data` so question JSON files are never served from the public static CDN — every `/data/*` request rewrites to the authenticated `/api/data` Vercel Function (which bundles `public/data/**` via `includeFiles`).

> **Repository privacy note**: Because the question bank lives in `public/data/`, keep the GitHub repository **Private** to prevent direct access to raw question JSON files outside the authenticated app.

During local development alongside `../APTI WEBSITE/`, `scripts/ensure-data.mjs` automatically rebuilds `public/data/` via `scripts/build-data.mjs`. On Vercel or CI (without the sibling folder), it uses the committed `public/data/manifest.json` bundle directly.

## CI & Automation
Every push and pull request to `main` runs `.github/workflows/ci.yml` on Node.js 24 (`npm ci`, type-checking, reference tests, unit/security tests, production build + budget enforcement, Vercel static-output verification, read-only content audit, and Playwright E2E + axe-core accessibility tests). Dependency updates are managed weekly via `.github/dependabot.yml`.

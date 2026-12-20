# CCPP Aptitude Studio

CDAC CCPP Campus Placement Aptitude Preparation Platform built with **8,400 MCQs** across 28 topics (84 JSON files) — local progress storage in IndexedDB with Vercel server-side authentication and per-user isolated workspaces (see [VERCEL_AUTH_SETUP.md](VERCEL_AUTH_SETUP.md)).

## Tech Stack
- React 19 + Vite + TypeScript (strict)
- Tailwind CSS 4 (Light, Dark, System, and High Contrast themes)
- React Router (Hash Router — zero server rewrites required)
- Dexie / IndexedDB (progress, sessions, snapshots, bookmarks, notes, mistake tags, daily plans, spaced-repetition queue)
- Recharts (lazy-loaded analytics charts)
- Lucide React icons
- Zod runtime validation

## Local Commands
```sh
npm run data            # Validate ../APTI WEBSITE & regenerate public/data/manifest.json
npm run dev             # Ensure dataset exists + start local Vite dev server
npm run test:reference  # Run Node.js reference kit tests (15 tests)
npm run test:unit       # Run Vitest unit & component tests (26 tests)
npm run build           # Ensure dataset + type-check + Vite build + gzip budget check
npm run preview         # Preview production dist/ locally
npm run typecheck:ref   # Strict type-check for kit reference modules
```

## Deploy to Vercel
This repository includes the validated `public/data/` bundle and `vercel.json`, so importing the repository in Vercel works out of the box:

1. Go to Vercel → **Add New…** → **Project** → import `mayurpatil0708/AptiREPO`.
2. Keep the defaults detected from `vercel.json`:
   - **Framework Preset**: `Vite`
   - **Install Command**: `npm ci`
   - **Build Command**: `npm run build`
   - **Output Directory**: `dist`
   - **Node.js Version**: `24.x`
3. Click **Deploy**.

During local development alongside `../APTI WEBSITE/`, `scripts/ensure-data.mjs` automatically rebuilds `public/data/` via `scripts/build-data.mjs`. On Vercel or CI (without the sibling folder), it uses the committed `public/data/manifest.json` bundle directly.

## CI
Every push and pull request to `main` runs tests and a production build via `.github/workflows/ci.yml`. Production deployment is handled by Vercel (which also serves the `/api/*` auth endpoints).

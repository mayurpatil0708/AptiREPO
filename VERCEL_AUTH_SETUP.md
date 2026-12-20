# Vercel Server-Side Authentication Setup

This app uses **server-side authentication** with two allowed accounts (**Mayur** and **Sakshi**):

- Credentials are **never** stored in source code, Git history, or frontend JavaScript.
- Passwords are stored strictly as salted `scrypt` hashes in environment variables.
- Sessions use an `HttpOnly`, `SameSite=Lax`, HMAC-SHA256 signed cookie (`ccpp_session`, `Secure` in production on Vercel).
- Every `/data/*` question file request is verified server-side by `/api/data` (`dist/data` is removed during Vercel builds by `scripts/prepare-vercel.mjs`).
- Each user gets an isolated local IndexedDB database on the same browser (`ccpp:%2F:mayur` vs `ccpp:%2F:sakshi`).

## 1. Generate secrets locally

Run these commands inside `ccpp-aptitude/`:

```bash
node scripts/hash-password.mjs --secret
node scripts/hash-password.mjs "YOUR_MAYUR_PASSWORD"
node scripts/hash-password.mjs "YOUR_SAKSHI_PASSWORD"
```

> Security tip: choose fresh passwords rather than reusing any password previously pasted in chat.

## 2. Configure Vercel Environment Variables

In Vercel → **Project Settings → Environment Variables**, add all 5 variables for **Production** (and Preview/Development as needed):

| Variable | Value |
| --- | --- |
| `AUTH_SECRET` | Output of `--secret` (64 hex chars) |
| `AUTH_MAYUR_EMAIL` | Mayur's email address |
| `AUTH_MAYUR_PASSWORD_HASH` | Output of `hash-password.mjs` for Mayur |
| `AUTH_SAKSHI_EMAIL` | Sakshi's email address |
| `AUTH_SAKSHI_PASSWORD_HASH` | Output of `hash-password.mjs` for Sakshi |

Then redeploy on Vercel. If any variable is missing, the login endpoint fails closed (`500`) and denies access.

## 3. Local testing (optional)

Copy `.env.example` to `.env.local` (already ignored by `.gitignore`), fill in the 5 values above, then run `npm run dev` or `npm run build && npm run preview`.

# SHANKARGPT

**Think clearly. Build anything.**

SHANKARGPT is a modern, responsive, dark-themed AI chatbot web application inspired by ChatGPT. Built with **React + Vite** on the frontend and **Vercel Serverless Functions (Node.js)** on the backend, it supports both **OpenAI** (official SDK) and **Google Gemini** with real-time Server-Sent Events (SSE) streaming, session authentication, rate limiting, and per-user conversation isolation.

---

## Features

- **Real-time AI Conversations**: Server-Sent Events (SSE) streaming with a live typing cursor, stop-generating abort control, and optional non-streaming mode.
- **Dual AI Provider Support**: Switch seamlessly between **OpenAI** (`OPENAI_API_KEY`) and **Google Gemini** (`GEMINI_API_KEY`) from Settings.
- **Conversation Management**: Create new chats, search chat history, group sessions by date (`Today`, `Yesterday`, `Previous 7 Days`, `Older`), inline rename, delete with confirmation, export JSON, and clear history.
- **Rich Markdown & Code Highlighting**: Full GitHub-Flavored Markdown (tables, lists, blockquotes, links) with `highlight.js` syntax highlighting and one-click **Copy code** headers on every code block.
- **Message Controls**: Copy full responses, regenerate AI answers, retry failed turns, multiline composer (`Enter` to send, `Shift + Enter` for a new line).
- **Authentication & Security**:
  - Server-side AI API calls only — API keys never enter browser JavaScript, React components, build outputs, or error logs.
  - Unauthenticated requests to `/api/chat` are rejected with `401 Unauthorized`.
  - HMAC-SHA256 signed `HttpOnly; SameSite=Lax` session cookies (`AUTH_SECRET`).
  - Supports **Email + Password** (`scrypt` salted hashes locally or via `AUTH_USERS`) and **Workspace Access Code** (`APP_ACCESS_CODE`, ideal for zero-database Vercel deployments).
  - CSRF Origin verification, strict input schema validation, `100 KB` request payload limits (`413`), and sliding-window rate limiting (`429` with `Retry-After`).
  - Per-user isolated conversation history in browser storage.
- **Responsive Design**: Dark-themed desktop sidebar (collapsible) and mobile off-canvas navigation drawer.

---

## Project Structure

```text
Shankar-GPT/
├── api/
│   ├── auth/
│   │   ├── login.js          # POST /api/auth/login (access code & password auth)
│   │   ├── logout.js         # POST /api/auth/logout (clears session cookie)
│   │   ├── register.js       # POST /api/auth/register (local scrypt account creation)
│   │   └── session.js        # GET  /api/auth/session (session & provider status)
│   ├── chat.js               # POST /api/chat (authenticated AI streaming & JSON endpoint)
│   └── health.js             # GET  /api/health (non-sensitive configuration status)
├── public/
│   └── favicon.svg
├── server/
│   ├── auth.js               # Cookie signing, scrypt hashing, timingSafeEqual verification
│   ├── config.js             # Server-only environment configuration loader
│   ├── dev.mjs               # Runs local API server + Vite dev server together
│   ├── devServer.js          # Local Node HTTP server routing /api/* & optional dist/
│   ├── handlers.js           # Reusable serverless handlers with validation & rate limiting
│   ├── http.js               # Body size limits, cookie helpers, CSRF origin checks
│   ├── providers.js          # OpenAI official SDK & Gemini API adapters + error sanitization
│   ├── rateLimit.js          # In-memory & optional Upstash Redis rate limiter
│   └── validation.js         # Strict chat & auth payload validation
├── src/
│   ├── components/
│   │   ├── AuthGate.jsx
│   │   ├── ChatInput.jsx
│   │   ├── ChatMessage.jsx
│   │   ├── Logo.jsx
│   │   ├── MarkdownRenderer.jsx
│   │   ├── SettingsModal.jsx
│   │   ├── Sidebar.jsx
│   │   └── WelcomeScreen.jsx
│   ├── pages/
│   │   └── ChatPage.jsx
│   ├── services/
│   │   ├── apiClient.js      # Fetch & SSE stream client for /api/*
│   │   └── storage.js        # User-scoped localStorage persistence
│   ├── styles/
│   │   └── global.css        # Modern dark theme & responsive layout
│   ├── App.jsx
│   └── main.jsx
├── tests/
│   ├── api.test.js           # Auth, rate-limit, validation, OpenAI & Gemini mock integration tests
│   └── client.test.js        # Storage isolation, SSE parser & Vercel config tests
├── .env.example
├── .gitignore
├── index.html
├── package.json
├── README.md
└── vercel.json
```

---

## Local Installation & Running Locally

### Prerequisites

- **Node.js 20+** (tested on Node v22)
- **npm 10+**
- An **OpenAI API key** from [platform.openai.com](https://platform.openai.com/) (and optionally a **Google Gemini API key** from [aistudio.google.com](https://aistudio.google.com/))

### 1. Install Dependencies

```bash
npm install
```

### 2. Configure Environment Variables

Copy `.env.example` to `.env`:

```bash
cp .env.example .env
```

Edit `.env` with your credentials (never commit `.env` to Git):

```env
OPENAI_API_KEY=your_own_openai_api_key
OPENAI_MODEL=gpt-4o-mini

# Optional Google Gemini support
GEMINI_API_KEY=your_own_gemini_api_key
GEMINI_MODEL=gemini-2.5-flash

# Generate a strong random secret:
# node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
AUTH_SECRET=replace_with_64_char_random_hex_secret

# Optional locally (recommended on Vercel)
APP_ACCESS_CODE=replace_with_your_workspace_access_code
```

### 3. Run in Development Mode

Starts both the local Node `/api/*` server (port `3001`) and the Vite React frontend (port `5173`):

```bash
npm run dev
```

Open `http://localhost:5173` in your browser, create an account (or sign in with `APP_ACCESS_CODE` if configured), and start chatting.

### 4. Other Local Commands

```bash
# Run automated backend, security, SSE, and storage tests
npm test

# Build production frontend bundle into dist/
npm run build

# Run production-like local server serving dist/ + /api/* on port 3000
npm start
```

---

## Environment Variable Reference

| Variable | Required | Default | Purpose |
| --- | --- | --- | --- |
| `OPENAI_API_KEY` | Yes (for OpenAI) | — | Server-side OpenAI API key |
| `OPENAI_MODEL` | No | `gpt-4o-mini` | Supported OpenAI model (e.g. `gpt-4o-mini`, `gpt-4o`, `gpt-4.1-mini`) |
| `GEMINI_API_KEY` | Optional | — | Server-side Google Gemini API key |
| `GEMINI_MODEL` | No | `gemini-2.5-flash` | Supported Gemini model (e.g. `gemini-2.5-flash`, `gemini-2.5-pro`) |
| `AUTH_SECRET` | Yes in Production | Local dev `.data/.dev-secret` | 32+ char secret used to sign `HttpOnly` session cookies |
| `APP_ACCESS_CODE` | Recommended on Vercel | — | Workspace passcode for stateless Vercel login without a database |
| `RATE_LIMIT_MAX_REQUESTS` | No | `25` | Max `/api/chat` requests per user per window |
| `RATE_LIMIT_WINDOW_MS` | No | `60000` | Rate limit window in milliseconds |
| `UPSTASH_REDIS_REST_URL` | Optional | — | Enables globally distributed rate limiting across Vercel cold starts |
| `UPSTASH_REDIS_REST_TOKEN` | Optional | — | Upstash REST token paired with `UPSTASH_REDIS_REST_URL` |

> **Security Note:** Never prefix secrets with `VITE_`. Vite exposes `VITE_*` variables to browser JavaScript. All variables above stay strictly server-side in `process.env`.

---

## Connecting GitHub & Deploying to Vercel

### Step 1: Create & Push to Your GitHub Repository

If you are using the existing `shankarvangaveti2-cloud/Shankar-GPT` repository:

```bash
git status
git add .
git commit -m "Build SHANKARGPT AI chatbot application"
git push origin main
```

If you are creating a brand-new GitHub repository from scratch:

```bash
git init
git add .
git commit -m "Initial SHANKARGPT commit"
git branch -M main
git remote add origin https://github.com/<your-username>/shankargpt.git
git push -u origin main
```

Verify `.env` and `.data/` are **not** tracked (`git status` should never list `.env`).

### Step 2: Sign In to Vercel

1. Go to [vercel.com](https://vercel.com) and click **Sign Up** or **Log In**.
2. Choose **Continue with GitHub** and authorize Vercel to access your repositories.

### Step 3: Import the GitHub Repository into Vercel

1. In the Vercel dashboard, click **Add New... → Project**.
2. Locate **Shankar-GPT** in the **Import Git Repository** list and click **Import**.

### Step 4: Configure Build Settings

Vercel automatically reads `vercel.json`, and you can verify the settings under **Build & Development Settings**:

- **Framework Preset:** `Vite`
- **Build Command:** `npm run build`
- **Output Directory:** `dist`
- **Install Command:** `npm install`

### Step 5: Add Required Environment Variables in Vercel

Before clicking **Deploy**, expand **Environment Variables** and add:

1. `OPENAI_API_KEY` → your real OpenAI API key
2. `OPENAI_MODEL` → `gpt-4o-mini` (or your chosen supported model)
3. `AUTH_SECRET` → generate a 64-character hex string locally using:
   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```
4. `APP_ACCESS_CODE` → a strong workspace passcode you will enter when signing into SHANKARGPT
5. *(Optional)* `GEMINI_API_KEY` → your Google Gemini API key
6. *(Optional)* `GEMINI_MODEL` → `gemini-2.5-flash`

Apply these variables to **Production**, **Preview**, and **Development** environments.

### Step 6: Deploy & Test the Deployed Chatbot

1. Click **Deploy** and wait for the Vite build + Serverless Functions deployment to finish.
2. Open your live `https://<project>.vercel.app` URL.
3. Sign in using your name, email, and `APP_ACCESS_CODE`.
4. Send a test prompt using **OpenAI** (and switch to **Google Gemini** in **Settings** if `GEMINI_API_KEY` was added).
5. Verify `/api/health` returns `200 OK` with `"configured": true` for your enabled providers and exposes zero secret values.

### Step 7: Automatic Deployments & Pull Request Previews

Once imported from GitHub, Vercel enables CI/CD automatically:

- **Production Auto-Deploy:** Every push or merged Pull Request into your production branch (`main`) triggers an automatic production build and deployment.
- **PR Preview Deployments:** Opening a GitHub Pull Request on a feature branch automatically generates a dedicated preview URL (`https://<branch>-<project>.vercel.app`) so you can test changes before merging.
- **To Update the Live Site:**
  ```bash
  git checkout -b feat/my-update
  # make edits, run npm test && npm run build
  git add .
  git commit -m "Describe your change"
  git push -u origin feat/my-update
  ```
  Open a Pull Request on GitHub, verify the Vercel Preview Deployment, and merge into `main` to deploy automatically to production.

---

## Troubleshooting

### 1. `"OpenAI API key is not configured on the server"` (`503 MISSING_API_KEY`)
- **Cause:** `OPENAI_API_KEY` is missing, empty, or still set to a placeholder string.
- **Fix:** Set a valid `OPENAI_API_KEY` in `.env` (locally) or **Vercel → Project Settings → Environment Variables**, then **Redeploy** on Vercel.

### 2. `"Server authentication configuration needed"` on Vercel
- **Cause:** `AUTH_SECRET` or `APP_ACCESS_CODE` is not configured in Vercel Environment Variables.
- **Fix:** Add both `AUTH_SECRET` (32+ chars) and `APP_ACCESS_CODE` in Vercel Environment Variables and trigger a fresh deployment.

### 3. `401 Unauthorized` when calling `/api/chat`
- **Cause:** Session cookie is missing, expired, or blocked.
- **Fix:** Sign in through the SHANKARGPT UI so the server issues a signed `HttpOnly` cookie. Make sure your client requests go to the same origin (`/api/chat`) over HTTPS in production.

### 4. `429 Rate limit exceeded`
- **Cause:** Too many requests in a short window (`RATE_LIMIT_MAX_REQUESTS`) or upstream provider quota exceeded.
- **Fix:** Wait for the `Retry-After` interval shown in the error banner, or check your OpenAI/Gemini billing and usage quota.

### 5. `Model not found` (`400 MODEL_NOT_FOUND`)
- **Cause:** `OPENAI_MODEL` or `GEMINI_MODEL` specifies a model name unavailable to your API key.
- **Fix:** Update `OPENAI_MODEL` (e.g. `gpt-4o-mini`) or `GEMINI_MODEL` (e.g. `gemini-2.5-flash`) in `.env` or Vercel Environment Variables.

### 6. Updated Environment Variables Not Taking Effect on Vercel
- **Cause:** Vercel injects updated environment variables only into new deployments.
- **Fix:** Open **Vercel → Deployments**, click the menu on the latest deployment, and select **Redeploy**.

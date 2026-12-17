# FlowForge

A self-hosted, visual workflow automation builder. Draw a graph of steps (triggers, HTTP calls, LLM prompts, conditions, human approvals), run it, and watch every node's status live on the same canvas.

![A finished run: the canvas shows the path taken, the panel shows each step's output](docs/screenshots/09-run-succeeded-output.png)

**Live demo:** https://flowforge-qwhf.onrender.com (free plan: the first visit after 15 idle minutes takes about a minute to wake up).

## Contents

1. [Overview](#1-overview)
2. [Architecture](#2-architecture)
3. [Technology stack](#3-technology-stack)
4. [Code organisation](#4-code-organisation)
5. [Authentication](#5-authentication)
6. [HTTP API](#6-http-api)
7. [Security](#7-security)
8. [Local development](#8-local-development)
9. [Deployment](#9-deployment)
10. [Database operations](#10-database-operations)
11. [Configuration](#11-configuration)
12. [Monitoring](#12-monitoring)
13. [Testing](#13-testing)
14. [Known limits](#14-known-limits)

---

## 1. Overview

- **7 node types:** manual trigger, webhook trigger, HTTP request, LLM call, transform (templates), condition (if/else), manual approval.
- **Runs survive crashes.** Runs are queued in MongoDB. Workers claim them with a lease, and if a worker dies, another one resumes the run without repeating finished steps.
- **Long approvals work.** A run can wait days for a decision; the time limit only counts execution time.
- **Safe outbound calls.** The HTTP node blocks private, loopback and cloud-metadata addresses at connect time and never follows redirects.
- **Live UI.** The server pushes run changes over Server-Sent Events; if the stream fails, the UI falls back to polling.

### Use cases

Each example uses only the seven built-in nodes. `{{…}}` reads an earlier node's output by its id (shown in the Inspector), and `{{trigger…}}` reads the run's input: the webhook's JSON body, or `{}` for a manual run.

**Fun ones to try first** (🆓 = works right away, 🔑 = needs the LLM settings)

| # | Workflow | Flow | What to type | Why it's fun |
|---|---|---|---|---|
| A 🆓 | **🛰️ Where's the space station?** | Manual trigger → HTTP request → HTTP request → Transform | HTTP GET `http://api.open-notify.org/iss-now.json`, then GET `http://api.open-notify.org/astros.json`. Template: `🛰️ The ISS is over {{http1.body.iss_position.latitude}}, {{http1.body.iss_position.longitude}} right now, moving at 28,000 km/h. {{http2.body.number}} humans are in space. Wave! 👋` | Live data from orbit. Run it twice a minute apart and watch it move |
| B 🆓 | **🍝 Dinner roulette** | Manual trigger → HTTP request → Manual approval → Transform | HTTP GET `https://www.themealdb.com/api/json/v1/1/random.php`. Approval: `Tonight: {{http1.body.meals.0.strMeal}} ({{http1.body.meals.0.strArea}}). Cook it?` Template: `👩‍🍳 {{http1.body.meals.0.strInstructions}} 🎥 {{http1.body.meals.0.strYoutube}}` | You approve the dish or reject it and order pizza. Approve to get the full recipe and a video |
| C 🆓 | **🐶 Morale dog** | Manual trigger → HTTP request → Condition → (true) Transform · (false) Transform | HTTP GET `https://dog.ceo/api/breeds/image/random`. Condition: `{{http1.body.message}}` `contains` `husky`. True: `🐺 A HUSKY. Expect drama. {{http1.body.message}}` False: `🐶 Your desk buddy for today: {{http1.body.message}}` | A random dog photo link every run, plus a special reaction when you roll a husky |
| D 🔑 | **🥠 Fortune cookie oracle** | Webhook trigger → LLM call → Transform | Send `{"question":"Should I learn the guitar?"}`. System prompt: `You are a dramatic fortune cookie. Answer in one mysterious sentence, then give a lucky number.` Prompt: `{{trigger.question}}` Template: `🥠 {{llm1.text}}` | Ask it anything from your terminal with one `curl` |
| E 🔑 | **🔥 Roast my GitHub (kindly)** | Webhook trigger → HTTP request → LLM call → Manual approval → HTTP request | Send `{"user":"your-github-name"}`. HTTP GET `https://api.github.com/users/{{trigger.user}}` with headers `{"User-Agent":"FlowForge"}`. Prompt: `Write a friendly 3-line roast of a developer with {{http1.body.public_repos}} repos, {{http1.body.followers}} followers, bio "{{http1.body.bio}}", on GitHub since {{http1.body.created_at}}. Keep it kind.` Approval: `{{llm1.text}}` then POST it to your team chat hook | You read the roast first and decide whether your team gets to see it |
| F 🔑 | **⏰ Excuse-o-matic** | Webhook trigger → Condition → (true) LLM call → Manual approval → HTTP request · (false) Transform | Send `{"late_for":"standup","minutes":12}`. Condition: `{{trigger.minutes}}` `gt` `10`. Prompt: `Invent an absurd but almost believable excuse for being {{trigger.minutes}} minutes late to {{trigger.late_for}}. One sentence.` False branch: `Under 10 minutes. Just say sorry 😅` | Small delays get honesty; big ones get creativity, with a human check before it's sent |
| G 🔑 | **🧙 Choose your own adventure** | Webhook trigger → LLM call → Manual approval → LLM call → Transform | Send `{"hero":"Palak","item":"a rubber duck"}`. First prompt: `Write a short fantasy scene where {{trigger.hero}}, carrying {{trigger.item}}, reaches a glowing door. End by asking: do they open it?` Approval: `{{llm1.text}}` Second prompt: `Continue this story with an epic twist ending where {{trigger.item}} saves the day: {{llm1.text}}` Template: `📖 {{llm2.text}} THE END.` | **Approve** opens the door; **Reject** means the hero runs away and the story stops. The approval node becomes a game choice |

How to use them:
- **Connect nodes** by dragging from a node's right-hand dot to the next node; a Condition has two: the upper green one is true, the lower grey one is false.
- **`{{…}}`** reads an earlier node's output by its id (`http1`, `llm1`, `transform1`…). `.0` picks the first item of a list.
- **Webhook ones:** copy the URL from the workflow's webhook panel and send JSON, for example `curl -X POST -H 'Content-Type: application/json' -d '{"question":"Pizza tonight?"}' <url>`.
- **Something looks off?** Open **Runs**, click the run, then click a node to see its output exactly as later nodes see it.

**Real-world examples**

| # | Use case | Flow | Key settings |
|---|---|---|---|
| 1 | **Support ticket triage**: a form or helpdesk posts each new ticket; urgent ones wait for a human before anyone is alerted | Webhook → LLM call → Condition → (true) Manual approval → HTTP request | LLM prompt: `Reply only URGENT or NORMAL: {{trigger.message}}`. Condition: `{{llm1.text}}` `contains` `URGENT`. HTTP POST to your team chat's incoming-webhook URL |
| 2 | **Website uptime check**: run it from a scheduler (or by hand) and get alerted when a site is down | Manual/Webhook → HTTP request → Condition → (false) HTTP request | HTTP GET `https://example.com`. Condition: `{{http1.ok}}` `truthy`; the false branch posts `Site down: status {{http1.status}}` to your alert hook |
| 3 | **Expense or purchase approval**: a request arrives, small amounts pass straight through, large ones need sign-off | Webhook → Condition → (true) Manual approval → Transform → HTTP request | Condition: `{{trigger.amount}}` `gt` `500`. Approval message: `{{trigger.employee}} asks for ₹{{trigger.amount}}: {{trigger.reason}}`. Transform builds the JSON record for your sheet or ERP endpoint |
| 4 | **Daily news or release digest**: fetch a public feed or API and summarise it in plain words | Manual → HTTP request → LLM call → Transform | HTTP GET `https://api.github.com/repos/nodejs/node/releases?per_page=5`. LLM prompt: `Summarise these releases in 5 bullets: {{http1.body}}` |
| 5 | **Lead enrichment and routing**: a sign-up form posts a new lead; business emails go to sales, the rest to a newsletter list | Webhook → Condition → (true) HTTP request · (false) HTTP request | Condition: `{{trigger.email}}` `contains` `@gmail.com`. The two branches POST to your CRM and your mailing-list endpoints |
| 6 | **Content publishing with review**: an LLM drafts a social post from a blog link, a person approves it, then it is published | Webhook → LLM call → Manual approval → HTTP request | LLM prompt: `Write a 280-character post for: {{trigger.title}} {{trigger.url}}`. Approval message: `{{llm1.text}}`. HTTP POST to your publishing API |
| 7 | **Weather or price alert**: check a public API and only notify when a threshold is crossed | Manual/Webhook → HTTP request → Condition → (true) HTTP request | HTTP GET `https://api.open-meteo.com/v1/forecast?latitude=19.07&longitude=72.88&current=temperature_2m`. Condition: `{{http1.body.current.temperature_2m}}` `gt` `35` |

Notes:
- **Trigger from outside:** open a workflow's webhook panel for its URL (`/api/hooks/<workflowId>/<token>`) and POST JSON to it, for example `curl -X POST -H 'Content-Type: application/json' -d '{"message":"Server is on fire"}' <url>`.
- **LLM nodes** need `LLM_BASE_URL`, `LLM_API_KEY` and `LLM_MODEL` set on the server (see [Configuration](#11-configuration)).
- **HTTP nodes** can only reach public addresses; private and cloud-metadata IPs are blocked.
- **Keys in headers or bodies are stored in plain text for now.** Use dummy or low-value keys until encrypted credentials ship.

## 2. Architecture

```mermaid
flowchart LR
  B((Browser)) -- "HTTPS · same origin<br/>/ (app) · /api · /api/hooks" --> E["Edge<br/>Render (free) or nginx"]
  E --> A["API<br/>Fastify"]
  A --> M[("MongoDB<br/>users · workflows · runs · webhooks")]
  W["Worker(s)"] -- "claim · lease · heartbeat" --> M
  W -- "HTTP node (SSRF-guarded) · LLM node" --> X((Internet))
```

The API and the workers never call each other; MongoDB is the only shared state (the `runs` collection is the queue). The browser, the API and webhooks share **one origin**, so cookies stay host-only, there is no CORS, and live updates work through any proxy. The same code runs as **one process** (free hosting) or as **separate services** (gateway, API, workers). See [docs/deployment.md](docs/deployment.md).

## 3. Technology stack

| Layer | Choice |
|---|---|
| Web | React 18, TanStack Query + Router, @xyflow/react (canvas), CSS Modules, Vite |
| API | Fastify 5, zod, @fastify/jwt (cookie sessions), bcrypt |
| Worker | Same codebase; undici for the guarded HTTP node; any OpenAI-compatible LLM |
| Database | MongoDB 7 (Atlas in production) |
| Tooling | TypeScript (strict), npm workspaces, Vitest, ESLint (architecture rules), Docker, GitHub Actions |

## 4. Code organisation

The code is organised as **vertical slices**. Each feature owns everything from its UI down to its database collection, in four layers that only depend one way. Slices never import each other; the apps wire them together.

```
apps/                 composition only: no business logic
  api/                  wires slices into one HTTP server (src/server.ts); with RUN_WORKER it is the whole app
  worker/               a worker process (src/main.ts)
  web/                  routes + the one screen that combines slices (src/screens)

packages/
  slices/               one folder per feature
    auth/  workflows/  runs/  webhooks/
      src/domain/         types and rules, pure, no I/O
      src/app/            use cases + ports.ts (interfaces they need)
      src/data/           repositories: the only code that touches its collection
      src/api/            Fastify controller: parse, call one use case, reply
      src/web/            React screens, *.queries.ts (TanStack Query), *.api.ts (HTTP)
      src/contract.ts     request/response shapes shared by api/ and web/
      src/server.ts       public entry for the API        (@flowforge/<slice>/server)
      src/web/index.ts    public entry for the web app    (@flowforge/<slice>/web)
  engine/               the workflow engine: graph validation, execution, templates. Pure.
  nodes/                what each node type does (HTTP with SSRF guard, LLM, ...)
  platform/             shared plumbing: config loading, MongoDB connection, errors, security headers, SSE, browser HTTP client
  runtime/              environment schemas and worker start-up shared by the deployable apps
  ui/                   design system: tokens (oxblood #51121a, steel #a4b9ce) and components

tools/architecture/   tests that prove the lint boundary rules work
docs/                 architecture.md, deployment.md, screenshots
render.yaml           free deployment (one Render web service)
```

Read **[docs/architecture.md](docs/architecture.md)** for the diagrams, the rules, the run lifecycle, and a step-by-step guide to adding a feature.

## 5. Authentication

| Credential | Who uses it | How it works |
|---|---|---|
| **Session** (JWT in a cookie) | People in the browser | Sign in → the API sets `ff_session`: an HS256 JWT holding only the user id, with issuer, audience and a 12 h expiry, all required on verification. The cookie is httpOnly (scripts can't read it), Secure, SameSite=Strict and limited to `/api`. Sign out clears it. |
| **Webhook token** | External services that start one workflow | 256-bit random, one per workflow, compared in constant time; rotate it with **Generate a new URL**. |
| API keys for integrations | (not built) | Planned: hashed at rest, shown once, scoped and revocable. |

Every request that changes something must also pass the CSRF check: the `X-FlowForge: 1` header (the web app sends it), and, when the browser sends an `Origin`, it must be this site. Every workflow, run and webhook is checked for ownership; other users' ids answer 404, not 403.

## 6. HTTP API

Every route is under `/api`. Errors always look like `{ "error": "message" }`. State-changing requests need the header `X-FlowForge: 1` (the web app sends it); webhooks are exempt.

| Method and path | Slice | What it does |
|---|---|---|
| `POST /auth/register`, `POST /auth/login` | auth | `{ email, password }` → sets the session cookie |
| `POST /auth/logout` | auth | Clears the cookie |
| `GET /auth/session` | auth | `{ user }` or `{ user: null }` |
| `GET /workflows`, `POST /workflows` | workflows | List, create `{ name, graph }` |
| `GET/PUT/DELETE /workflows/:id` | workflows | Read, update, delete |
| `POST /workflows/:id/runs` | runs | Start a run `{ payload }` → `202 { runId }` |
| `GET /workflows/:id/runs?limit=` | runs | Run history, newest first |
| `GET /runs/:id` | runs | One run with every node's state |
| `GET /runs/:id/events` | runs | Live updates (Server-Sent Events) |
| `POST /runs/:id/cancel` | runs | Cancel (queued: at once; running: at the next node) |
| `POST /runs/:id/nodes/:nodeId/decision` | runs | `{ approved: true \| false }` for an approval node |
| `GET /workflows/:id/webhook` | webhooks | `{ path }` of the secret webhook URL |
| `POST /workflows/:id/webhook/rotate` | webhooks | New URL; the old one stops working |
| `POST /hooks/:workflowId/:token` | webhooks | Public: start a run with the JSON body as trigger |
| `GET /live` | api | `{ ok }`: the process is up (liveness) |
| `GET /health` | api | `{ ok, storage }`: the database answers too (readiness) |

Other users' workflows and runs answer **404**, not 403, so ids can't be probed.

## 7. Security

- **Transport:** HTTPS (Render-managed certificates); HSTS when `COOKIE_SECURE=true`.
- **Browser:** a strict Content-Security-Policy (`script-src 'self'`, no inline scripts), `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy: same-origin`.
- **Passwords:** bcrypt; unknown email and wrong password take the same time and give the same message; 10 attempts per minute per IP (`TRUST_PROXY=true` behind a proxy, so each client has its own limit).
- **HTTP node (SSRF):** http/https only, private and reserved IPs blocked at connect time, no redirects, 200 KB response cap.
- **Templates** are plain `{{path}}` substitution; nothing is ever evaluated.
- **Limits:** 1 MB request bodies, 100 KB per node output, 20 s per node, a per-user quota of active runs, finished runs deleted after 30 days.
- **Secrets** (JWT key, database password, LLM key) live only in environment variables, each separate. See the secrets table in [docs/deployment.md](docs/deployment.md#secrets-keep-them-apart).
- **Not yet:** node settings (including API keys typed into headers) are stored in plain text, and the editor says so next to those fields. **Use dummy keys only** until encrypted credentials (the next feature) ship.

## 8. Local development

You need **Node.js 22**.

**Quickest (no database):**

```bash
npm install
npm run dev:memory     # API + worker in one process, in-memory storage   (terminal 1)
npm run dev:web        # web app on http://localhost:5173                  (terminal 2)
```

Data disappears when `dev:memory` stops. Use it to try the app or to work on the UI.

**With MongoDB:**

### 1. Install

```bash
npm install
cp .env.example .env          # then set JWT_SECRET to a long random string
```

### 2. Start MongoDB

Any MongoDB 6 or 7 works. With Docker:

```bash
docker compose up -d mongo    # MongoDB on localhost:27017
```

### 3. Start the three processes (one terminal each)

| Terminal | Command | What it is |
|---|---|---|
| 1 | `npm run dev:api` | HTTP API on http://localhost:3001 (restarts on change) |
| 2 | `npm run dev:worker` | Runs workflows: claims queued runs from MongoDB |
| 3 | `npm run dev:web` | Web app on http://localhost:5173 (proxies `/api` to 3001) |

You can start several workers. They share the queue safely.

### Calling a local service from an HTTP node

The HTTP node refuses private and loopback addresses. To call something on your own machine during development, allow it explicitly for the worker:

```bash
SSRF_ALLOW_HOSTS=localhost:4010,127.0.0.1:4010 npm run dev:worker
```

### Using the LLM node

Set `LLM_BASE_URL`, `LLM_API_KEY` and `LLM_MODEL` for the worker. Any OpenAI-compatible chat completions endpoint works.

**The whole stack in Docker:**

```bash
JWT_SECRET=$(openssl rand -hex 32) docker compose up --build
```

| Service | URL | Notes |
|---|---|---|
| web | http://localhost:8080 | nginx: the app, plus `/api` proxied to the API |
| api | http://localhost:3001 | direct access, for debugging |
| worker | (no port) | scale with `WORKERS=3 docker compose up` |
| mongo | localhost:27017 | data in the `mongo` volume |

Ports already in use? Set `WEB_PORT`, `API_PORT` or `MONGO_PORT`, for example `WEB_PORT=8180 MONGO_PORT=27018 docker compose up`.

If you serve the app over plain HTTP on a host other than `localhost`, set `COOKIE_SECURE=false`, otherwise browsers won't store the session cookie. Put HTTPS in front for real use.

## 9. Deployment

| | Free | Split services |
|---|---|---|
| Shape | One Render free web service (app + API + worker) + MongoDB Atlas free cluster | Gateway + private API + background workers + Atlas |
| Cost | $0 | about $20–30 a month |
| Catch | Sleeps after 15 min idle: **nothing runs while asleep**; about 1 min to wake. One process, so a crash or busy worker affects the whole app. No database backups | None of those |

The free set-up is a Blueprint ([render.yaml](render.yaml)): push to GitHub, create an Atlas cluster, **New → Blueprint** on Render, paste `MONGO_URL`, then allow Render's outbound IPs in Atlas. **Step-by-step guide, the secrets table, the security checklist and troubleshooting: [docs/deployment.md](docs/deployment.md).**

Every push to `main` runs CI (lint → typecheck → unit → integration against MongoDB → build → Docker images); Render redeploys on push, and its health check (`/api/health`) keeps a broken build from going live.

## 10. Database operations

- **Collections:** `users`, `workflows`, `runs`, `webhooks`. Each one has exactly one owning slice (`packages/slices/<name>/src/data/`).
- **Indexes** are created on start-up, so there is no migration step: unique email; workflows by owner and date; runs by owner and workflow, by status and lease (the queue), and a 30-day TTL on `finishedAt`; webhooks by workflow (unique).
- **Backups:** the Atlas free cluster has none. Use a paid tier with continuous backup for anything important, and practise a restore.
- **Environments:** use a separate database per environment (`DB_NAME`). Tests create and drop their own.

## 11. Configuration

Every variable is validated at start-up (`packages/runtime/src/env.ts`). A missing or invalid value stops the process with one message naming each problem. See [.env.example](.env.example).

| Variable | Used by | Default | Meaning |
|---|---|---|---|
| `MONGO_URL` | api, worker | (required) | MongoDB connection string |
| `DB_NAME` | api, worker | `flowforge` | Database name |
| `JWT_SECRET` | api | (required, 32+ chars) | Signs session cookies. Generate: `openssl rand -hex 32` |
| `PORT` | api | `3001` | Port to listen on (Render sets it) |
| `MAX_ACTIVE_RUNS` | api | `10` | Runs in progress per user (429 above this) |
| `COOKIE_SECURE` | api | `true` | Session cookie only over HTTPS (browsers allow localhost); also turns on HSTS |
| `TRUST_PROXY` | api | `false` | Read the client IP from `X-Forwarded-For`. Only behind your own proxy |
| `RUN_WORKER` | api | `false` | Also run the worker in the API process (single-service deployment) |
| `WEB_DIST` | api | (unset) | Serve the built web app from this folder (single-service deployment) |
| `LEASE_MS` | worker | `30000` | How long a claimed run stays locked without a heartbeat |
| `POLL_MS` | worker | `1000` | How often an idle worker looks for work |
| `CONCURRENCY` | worker | `4` | Runs one worker executes at once |
| `RUN_TIMEOUT_MS` | worker | `600000` | Execution time per run; approval waits don't count |
| `SHUTDOWN_GRACE_MS` | worker | `25000` | On shutdown, how long a running node may finish before its run is handed back |
| `LLM_BASE_URL` / `LLM_API_KEY` / `LLM_MODEL` | worker | OpenAI URL / empty / empty | OpenAI-compatible endpoint for the LLM node |
| `SSRF_ALLOW_HOSTS` | worker | empty | `host:port` list the HTTP node may call although private. Development only |

## 12. Monitoring

- **Health:** `/api/live` (the process answers) and `/api/health` (MongoDB answers; used by Render's health check).
- **Logs:** one JSON object per line on stdout. Worker lines carry `runId` and `nodeId`; API lines carry a request id. On Render: service → **Logs**.
- **Crashes:** an unexpected error is logged with its stack, then the process exits and the platform restarts it; runs it held resume when their leases expire.
- **Alerts:** a free uptime monitor on `/api/health` (see [docs/deployment.md](docs/deployment.md#monitoring-free)).
- **Not yet:** an error-tracking service (Sentry) and metrics. Atlas shows database metrics in its dashboard.

## 13. Testing

| Command | What it runs |
|---|---|
| `npm test` | Typecheck everything, then all unit and component tests |
| `npm run lint` | ESLint, including the architecture rules |
| `npm run test:integration` | `npm test` with MongoDB. **Refuses to run** without `MONGO_URL_TEST`, so it can't pass by skipping |
| `npm run build` | Production build of the web app |
| `npm run check` | lint + test + build (what to run before pushing) |
| `npm run bench` | Engine overhead benchmark |

Integration tests against a real MongoDB:

```bash
docker compose up -d mongo
MONGO_URL_TEST=mongodb://localhost:27017 npm run test:integration
# Windows (cmd):        set MONGO_URL_TEST=mongodb://localhost:27017 && npm run test:integration
# Windows (PowerShell): $env:MONGO_URL_TEST="mongodb://localhost:27017"; npm run test:integration
```

**What the tests cover**

- **Business logic and controllers**, per slice, through their ports with in-memory adapters (fast, no database).
- **The worker:** claim, lease, crash and resume, cancel, retries, time limit, and the approval-timeout regression.
- **Architecture:** `tools/architecture` proves every boundary rule in `eslint.config.js` fires (33 checks).
- **UI components** in jsdom: sign-in validation, inspector validation, the approval flow, and the polling fallback.
- **MongoDB integration** (`*.integration.test.ts`): the real run store (atomic claim with 2 competing workers, fencing, TTL index) and the full API end to end with a real worker.

See [state.md](state.md) for what has and hasn't been verified yet.

## 14. Known limits

- **Node settings, including API keys typed into headers, are stored in plain text.** Encrypted credentials are the next planned feature.
- Delivery is **at least once**. A node that was mid-call when its worker crashed runs again, which is why only idempotent HTTP methods retry.
- A single MongoDB node is assumed. Live updates poll MongoDB on the server instead of using change streams.
- No scheduler (cron), delay node, loops, or built-in integrations (email, Slack, Telegram) yet. The HTTP node can call their APIs.
- The editor needs a screen at least 1024 px wide; the workflow list works on phones.

## License

MIT. See [LICENSE](LICENSE).

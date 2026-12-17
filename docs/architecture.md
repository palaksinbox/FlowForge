# FlowForge architecture

This document explains how the code is cut up and why, so you can find things and change them without breaking the boundaries. The boundaries are **enforced**: `npm run lint` fails when code crosses one, and `tools/architecture` proves each rule fires.

## 1. The big picture

```mermaid
flowchart LR
  Browser["Browser<br/>apps/web"] -- "HTTPS /api<br/>cookie session" --> API["API process<br/>apps/api"]
  API -- reads/writes --> Mongo[("MongoDB<br/>users · workflows · runs · webhooks")]
  Worker["Worker process(es)<br/>apps/worker"] -- "claim · heartbeat · save" --> Mongo
  Worker -- "HTTP node (SSRF-guarded)<br/>LLM node" --> Internet((Internet))
  API -. "SSE: run changes" .-> Browser
```

There are three roles: the **API** answers the browser and queues runs, **workers** execute runs, and MongoDB is the only shared state; the API and the worker never call each other. They can run as separate processes, or as one process (`RUN_WORKER=true`, the free deployment in [deployment.md](deployment.md)).

## 2. Vertical slices

A slice is one feature, owning every layer from its screen down to its collection.

| Slice | Owns collection | Screens / UI | What it does |
|---|---|---|---|
| `auth` | `users` | Sign-in screen | Accounts, sessions (httpOnly cookie), the request guard |
| `workflows` | `workflows` | Workflow list, the editor | Create, edit and validate workflow graphs |
| `runs` | `runs` | Run button, run panel, live status | Start, watch, cancel and approve runs; the worker queue |
| `webhooks` | `webhooks` | Webhook URL panel | Secret URLs that start runs from outside |

Shared, feature-agnostic packages sit underneath:

| Package | Contains | May import |
|---|---|---|
| `engine` | Graph validation, execution order, the executor, templates, the node catalog | zod only |
| `nodes` | What each node type does at run time (HTTP + SSRF guard, LLM, transform, ...) | engine, undici |
| `platform` | Config loading, MongoDB connection, error types, security headers, SSE, the browser HTTP client | nothing feature-specific |
| `runtime` | Environment schemas and worker start-up, shared by the deployable apps | platform, nodes, runs/worker |
| `ui` | Design tokens and generic components | nothing feature-specific |

## 3. Layers inside a slice

```mermaid
flowchart TB
  web["web/<br/>React screens · *.queries.ts · *.api.ts"] -- "HTTP (contract.ts shapes)" --> api
  api["api/<br/>Fastify controller"] --> app
  app["app/<br/>use cases + ports.ts"] --> domain["domain/<br/>types and rules (pure)"]
  data["data/<br/>MongoDB + in-memory repositories"] -- implements --> ports(["app/ports.ts"])
  data --> domain
  data --> db[("its own collection")]
```

| Layer | Holds | Must not import |
|---|---|---|
| `domain/` | Types and pure rules (`budget.ts`, `decision.ts`, ...) | anything with I/O, other layers |
| `app/` | Use cases (one business step each) and `ports.ts` (the interfaces they need) | `data/`, `api/`, `web/`, Fastify, MongoDB values |
| `data/` | Repositories implementing the ports: MongoDB for real, in-memory for tests and `dev:memory` | use cases, `api/`, `web/` |
| `api/` | The controller: parse input with `contract.ts`, call one use case, reply | `data/`, MongoDB values, React |
| `web/` | Screens, TanStack Query hooks, `*.api.ts` (the only files that call the server) | `app/`, `data/`, `api/`, anything server-only |
| `contract.ts` | Request/response shapes and their zod schemas | server code, React |

Each slice has small public entry points, and apps may import only these:

- `@flowforge/<slice>/server` (`src/server.ts`): `build…Slice(ports)` for tests and dev mode, `create…Slice(db)` for production.
- `@flowforge/<slice>/web` (`src/web/index.ts`): the screens and hooks the web app needs.
- `@flowforge/runs/worker` (`src/worker.ts`): the queue for the worker app.

Package `exports` make every other path unreachable from outside the slice.

## 4. How slices talk without importing each other

A slice declares what it needs as a **port** (an interface in `app/ports.ts`). The app's composition root passes in another slice's function that fits:

```ts
// apps/api/src/server.ts: the only file that knows several slices
const workflows = createWorkflowsSlice(db);
const runs = createRunsSlice(db, workflows /* fits runs' WorkflowReader port */, { maxActiveRuns });
const webhooks = createWebhooksSlice(db, workflows, runs.startRun /* fits webhooks' RunStarter port */);
```

The web app does the same with React. `apps/web/src/screens/WorkflowScreen.tsx` gives the workflows editor three slots, filled with the runs slice's Run button and run panel and the webhooks slice's URL panel.

## 5. Life of a run

```mermaid
stateDiagram-v2
  [*] --> queued: POST /workflows/:id/runs<br/>or POST /hooks/:id/:token
  queued --> running: a worker claims it (atomic, sets a lease)
  running --> running: heartbeat every LEASE_MS/3
  running --> waiting: reaches an approval node<br/>(lease released, time used saved)
  waiting --> queued: owner approves
  waiting --> failed: owner rejects
  running --> succeeded
  running --> failed: a node fails / time limit
  running --> cancelled: cancel flag seen at a heartbeat
  queued --> cancelled: cancelled before a worker took it
  running --> running: worker crashed, lease expired,<br/>another worker resumes (finished nodes are not re-run)
```

Key rules, and where they live:

| Rule | Code |
|---|---|
| Claiming is atomic, so two workers never take the same run | `runs/src/data/mongo-run-store.ts` → `claim` |
| Every worker write is fenced by `lease.owner`; a worker that lost its lease writes nothing | same file: `saveNode`, `finish`, `release` |
| The time limit counts execution only, not approval waits | `runs/src/domain/budget.ts` (+ regression tests) |
| A node runs only if an incoming edge is live; the branch not taken is skipped | `engine/src/engine.ts` |
| Nodes in the same level run in parallel | `engine/src/engine.ts` (`Promise.all` per level) |
| Only idempotent node types retry | `engine/src/catalog.ts` → `attempts` |

## 6. Adding a feature: a recipe

Example: a **credentials** slice (encrypted API keys that nodes reference by id).

1. `packages/slices/credentials/` with `package.json` (exports `./server`, `./web`, `./contract`) and `tsconfig.json`. Copy them from `webhooks/`.
2. `src/domain/`: the `Credential` type and pure rules.
3. `src/app/ports.ts`: `CredentialRepository`, and `Cipher` for encryption. `src/app/use-cases.ts`: create, list (without secrets), resolve-for-worker.
4. `src/data/`: `mongo-credential-repository.ts` (collection `credentials`, the only code that touches it) and `memory-credential-repository.ts`.
5. `src/api/credentials.controller.ts`, then `src/contract.ts` for the shapes.
6. `src/web/`: `credentials.api.ts`, `credentials.queries.ts`, screens with `.module.css` files.
7. `src/server.ts`: `buildCredentialsSlice(ports)` and `createCredentialsSlice(db)`.
8. Wire it in `apps/api/src/server.ts` (and give other slices what they need through ports), then in `apps/web`.
9. Add `'credentials'` to `SLICES` in `eslint.config.js`, then run `npm run check`.
10. Tests: use cases and controller with the in-memory repository; the MongoDB repository in a `*.integration.test.ts`.

## 7. Frontend conventions

- **Data:** TanStack Query. Each slice has `*.queries.ts` (hooks) over `*.api.ts` (calls through `@flowforge/platform/web`, which sends the CSRF header and handles 401 by returning to sign-in).
- **Styling:** CSS Modules next to each component, and only `var(--token)` values from `packages/ui/src/tokens.css`. Oxblood is for chrome and primary actions, steel for secondary actions and the canvas grid. Status colours are separate, so *failed* (`#c23b3b` plus an icon) never looks like the brand colour.
- **Live runs:** `useLiveRun` opens an EventSource to `/runs/:id/events` and falls back to polling every second if the stream fails.
- **Routing:** TanStack Router, URLs as state: `/workflows/:id?mode=runs&run=<id>&node=<id>` can be shared and reloaded.
- **Accessibility:** every control has a label, errors are tied to fields with `aria-describedby`, status is never shown by colour alone, dialogs use native `<dialog>`, and focus rings are visible.

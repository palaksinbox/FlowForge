# Deploying FlowForge

There are two supported shapes. Start with the free one; move to the split one when you need FlowForge awake all the time or more than one worker.

| | **A. Free: single service** | **B. Split services (paid)** |
|---|---|---|
| Processes | 1: web app + API + worker in one container | 3: web/nginx gateway, private API, background worker(s) |
| Hosting | Render free web service | Render web service + private service + background worker (or any Docker host) |
| Database | MongoDB Atlas free cluster | MongoDB Atlas (paid tier: backups, private networking) |
| Cost | $0 | about $20–30 a month on Render starter plans, plus Atlas |
| Always on | **No.** It sleeps after 15 min without traffic; the next request takes about a minute | Yes |
| Good for | Portfolio, demos, trying it with real users | Real workloads |

Both use the same code and the same Dockerfile. The single service is the Dockerfile's default stage; the split services are its `api`, `worker` and `web` stages (see `docker-compose.yml`).

```mermaid
flowchart LR
  subgraph A["A. Free"]
    U1((Browser)) -- HTTPS --> S["Render free web service<br/>web app + /api + worker"]
    S -- "TLS, password" --> M1[("Atlas free cluster")]
  end
  subgraph B["B. Split"]
    U2((Browser)) -- HTTPS --> G["Gateway (nginx + web app)"]
    G -- private network --> P["API (private)"]
    W["Worker(s)"] --> M2[("Atlas")]
    P --> M2
  end
```

---

## A. Free deployment (Render + MongoDB Atlas), step by step

You need accounts on GitHub, Render and MongoDB Atlas (all free). About 20 minutes.

### 1. Put the code on GitHub

```bash
git init && git add . && git commit -m "FlowForge"
# create an empty repository on github.com, then:
git remote add origin https://github.com/<you>/flowforge.git
git push -u origin main
```

### 2. Create the database on MongoDB Atlas

1. **Create a free cluster.** Pick AWS and the region nearest your Render region (Render `singapore` pairs with AWS `ap-southeast-1` Singapore or `ap-south-1` Mumbai).
2. **Database Access → Add user.** Pick password authentication and generate a long password. Give it the role *Read and write to any database*, or better, a custom role limited to the `flowforge` database.
3. **Network Access.** Leave it empty for now; you'll add Render's addresses in step 4.
4. **Connect → Drivers.** Copy the connection string and put your password in it:
   `mongodb+srv://flowforge:<password>@<cluster>.mongodb.net/?retryWrites=true&w=majority`
   Atlas always uses TLS, so the connection is encrypted.

### 3. Create the service on Render

1. Render dashboard → **New → Blueprint** → pick your repository. Render reads `render.yaml`.
2. When asked, paste the Atlas connection string as `MONGO_URL`. Leave `LLM_API_KEY` and `LLM_MODEL` empty unless you want the LLM node.
3. **Apply.** Render generates `JWT_SECRET` (random, 256-bit), builds the Docker image and starts it. The first build takes about 5 minutes.

The first deploy fails its health check: Atlas doesn't allow Render's addresses yet. That's expected; the next step fixes it.

### 4. Let Render reach Atlas

1. In Render, open the service → **Connect → Outbound**. Copy the IP ranges listed.
2. In Atlas → **Network Access → Add IP address**: add each range.
3. Render → **Manual Deploy → Deploy latest commit**. The health check (`/api/health`) now answers 200 and the service goes live at `https://flowforge-xxxx.onrender.com`.

> Render's outbound ranges are shared by all Render services in that region, so this list narrows access, but it doesn't make Atlas private. The database password and TLS are what protect it. Never use `0.0.0.0/0` (open to everyone) except to debug for a few minutes. For private networking, use the paid set-up in part B.

### 5. Check it

- Open the URL, create an account, build a workflow, press **Run**.
- `https://<your-app>/api/health` → `{"ok":true,"storage":"mongodb"}`
- Webhooks: open a workflow with a webhook trigger; the inspector shows `https://<your-app>/api/hooks/...`.

### 6. Optional: your own domain

Render → service → **Settings → Custom Domains** → add `flowforge.yourdomain.com`, then create the CNAME record Render shows at your DNS provider (Cloudflare works; set the record to **DNS only**, the grey cloud, so Render can issue the certificate). Render issues and renews HTTPS certificates automatically.

### What "free" means in practice

**Sleeping: nothing happens while the service is asleep.** After 15 minutes without inbound requests, Render stops the service, worker included:

- Queued runs **wait**. They start only after something wakes the service (a visitor, a webhook call, an uptime check) and the worker restarts, which takes about a minute.
- A run **waiting for approval** stays waiting. The approver has to open the app, which wakes it, before they can click Approve.
- A run **in progress** when Render stops the service goes through the normal shutdown below: the current node may finish, and the run is handed back and resumes after the next wake-up.
- **Webhook senders** whose timeout is shorter than about a minute will see the first call fail while the service wakes, and must retry.

Nothing is lost (runs are stored in MongoDB), but nothing is on time either. If you need it awake, either keep it pinged (see Monitoring below) or move to part B.

**One process does everything.** The web app, the API and the worker share one container with 512 MB of RAM:

- A busy worker slows the API. Limits keep this bounded: 2 runs at a time, 20 s per node, 100 KB per node output, 200 KB per HTTP response.
- A crash takes all three down at once. The process logs the error, exits, and Render restarts it. Runs it held are picked up again when their leases expire (30 s).
- Part B removes both problems.

**Other limits:**

- **750 free instance hours a month** per Render workspace: enough for one service running all the time.
- **Atlas free cluster:** 512 MB of storage, about 100 operations a second, **no backups**. Finished runs are deleted after 30 days.

### Deploys, restarts and crashes: what happens to running workflows

| Event | What the worker does | Result |
|---|---|---|
| Deploy or sleep (Render sends SIGTERM; the kill comes 30 s later) | Stops claiming at once. No run starts a new node. The node running now may finish and save, for up to `SHUTDOWN_GRACE_MS` (25 s) | The run is handed back and resumes on the next start, without repeating finished nodes |
| A node outlasts the grace period | Its run is handed back immediately, and the late result is ignored | Another worker can take it at once. That node may run twice (at-least-once) |
| A claim arrives during shutdown | It's handed back unrun | No work starts after shutdown begins |
| Crash or SIGKILL | Nothing; the process is gone | Its runs are claimed again when their 30 s lease expires |
| Two instances during a deploy (Render overlaps old and new for about a minute) | Both claim from the same queue | Claims are atomic and writes are fenced by lease owner, so no run executes twice (tested with 2 workers × 20 runs on MongoDB) |

---

---

## B. Split services (when you outgrow free)

Same image, three services, matching `docker-compose.yml`:

| Service | Dockerfile stage | Render type | Environment |
|---|---|---|---|
| Gateway | `web` (nginx + built app) | Web service (public) | Change `proxy_pass` in `nginx.conf` to the API's private address |
| API | `api` | Private service | `MONGO_URL`, `JWT_SECRET`, `COOKIE_SECURE=true`, `TRUST_PROXY=true` |
| Worker | `worker` | Background worker (scale to N) | `MONGO_URL`, `LLM_*`, `CONCURRENCY`, `LEASE_MS` |

Keep the browser, `/api` and `/api/hooks` on **one origin** (the gateway). Then cookies stay host-only, there is no CORS, and live updates (Server-Sent Events) work without extra set-up. `nginx.conf` already turns off response buffering for them.

On Atlas, a paid tier adds backups and private networking (private endpoints or VPC peering) instead of IP lists.

---

## Secrets: keep them apart

| Secret | Used by | Where it lives | Rotate by |
|---|---|---|---|
| `JWT_SECRET` (session signing) | API | Render env var (`generateValue`) | Change it: every session ends and users sign in again |
| Atlas database password | API, worker | Inside `MONGO_URL`, Render env var | Atlas → Database Access → edit user, then update `MONGO_URL` |
| `LLM_API_KEY` | worker | Render env var | At the LLM provider, then update the env var |
| Webhook tokens | per workflow | `webhooks` collection (random, 256-bit) | **Generate a new URL** in the editor |
| Credential encryption key | (planned, see below) | Render env var, never in MongoDB | Versioned keys + re-encryption |

None of these go in git; `.env` is git-ignored and `render.yaml` holds only names, never values.

## Security checklist for a public deployment

Done in the code:

- [x] HTTPS everywhere (Render-managed certificates), HSTS sent when `COOKIE_SECURE=true`
- [x] Session JWT: HS256 only, issuer, audience and expiry required, 12 h, payload holds only the user id
- [x] Cookie: httpOnly, Secure, SameSite=Strict, path `/api`
- [x] CSRF: SameSite + required custom header + `Origin` must be this site
- [x] Content-Security-Policy (`script-src 'self'`), `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`
- [x] bcrypt passwords, same answer and timing for unknown email and wrong password, 10 attempts/min/IP (with `TRUST_PROXY=true` behind Render)
- [x] Ownership checked on every workflow, run and webhook (other users get 404)
- [x] Input validated with zod; 1 MB request bodies; 100 KB per node output; errors never include internals
- [x] HTTP node SSRF guard (private and metadata IPs blocked at connect time, no redirects)
- [x] Health checks: `/api/live` (process) and `/api/health` (database)

Not done yet. Know these before inviting real users:

- [ ] **Credentials are stored in plain text.** An API key typed into an HTTP node's headers is saved as-is in MongoDB and appears in run output. Planned fix: a `credentials` slice with AES-256-GCM, the key in an env var, nodes referencing credentials by id, decryption only in the worker, redaction from outputs and logs.
- [ ] No server-side session revocation (logout clears the cookie; a stolen cookie stays valid until it expires).
- [ ] No error tracking service (e.g. Sentry). Unexpected errors are logged as JSON with their stack, then the process restarts; see Monitoring below.
- [ ] No rate limit on run starts and webhook calls beyond the per-user quota of active runs.

## Monitoring (free)

1. **Logs:** Render → service → **Logs**. Every line is JSON. Search for `"level":"error"`; crashes log `uncaught exception` or `unhandled promise rejection` with a stack, and worker lines carry `runId` and `nodeId`.
2. **Uptime and alerts:** create a free HTTP monitor (for example UptimeRobot or Better Stack) on `https://<your-app>/api/health`, with an email alert. `/api/health` answers 200 only when MongoDB answers too.
   - A check every 5–10 minutes **keeps the free service awake** (it counts as traffic). One service awake all month fits in the 750 free hours, but it uses them all, so don't do this for a second free service.
   - Without the monitor, the service sleeps and wakes on demand, as described above.
3. **Database:** Atlas → your cluster → **Metrics** (operations per second against the free limit of about 100, connections, storage).

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| Deploy fails its health check; logs show `MongoServerSelectionError` | Atlas doesn't allow Render's IPs, or the password in `MONGO_URL` is wrong | Step 4; check the connection string (URL-encode special characters in the password) |
| Logs show `MongoServerSelectionError ... SSL alert number 80` | Atlas Network Access doesn't list Render's outbound IPs | Render → Connect → Outbound: add each range in Atlas → Network Access, then redeploy |
| Logs show `bad auth` with `ScramSHA256` | Atlas knows the user, but the password in `MONGO_URL` is wrong | Reset the password (Autogenerate = letters and digits only) and replace the whole `<db_password>`, brackets included |
| Logs show `bad auth` with `ScramSHA1` | Atlas doesn't know the username (typo, other project, or the user isn't deployed yet) | Copy the name from Atlas → Database Access; wait for the "deploying your changes" banner to clear |
| Not sure whether `MONGO_URL` is right | — | Test it locally (your IP must be in Network Access): `read -rs MONGO_URL; docker run --rm --entrypoint mongosh mongo:7 "$MONGO_URL" --quiet --eval 'db.runCommand({ping:1}).ok'; unset MONGO_URL` prints `1` when it works |
| Logs say `Invalid configuration ... JWT_SECRET` | Missing or shorter than 32 characters | Let Render generate it (`render.yaml` does) |
| Sign-in works but you're signed out at once | Served over plain HTTP with `COOKIE_SECURE=true` | Use the `https://` URL |
| `Requests from other sites are not allowed.` | The page and the API are on different origins | Serve both from one host (both shapes above already do) |
| Live run updates stop | A proxy buffers responses | nginx: `proxy_buffering off` (set already); the UI falls back to polling every second |
| First request takes about a minute | Free service was asleep | Expected on the free plan |

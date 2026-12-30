# FlowSaga

**Multi-tenant workflow and Saga orchestration engine** built on the MERN stack.

Design a workflow as a graph, run it, watch each step live, and, when a step fails, undo the completed ones in reverse order.

> **Project status:** educational MVP. Workflows execute inside the API process. It is not a production-grade distributed orchestrator. See [Limitations](#limitations).

![FlowSaga workflow builder](screenshots/homepage.png)

## Contents

- [Features](#features)
- [How it works](#how-it-works)
- [Quick start](#quick-start)
- [Try a rollback](#try-a-rollback)
- [Configuration](#configuration)
- [Workflow reference](#workflow-reference)
- [API](#api)
- [Testing](#testing)
- [Deployment](#deployment)
- [Security](#security)
- [Limitations](#limitations)

## Features

| Area | What you get |
|---|---|
| **Design** | React Flow editor, DAG validation, IF/ELSE branching |
| **Execution** | Exponential, linear or fixed retry backoff; persisted run logs |
| **Recovery** | Reverse-order compensation, dead-letter queue with replay and resolve |
| **Live view** | Run and node events streamed over Socket.IO, per tenant |
| **Triggers** | Event-driven runs using MongoDB Change Streams |
| **Tenancy** | Email/password accounts (JWT), hashed API keys, quotas, rate limits |
| **Operations** | Dashboard with run counts, durations, failure rate and a 7-day failure series |

**Stack:** React 18, Vite, React Flow, Node.js, Express, Socket.IO, Mongoose, MongoDB.

## How it works

```mermaid
flowchart LR
    UI[React client] -- REST + JWT --> API[Express API]
    EXT[External services] -- REST + API key --> API
    API -- live events --> UI
    API --> RUN[Workflow runner]
    RUN --> DB[(MongoDB)]
    DB -- change stream: new events --> RUN
    RUN -- HTTPS actions and undo calls --> EXT
```

1. The runner sorts the workflow graph into dependency order and runs the nodes **one at a time**.
2. After each reversible step succeeds, it records how to undo it in a **Saga journal** on the run.
3. If a step fails, it is retried. Once retries are used up, a **dead-letter entry** is created.
4. The journal is then replayed backwards to compensate the completed steps.

| Run status | Meaning |
|---|---|
| `running` | In progress |
| `completed` | All activated nodes succeeded |
| `compensated` | A step failed and every attempted undo succeeded |
| `compensation-partial` | A step failed and only some undos succeeded |
| `failed` | A step failed and nothing was undone |

## Quick start

### Requirements

- Node.js 20 or newer, and npm
- MongoDB: a local server or MongoDB Atlas. **Event triggers need a replica set** (Atlas already is one).

To start a single-node replica set with Docker:

```bash
docker run -d --name flowsaga-mongo -p 27017:27017 mongo:7 mongod --replSet rs0 --bind_ip_all
# wait a few seconds for MongoDB to start, then:
docker exec flowsaga-mongo mongosh --quiet --eval 'rs.initiate({_id:"rs0",members:[{_id:0,host:"localhost:27017"}]})'
```

### Install and run

```bash
npm install
npm run install:all
cp server/.env.example server/.env   # Windows: copy server\.env.example server\.env
```

Edit `server/.env`: set `JWT_SECRET` to a long random value and check `MONGODB_URI`. For the Docker replica set above:

```ini
MONGODB_URI=mongodb://127.0.0.1:27017/saga_orchestrator?replicaSet=rs0
```

Then start both apps:

```bash
npm run dev
```

| Service | URL |
|---|---|
| Web app | http://localhost:5173 |
| API health check | http://localhost:5000/api/health |

Create an account, then choose **Open workspace**.

## Try a rollback

1. In the workspace, click **New workflow**.
2. Select the first node, set **Action** to *Create database record*, and enter the record key `order-1`. Set **Compensation** to *Run compensation*.
3. Select the last node and set **Action** to *Fail (test rollback)*.
4. Click **Save**, then **Run workflow**, and accept the default input.

The last node fails after its retries, the record is deleted again, and the run ends as `compensated`. The failed task appears in the **Dead-letter queue**.

## Configuration

Server settings go in `server/.env`.

| Variable | Purpose | Default |
|---|---|---|
| `PORT` | API port | `5000` |
| `MONGODB_URI` | MongoDB connection string | `mongodb://127.0.0.1:27017/saga_orchestrator` |
| `JWT_SECRET` | Signs login tokens. **Always set this**: the code has a public fallback value | insecure fallback |
| `CLIENT_ORIGIN` | Allowed browser origin | `http://localhost:5173` |
| `TENANT_WORKFLOW_QUOTA` | Workflows per tenant | `100` |
| `TENANT_DAILY_RUN_QUOTA` | Runs per tenant in a rolling 24 hours | `1000` |
| `TENANT_REQUESTS_PER_MINUTE` | Request limit per tenant, per API process | `120` |
| `DEMO_API_KEY` | Shared key that can access **any** tenant. Local testing only | unset (disabled) |
| `MONGO_RS_TEST_URI` | Test database for the integration test (set in the shell, not `.env`) | unset |

The client reads `VITE_API_URL` at build time (default `http://localhost:5000`).

## Workflow reference

### Actions

| Action | Behaviour | Undo | Configure in |
|---|---|---|---|
| `log` | Records a message | none | UI |
| `transform` | Demo placeholder | none | UI |
| `wait` | Pauses up to 10 seconds | none | UI |
| `fail` | Always fails, for testing | none | UI |
| `record-create` | Creates a tenant record | Deletes it | UI |
| `record-update` | Updates or creates a record | Restores the previous state | UI |
| `record-delete` | Deletes a record | Recreates it | UI |
| `condition` | Chooses the TRUE or FALSE branch | none | UI |
| `http-request`, `webhook` | Calls an HTTPS endpoint | Calls your undo URL, if set | UI (headers: API only) |
| `script-transform` | Declarative data transformation | none | API only |

> **Editor tip:** fields such as the condition path, record value and compensation mode show a suggested value before it is saved. Type or select each one explicitly.

### Retries

| Field | Range | Default |
|---|---|---|
| `retries` | 0 to 5 | 2 |
| `retryStrategy` | `exponential`, `linear`, `fixed` | `exponential` |
| `retryDelayMs` | 100 to 30,000 | 500 |
| `maxRetryDelayMs` | 100 to 60,000 | 8,000 |

Undo calls are attempted once and are not retried.

### Branching

Set a context path (for example `input.status`), an operator and a comparison value. Connect two outgoing edges and label them **TRUE** and **FALSE** in the inspector.

Operators: `truthy`, `exists`, `equals`, `not-equals`, `greater-than`, `less-than`, `contains`. Run input and event payloads are available under `input`.

### External HTTP actions

- URLs must use HTTPS. Private and local network addresses are blocked, and redirects are rejected.
- Timeout: 8 seconds. Request limit: 256 KB. Response limit: 1 MB.
- Undo calls carry an `idempotency-key` header. Your endpoint must honour it.
- External side effects are **not** atomic with the workflow.

### Declarative transforms

Operations: `set`, `pick`, `omit`, `uppercase`, `lowercase`, `trim`, `toNumber`, `add`, `multiply`, `append`, `prepend`.

```json
{
  "action": "script-transform",
  "transformInput": { "customer": "  flow saga  ", "quantity": 2 },
  "transformSteps": [
    { "op": "trim", "path": "customer" },
    { "op": "uppercase", "path": "customer" },
    { "op": "add", "path": "quantity", "value": 3 }
  ]
}
```

Transforms run in a Worker Thread with a 1.5-second timeout, 50-step cap and 256 KB input cap. No user code is executed.

## API

`GET /api/health` and `/api/auth/*` are public. Other routes need either:

- `Authorization: Bearer <token>`, or
- `x-api-key` **and** `x-tenant-id`

Create keys on the **API keys** page. Each key is shown once.

| Method | Route | Purpose |
|---|---|---|
| POST | `/api/auth/register` | Create an account (`name`, `email`, `password`, `workspace`) |
| POST | `/api/auth/login` | Get an 8-hour token |
| GET | `/api/auth/me` | Current user |
| GET, POST | `/api/workflows` | List or create workflows |
| GET, PUT, DELETE | `/api/workflows/:id` | Read, update or delete |
| POST | `/api/workflows/:id/run` | Run now; responds when the run finishes |
| GET | `/api/runs`, `/api/runs/:id` | Recent runs; one run with logs |
| GET | `/api/dashboard` | Tenant metrics |
| GET | `/api/dlq` | Dead-letter entries |
| POST | `/api/dlq/:id/replay` | Re-run the whole workflow |
| PATCH | `/api/dlq/:id/resolve` | Mark resolved |
| GET, POST | `/api/api-keys` | List or create keys |
| POST | `/api/api-keys/:id/rotate` | Rotate a key |
| DELETE | `/api/api-keys/:id` | Revoke a key |
| GET, POST | `/api/events` | List or submit trigger events |

Replay starts from the first node and does **not** resend the original input. Check that repeating earlier steps is safe.

### Event triggers

Triggers are configured through the API. Save a workflow with a `trigger`:

```bash
curl -X POST http://localhost:5000/api/workflows \
  -H "Content-Type: application/json" \
  -H "x-tenant-id: YOUR_TENANT_ID" -H "x-api-key: YOUR_API_KEY" \
  -d '{"name":"On order created",
       "trigger":{"enabled":true,"eventType":"order.created"},
       "nodes":[{"id":"a","data":{"action":"log","label":"Order received"}}],
       "edges":[]}'
```

Then send an event:

```bash
curl -X POST http://localhost:5000/api/events \
  -H "Content-Type: application/json" \
  -H "x-tenant-id: YOUR_TENANT_ID" -H "x-api-key: YOUR_API_KEY" \
  -d '{"type":"order.created","payload":{"orderId":"A-100"}}'
```

Each event starts up to 25 matching workflows.

> **Warning:** the editor does not preserve triggers. Saving a triggered workflow from the UI clears its trigger. Update such workflows through the API, including `trigger` in every `PUT`.

## Testing

```bash
npm test        # backend tests
npm run check   # backend syntax check
npm run build   # production frontend build
```

The replica-set integration test is skipped unless you provide a disposable database:

```bash
MONGO_RS_TEST_URI='mongodb://127.0.0.1:27017/flowsaga_test?replicaSet=rs0' npm test
```

GitHub Actions ([`ci.yml`](.github/workflows/ci.yml)) is configured to run the tests against a replica set, check syntax and build the frontend.

### Load tests

These measure how fast the API handles run submissions, **not** distributed execution capacity. Raise `TENANT_REQUESTS_PER_MINUTE` and `TENANT_DAILY_RUN_QUOTA` on a test server first.

```bash
# Node script: 1,000 requests, up to 100 at a time
API_URL=http://localhost:5000 TENANT_ID=your-tenant API_KEY=your-key CONCURRENCY=1000 node scripts/load-test.mjs

# k6: virtual users
API_URL=http://localhost:5000 TENANT_ID=your-tenant API_KEY=your-key VUS=1000 DURATION=30s k6 run loadtest/flowsaga.js
```

## Deployment

### Docker Compose

```bash
cp .env.example .env    # set JWT_SECRET
docker compose build api
docker compose build --build-arg VITE_API_URL=http://localhost:5000 client
docker compose up
```

Open http://localhost:8080.

The build argument is required for now: the client Dockerfile defaults `VITE_API_URL` to `/api`, while the client code also adds `/api`, so requests would go to `/api/api/...`.

### Kubernetes (starting point only)

The files in `k8s/` need these fixes before use:

| Issue | Fix |
|---|---|
| The secret has no `JWT_SECRET`, so the public fallback is used | Add a strong `JWT_SECRET` |
| The secret sets a placeholder `DEMO_API_KEY`, which opens every tenant | Remove it |
| `client/nginx.conf` proxies to `api`, but the service is `flowsaga-api` | Make the names match |
| The API has 2 replicas, and each one would process every event | Set `replicas: 1` and do not apply `hpa.yaml` |
| The MongoDB replica set is not initialised | Run `rs.initiate()` in the `mongo-0` pod |
| The client image has the `/api/api` problem above | Build with a browser-reachable `VITE_API_URL` and match `CLIENT_ORIGIN` |

## Security

- Passwords are hashed with bcrypt. API keys are stored as SHA-256 hashes.
- Set `JWT_SECRET`, leave `DEMO_API_KEY` unset, and use HTTPS outside local development.
- Tenants share MongoDB collections and are separated by a `tenantId` field.
- Worker Threads are not a sandbox. Do not add arbitrary code execution to the transform worker.
- Never commit `.env` files, credentials or keys.

## Limitations

- No durable job queue or distributed workers. A crash mid-run can leave a run `running` with no compensation.
- No exactly-once processing. The event consumer has no resume tokens or leasing, so events sent while the API is down are not picked up later.
- No handling of concurrent writes to the same record during compensation.
- Quotas can be exceeded by simultaneous requests, and rate limits are not shared between instances.
- Nodes run sequentially. This is not a BPMN engine.
- The dashboard's failure rate counts only `failed` runs, not compensated ones, and always shows 120 requests per minute.
- No verified load, scale or production deployment results.

## Project structure

```text
.
├── client/              React app (src/main.jsx, src/style.css)
├── server/
│   ├── src/
│   │   ├── routes/      api.js, auth.js
│   │   ├── middleware/  tenant.js (auth and rate limit)
│   │   ├── services/    runner, graph, change-streams, transform
│   │   ├── models.js
│   │   └── index.js
│   └── test/
├── k8s/                 Kubernetes manifests
├── loadtest/            k6 script
├── scripts/             Node load test
├── screenshots/
└── docker-compose.yml
```

## Screenshots

| Operations | Execution history |
|---|---|
| ![Operations overview](screenshots/oo.png) | ![Execution history](screenshots/eh.png) |

**Dead-letter queue**

![Dead-letter queue](screenshots/dlq.png)

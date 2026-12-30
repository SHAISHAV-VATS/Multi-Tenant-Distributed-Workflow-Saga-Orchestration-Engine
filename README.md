# FlowSaga

**Multi-tenant workflow orchestration with Saga-based compensation.**

FlowSaga is an educational MERN application for designing graph-based workflows, monitoring their execution, and compensating completed steps in reverse order when a run fails.

[![CI](https://github.com/SHAISHAV-VATS/Multi-Tenant-Distributed-Workflow-Saga-Orchestration-Engine/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/SHAISHAV-VATS/Multi-Tenant-Distributed-Workflow-Saga-Orchestration-Engine/actions/workflows/ci.yml)

> **Project status:** Educational MVP. Workflows execute inside the API process; this project is not a production-grade distributed orchestrator. See [Limitations](#limitations).

![FlowSaga workflow builder](screenshots/homepage.png)

## Contents

- [Key features](#key-features)
- [Using the workspace](#using-the-workspace)
- [How it works](#how-it-works)
- [Quick start](#quick-start)
- [Verify rollback behavior](#verify-rollback-behavior)
- [Configuration reference](#configuration-reference)
- [Workflow configuration](#workflow-configuration)
- [API](#api)
- [Testing](#testing)
- [Security](#security)
- [Limitations](#limitations)
- [Project structure](#project-structure)
- [Screenshots](#screenshots)

## Key features

| Area | What you get |
|---|---|
| **Design** | React Flow editor, DAG validation, IF/ELSE branching |
| **Execution** | Exponential, linear or fixed retry backoff; persisted run logs |
| **Recovery** | Reverse-order compensation, dead-letter queue with replay and resolve |
| **Live view** | Run and node events streamed over Socket.IO, per tenant |
| **Triggers** | Event-driven runs using MongoDB Change Streams |
| **Tenancy** | Email/password accounts (JWT), hashed API keys, quotas, rate limits |
| **Operations** | Dashboard with run counts, durations, failure rate and a 7-day failure series |

**Technology stack:** React 18, Vite, React Flow, Node.js, Express, Socket.IO, Mongoose, and MongoDB.

![FlowSaga workspace overview](screenshots/homepage2.png)

## Using the workspace

1. **Design:** Add and connect nodes on the canvas, configure each task, and confirm that the graph is a valid DAG.
2. **Execute:** Save and run a workflow from the builder, or start it with a configured event. See [Event triggers](#event-triggers).
3. **Observe and recover:** Follow live run and node events, review past runs in **Execution history**, and monitor metrics in **Operations**. Failed tasks appear in the **Dead-letter queue**, where they can be replayed or resolved.

Use **API keys** to create and manage tenant-scoped integration credentials.

## How it works

```mermaid
flowchart LR
    UI[React client] -- REST + JWT --> API[Express API]
    EXT[External services] -- REST + API key --> API
    API -- live events --> UI
    API --> RUN[Workflow runner]
    RUN --> DB[(MongoDB)]
    DB -- change stream: new events --> RUN
    RUN -- HTTPS actions and compensation calls --> EXT
```

1. The runner sorts the workflow graph into dependency order and runs the nodes **one at a time**.
2. After each reversible step succeeds, it records how to undo it in a **Saga journal** on the run.
3. If a step fails, it is retried. Once retries are used up, a **dead-letter entry** is created.
4. The journal is then replayed backwards to compensate the completed steps.

| Run status | Meaning |
|---|---|
| `running` | In progress |
| `completed` | All activated nodes succeeded |
| `compensated` | A step failed and every compensation attempt succeeded |
| `compensation-partial` | A step failed and only some compensation attempts succeeded |
| `failed` | A step failed and no completed step was compensated |

## Quick start

### Prerequisites

- Node.js 20 or newer and npm
- Docker Compose for the recommended setup, or a MongoDB server / Atlas connection string

**Event triggers require MongoDB Change Streams, which are available on replica sets.** The Docker Compose setup below starts a single-node replica set automatically. A standalone MongoDB server supports persistence but not event-trigger processing.

### Option 1: Run the full stack with Docker Compose

From the repository root, create the Compose environment file:

```powershell
Copy-Item .env.example .env
```

On macOS or Linux:

```bash
cp .env.example .env
```

Set `JWT_SECRET` in `.env` to a long, random value, then build and start the services:

```bash
docker compose up --build
```

| Service | URL |
|---|---|
| Web app | http://localhost:8080 |
| API health check | http://localhost:5000/api/health |

### Option 2: Run the apps from source

Install the root and application dependencies:

```bash
npm install
npm run install:all
```

Create `server/.env`:

```powershell
Copy-Item server\.env.example server\.env
```

On macOS or Linux:

```bash
cp server/.env.example server/.env
```

Set `JWT_SECRET` to a long, random value and configure `MONGODB_URI`. For MongoDB Atlas, use your Atlas connection string. For a local replica set named `rs0`, use:

```ini
MONGODB_URI=mongodb://127.0.0.1:27017/saga_orchestrator?replicaSet=rs0
```

Start the API and frontend:

```bash
npm run dev
```

| Service | URL |
|---|---|
| Web app | http://localhost:5173 |
| API health check | http://localhost:5000/api/health |

Create an account, then select **Open workspace** to access the workflow editor.

## Verify rollback behavior

1. In the workspace, click **New workflow**.
2. Select the first node, set **Action** to *Create database record*, and enter the record key `order-1`. Set **Compensation** to *Run compensation*.
3. Select the last node and set **Action** to *Fail (test rollback)*.
4. Click **Save**, then **Run workflow**, and accept the default input.

The final node fails after exhausting its retries. FlowSaga then deletes the record created by the first node, and the run finishes with the `compensated` status. The failed task is listed in the **Dead-letter queue**.

## Configuration reference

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
| `MONGO_RS_TEST_URI` | Optional disposable replica-set database used by integration tests | unset |

The client reads `VITE_API_URL` at build time (default `http://localhost:5000`).

## Workflow configuration

### Actions

| Action | Behaviour | Undo | Configure in |
|---|---|---|---|
| `log` | Records a message | none | UI |
| `transform` | Demonstration placeholder | none | UI |
| `wait` | Pauses up to 10 seconds | none | UI |
| `fail` | Always fails, for testing | none | UI |
| `record-create` | Creates a tenant record | Deletes it | UI |
| `record-update` | Updates or creates a record | Restores the previous state | UI |
| `record-delete` | Deletes a record | Recreates it | UI |
| `condition` | Chooses the TRUE or FALSE branch | none | UI |
| `http-request`, `webhook` | Calls an HTTPS endpoint | Calls your undo URL, if set | UI (headers: API only) |
| `script-transform` | Declarative data transformation | none | API only |

### Retries

| Field | Range | Default |
|---|---|---|
| `retries` | 0 to 5 | 2 |
| `retryStrategy` | `exponential`, `linear`, `fixed` | `exponential` |
| `retryDelayMs` | 100 to 30,000 | 500 |
| `maxRetryDelayMs` | 100 to 60,000 | 8,000 |

Compensation calls are attempted once and are not retried.

### Branching

Set a context path (for example `input.status`), an operator and a comparison value. Connect two outgoing edges and label them **TRUE** and **FALSE** in the inspector.

Operators: `truthy`, `exists`, `equals`, `not-equals`, `greater-than`, `less-than`, `contains`. Run input and event payloads are available under `input`.

### External HTTP actions

- URLs must use HTTPS. Private and local network addresses are blocked, and redirects are rejected.
- Timeout: 8 seconds. Request limit: 256 KB. Response limit: 1 MB.
- Compensation calls include an `idempotency-key` header. The receiving endpoint should honor this key to avoid duplicate side effects.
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

Transforms run in a Worker Thread with a 1.5-second timeout, a maximum of 50 operations, and a 256 KB input limit. Arbitrary user code is not executed.

## API

`GET /api/health` and `/api/auth/*` are public. All other routes require one of:

- `Authorization: Bearer <token>`, or
- `x-api-key` **and** `x-tenant-id`

Create keys on the **API keys** page. Each new key is displayed only once.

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

Replay starts from the first node and does **not** restore or resend the original input. Before replaying, verify that repeating earlier steps is safe.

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

> **Important:** The editor does not preserve triggers. Saving a triggered workflow from the UI clears its trigger. Update these workflows through the API and include `trigger` in every `PUT` request.

## Testing

```bash
npm test        # backend tests
npm run check   # backend syntax check
npm run build   # production frontend build
```

The replica-set integration test is skipped unless `MONGO_RS_TEST_URI` points to a disposable replica-set database. In PowerShell:

```powershell
$env:MONGO_RS_TEST_URI = 'mongodb://127.0.0.1:27017/flowsaga_test?replicaSet=rs0'
npm test
```

On macOS or Linux:

```bash
MONGO_RS_TEST_URI='mongodb://127.0.0.1:27017/flowsaga_test?replicaSet=rs0' npm test
```

GitHub Actions ([`ci.yml`](.github/workflows/ci.yml)) is configured to run the tests against a replica set, check syntax and build the frontend.

### Load tests

These scripts measure API run-submission throughput; they do **not** measure distributed execution capacity. On a dedicated test server, adjust `TENANT_REQUESTS_PER_MINUTE` and `TENANT_DAILY_RUN_QUOTA` as needed before running them.

```bash
# Node script: 1,000 requests, up to 100 at a time
API_URL=http://localhost:5000 TENANT_ID=your-tenant API_KEY=your-key CONCURRENCY=1000 node scripts/load-test.mjs

# k6: virtual users
API_URL=http://localhost:5000 TENANT_ID=your-tenant API_KEY=your-key VUS=1000 DURATION=30s k6 run loadtest/flowsaga.js
```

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
├── loadtest/            k6 script
├── scripts/             Node load test
└── screenshots/
```

## Screenshots

| Operations | Execution history |
|---|---|
| ![Operations overview](screenshots/oo.png) | ![Execution history](screenshots/eh.png) |

**Dead-letter queue**

![Dead-letter queue](screenshots/dlq.png)

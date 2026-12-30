# FlowSaga

**Multi-tenant workflow orchestration with Saga-based compensation.** FlowSaga is an educational MERN application for designing graph-based workflows, monitoring their execution, and compensating completed steps in reverse order when a run fails.

[![CI](https://github.com/SHAISHAV-VATS/Multi-Tenant-Distributed-Workflow-Saga-Orchestration-Engine/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/SHAISHAV-VATS/Multi-Tenant-Distributed-Workflow-Saga-Orchestration-Engine/actions/workflows/ci.yml)

> **Project status:** Educational MVP. Workflows run inside the API process; FlowSaga is not a production-grade distributed orchestrator. See [Limitations](#limitations).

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

| Area | Capabilities |
|---|---|
| **Workflow design** | Visual React Flow editor, DAG validation, and conditional branching |
| **Execution** | Configurable retry strategies and persisted run logs |
| **Recovery** | Reverse-order compensation and a dead-letter queue with replay and resolve actions |
| **Live monitoring** | Run and node events streamed over Socket.IO |
| **Event triggers** | MongoDB Change Streams |
| **Tenant management** | JWT accounts, hashed API keys, quotas, and rate limits |
| **Operations** | Run counts, durations, failure metrics, and a 7-day failure series |

**Technology stack:** React 18, Vite, React Flow, Node.js, Express, Socket.IO, Mongoose, and MongoDB.

![FlowSaga workspace overview](screenshots/homepage2.png)

## Using the workspace

1. **Design:** Add and connect nodes in the workflow builder, configure their actions, and validate the graph.
2. **Execute:** Save and run a workflow, or trigger it with a configured event. See [Event triggers](#event-triggers).
3. **Observe and recover:** Monitor live events, review runs in **Execution history**, view metrics in **Operations**, and inspect failed work in the **Dead-letter queue**.

Use **API keys** to manage tenant-scoped integration credentials. Newly created keys are shown only once.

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
    classDef service fill:#eef2ff,stroke:#4f46e5,color:#111827,stroke-width:1.5px;
    classDef external fill:#fff7ed,stroke:#c2410c,color:#431407,stroke-width:1.5px;
    classDef database fill:#ecfdf5,stroke:#047857,color:#064e3b,stroke-width:1.5px;
    class UI,API,RUN service;
    class EXT external;
    class DB database;
```

1. The runner orders nodes by dependency and executes them sequentially.
2. After each reversible step succeeds, its compensation details are recorded in the run's Saga journal.
3. Failed steps are retried. When retries are exhausted, a dead-letter entry is created.
4. The journal is replayed in reverse order to compensate completed steps.

| Run status | Meaning |
|---|---|
| `running` | Execution is in progress |
| `completed` | All activated nodes succeeded |
| `compensated` | A step failed and all compensation attempts succeeded |
| `compensation-partial` | Some compensations succeeded and others failed |
| `failed` | A step failed and no completed step was compensated |

## Quick start

### Prerequisites

- Node.js 20 or newer and npm
- MongoDB, either a local server or MongoDB Atlas

Event triggers require MongoDB Change Streams, which need a replica set. MongoDB Atlas provides this; a standalone MongoDB server supports persistence but not event-trigger processing.

### Install and run

From the repository root, install dependencies:

```bash
npm install
npm run install:all
```

Create `server/.env`:

```powershell
Copy-Item server\.env.example server\.env
```

On macOS or Linux, use `cp server/.env.example server/.env` instead.

Set `JWT_SECRET` to a long, random value and configure `MONGODB_URI`. For Atlas, use your Atlas connection string. For a local replica set named `rs0`:

```ini
MONGODB_URI=mongodb://127.0.0.1:27017/saga_orchestrator?replicaSet=rs0
```

Start the API and web app:

```bash
npm run dev
```

| Service | URL |
|---|---|
| Web app | http://localhost:5173 |
| API health check | http://localhost:5000/api/health |

Create an account, then select **Open workspace**.

## Verify rollback behavior

1. In the workspace, select **New workflow**.
2. On the first node, choose **Create database record**, enter `order-1` as the record key, and set compensation to **Run compensation**.
3. On the final node, choose **Fail (test rollback)**.
4. Save and run the workflow with the default input.

After retries are exhausted, FlowSaga compensates the record creation. The run should finish as `compensated`, and the failed task should appear in the **Dead-letter queue**.

## Configuration reference

Configure server settings in `server/.env`.

| Variable | Purpose | Default |
|---|---|---|
| `PORT` | API port | `5000` |
| `MONGODB_URI` | MongoDB connection string | `mongodb://127.0.0.1:27017/saga_orchestrator` |
| `JWT_SECRET` | Signs login tokens; replace the public fallback | Insecure fallback |
| `CLIENT_ORIGIN` | Allowed browser origin | `http://localhost:5173` |
| `TENANT_WORKFLOW_QUOTA` | Workflows allowed per tenant | `100` |
| `TENANT_DAILY_RUN_QUOTA` | Runs allowed per tenant in a rolling 24-hour period | `1000` |
| `TENANT_REQUESTS_PER_MINUTE` | Per-tenant request limit per API process | `120` |
| `DEMO_API_KEY` | Local testing key with access to every tenant | Unset (disabled) |
| `MONGO_RS_TEST_URI` | Disposable replica-set database for integration tests | Unset |

The client reads `VITE_API_URL` at build time (default: `http://localhost:5000`).

## Workflow configuration

### Actions

| Action | Behavior | Compensation | Configure in |
|---|---|---|---|
| `log` | Records a message | None | UI |
| `transform` | Demonstration placeholder | None | UI |
| `wait` | Pauses for up to 10 seconds | None | UI |
| `fail` | Always fails; intended for testing | None | UI |
| `record-create` | Creates a tenant record | Deletes it | UI |
| `record-update` | Updates or creates a record | Restores the previous state | UI |
| `record-delete` | Deletes a record | Recreates it | UI |
| `condition` | Selects the TRUE or FALSE branch | None | UI |
| `http-request`, `webhook` | Calls an HTTPS endpoint | Calls the configured compensation URL, if set | UI (headers: API only) |
| `script-transform` | Applies declarative data transformations | None | API only |

### Retries

| Field | Range | Default |
|---|---|---|
| `retries` | 0 to 5 | 2 |
| `retryStrategy` | `exponential`, `linear`, `fixed` | `exponential` |
| `retryDelayMs` | 100 to 30,000 | 500 |
| `maxRetryDelayMs` | 100 to 60,000 | 8,000 |

Compensation calls are attempted once and are not retried.

### Branching

Set a context path (for example, `input.status`), an operator, and a comparison value. Connect two outgoing edges and label them **TRUE** and **FALSE** in the inspector.

Supported operators: `truthy`, `exists`, `equals`, `not-equals`, `greater-than`, `less-than`, and `contains`. Run input and event payloads are available under `input`.

### External HTTP actions

- URLs must use HTTPS. Private and local network addresses are blocked, and redirects are rejected.
- Requests time out after 8 seconds; request and response limits are 256 KB and 1 MB, respectively.
- Compensation calls include an `idempotency-key` header. The receiving endpoint should honor it to prevent duplicate side effects.
- External side effects are not atomic with the workflow.

### Declarative transforms

Supported operations: `set`, `pick`, `omit`, `uppercase`, `lowercase`, `trim`, `toNumber`, `add`, `multiply`, `append`, and `prepend`.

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

Transforms run in a Worker Thread with a 1.5-second timeout, a 50-operation limit, and a 256 KB input limit. Arbitrary user code is not executed.

## API

`GET /api/health` and `/api/auth/*` are public. All other routes require either a bearer token or both `x-api-key` and `x-tenant-id` headers.

| Method | Route | Purpose |
|---|---|---|
| POST | `/api/auth/register` | Create an account (`name`, `email`, `password`, `workspace`) |
| POST | `/api/auth/login` | Get an 8-hour token |
| GET | `/api/auth/me` | Get the current user |
| GET, POST | `/api/workflows` | List or create workflows |
| GET, PUT, DELETE | `/api/workflows/:id` | Read, update, or delete a workflow |
| POST | `/api/workflows/:id/run` | Run a workflow; responds when the run finishes |
| GET | `/api/runs`, `/api/runs/:id` | List recent runs or get a run with logs |
| GET | `/api/dashboard` | Get tenant metrics |
| GET | `/api/dlq` | List dead-letter entries |
| POST | `/api/dlq/:id/replay` | Replay the workflow |
| PATCH | `/api/dlq/:id/resolve` | Mark an entry resolved |
| GET, POST | `/api/api-keys` | List or create API keys |
| POST | `/api/api-keys/:id/rotate` | Rotate an API key |
| DELETE | `/api/api-keys/:id` | Revoke an API key |
| GET, POST | `/api/events` | List or submit trigger events |

Replay starts from the first node and does not restore the original input. Ensure earlier steps are safe to repeat before replaying.

### Event triggers

Triggers are configured through the API. Create a workflow with a `trigger`:

```bash
curl -X POST http://localhost:5000/api/workflows \
  -H "Content-Type: application/json" \
  -H "x-tenant-id: YOUR_TENANT_ID" -H "x-api-key: YOUR_API_KEY" \
  -d '{"name":"On order created", "trigger":{"enabled":true,"eventType":"order.created"}, "nodes":[{"id":"a","data":{"action":"log","label":"Order received"}}], "edges":[]}'
```

Submit an event to start matching workflows:

```bash
curl -X POST http://localhost:5000/api/events \
  -H "Content-Type: application/json" \
  -H "x-tenant-id: YOUR_TENANT_ID" -H "x-api-key: YOUR_API_KEY" \
  -d '{"type":"order.created","payload":{"orderId":"A-100"}}'
```

Each event starts up to 25 matching workflows. The editor does not preserve triggers; include `trigger` in every API `PUT` request for a triggered workflow.

## Testing

```bash
npm test        # Backend tests
npm run check   # Backend syntax check
npm run build   # Production frontend build
```

The replica-set integration test is skipped unless `MONGO_RS_TEST_URI` points to a disposable database.

In PowerShell:

```powershell
$env:MONGO_RS_TEST_URI = 'mongodb://127.0.0.1:27017/flowsaga_test?replicaSet=rs0'
npm test
```

On macOS or Linux:

```bash
MONGO_RS_TEST_URI='mongodb://127.0.0.1:27017/flowsaga_test?replicaSet=rs0' npm test
```

GitHub Actions runs the tests against a replica set, checks syntax, and builds the frontend.

### Load tests

Load tests measure API run-submission throughput, not distributed execution capacity. On a dedicated test server, adjust `TENANT_REQUESTS_PER_MINUTE` and `TENANT_DAILY_RUN_QUOTA` as needed.

```bash
# 1,000 requests with up to 100 concurrent workers
API_URL=http://localhost:5000 TENANT_ID=your-tenant API_KEY=your-key CONCURRENCY=1000 node scripts/load-test.mjs

# k6 virtual users
API_URL=http://localhost:5000 TENANT_ID=your-tenant API_KEY=your-key VUS=1000 DURATION=30s k6 run loadtest/flowsaga.js
```

## Security

- Passwords are hashed with bcrypt; API keys are stored as SHA-256 hashes.
- Set a strong `JWT_SECRET`, leave `DEMO_API_KEY` unset, and use HTTPS outside local development.
- Tenant records share MongoDB collections and are scoped by `tenantId`.
- Worker Threads are not a sandbox; do not add arbitrary code execution to the transform worker.
- Never commit `.env` files, credentials, or API keys.

## Limitations

- No durable job queue or distributed workers. A crash mid-run can leave a run marked `running` without compensation.
- No exactly-once processing. Events sent while the API is down are not resumed later.
- Concurrent writes to the same record during compensation are not handled.
- Quotas can be exceeded by simultaneous requests, and rate limits are not shared across API instances.
- Nodes run sequentially; FlowSaga is not a BPMN engine.
- The dashboard's failure rate counts only `failed` runs, not compensated runs, and always shows 120 requests per minute.
- Load, scale, and production deployment results have not been verified.

## Project structure

```text
.
├── client/              React app (src/main.jsx, src/style.css)
├── server/
│   ├── src/
│   │   ├── routes/      api.js, auth.js
│   │   ├── middleware/  tenant.js (auth and rate limits)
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

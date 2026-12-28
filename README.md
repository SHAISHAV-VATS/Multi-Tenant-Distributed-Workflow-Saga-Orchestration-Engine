# FlowSaga — Multi-Tenant Workflow & Saga Orchestration Engine

FlowSaga is an educational full-stack workflow orchestration MVP. It combines a React Flow workflow editor with an Express API, MongoDB persistence, tenant-scoped API credentials, conditional DAG execution, retry/DLQ recovery, reverse-order Saga compensation for internal records and configured external HTTP actions, Socket.IO execution tracing, and Change Stream triggers.

## Features

- Visual workflow editor built with React and React Flow.
- Create, edit, load, save, and delete workflows.
- Directed acyclic graph (DAG) validation, including missing-node connections, self-connections, duplicate IDs, and cycle detection on the API.
- Tenant-scoped workflow, execution, and dead-letter records.
- JWT account authentication with bcrypt password hashing; tenant-specific API keys with one-time secret display, SHA-256 hash storage, rotation, revocation, and last-used tracking. An optional legacy development key can be enabled with `DEMO_API_KEY`.
- Task actions for `log`, `wait`, `transform`, intentional `fail`, tenant-scoped MongoDB record create/update/delete, IF/ELSE conditions, HTTP requests, and webhooks.
- A persisted Saga journal records the inverse operation for each successful record mutation. If a later step fails, FlowSaga executes those undo operations in reverse order and records compensation success or failure.
- Configurable task retries with exponential, linear, and fixed backoff strategies.
- Execution state and persisted run logs.
- Reverse-order Saga compensation for supported MongoDB record mutations and configured external HTTP/webhook actions. External compensation is a separately configured public HTTPS endpoint; it is not an atomic distributed transaction.
- Socket.IO events for run logs and node lifecycle states, scoped to the authenticated tenant; Socket.IO client reconnection is enabled by the client library.
- Operations dashboard, execution history, and tenant-scoped dead-letter queue with replay and resolve actions.
- Automated unit tests for graph validation, conditional branch routing rules/operators, Change Stream source invariants, and declarative transformation constraints. Replica-set and concurrent database integration tests are included and run when `MONGO_RS_TEST_URI` is configured.

### Saga record actions and rollback

The workflow editor provides three reversible database actions:

- `record-create`: creates a record for the current tenant; compensation deletes it.
- `record-update`: updates or creates a record; compensation restores the prior value or removes the newly-created record.
- `record-delete`: deletes an existing record; compensation recreates it with its previous value.

Set a record key and JSON value in the node inspector. Records are isolated by tenant. When a later task fails, the runner reads the persisted Saga journal and applies inverse operations in reverse completion order. A run is marked `compensated` only when at least one compensation was attempted and all attempted compensations succeeded; partial rollback is marked `compensation-partial`.

This is a demonstrable MongoDB-backed Saga example, not a general distributed transaction manager. External compensation uses an idempotency key and a caller-supplied undo endpoint, but downstream idempotency and business-level correctness remain the endpoint owner's responsibility. Crash-safe outbox processing, distributed worker leasing, and concurrent-write conflict handling are not provided. Use a dedicated test database and controlled test endpoints when trying rollback scenarios.

## Tech stack

- Frontend: React 18, Vite, React Flow, Axios, Socket.IO Client, Lucide React.
- Backend: Node.js, Express, Socket.IO, Mongoose, express-rate-limit.
- Database: MongoDB.

## Requirements

- Node.js 20 LTS or newer (Node.js 18.18+ should also work).
- npm.
- MongoDB Community Server running locally, or a MongoDB Atlas connection string.
- VS Code (recommended, not required).

## Run locally in VS Code

1. Extract the project and open the `FlowSaga_Final_Submission` folder in VS Code. The folder you open should contain `package.json`, `client`, and `server`.
2. Open **Terminal → New Terminal**.
3. Install the root and application dependencies:

   ```bash
   npm install
   npm run install:all
   ```

4. Create the backend environment file by copying `server/.env.example` to `server/.env`.
5. Edit `server/.env` and set `MONGODB_URI` to your local MongoDB or Atlas connection string and replace `JWT_SECRET` with a long random value. Leave `DEMO_API_KEY` blank unless you explicitly need the legacy shared local key.
6. Start MongoDB.
7. Start the application:

   ```bash
   npm run dev
   ```

8. Open the frontend at <http://localhost:5173>.

The API health endpoint is <http://localhost:5000/api/health>.

### Environment variables

| Variable | Purpose | Default / example |
|---|---|---|
| `PORT` | Express server port | `5000` |
| `MONGODB_URI` | MongoDB connection string | `mongodb://127.0.0.1:27017/saga_orchestrator` |
| `DEMO_API_KEY` | Optional shared development key (legacy only) | Blank / disabled by default |
| `JWT_SECRET` | JWT signing secret | Replace the example with a long random secret |
| `TENANT_WORKFLOW_QUOTA` | Maximum workflows per tenant | `100` |
| `TENANT_DAILY_RUN_QUOTA` | Maximum runs per tenant per rolling day | `1000` |
| `TENANT_REQUESTS_PER_MINUTE` | Per-process tenant request limit | `120` |
| `MONGO_RS_TEST_URI` | Optional replica-set integration test URI | Unset by default |
| `CLIENT_ORIGIN` | Allowed frontend origin | `http://localhost:5173` |
| `VITE_API_URL` | Frontend API base URL | `http://localhost:5000` |

The browser application uses JWT login. Create, rotate, and revoke tenant API keys from the **API keys** workspace page. The plaintext secret is shown only once; copy it immediately. For server-to-server requests, send `x-api-key` and `x-tenant-id`. The optional `DEMO_API_KEY` is a shared local-development compatibility path; leave it unset in deployed environments.

## Available commands

Run these from the repository root:

```bash
npm run dev       # Start frontend and backend together
npm run build     # Build the frontend for production
npm run test      # Run backend unit tests
npm run check     # Check backend JavaScript syntax
npm start         # Start the backend only
```

## API routes

All routes except `GET /api/health` and `/api/auth/*` require a JWT bearer token or a tenant API key using `x-api-key` and `x-tenant-id` headers.

| Method | Route | Purpose |
|---|---|---|
| GET | `/api/health` | Health check |
| GET, POST | `/api/workflows` | List or create workflows |
| GET, PUT, DELETE | `/api/workflows/:id` | Read, update, or delete a workflow |
| POST | `/api/workflows/:id/run` | Execute a workflow |
| GET | `/api/runs` | List recent runs |
| GET | `/api/runs/:id` | Read a run and its logs |
| GET | `/api/dashboard` | Tenant dashboard data |
| GET | `/api/dlq` | List dead-letter entries |
| GET, POST | `/api/api-keys` | List keys / create a tenant key (secret shown once) |
| POST | `/api/api-keys/:id/rotate` | Rotate an active key and invalidate its previous secret |
| DELETE | `/api/api-keys/:id` | Revoke an active key |
| POST | `/api/events` | Submit a tenant-scoped trigger event |
| GET | `/api/events` | List recent trigger events |

## Conditional branching

Add an **IF / ELSE** node, configure a context path such as `input.status`, choose an operator, and provide a comparison value. Connect two outgoing edges, select the condition node, and label its outgoing connections **TRUE** and **FALSE** in the inspector. At execution time, only the selected branch is activated; skipped branch nodes are reported as `skipped`. Manual runs prompt for optional JSON input, available under the `input` context path. Event-triggered workflows receive the event payload at `input`.

## External HTTP actions and compensation

Use the **Webhook** or **External HTTP request** action. Configure a public HTTPS URL, method, and JSON body. The runner blocks local/private network destinations after DNS resolution, rejects redirects, limits requests to 8 seconds, caps request bodies at 256 KB and responses at 1 MB. If a later workflow step fails, a configured compensation URL is called in reverse Saga order. The compensation call includes the configured body, original response, and an idempotency key. Test with endpoints you control; external side effects cannot be made atomic by this project.

## Tenant API key lifecycle

Open **API keys** in the workspace to create, rotate, and revoke keys. The raw key is displayed only once and is never retrievable later. Keys are tenant-scoped, stored as SHA-256 digests, and tracked by last-use time. API-key requests use `x-api-key` plus `x-tenant-id`; JWT login remains the browser authentication method. Set `DEMO_API_KEY` only when a shared local development key is explicitly needed.

## Transformation worker security boundary

`script-transform` is an allow-listed declarative interpreter running in a Worker Thread with memory and time limits, input/step limits, and prototype-pollution path checks. It does not execute arbitrary JavaScript, shell commands, or user-supplied source code. Worker Threads are not an OS security boundary; do not add arbitrary-code execution to this worker.

## Screenshots

### Workflow editor

![FlowSaga homepage](screenshots/homepage.png)

### Operations overview

![Operations overview](screenshots/oo.png)

### Execution history

![Execution history](screenshots/eh.png)

### Dead-letter queue

![Dead-letter queue](screenshots/dlq.png)

## Project structure

```text
webdevlopment/
├── client/
│   ├── src/
│   │   ├── main.jsx
│   │   └── style.css
│   ├── index.html
│   └── package.json
├── server/
│   ├── src/
│   │   ├── middleware/tenant.js
│   │   ├── routes/api.js
│   │   ├── services/graph.js
│   │   ├── services/runner.js
│   │   ├── index.js
│   │   └── models.js
│   ├── test/graph.test.js
│   ├── test/graph-branching.test.js
│   ├── test/condition-evaluation.test.js
│   ├── test/replica-concurrency.integration.test.js
│   └── package.json
├── screenshots/
├── .env.example
├── package.json
└── README.md
```

## Known limitations — read before presenting as production-ready

This repository is a working educational MVP, not a production-grade distributed orchestration platform.

- Tenant isolation uses a tenant ID discriminator in shared MongoDB collections. It does not provision separate databases or enforce a full organization/user permission model.
- Tenant API keys support creation, rotation, revocation, and last-used tracking. Secrets are stored as SHA-256 hashes and displayed only once. The optional legacy `DEMO_API_KEY` is not tenant-specific and should remain disabled outside local development.
- Workflow execution runs in the API process. There is no durable distributed worker queue, worker autoscaling, or cross-process coordination.
- IF/ELSE branching is supported through condition nodes and explicit TRUE/FALSE labeled outgoing edges. Workflows remain DAG-based; this is not a full BPMN engine.
- Compensation performs reverse-order undo for tenant-scoped MongoDB record mutations and configured external HTTP/webhook actions. External compensation requires a caller-provided public HTTPS undo endpoint and is not guaranteed atomic.
- The transformation runtime accepts declarative allow-listed operations only. It has worker resource limits and input validation, but Worker Threads are not an OS-level sandbox; arbitrary JavaScript is not supported.
- Socket.IO streams run logs and node lifecycle events. MongoDB Change Streams watch inserted trigger events and launch matching tenant-scoped workflows when MongoDB runs as a replica set. The integration test requires `MONGO_RS_TEST_URI`.
- The dashboard reports tenant run summaries, failure trends, and duration metrics. Workflow-count and daily-run quotas are enforced at the API level; detailed worker-level latency monitoring is not implemented.
- The repository does not demonstrate a verified 1,000+ concurrent distributed-pipeline load test or production deployment. The optional replica-set integration test exercises two concurrent workflow executions, not a scale benchmark.
- Rate limiting is process-local and is not shared across multiple server instances.

These limitations should be disclosed; this educational project should not be described as production-ready or as a fully isolated distributed orchestration platform.

## Security and repository hygiene

- Never commit `.env` files, API keys, database credentials, or private connection strings.
- Keep `.env.example` files limited to placeholder values.
- Do not upload `node_modules` or build output; install dependencies from the lockfiles after cloning.
- Leave `DEMO_API_KEY` unset unless a shared local development key is explicitly needed; configure CORS and managed secrets before deployment.
- Use HTTPS, proper user authentication/authorization, centralized rate limiting, and managed secrets for a real deployment.

## Suggested Git workflow

Commit meaningful changes in small units and push to your own GitHub repository. Example messages:

```text
chore: prepare project structure and environment configuration
feat: build visual workflow editor
feat: add tenant-scoped workflow API
feat: implement retry and execution logging
feat: add Saga compensation tracking and dead-letter queue
test: add DAG validation tests
docs: document setup and project limitations
```

## Event-driven workflow triggers (MongoDB Change Streams)

Workflows can be configured with a trigger:
```json
{ "enabled": true, "eventType": "order.created" }
```
Create a tenant-scoped event through the API:
```bash
curl -X POST http://localhost:5000/api/events \
  -H "Content-Type: application/json" \
  -H "x-tenant-id: demo" \
  -H "x-api-key: YOUR_TENANT_API_KEY" \
  -d '{"type":"order.created","payload":{"orderId":"A-100"}}'
```
The Change Stream consumer watches insert events only, matches both tenant ID and event type, and starts up to 25 matching workflows for that event. Event status updates do not retrigger the consumer.

**MongoDB requirement:** Change Streams require a replica set or MongoDB Atlas. A standalone local MongoDB server will not support this feature. For local development, configure MongoDB as a single-node replica set and initialize it with `rs.initiate()` before starting the API.

**Operational limitation:** This starter consumer is single-process and does not yet provide durable resume-token recovery, distributed consumer leasing, or exactly-once execution. Treat event-triggered runs as at-least-once under process crashes and validate idempotency for production use.

## Additional operations and deployment

### Declarative transformation worker

Use a node with action `script-transform`. Supply `transformInput` and `transformSteps` in node data. Supported operations are `set`, `pick`, `omit`, `uppercase`, `lowercase`, `trim`, `toNumber`, `add`, `multiply`, `append`, and `prepend`. The runtime enforces a 256 KB input cap, 50-step cap, bounded worker memory, and a 1.5-second default execution timeout. This is a constrained declarative transformation engine, **not** a sandbox for arbitrary JavaScript. Worker Threads are not a security boundary against hostile code.

Example node data:

```json
{"label":"Normalize payload","action":"script-transform","transformInput":{"customer":"  FLOW SAGA  ","quantity":2},"transformSteps":[{"op":"trim","path":"customer"},{"op":"uppercase","path":"customer"},{"op":"add","path":"quantity","value":3}]}
```

### Operations dashboard

`GET /api/dashboard` reports tenant-scoped run counts, average and maximum recorded duration, failure rate, a seven-day failure series, and configured quota defaults. Set `TENANT_WORKFLOW_QUOTA`, `TENANT_DAILY_RUN_QUOTA`, and `TENANT_REQUESTS_PER_MINUTE` to adjust displayed limits. Workflow-count and daily-run quotas are enforced by the API; request rate limiting is enforced per tenant within each API process.

### Load test

Start the API and MongoDB, then run:

```bash
API_URL=http://localhost:5000 TENANT_ID=load-test API_KEY=YOUR_TENANT_API_KEY CONCURRENCY=1000 node scripts/load-test.mjs
```

The script submits 1,000 run requests with up to 100 simultaneous HTTP clients. It reports accepted/failed requests and throughput. This is a submission benchmark, not evidence of 1,000 simultaneous executions or distributed worker scaling. The default tenant rate limiter may reject a large test; set `TENANT_REQUESTS_PER_MINUTE` to a suitable test-only value and restart the API.

### Docker Compose

```bash
docker compose up --build
```

Open `http://localhost:8080`; API health is at `http://localhost:5000/api/health`. Compose starts a single-node MongoDB replica set so Change Streams can operate. Replace the demo API key before exposing the service.

### Kubernetes manifests

Build and load/push images named `flowsaga-api:latest` and `flowsaga-client:latest`, then apply:

```bash
kubectl apply -f k8s/namespace.yaml
kubectl apply -f k8s/config.yaml
kubectl apply -f k8s/mongo.yaml
kubectl apply -f k8s/api.yaml
kubectl apply -f k8s/client.yaml
```

The manifests are a deployment starting point, not a verified production cluster setup. Initialize the MongoDB replica set, provide persistent storage, configure ingress/TLS and replace secrets for your cluster. The Change Streams consumer is currently single-process and does not provide distributed leasing, resume-token recovery, or exactly-once delivery. Running multiple API replicas can therefore create duplicate consumers; use one API replica until a distributed consumer strategy is added. Kubernetes manifests have not been validated against a live cluster.

### Higher-concurrency load test with k6

For a 1,000-virtual-user HTTP submission test, install k6 and run:

```bash
API_URL=http://localhost:5000 TENANT_ID=load-test API_KEY=your-test-key VUS=1000 DURATION=30s k6 run loadtest/flowsaga.js
```

This measures API acceptance under concurrent virtual users. It does not prove distributed workflow execution capacity; the current runner still executes inside the API process. For multiple API replicas, first address the Change Streams single-consumer limitation described above and move execution to a durable distributed queue.

The optional HPA manifest (`k8s/hpa.yaml`) requires Kubernetes Metrics Server. Do not scale API replicas until event consumption has a distributed coordination mechanism.

## Account authentication

FlowSaga includes email/password registration and login. Passwords are hashed with bcrypt before they are stored. Successful login returns an eight-hour JWT; the React client uses it for protected API requests and Socket.IO connections. New registrations receive a separate workspace tenant ID, and existing workflow/event/run queries remain scoped to that tenant.

### Authentication setup

1. Copy `server/.env.example` to `server/.env`.
2. Set `MONGODB_URI` and replace `JWT_SECRET` with a long, random secret before using the app beyond local development.
3. From the project root, install dependencies with `npm install`, then install the server and client dependencies with `npm install --prefix server` and `npm install --prefix client` (or run `npm run install:all`).
4. Start the app with `npm run dev`, open the Vite URL, and create an account.

Tenant API keys can be managed from the workspace API keys page and are accepted for server-to-server requests. The browser application uses JWT authentication. For a production deployment, configure a strong `JWT_SECRET`, HTTPS, and an appropriately secured MongoDB deployment. The shared legacy key is disabled unless `DEMO_API_KEY` is explicitly configured.

### Retry policies and dead-letter recovery

Each task node supports a bounded retry count plus `retryStrategy` (`exponential`, `linear`, or `fixed`), `retryDelayMs` (100–30,000 ms), and `maxRetryDelayMs` (100–60,000 ms). The runner applies the selected delay strategy and writes a tenant-scoped DLQ item after the final failed attempt. The Operations UI exposes the selected retry settings.

The DLQ supports `GET /api/dlq`, `POST /api/dlq/:id/replay`, and `PATCH /api/dlq/:id/resolve`. Replay starts the **whole original workflow from its beginning**; it does not resume at the failed node. Review task idempotency and external side effects before replaying. Replayed items retain their history and link to the new run.

### Quota enforcement

`TENANT_WORKFLOW_QUOTA` is enforced when creating workflows, and `TENANT_DAILY_RUN_QUOTA` is enforced for manual runs and DLQ replays. The request-per-minute limiter remains tenant-scoped. These are application-level limits, not a distributed quota ledger; multiple API replicas can race near a quota boundary.

### Remaining production limitations

This build provides tenant API-key lifecycle management, IF/ELSE routing, configured external HTTP compensation, and restricted declarative transformation workers. It still does not provide durable distributed worker execution/leases, crash-safe exactly-once processing, a security boundary for arbitrary user JavaScript, or verified 1,000+ concurrent execution results. The transformation worker accepts a restricted declarative operation list only; it is not an arbitrary-code sandbox. Docker/Kubernetes manifests and load-test scripts are scaffolding and must be exercised in the target environment before claiming deployment or scale validation.

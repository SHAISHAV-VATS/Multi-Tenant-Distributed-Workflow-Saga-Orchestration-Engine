# FlowSaga — Multi-Tenant Workflow & Saga Orchestration Engine

FlowSaga is an educational full-stack workflow orchestration MVP. It combines a React Flow workflow editor with an Express API, MongoDB persistence, tenant-scoped records, retry handling, reversible MongoDB record operations with reverse-order Saga compensation, Socket.IO execution events, and a dead-letter queue.

## Features

- Visual workflow editor built with React and React Flow.
- Create, edit, load, save, and delete workflows.
- Directed acyclic graph (DAG) validation, including missing-node connections, self-connections, duplicate IDs, and cycle detection on the API.
- Tenant-scoped workflow, execution, and dead-letter records.
- API-key and tenant-header middleware with per-tenant rate limiting.
- Task actions for `log`, `wait`, `transform`, intentional `fail`, and tenant-scoped MongoDB record create/update/delete operations.
- A persisted Saga journal records the inverse operation for each successful record mutation. If a later step fails, FlowSaga executes those undo operations in reverse order and records compensation success or failure.
- Configurable task retries with exponential backoff.
- Execution state and persisted run logs.
- Reverse-order Saga compensation for supported MongoDB record mutations. Ordinary log/wait/transform tasks have no external side effect to reverse; webhook/API compensation is not implemented yet.
- Socket.IO events for run and node status updates.
- Operations dashboard, execution history, and dead-letter queue.
- Basic automated tests for graph validation and ordering.

### Saga record actions and rollback

The workflow editor provides three reversible database actions:

- `record-create`: creates a record for the current tenant; compensation deletes it.
- `record-update`: updates or creates a record; compensation restores the prior value or removes the newly-created record.
- `record-delete`: deletes an existing record; compensation recreates it with its previous value.

Set a record key and JSON value in the node inspector. Records are isolated by tenant. When a later task fails, the runner reads the persisted Saga journal and applies inverse operations in reverse completion order. A run is marked `compensated` only when at least one compensation was attempted and all attempted compensations succeeded; partial rollback is marked `compensation-partial`.

This is a demonstrable MongoDB-backed Saga example, not a general distributed transaction manager. External webhook/API side effects, idempotency keys, crash-safe outbox processing, and concurrent-write conflict handling still require implementation before production use. Use a dedicated test database when trying rollback scenarios.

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

1. Extract the project and open the `webdevlopment` folder in VS Code. The folder you open should contain `package.json`, `client`, and `server`.
2. Open **Terminal → New Terminal**.
3. Install dependencies:

   ```bash
   npm install
   npm run install:all
   ```

4. Create the backend environment file by copying `server/.env.example` to `server/.env`.
5. Edit `server/.env` and set `MONGODB_URI` to your local MongoDB or Atlas connection string. Set a private `DEMO_API_KEY` for local use.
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
| `DEMO_API_KEY` | Shared development API key | Set your own value |
| `CLIENT_ORIGIN` | Allowed frontend origin | `http://localhost:5173` |
| `VITE_API_URL` | Frontend API base URL | `http://localhost:5000` |

The frontend uses the development API key `dev_tenant_key_change_me` by default. If you change `DEMO_API_KEY`, update the API key in the app's **API key settings** as well. This shared-key approach is for a local demonstration, not production identity management.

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

All routes except `GET /api/health` require `x-api-key` and `x-tenant-id` headers.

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
│   └── package.json
├── screenshots/
├── .env.example
├── package.json
└── README.md
```

## Known limitations — read before presenting as production-ready

This repository is a working educational MVP, not a production-grade distributed orchestration platform.

- Tenant isolation uses a tenant ID discriminator in shared MongoDB collections. It does not provision separate databases or enforce a full organization/user permission model.
- The API key is a single shared development key, not a per-tenant key-management service with rotation and revocation.
- Workflow execution runs in the API process. There is no durable distributed worker queue, worker autoscaling, or cross-process coordination.
- The current graph editor supports a DAG, but conditional IF/ELSE branch execution is not implemented.
- Compensation is currently a reverse-order compensation record/log. The demo actions do not create external side effects, so this is not a verified real-world rollback implementation.
- There is no isolated runtime for arbitrary user scripts. Do not execute untrusted scripts in this application.
- Socket.IO streams run and node events, but MongoDB Change Streams are not configured to launch workflows automatically.
- The dashboard is a basic tenant summary. It does not yet provide quota enforcement, failure heatmaps, or detailed worker-latency monitoring.
- The repository does not demonstrate a verified 1,000+ concurrent distributed-pipeline load test or production deployment.
- Rate limiting is process-local and is not shared across multiple server instances.

These items should be implemented and load/security tested before describing the project as production-ready or claiming that every advanced distributed-system requirement has been completed.

## Security and repository hygiene

- Never commit `.env` files, API keys, database credentials, or private connection strings.
- Keep `.env.example` files limited to placeholder values.
- Do not upload `node_modules` or build output; install dependencies from the lockfiles after cloning.
- Replace the demo API key and configure CORS before any deployment.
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
  -H "x-api-key: dev_tenant_key_change_me" \
  -d '{"type":"order.created","payload":{"orderId":"A-100"}}'
```
The Change Stream consumer watches insert events only, matches both tenant ID and event type, and starts up to 25 matching workflows for that event. Event status updates do not retrigger the consumer.

**MongoDB requirement:** Change Streams require a replica set or MongoDB Atlas. A standalone local MongoDB server will not support this feature. For local development, configure MongoDB as a single-node replica set and initialize it with `rs.initiate()` before starting the API.

**Operational limitation:** This starter consumer is single-process and does not yet provide durable resume-token recovery, distributed consumer leasing, or exactly-once execution. Treat event-triggered runs as at-least-once under process crashes and validate idempotency for production use.

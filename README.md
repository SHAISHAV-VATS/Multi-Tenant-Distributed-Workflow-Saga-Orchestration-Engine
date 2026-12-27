# Multi-Tenant Distributed Workflow & Saga Orchestration Engine

A full-stack starter/MVP for Project 1 in the supplied project brief. It demonstrates a React Flow DAG editor, tenant-scoped workflow storage, an Express API, a Node.js state-machine/Saga runner, retry with exponential backoff, compensation, live Socket.IO execution events, and a dead-letter queue.

## Screenshots

### Homepage
![Homepage](screenshots/Screenshot 2026-12-27 145053.png)
(screenshots/Screenshot 2026-12-27 145117.png)

### Operations Overview
![Operations Overview](screenshots/Screenshot 2026-12-27 145134.png)

### Execution History
![Execution History](screenshots/Screenshot 2026-12-27 145144.png)

### Dead-letter Queue
![Dead-letter Queue](screenshots/Screenshot 2026-12-27 145153.png) 

## 🌐 Live Demo

**Website:** [Visit FlowSaga](http://localhost:5173/)

## Requirements
- Node.js 18.18+ (20+ recommended)
- MongoDB running locally, or a MongoDB connection string

## Run in VS Code
1. Open this folder in VS Code.
2. Copy `.env.example` to `server/.env` and edit values if needed. (The server also reads environment variables from its own `.env`.)
3. In the project terminal run:
   ```bash
   npm install
   npm run install:all
   npm run dev
   ```
4. Open `http://localhost:5173`.

The demo API key is `dev_tenant_key_change_me`. The frontend sends it in `x-api-key`; tenant context is sent in `x-tenant-id` (default `demo-company`). Change both for your own testing.

## Included features
- Tenant-scoped MongoDB workflow and execution records (tenant discriminator strategy).
- Tenant context middleware, API-key hashing/comparison, and per-tenant rate limiting.
- Visual DAG editor: add task nodes, connect nodes, validate missing connections/cycles, and save.
- Supported demo task actions: `log`, `wait`, `transform`, and `fail` (failure is useful for testing retry/compensation).
- Execution state machine: `pending → running → completed/failed/compensated`.
- Configurable retries and exponential backoff.
- Saga compensation in reverse successful-task order when a later step fails.
- Socket.IO live run tracing; execution logs are also persisted.
- Dead-letter queue for tasks that exhaust retries.
- Dashboard counts and recent runs.

## Workflow task node fields
Each node has `label`, `action`, `retries`, and `compensation`. `action` can be `log`, `wait`, `transform`, or `fail`. `wait` uses `delayMs` (max 10 seconds in this demo). `fail` intentionally fails so you can observe retry and rollback. Compensation can be `log` or `none`.

## API overview
All API routes except `/api/health` require `x-api-key` and `x-tenant-id`.
- `GET /api/workflows` / `POST /api/workflows`
- `GET /api/workflows/:id` / `PUT /api/workflows/:id` / `DELETE /api/workflows/:id`
- `POST /api/workflows/:id/run`
- `GET /api/runs` / `GET /api/runs/:id`
- `GET /api/dashboard`
- `GET /api/dlq`

## Important project limitations
This is an educational MVP, not a hardened production orchestrator. It uses one MongoDB database with a tenant discriminator (not separate database pools), an in-process worker (not a distributed queue), demo actions rather than arbitrary user scripts, and a simple in-memory rate limiter. It does not claim to provide a secure script sandbox, Redis-backed distributed locks, Kubernetes autoscaling, or verified 1,000+ concurrent execution capacity. Those should be added and tested before production use.

## Suggested daily Git commits
Create the repository before development and push meaningful daily work as requested by the brief. Example commit sequence:
1. `chore: scaffold MERN workflow orchestrator`
2. `feat: add tenant-aware workflow API`
3. `feat: implement DAG validation and editor`
4. `feat: add saga retries and compensation`
5. `feat: stream execution events and dashboard`
6. `docs: add setup and recovery notes`

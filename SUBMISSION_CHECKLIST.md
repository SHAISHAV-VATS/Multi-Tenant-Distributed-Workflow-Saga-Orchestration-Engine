# FlowSaga — Final Submission Checklist

## Project status

This submission is an educational MERN workflow-orchestration MVP. The mid-project review has been approved. This package consolidates the current implementation, setup instructions, screenshots, and known limitations for final hand-in.

## Implemented in this build

- React Flow visual workflow editor and DAG validation (missing-node references, self-links, duplicate IDs, and cycle detection).
- Express/MongoDB API with tenant-scoped workflow, run, event, DLQ, and Saga-record queries.
- Email/password registration and login using bcrypt password hashing and JWT sessions.
- Tenant-scoped rate limiting and API-key lifecycle: create, rotate, revoke, hash-at-rest, one-time secret display, and last-used tracking.
- Workflow execution with bounded retries and exponential, linear, or fixed backoff.
- Tenant-scoped DLQ records, replay-from-start, and resolve actions.
- Reverse-order compensation for MongoDB record mutations and configured external HTTP/webhook undo endpoints.
- Declarative transformation steps executed in a bounded Worker Thread (not arbitrary JavaScript).
- Socket.IO run logs and node lifecycle events, scoped to tenant rooms.
- MongoDB Change Stream insert-event triggers (replica set / Atlas required).
- IF/ELSE conditional routing with explicit TRUE/FALSE outgoing edges and manual/event input context.
- Public HTTPS HTTP-request/webhook actions with bounded request/response sizes, timeout, redirect rejection, and private-address blocking.
- Operations dashboard metrics, failure trend data, and API-enforced workflow and daily-run quotas.
- Docker Compose, Kubernetes starter manifests, and HTTP load-test scripts.

## Important limitations to disclose

- Conditional routing is supported for DAG workflows. Complex parallel-join semantics are simple DAG activation semantics, not a full BPMN engine.
- External compensation requires a correct caller-provided undo endpoint. It is not atomic with the external service and depends on that service's idempotency and behavior.
- The transformation worker accepts an allow-listed declarative operation set. Worker Threads are not a security boundary for hostile JavaScript.
- Workflow execution runs in the API process; there is no durable distributed worker queue, distributed lease, or exactly-once guarantee.
- Change Stream processing is single-process and does not include distributed consumer leasing or durable resume-token recovery.
- The transformation worker is constrained and resource-limited but Worker Threads are not an OS sandbox. No arbitrary JavaScript is executed.
- Dashboard metrics do not constitute detailed worker-level latency monitoring.
- Load-test scripts are supplied, but no verified 1,000+ concurrent distributed execution result is included.
- Docker/Kubernetes files are deployment starting points; a live cluster deployment has not been validated as part of this package.
- The replica-set integration test is gated by `MONGO_RS_TEST_URI`; it has not been run in this packaging environment.

## Final local verification before upload

Run from the extracted `FlowSaga_Final_Submission` folder:

```bash
npm install
npm install --prefix server
npm install --prefix client
npm run check
npm test
npm run build
# Optional replica-set integration tests:
MONGO_RS_TEST_URI='mongodb://127.0.0.1:27017/flowsaga_test?replicaSet=rs0' npm test
```

Then run the app with `npm run dev`, verify registration/login, create and execute a workflow, test a deliberate failure and DLQ replay, inspect the dashboard, and confirm tenant scoping with two separate test accounts. Change Streams require a replica-set MongoDB deployment or MongoDB Atlas.

## GitHub / hand-in hygiene

- Do not commit `.env`, database credentials, JWT secrets, or real API keys.
- Keep `.env.example` placeholders only; configure a strong private `JWT_SECRET` in the submission environment.
- Include the project report, approved review material if requested, screenshots, and the repository URL in the hand-in package.
- Do not describe untested deployment, concurrency, or security claims as verified results.

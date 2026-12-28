# FlowSaga — Package Verification Notes

Verification performed against the edited submission source in this archive.

## Passed in this packaging environment
- Backend unit tests run directly with Node's test runner: **16 passed, 0 failed**. Coverage includes DAG validation, IF/ELSE branch requirements and operators, Change Stream matching/fan-out source invariants, and declarative transformation worker limits.
- Backend source syntax checks: passed for modified `.js` modules using `node --check`.
- Frontend JSX syntax parsing: passed with the TypeScript parser (`tsc --allowJs --checkJs false --jsx preserve --noEmit --noResolve --target ES2022 client/src/main.jsx`). This checks parsing only, not a Vite production build.
- Homepage navigation update: FlowSaga branding in the workspace and authentication screen returns to the homepage; successful sign-in/register returns to the homepage with signed-in controls; the workspace is opened using the homepage action. The homepage now describes branching, HTTP/webhook actions, DLQ recovery, and API key management.
- Archive structure, package manifests, lockfiles, environment examples, screenshots, and deployment scaffolding are included.
- No `.env` files or `node_modules` directories are included.

## Not run / environment-dependent
- Full `npm test --prefix server` and frontend production build could not be run because dependency installation timed out in this environment.
- Replica-set Change Stream and concurrent MongoDB workflow integration test is included at `server/test/replica-concurrency.integration.test.js`; set `MONGO_RS_TEST_URI` to a disposable replica-set database to run it. It was not run here.
- Browser end-to-end flows, real external webhook/compensation calls, two-tenant API-key isolation, Docker Compose, Kubernetes, and load tests were not run here.
- No 1,000+ concurrent execution or production deployment result is claimed.

## Implemented functionality and boundaries
- Per-tenant API keys support creation, rotation, revocation, SHA-256 hash storage, one-time secret display, and last-used tracking. Optional `DEMO_API_KEY` is a shared local-only compatibility key and is disabled when unset.
- IF/ELSE condition nodes evaluate a configured context path/operator/value and activate only the TRUE or FALSE labeled outgoing edge. Workflows remain DAGs; this is not a complete BPMN engine.
- External HTTP/webhook actions support configured reverse-order compensation. Outbound calls enforce HTTPS URLs at graph validation, reject redirects, block resolved private/local addresses, use an 8-second timeout, and cap request/response sizes. These checks reduce SSRF risk but do not replace a dedicated egress proxy or network policy.
- Socket.IO streams run and node lifecycle events to tenant rooms. Client reconnect behavior is provided by Socket.IO client defaults; reconnect behavior was not tested in a live browser session.
- The transformation worker is an allow-listed declarative interpreter with worker resource limits and bounded inputs. It is not an arbitrary-code sandbox or OS-level isolation boundary.
- Retry/DLQ and dashboard paths remain in the codebase; full end-to-end failure/replay verification requires MongoDB and a running browser/API stack.
- Workflow execution and Change Stream consumption remain single-process. Durable distributed workers, distributed leases, crash-safe outbox processing, and exactly-once guarantees are not implemented.

## Final local verification
Run from `FlowSaga_Final_Submission` after installing dependencies:

```bash
npm install
npm run install:all
npm run check
npm test
npm run build
```

For replica-set integration tests, set `MONGO_RS_TEST_URI` to a disposable replica-set database before running `npm test`. Review README's Known limitations section before describing the project as production-ready.

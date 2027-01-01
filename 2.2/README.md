# Build Exercise 2.2: Build Structured Error Responses for All Four Categories

An MCP `customer_lookup` tool that returns structured errors for all four categories, and an agent loop that recovers differently for each one.

| Step | Exercise | Where |
|---|---|---|
| 1 | MCP tool that queries a mock customer database, with a `failure_mode` parameter to trigger errors on demand | `src/server.ts` |
| 2 | Four error types: transient (timeout), validation (invalid input format), business (refund exceeds policy limit), permission (access denied) | `src/server.ts` |
| 3 | Each error has `errorCategory`, `isRetryable` and a human-readable `description` | `src/server.ts`: `ToolError`, `error()` |
| 4 | Valid empty result (`isError: false`, `resultCount: 0`), distinct from an access failure (`isError: true`, transient, retryable) | `src/server.ts` |
| 5 | Agent loop: retry transient (up to 3 times, with backoff), fix input for validation, escalate business, request credentials for permission | `src/loop.ts`, run by `src/index.ts` |

## Run

    npm install
    npm start

No API key is needed: the loop is plain code that talks to the server over an in-memory MCP transport.

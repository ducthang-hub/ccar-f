# Build Exercise 1.3: context passing with structured metadata

A coordinator, two research subagents running in parallel, and a synthesis subagent
whose every claim is cited. Built on the Claude Agent SDK (TypeScript).

| Step | Exercise | Where |
|---|---|---|
| 1 | Coordinator with `Agent` in `allowedTools`, subagents in `options.agents` | `src/coordinator.ts` |
| 2 | Web search agent (URLs, titles) and document analysis agent (page refs), each with a description, prompt and restricted tools | `src/agents.ts` |
| 3 | Finding format: content (`claim`, `analysis`) separate from metadata (`source_url`, `document_name`, `page_number`, `confidence`, `retrieved_by`) | `src/types.ts` |
| 4 | Complete findings, with all metadata, passed to `synthesis-agent` | `src/coordinator.ts` (prompt), `src/agents.ts` |
| 5 | Every claim cites a URL and page. If not, check whether the coordinator passed the metadata | `src/verify.ts`: `verifyAttribution` |
| 6 | Both research calls in one coordinator response, synthesis only after both | `src/coordinator.ts` (prompt), `src/verify.ts`: `verifyParallel` |

## Run

```bash
npm install
export ANTHROPIC_API_KEY=...
npm start                                  # default question, documents in ./docs
npm start -- "your question" --docs ./my-docs
```

`docs/` holds two fictional sample documents with `=== Page N ===` page markers.

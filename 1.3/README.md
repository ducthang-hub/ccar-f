# Multi-agent research: coordinator → parallel research → attributed synthesis

Built on the Claude Agent SDK (`@anthropic-ai/claude-agent-sdk`, TypeScript).

```
                    ┌────────────── one coordinator response ──────────────┐
coordinator ──Agent─┤ web-search-agent        (WebSearch, WebFetch)        ├─┐
 (Opus 5.5)  ──Agent┤ document-analysis-agent (Read, Glob, Grep)           │ │ wait for both
                    └──────────────────────────────────────────────────────┘ │
            ◄──────────── { findings: Finding[] } × 2 ────────────────────────┘
coordinator ──Agent── synthesis-agent (no tools)  ← COMPLETE findings JSON, all metadata
            ◄──────── SynthesisReport (every statement cited) ── verify.ts
```

## Where each step is

| Step | What | Where |
|---|---|---|
| 1 | `allowedTools` contains `"Agent"` (the old `"Task"` name still works as an alias); subagents under `options.agents`. `permissionMode: "dontAsk"` makes this all-or-nothing: without `Agent` in the list, every spawn is denied. | `src/coordinator.ts`: `COORDINATOR_TOOLS`, `query({ options })` |
| 2 | Three `AgentDefinition`s: description + prompt + restricted `tools` | `src/agents.ts` |
| 3 | `Finding = { id, content: {claim, analysis}, metadata: {source_url, document_name, page_number, confidence, retrieved_by} }` + JSON Schemas | `src/types.ts` |
| 4 | Coordinator prompt requires the full findings array to be passed **verbatim** to `synthesis-agent`; the prompt it actually sent is captured | `COORDINATOR_SYSTEM_PROMPT`, `run.synthesisPrompt` |
| 5 | Every statement must cite a finding that exists, with the same URL and page. If any claim fails, **trace back first**: was metadata actually passed? | `src/verify.ts`: `checkAttribution`, `checkContextPassing`, `diagnose` |
| 6 | Both research `Agent` calls must come from **one** coordinator response (same API message id), with `run_in_background: false`; synthesis starts only after both complete | `COORDINATOR_SYSTEM_PROMPT` step 1, `checkParallelism` |

## Run

Requires Node 18+ inside WSL (`node` isn't currently on your WSL PATH; the `npm` there is the Windows one).

```bash
npm install
export ANTHROPIC_API_KEY=...        # used by the Agent SDK
npm run selftest                    # offline: checks the verifiers on a good run and a stripped-metadata run (no API calls)
npm start                           # default question about solid-state batteries, using ./docs
npm start -- "your question" --docs ./my-pdfs --budget 5
```

Output: live spawn/tool trace, the report with `[W1, D3]` citations and a source list, then
PASS/FAIL for the three checks. The report is written to `out/report.md`, and the full run
(invocations, the exact synthesis prompt, findings) to `out/run.json`. The process exits
non-zero if any check fails.

`docs/` holds two **fictional** sample documents with `=== Page N ===` markers and
deliberately conflicting figures, so you can see conflicts reported. PDFs also work:
the document agent uses real PDF page numbers.

/**
 * Offline check of the verifiers (no API calls). Simulates:
 *   A) a correct run — full findings passed, parallel spawn, every claim cited;
 *   B) the attribution failure pattern — coordinator passes claim text only.
 */
import type { CoordinatorRun } from "./coordinator.js";
import type { Finding } from "./types.js";
import { checkAttribution, checkContextPassing, checkParallelism, diagnose } from "./verify.js";

const findings: Finding[] = [
  {
    id: "W1",
    content: { claim: "Semi-solid cells ship in some EVs.", analysis: "…" },
    metadata: { source_url: "https://example.com/a", document_name: "Example A", page_number: null, confidence: 0.8, retrieved_by: "web-search-agent" },
  },
  {
    id: "D1",
    content: { claim: "Median prototype density was 360 Wh/kg.", analysis: "…" },
    metadata: { source_url: "file:///docs/review.md", document_name: "review.md", page_number: 2, confidence: 0.95, retrieved_by: "document-analysis-agent" },
  },
];

const t = 1_000_000;
const base = (synthesisPrompt: string, citeOk: boolean): CoordinatorRun => ({
  researchFindings: findings,
  synthesisPrompt,
  costUsd: 0,
  durationMs: 0,
  errors: [],
  invocations: [
    { toolUseId: "a", subagentType: "web-search-agent", prompt: "", assistantMessageId: "msg_1", launchedAt: t, completedAt: t + 40_000, status: "completed" },
    { toolUseId: "b", subagentType: "document-analysis-agent", prompt: "", assistantMessageId: "msg_1", launchedAt: t, completedAt: t + 25_000, status: "completed" },
    { toolUseId: "c", subagentType: "synthesis-agent", prompt: synthesisPrompt, assistantMessageId: "msg_2", launchedAt: t + 41_000, completedAt: t + 60_000, status: "completed" },
  ],
  report: {
    question: "q",
    sections: [
      {
        heading: "Status",
        claims: [
          { statement: "Semi-solid cells already ship.", citations: citeOk ? [{ finding_id: "W1", source_url: "https://example.com/a", document_name: "Example A", page_number: null }] : [] },
          { statement: "Prototypes reach ~360 Wh/kg.", citations: [{ finding_id: "D1", source_url: "file:///docs/review.md", document_name: "review.md", page_number: 2 }] },
        ],
      },
    ],
    conflicts: [],
    gaps: [],
  },
});

const good = base(`RESEARCH QUESTION: q\n\nFINDINGS (complete, with all metadata):\n${JSON.stringify(findings, null, 2)}`, true);
const stripped = base(
  `RESEARCH QUESTION: q\n\nFINDINGS:\n${JSON.stringify(findings.map((f) => ({ id: f.id, content: f.content })), null, 2)}`,
  false,
);

let failed = false;
for (const [label, run, expectOk] of [["A) correct run", good, true], ["B) metadata stripped", stripped, false]] as const) {
  const p = checkContextPassing(run), a = checkAttribution(run), par = checkParallelism(run);
  console.log(`\n${label}`);
  for (const c of [p, a, par]) console.log(`  ${c.ok ? "PASS" : "FAIL"} ${c.name}\n${c.details.map((d) => "       " + d).join("\n")}`);
  const d = diagnose(a, p);
  if (d) console.log(`  → ${d}`);
  const allOk = p.ok && a.ok && par.ok;
  if (allOk !== expectOk) failed = true;
}
console.log(failed ? "\nSELFTEST FAILED" : "\nselftest ok");
process.exitCode = failed ? 1 : 0;

/**
 * Step 5 — Verify every claim in the synthesis is attributable to a specific source.
 * If any claim lacks attribution, TRACE BACK first: was the metadata actually passed to
 * the synthesis agent? (Don't blame the synthesis prompt until context passing is proven.)
 *
 * Step 6 — Verify the research subagents were spawned in parallel (same coordinator
 * response) and that synthesis started only after both finished.
 */
import { RESEARCH_AGENTS } from "./agents.js";
import type { AgentInvocation, CoordinatorRun } from "./coordinator.js";
import { extractJson } from "./json.js";
import type { Finding, FindingMetadata } from "./types.js";

export interface CheckResult {
  name: string;
  ok: boolean;
  details: string[];
}

const METADATA_FIELDS: (keyof FindingMetadata)[] = [
  "source_url",
  "document_name",
  "page_number",
  "confidence",
  "retrieved_by",
];

/** Findings array the coordinator actually handed to the synthesis agent. */
export function findingsPassedToSynthesis(synthesisPrompt: string | null): Finding[] | null {
  if (!synthesisPrompt) return null;
  const marker = synthesisPrompt.search(/FINDINGS/i);
  const tail = marker === -1 ? synthesisPrompt : synthesisPrompt.slice(marker);
  const parsed = extractJson<Finding[] | { findings: Finding[] }>(tail.slice(tail.search(/[[{]/)));
  if (!parsed) return null;
  return Array.isArray(parsed) ? parsed : parsed.findings ?? null;
}

/** Step 4 check: did every research finding reach synthesis with ALL metadata intact? */
export function checkContextPassing(run: CoordinatorRun): CheckResult {
  const details: string[] = [];
  const passed = findingsPassedToSynthesis(run.synthesisPrompt);

  if (!run.synthesisPrompt) {
    return { name: "Context passing (coordinator → synthesis)", ok: false, details: ["synthesis-agent was never invoked"] };
  }
  if (!passed) {
    return {
      name: "Context passing (coordinator → synthesis)",
      ok: false,
      details: ["No parseable findings JSON in the synthesis prompt — metadata was NOT passed (coordinator sent prose)."],
    };
  }

  const byId = new Map(passed.map((f) => [f.id, f]));
  let problems = 0;

  if (run.researchFindings.length === 0) {
    details.push("(research subagent outputs not captured; checking passed findings for completeness only)");
  }

  for (const orig of run.researchFindings) {
    const got = byId.get(orig.id);
    if (!got) {
      problems++;
      details.push(`${orig.id}: DROPPED — not passed to synthesis`);
      continue;
    }
    if (got.content?.claim !== orig.content.claim) {
      problems++;
      details.push(`${orig.id}: claim text altered`);
    }
    for (const field of METADATA_FIELDS) {
      if (got.metadata?.[field] !== orig.metadata[field]) {
        problems++;
        details.push(`${orig.id}: metadata.${field} ${got.metadata?.[field] === undefined ? "STRIPPED" : "altered"}`);
      }
    }
  }

  for (const f of passed) {
    const missing = METADATA_FIELDS.filter((k) => f.metadata?.[k] === undefined);
    if (missing.length) {
      problems++;
      details.push(`${f.id}: passed without ${missing.join(", ")}`);
    }
  }

  details.unshift(
    `${passed.length} findings passed to synthesis` +
      (run.researchFindings.length ? ` (${run.researchFindings.length} produced by research subagents)` : ""),
  );
  return { name: "Context passing (coordinator → synthesis)", ok: problems === 0, details };
}

/** Step 5 check: every report statement cites a real finding with URL (+ page for documents). */
export function checkAttribution(run: CoordinatorRun): CheckResult {
  const name = "Attribution (every claim → source URL + page)";
  const details: string[] = [];
  if (!run.report) return { name, ok: false, details: ["No synthesis report produced"] };

  const known = new Map<string, Finding>();
  for (const f of findingsPassedToSynthesis(run.synthesisPrompt) ?? run.researchFindings) known.set(f.id, f);

  let total = 0;
  let bad = 0;
  for (const section of run.report.sections) {
    for (const claim of section.claims) {
      total++;
      const issues: string[] = [];
      if (!claim.citations?.length) issues.push("no citation");
      for (const c of claim.citations ?? []) {
        const f = known.get(c.finding_id);
        if (!c.source_url) issues.push(`${c.finding_id}: missing source_url`);
        if (!f) {
          issues.push(`${c.finding_id}: cites a finding that does not exist`);
          continue;
        }
        if (!f.metadata) {
          issues.push(`${c.finding_id}: finding reached synthesis without metadata`);
          continue;
        }
        if (c.source_url !== f.metadata.source_url) issues.push(`${c.finding_id}: source_url does not match finding`);
        if (c.page_number !== f.metadata.page_number) issues.push(`${c.finding_id}: page_number does not match finding`);
        if (f.metadata.retrieved_by === "document-analysis-agent" && !(Number(c.page_number) >= 1)) {
          issues.push(`${c.finding_id}: document citation without page number`);
        }
      }
      if (issues.length) {
        bad++;
        details.push(`✗ "${truncate(claim.statement)}" — ${issues.join("; ")}`);
      }
    }
  }
  details.unshift(`${total - bad}/${total} statements fully attributed`);
  return { name, ok: bad === 0 && total > 0, details };
}

/** Step 6 check: research subagents spawned in one response; synthesis after both finished. */
export function checkParallelism(run: CoordinatorRun): CheckResult {
  const name = "Parallel spawning of research subagents";
  const research = run.invocations.filter((i) => (RESEARCH_AGENTS as readonly string[]).includes(i.subagentType));
  const synth = run.invocations.find((i) => i.subagentType === "synthesis-agent");
  const details: string[] = [];

  const missing = RESEARCH_AGENTS.filter((a) => !research.some((r) => r.subagentType === a));
  if (missing.length) return { name, ok: false, details: [`Never spawned: ${missing.join(", ")}`] };

  const responses = new Set(research.map((r) => r.assistantMessageId));
  const sameResponse = responses.size === 1;
  details.push(
    sameResponse
      ? "Both Agent calls were issued in ONE coordinator response ✓"
      : `Agent calls spread over ${responses.size} coordinator responses (sequential) ✗`,
  );

  const overlap = overlapMs(research);
  if (overlap !== null) details.push(`Research subagents ran concurrently for ${(overlap / 1000).toFixed(1)}s`);

  // An "async_launched" result returns immediately, before the subagent has a report.
  const notCompleted = research.filter((r) => r.status !== "completed");
  if (notCompleted.length) {
    details.push(`Not waited on (status ${notCompleted.map((r) => `${r.subagentType}=${r.status}`).join(", ")}) ✗`);
  }
  const lastResearchDone = Math.max(...research.map((r) => r.completedAt ?? Infinity));
  const waitedForBoth = !!synth && notCompleted.length === 0 && synth.launchedAt >= lastResearchDone;
  details.push(
    !synth
      ? "Synthesis never started ✗"
      : waitedForBoth
        ? "Synthesis started only after both research subagents completed ✓"
        : "Synthesis started before both research subagents completed ✗",
  );

  const serial = research.reduce((s, r) => s + ((r.completedAt ?? r.launchedAt) - r.launchedAt), 0);
  const wall =
    Math.max(...research.map((r) => r.completedAt ?? r.launchedAt)) - Math.min(...research.map((r) => r.launchedAt));
  if (serial > 0) details.push(`Research wall time ${(wall / 1000).toFixed(1)}s vs ${(serial / 1000).toFixed(1)}s if run sequentially`);

  return { name, ok: sameResponse && waitedForBoth, details };
}

/**
 * The trace-back rule from Step 5: when attribution fails, look at context passing first.
 */
export function diagnose(attribution: CheckResult, passing: CheckResult): string | null {
  if (attribution.ok) return null;
  if (!passing.ok) {
    return "ROOT CAUSE: the coordinator did not pass complete structured findings to the synthesis agent. Fix the coordinator's context passing (Step 4), not the synthesis prompt.";
  }
  return "Metadata WAS passed intact, yet some claims are unattributed. Only now is the synthesis agent's own output at fault — inspect the claims listed above.";
}

function overlapMs(invs: AgentInvocation[]): number | null {
  if (invs.length < 2 || invs.some((i) => !i.completedAt)) return null;
  const start = Math.max(...invs.map((i) => i.launchedAt));
  const end = Math.min(...invs.map((i) => i.completedAt!));
  return Math.max(0, end - start);
}

const truncate = (s: string, n = 70) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

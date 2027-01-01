// Step 5: every claim must cite a source URL and page number. If one doesn't, check
// first whether the coordinator passed the metadata, before blaming the synthesis prompt.
// Step 6: both research calls must come from one coordinator response, before synthesis.
import type { AgentCall } from "./coordinator.js";
import type { Finding, SynthesisReport } from "./types.js";

export function verifyAttribution(report: SynthesisReport, calls: AgentCall[]): boolean {
  // Web pages have no page number, so a null page_number is allowed only for http(s) sources.
  const unattributed = report.claims.filter(
    (c) =>
      c.citations.length === 0 ||
      c.citations.some((x) => !x.source_url || (x.page_number == null && !x.source_url.startsWith("http"))),
  );
  console.log(`\nAttribution: ${report.claims.length - unattributed.length}/${report.claims.length} claims cited`);
  if (unattributed.length === 0) return true;

  for (const c of unattributed) console.log(`  ✗ ${c.statement}`);

  // Trace back: what did the coordinator actually hand the synthesis agent?
  const prompt = calls.find((c) => c.subagent === "synthesis-agent")?.prompt ?? "";
  const findings = parseFindings(prompt);
  const missingMetadata = findings.filter((f) => !f.metadata?.source_url || !("page_number" in (f.metadata ?? {})));
  if (findings.length === 0 || missingMetadata.length > 0) {
    console.log("  → Cause: the coordinator did not pass the findings' metadata. Fix the context passing, not the synthesis prompt.");
  } else {
    console.log("  → Metadata was passed intact, so the synthesis agent dropped the citations.");
  }
  return false;
}

export function verifyParallel(calls: AgentCall[]): boolean {
  const web = calls.find((c) => c.subagent === "web-search-agent");
  const docs = calls.find((c) => c.subagent === "document-analysis-agent");
  const synth = calls.find((c) => c.subagent === "synthesis-agent");
  const ok = !!web && !!docs && !!synth && web.responseId === docs.responseId && synth.responseId !== web.responseId;
  console.log(`Parallel: ${ok ? "both research subagents spawned in one response, before synthesis" : "NOT parallel"}`);
  return ok;
}

function parseFindings(prompt: string): Finding[] {
  try {
    return JSON.parse(prompt.slice(prompt.indexOf("["), prompt.lastIndexOf("]") + 1));
  } catch {
    return [];
  }
}

/**
 * Usage:
 *   npm start -- "your research question" [--docs ./docs] [--budget 5]
 */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { runCoordinator } from "./coordinator.js";
import type { SynthesisReport } from "./types.js";
import { checkAttribution, checkContextPassing, checkParallelism, diagnose, type CheckResult } from "./verify.js";

const DEFAULT_QUESTION =
  "What is the current state of solid-state battery commercialisation for electric vehicles, " +
  "and what are the main remaining obstacles?";

function parseArgs(argv: string[]) {
  let question = DEFAULT_QUESTION;
  let docsDir = "docs";
  let budget: number | undefined;
  const rest: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--docs") docsDir = argv[++i]!;
    else if (argv[i] === "--budget") budget = Number(argv[++i]);
    else rest.push(argv[i]!);
  }
  if (rest.length) question = rest.join(" ");
  return { question, docsDir: path.resolve(docsDir), budget };
}

function renderReport(report: SynthesisReport): string {
  const sources = new Map<string, string>();
  const lines = [`# ${report.question}`, ""];
  for (const section of report.sections) {
    lines.push(`## ${section.heading}`, "");
    for (const claim of section.claims) {
      const refs = claim.citations.map((c) => {
        const where = c.page_number != null ? `${c.document_name}, p. ${c.page_number}` : c.document_name;
        sources.set(c.finding_id, `${where} — ${c.source_url}`);
        return c.finding_id;
      });
      lines.push(`- ${claim.statement} [${refs.join(", ")}]`);
    }
    lines.push("");
  }
  if (report.conflicts.length) {
    lines.push("## Conflicting evidence", "");
    for (const c of report.conflicts) lines.push(`- ${c.description} [${c.finding_ids.join(", ")}]`);
    lines.push("");
  }
  if (report.gaps.length) {
    lines.push("## Gaps", "", ...report.gaps.map((g) => `- ${g}`), "");
  }
  lines.push("## Sources", "");
  for (const [id, s] of [...sources].sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }))) {
    lines.push(`- [${id}] ${s}`);
  }
  return lines.join("\n");
}

function printCheck(c: CheckResult) {
  console.log(`\n${c.ok ? "PASS" : "FAIL"}  ${c.name}`);
  for (const d of c.details) console.log(`      ${d}`);
}

async function main() {
  const { question, docsDir, budget } = parseArgs(process.argv.slice(2));
  console.log(`Question: ${question}\nDocuments: ${docsDir}\n`);

  const run = await runCoordinator({
    question,
    docsDir,
    cwd: process.cwd(),
    maxBudgetUsd: budget,
    onEvent: (line) => console.log(line),
  });

  const outDir = path.resolve("out");
  await mkdir(outDir, { recursive: true });
  await writeFile(path.join(outDir, "run.json"), JSON.stringify(run, null, 2));

  if (run.report) {
    const md = renderReport(run.report);
    await writeFile(path.join(outDir, "report.md"), md);
    console.log("\n" + "=".repeat(80) + "\n" + md + "\n" + "=".repeat(80));
  }

  const passing = checkContextPassing(run);
  const attribution = checkAttribution(run);
  const parallel = checkParallelism(run);
  [passing, attribution, parallel].forEach(printCheck);

  const diagnosis = diagnose(attribution, passing);
  if (diagnosis) console.log(`\n${diagnosis}`);
  for (const e of run.errors) console.log(`\nerror: ${e}`);

  console.log(`\nCost: $${run.costUsd.toFixed(4)}   Duration: ${(run.durationMs / 1000).toFixed(1)}s`);
  console.log(`Artifacts: ${path.join(outDir, "report.md")}, ${path.join(outDir, "run.json")}`);

  process.exitCode = passing.ok && attribution.ok && parallel.ok ? 0 : 1;
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});

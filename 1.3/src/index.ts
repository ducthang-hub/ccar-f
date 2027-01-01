// Usage: npm start -- "your research question" [--docs ./docs]
import path from "node:path";
import { runCoordinator } from "./coordinator.js";
import { verifyAttribution, verifyParallel } from "./verify.js";

const args = process.argv.slice(2);
const docsIndex = args.indexOf("--docs");
const docsDir = path.resolve(docsIndex >= 0 ? args.splice(docsIndex, 2)[1]! : "docs");
const question =
  args.join(" ") ||
  "What is the current state of solid-state battery commercialisation for electric vehicles, and what are the main remaining obstacles?";

const { report, calls } = await runCoordinator(question, docsDir);

if (!report) {
  console.error("No report produced.");
  process.exit(1);
}

console.log(`\n# ${question}\n`);
for (const c of report.claims) {
  console.log(`- ${c.statement} [${c.citations.map((x) => x.finding_id).join(", ")}]`);
}

const attributed = verifyAttribution(report, calls);
const parallel = verifyParallel(calls);
process.exitCode = attributed && parallel ? 0 : 1;

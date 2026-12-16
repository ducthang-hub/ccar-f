/**
 * The coordinator: one query() whose agent can spawn subagents.
 *
 * Step 1 — `allowedTools` explicitly contains "Agent" (the tool formerly called "Task";
 *          "Task" still works as an alias). Combined with permissionMode "dontAsk",
 *          removing it means every subagent spawn is DENIED: the coordinator cannot
 *          delegate at all. Subagent definitions live under `options.agents`.
 * Step 4 — The coordinator prompt requires the COMPLETE findings JSON (all metadata)
 *          to be passed verbatim to the synthesis agent. We capture what was actually
 *          passed so verify.ts can prove it.
 * Step 6 — Both research subagents are spawned as two Agent tool calls in ONE assistant
 *          response (parallel), and the coordinator waits for both before synthesis.
 *          We record which assistant message each call came from to prove it.
 */
import { query, type SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { AGENTS, RESEARCH_AGENTS } from "./agents.js";
import { extractJson } from "./json.js";
import { SYNTHESIS_REPORT_SCHEMA, type Finding, type ResearchResult, type SynthesisReport } from "./types.js";

const COORDINATOR_TOOLS = [
  "Agent", // ← Step 1: required to spawn ANY subagent. ("Task" is the pre-v2.1.63 alias.)
  // Tools the subagents use. Listing a tool in AgentDefinition.tools does NOT pre-approve
  // it, and under "dontAsk" anything not approved here is denied — so approve them here.
  // The coordinator's prompt forbids it from calling these itself.
  "WebSearch",
  "WebFetch",
  "Read",
  "Glob",
  "Grep",
];

const COORDINATOR_SYSTEM_PROMPT = `You are a research coordinator. You never research or write
the report yourself: you delegate to subagents with the Agent tool and pass data between them.

Follow this protocol exactly:

1. PARALLEL RESEARCH. In a SINGLE response, make TWO Agent tool calls together — they are
   independent, so never run one and then the other:
     - subagent_type "web-search-agent": the research question.
     - subagent_type "document-analysis-agent": the research question and the absolute
       path of the documents directory.
   Set run_in_background to false on both so you wait for their results.

2. WAIT for BOTH to complete. Each returns JSON: {"findings": [...]}.

3. PRESERVE METADATA. Concatenate the two findings arrays into ONE JSON array. Copy every
   finding COMPLETELY and VERBATIM: id, content.claim, content.analysis, and every metadata
   field (source_url, document_name, page_number, confidence, retrieved_by). Do not
   summarise, paraphrase, deduplicate, filter, or drop any field or finding. The synthesis
   agent can only attribute what you pass it; stripped metadata = unsourced claims.

4. SYNTHESIS. Call subagent_type "synthesis-agent" with a prompt in exactly this form:

   RESEARCH QUESTION: <the question>

   FINDINGS (complete, with all metadata):
   <the combined JSON array, pretty-printed>

5. Return the synthesis agent's report, unchanged, as your final structured output.

Do not call WebSearch, WebFetch, Read, Glob or Grep yourself.`;

export interface AgentInvocation {
  toolUseId: string;
  subagentType: string;
  prompt: string;
  /** Id of the coordinator's assistant (API) message that contained this tool call. */
  assistantMessageId: string;
  launchedAt: number;
  completedAt?: number;
  status?: string;
  resultText?: string;
}

export interface CoordinatorRun {
  report: SynthesisReport | null;
  invocations: AgentInvocation[];
  researchFindings: Finding[];
  /** Exactly what the coordinator passed to the synthesis agent. */
  synthesisPrompt: string | null;
  costUsd: number;
  durationMs: number;
  errors: string[];
}

export interface CoordinatorOptions {
  question: string;
  docsDir: string;
  cwd: string;
  maxBudgetUsd?: number;
  onEvent?: (line: string) => void;
}

const isAgentTool = (name: string) => name === "Agent" || name === "Task";

function toolResultText(block: any): string {
  const c = block?.content;
  if (typeof c === "string") return c;
  if (Array.isArray(c)) return c.map((p: any) => (p?.type === "text" ? p.text : "")).join("\n");
  return "";
}

export async function runCoordinator(opts: CoordinatorOptions): Promise<CoordinatorRun> {
  const log = opts.onEvent ?? (() => {});
  const invocations = new Map<string, AgentInvocation>();
  const run: CoordinatorRun = {
    report: null,
    invocations: [],
    researchFindings: [],
    synthesisPrompt: null,
    costUsd: 0,
    durationMs: 0,
    errors: [],
  };

  const prompt = `RESEARCH QUESTION: ${opts.question}

DOCUMENTS DIRECTORY (absolute path): ${opts.docsDir}`;

  const stream = query({
    prompt,
    options: {
      cwd: opts.cwd,
      model: "claude-opus-5-5",
      systemPrompt: COORDINATOR_SYSTEM_PROMPT,
      // Step 1
      allowedTools: COORDINATOR_TOOLS,
      permissionMode: "dontAsk", // anything not in allowedTools is denied, not prompted
      disallowedTools: [
        "Bash", "Write", "Edit",
        // Only our three subagents — no forks or built-in general-purpose fallbacks.
        "Agent(fork)", "Agent(general-purpose)", "Agent(Explore)", "Agent(Plan)",
      ],
      // Step 2: subagent definitions
      agents: AGENTS,
      // The coordinator's final answer must be the synthesis report, schema-validated.
      outputFormat: { type: "json_schema", schema: SYNTHESIS_REPORT_SCHEMA as any },
      // Subagents may not spawn subagents of their own.
      env: { ...process.env, CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH: "1" },
      ...(opts.maxBudgetUsd ? { maxBudgetUsd: opts.maxBudgetUsd } : {}),
    },
  });

  try {
    for await (const msg of stream as AsyncIterable<SDKMessage>) {
      handleMessage(msg);
    }
  } catch (err) {
    run.errors.push(String(err));
  }

  run.invocations = [...invocations.values()];
  return run;

  function handleMessage(msg: SDKMessage) {
    // --- Coordinator issues Agent tool calls ------------------------------------------
    if (msg.type === "assistant" && msg.parent_tool_use_id === null) {
      for (const block of msg.message.content as any[]) {
        if (block.type !== "tool_use") continue;
        if (!isAgentTool(block.name)) {
          log(`⚠ coordinator called ${block.name} directly`);
          continue;
        }
        const input = block.input ?? {};
        const inv: AgentInvocation = {
          toolUseId: block.id,
          subagentType: input.subagent_type ?? "(none)",
          prompt: String(input.prompt ?? ""),
          assistantMessageId: msg.message.id,
          launchedAt: Date.now(),
        };
        invocations.set(block.id, inv);
        log(`→ spawn ${inv.subagentType}  [response ${inv.assistantMessageId.slice(-8)}]`);
        if (inv.subagentType === "synthesis-agent") run.synthesisPrompt = inv.prompt;
      }
      return;
    }

    // --- Subagent activity (for progress display only) ---------------------------------
    if (msg.type === "assistant" && msg.parent_tool_use_id) {
      const parent = invocations.get(msg.parent_tool_use_id);
      for (const block of msg.message.content as any[]) {
        if (block.type === "tool_use" || block.type === "server_tool_use") {
          log(`    · ${parent?.subagentType ?? "subagent"} uses ${block.name}`);
        }
      }
      return;
    }

    // --- Agent tool results return to the coordinator ---------------------------------
    if (msg.type === "user" && msg.parent_tool_use_id === null) {
      const content = msg.message.content;
      if (!Array.isArray(content)) return;
      const results = content.filter((b: any) => b?.type === "tool_result");
      for (const block of results as any[]) {
        const inv = invocations.get(block.tool_use_id);
        if (!inv) continue;
        inv.completedAt = Date.now();
        const structured = results.length === 1 ? (msg.tool_use_result as any) : undefined;
        inv.status = structured?.status ?? (block.is_error ? "error" : "completed");
        inv.resultText =
          structured?.status === "completed" && Array.isArray(structured.content)
            ? structured.content.map((c: any) => c.text).join("\n")
            : toolResultText(block);
        log(`← ${inv.subagentType} ${inv.status} (${((inv.completedAt - inv.launchedAt) / 1000).toFixed(1)}s)`);

        if ((RESEARCH_AGENTS as readonly string[]).includes(inv.subagentType)) {
          const parsed = extractJson<ResearchResult>(inv.resultText);
          if (parsed?.findings) run.researchFindings.push(...parsed.findings);
          else run.errors.push(`Could not parse findings JSON from ${inv.subagentType}`);
        }
      }
      return;
    }

    // --- Final result ------------------------------------------------------------------
    if (msg.type === "result") {
      run.costUsd = msg.total_cost_usd;
      run.durationMs = msg.duration_ms;
      if (msg.subtype === "success") {
        run.report =
          (msg.structured_output as SynthesisReport | undefined) ??
          extractJson<SynthesisReport>(msg.result);
      } else {
        run.errors.push(`${msg.subtype}: ${msg.errors.join("; ")}`);
      }
      if (msg.permission_denials?.length) {
        for (const d of msg.permission_denials as any[]) {
          run.errors.push(`permission denied: ${d.tool_name}`);
        }
      }
    }
  }
}

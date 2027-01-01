// Step 1: a coordinator with "Agent" in allowedTools and the subagents in options.agents.
// Step 4: it passes the complete findings, with all metadata, to the synthesis subagent.
// Step 6: it spawns both research subagents in ONE response and waits for both.
import { query } from "@anthropic-ai/claude-agent-sdk";
import { AGENTS } from "./agents.js";
import { SYNTHESIS_REPORT_SCHEMA, type SynthesisReport } from "./types.js";

const SYSTEM_PROMPT = `You are a research coordinator. Delegate all work to subagents with the Agent tool.

1. In a SINGLE response, call BOTH research subagents in parallel:
   - "web-search-agent" with the research question.
   - "document-analysis-agent" with the research question and the documents directory.
2. Wait until both have returned their findings.
3. Call "synthesis-agent" with the research question and BOTH findings arrays combined into
   one JSON array. Pass every finding COMPLETE, with all of its metadata. Do not summarise or drop fields.
4. Return the synthesis agent's report as your final output.`;

export interface AgentCall {
  subagent: string;
  prompt: string;
  responseId: string; // the coordinator response that made the call
}

export async function runCoordinator(question: string, docsDir: string) {
  const calls: AgentCall[] = [];
  let report: SynthesisReport | null = null;

  for await (const msg of query({
    prompt: `Research question: ${question}\nDocuments directory: ${docsDir}`,
    options: {
      model: "claude-opus-5-5",
      systemPrompt: SYSTEM_PROMPT,
      // Without "Agent" here, every subagent spawn is denied under "dontAsk".
      // The subagents' tools must be approved here too.
      allowedTools: ["Agent", "WebSearch", "WebFetch", "Read", "Glob", "Grep"],
      permissionMode: "dontAsk",
      agents: AGENTS,
      outputFormat: { type: "json_schema", schema: SYNTHESIS_REPORT_SCHEMA },
    },
  })) {
    // Record each Agent call the coordinator makes (not the subagents' own tool calls).
    if (msg.type === "assistant" && msg.parent_tool_use_id === null) {
      for (const block of msg.message.content) {
        if (block.type === "tool_use" && block.name === "Agent") {
          const input = block.input as { subagent_type: string; prompt: string };
          calls.push({ subagent: input.subagent_type, prompt: input.prompt, responseId: msg.message.id });
          console.log(`→ spawn ${input.subagent_type} (response …${msg.message.id.slice(-6)})`);
        }
      }
    }
    if (msg.type === "result") {
      if (msg.subtype === "success") report = msg.structured_output as SynthesisReport;
      else console.error(`Coordinator failed: ${msg.subtype}`);
      console.log(`Cost: $${msg.total_cost_usd.toFixed(4)}`);
    }
  }

  return { report, calls };
}

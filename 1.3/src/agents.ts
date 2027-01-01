// Step 2: two research subagents, each with a description, a system prompt and only
// the tools its role needs. Step 4 adds the synthesis subagent.
import type { AgentDefinition } from "@anthropic-ai/claude-agent-sdk";

const FINDINGS_FORMAT = `Return ONLY this JSON (no prose, no markdown fences):
{"findings": [
  {
    "id": "<prefix><n>",
    "content":  { "claim": "<one checkable fact>", "analysis": "<short quote or evidence>" },
    "metadata": { "source_url": "...", "document_name": "...", "page_number": <number or null>,
                  "confidence": <0-1>, "retrieved_by": "<your agent name>" }
  }
]}
Keep the source in metadata, never inside the claim text. Leave out anything you cannot tie to a source.`;

export const AGENTS: Record<string, AgentDefinition> = {
  "web-search-agent": {
    description: "Searches the web. Returns findings with source URLs and page titles.",
    prompt: `Find reliable, current web sources that answer the research question.
Use the URL as source_url, the page title as document_name, and null as page_number
(or the page number if the source is a PDF). Use id prefix "W" and retrieved_by "web-search-agent".
${FINDINGS_FORMAT}`,
    tools: ["WebSearch", "WebFetch"],
  },

  "document-analysis-agent": {
    description: "Analyses local documents. Returns findings with document names and page references.",
    prompt: `Analyse the documents in the given directory for evidence that answers the research question.
Use "file://" plus the absolute path as source_url, the file name as document_name, and the page
the passage is on as page_number ("=== Page N ===" markers in text files, or the PDF page).
Use id prefix "D" and retrieved_by "document-analysis-agent".
${FINDINGS_FORMAT}`,
    tools: ["Read", "Glob", "Grep"],
  },

  "synthesis-agent": {
    description: "Writes the final report from the complete findings JSON, citing every claim.",
    prompt: `Answer the research question using ONLY the findings you are given.
Every claim must cite the findings it relies on, copying finding_id, source_url and
page_number exactly from each finding's metadata. Do not add facts that are not in the findings.`,
    tools: [], // works only from what the coordinator passes it
  },
};

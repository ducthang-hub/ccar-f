/**
 * Step 3 — Structured output format that separates CONTENT from METADATA.
 *
 * The attribution failure pattern: a synthesis agent produces unsourced claims
 * because the coordinator handed it bare claim text. The fix is a data shape
 * where provenance travels *with* every claim as first-class fields, so it can
 * never be "summarised away" without the loss being visible.
 */

export type ResearchAgentName = "web-search-agent" | "document-analysis-agent";

/** What was found. */
export interface FindingContent {
  /** One atomic, checkable factual statement. */
  claim: string;
  /** Short supporting analysis / quoted evidence for the claim. */
  analysis: string;
}

/** Where it came from and how much to trust it. */
export interface FindingMetadata {
  /** https://… for web results, file://… (absolute path) for local documents. */
  source_url: string;
  /** Page title for web results; file name for documents. */
  document_name: string;
  /** 1-based page number. Required for documents; null for HTML web pages. */
  page_number: number | null;
  /** 0.0–1.0, the subagent's confidence that the source supports the claim. */
  confidence: number;
  /** Which subagent produced this finding. */
  retrieved_by: ResearchAgentName;
}

export interface Finding {
  /** Stable id: "W1", "W2"… (web) or "D1", "D2"… (documents). */
  id: string;
  content: FindingContent;
  metadata: FindingMetadata;
}

/** What each research subagent must return. */
export interface ResearchResult {
  findings: Finding[];
}

// ---------------------------------------------------------------------------
// Synthesis report — every statement carries citations that point back to
// finding ids AND repeat the source metadata, so a reader needs nothing else.
// ---------------------------------------------------------------------------

export interface Citation {
  finding_id: string;
  source_url: string;
  document_name: string;
  page_number: number | null;
}

export interface ReportClaim {
  statement: string;
  citations: Citation[];
}

export interface ReportSection {
  heading: string;
  claims: ReportClaim[];
}

export interface SynthesisReport {
  question: string;
  sections: ReportSection[];
  conflicts: { description: string; finding_ids: string[] }[];
  gaps: string[];
}

// ---------------------------------------------------------------------------
// JSON Schemas (embedded in subagent prompts, and used as the coordinator's
// outputFormat so the final report comes back as validated structured output)
// ---------------------------------------------------------------------------

const citationSchema = {
  type: "object",
  additionalProperties: false,
  required: ["finding_id", "source_url", "document_name", "page_number"],
  properties: {
    finding_id: { type: "string" },
    source_url: { type: "string" },
    document_name: { type: "string" },
    page_number: { type: ["integer", "null"] },
  },
} as const;

export const FINDING_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["id", "content", "metadata"],
  properties: {
    id: { type: "string" },
    content: {
      type: "object",
      additionalProperties: false,
      required: ["claim", "analysis"],
      properties: {
        claim: { type: "string" },
        analysis: { type: "string" },
      },
    },
    metadata: {
      type: "object",
      additionalProperties: false,
      required: ["source_url", "document_name", "page_number", "confidence", "retrieved_by"],
      properties: {
        source_url: { type: "string" },
        document_name: { type: "string" },
        page_number: { type: ["integer", "null"] },
        confidence: { type: "number", minimum: 0, maximum: 1 },
        retrieved_by: { type: "string", enum: ["web-search-agent", "document-analysis-agent"] },
      },
    },
  },
} as const;

export const RESEARCH_RESULT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["findings"],
  properties: { findings: { type: "array", items: FINDING_SCHEMA } },
} as const;

export const SYNTHESIS_REPORT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["question", "sections", "conflicts", "gaps"],
  properties: {
    question: { type: "string" },
    sections: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["heading", "claims"],
        properties: {
          heading: { type: "string" },
          claims: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["statement", "citations"],
              properties: {
                statement: { type: "string" },
                citations: { type: "array", minItems: 1, items: citationSchema },
              },
            },
          },
        },
      },
    },
    conflicts: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["description", "finding_ids"],
        properties: {
          description: { type: "string" },
          finding_ids: { type: "array", items: { type: "string" } },
        },
      },
    },
    gaps: { type: "array", items: { type: "string" } },
  },
} as const;

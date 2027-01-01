// Step 3: a finding format that separates CONTENT from METADATA.

export interface Finding {
  id: string; // "W1", "W2"… (web) or "D1", "D2"… (documents)
  content: {
    claim: string;
    analysis: string;
  };
  metadata: {
    source_url: string;
    document_name: string;
    page_number: number | null; // null for web pages
    confidence: number; // 0–1
    retrieved_by: "web-search-agent" | "document-analysis-agent";
  };
}

// The synthesis output: every claim carries its citations.
export interface Citation {
  finding_id: string;
  source_url: string;
  page_number: number | null;
}

export interface SynthesisReport {
  claims: { statement: string; citations: Citation[] }[];
}

export const SYNTHESIS_REPORT_SCHEMA = {
  type: "object",
  required: ["claims"],
  properties: {
    claims: {
      type: "array",
      items: {
        type: "object",
        required: ["statement", "citations"],
        properties: {
          statement: { type: "string" },
          citations: {
            type: "array",
            items: {
              type: "object",
              required: ["finding_id", "source_url", "page_number"],
              properties: {
                finding_id: { type: "string" },
                source_url: { type: "string" },
                page_number: { type: ["integer", "null"] },
              },
            },
          },
        },
      },
    },
  },
};

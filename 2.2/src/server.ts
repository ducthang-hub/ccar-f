// Step 1: an MCP tool that queries a mock customer database with simulated failure modes.
// Step 2: four error response types: transient, validation, business, permission.
// Step 3: each error carries errorCategory, isRetryable and a human-readable description.
// Step 4: a valid empty result (isError: false, resultCount: 0), distinct from an access failure.
import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

export type ToolError = {
  errorCategory: "transient" | "validation" | "business" | "permission";
  isRetryable: boolean;
  description: string;
};

const customers = [
  { customer_id: "C-1001", name: "Ada Lovelace", tier: "gold" },
  { customer_id: "C-1002", name: "Alan Turing", tier: "silver" },
];

// errorCategory, isRetryable and description are an application convention, not MCP
// fields: they go in structuredContent (and as JSON text, for clients that only read content).
function error(e: ToolError) {
  return { isError: true, content: [{ type: "text" as const, text: JSON.stringify(e) }], structuredContent: e };
}

export function createServer() {
  const server = new McpServer({ name: "customer-db", version: "1.0.0" });

  server.registerTool(
    "customer_lookup",
    {
      description: "Look up a customer by ID (format C-1234).",
      inputSchema: z.object({
        customer_id: z.string(),
        failure_mode: z.enum(["none", "timeout", "refund_over_limit", "access_denied"]).default("none"),
      }),
    },
    async ({ customer_id, failure_mode }) => {
      if (failure_mode === "timeout")
        return error({ errorCategory: "transient", isRetryable: true,
          description: "The customer database timed out. Retry the same call after a short wait." });
      if (!/^C-\d{4}$/.test(customer_id))
        return error({ errorCategory: "validation", isRetryable: false,
          description: `"${customer_id}" is not a valid customer ID. Use the format C-1234 and call again.` });
      if (failure_mode === "refund_over_limit")
        return error({ errorCategory: "business", isRetryable: false,
          description: "The refund exceeds the policy limit. A human must approve it; do not retry." });
      if (failure_mode === "access_denied")
        return error({ errorCategory: "permission", isRetryable: false,
          description: "Access to this customer record is denied. Request elevated credentials." });

      // Step 4: no match is a successful query with zero results, not an error.
      const found = customers.filter((c) => c.customer_id === customer_id);
      const result = { resultCount: found.length, customers: found };
      return { isError: false, content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result };
    },
  );

  return server;
}

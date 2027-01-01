// Runs the agent loop (Step 5) against the customer_lookup MCP server (Steps 1-4),
// once per scenario: a hit, a valid empty result, and each of the four error categories.
import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import { createServer } from "./server.js";
import { lookupCustomer } from "./loop.js";

const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
await createServer().connect(serverTransport);
const client = new Client({ name: "agent", version: "1.0.0" });
await client.connect(clientTransport);

const scenarios = [
  { label: "found", args: { customer_id: "C-1001" } },
  { label: "valid empty result", args: { customer_id: "C-9999" } },
  { label: "transient (timeout)", args: { customer_id: "C-1001", failure_mode: "timeout" } },
  { label: "validation (bad format)", args: { customer_id: "c1002" } },
  { label: "business (refund over limit)", args: { customer_id: "C-1001", failure_mode: "refund_over_limit" } },
  { label: "permission (access denied)", args: { customer_id: "C-1001", failure_mode: "access_denied" } },
];

for (const { label, args } of scenarios) {
  console.log(`\n== ${label}`);
  const outcome = await lookupCustomer(client, args);
  console.log(`  => ${outcome.action}`);
}

await client.close();

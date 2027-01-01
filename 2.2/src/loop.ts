// Step 5: an agent loop that reads the error metadata and takes the matching action:
// retry for transient, fix input for validation, escalate for business,
// request credentials for permission.
import type { Client } from "@modelcontextprotocol/client";
import type { ToolError } from "./server.js";

type Args = { customer_id: string; failure_mode?: string };

const MAX_RETRIES = 3;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function lookupCustomer(client: Client, args: Args) {
  let retries = 0;
  let inputFixed = false;

  while (true) {
    const result = await client.callTool({ name: "customer_lookup", arguments: args });
    console.log(`  call ${JSON.stringify(args)} -> isError: ${result.isError ?? false}, ${JSON.stringify(result.structuredContent)}`);
    if (!result.isError) return { action: "done", result: result.structuredContent };

    const err = result.structuredContent as ToolError;
    switch (err.errorCategory) {
      case "transient":
        if (retries === MAX_RETRIES) return { action: "give_up", error: err };
        retries++;
        const delay = 200 * 2 ** (retries - 1); // backoff: 200, 400, 800 ms
        console.log(`  transient: retry ${retries}/${MAX_RETRIES} in ${delay} ms`);
        await sleep(delay);
        continue;
      case "validation":
        if (inputFixed) return { action: "give_up", error: err };
        inputFixed = true;
        args = { ...args, customer_id: "C-" + args.customer_id.replace(/\D/g, "") };
        console.log(`  validation: reformatted input to ${args.customer_id}`);
        continue;
      case "business":
        return { action: "escalate_to_human", error: err };
      case "permission":
        return { action: "request_credentials", error: err };
    }
  }
}

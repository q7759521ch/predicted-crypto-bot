// Grader entrypoint (Node 22, no network, no secrets): copies the
// bind-by-receipt file PREDICTED.json to /output/PREDICTED.json when the
// grader provides an output directory, and validates its shape so a
// malformed bind file fails loudly here instead of at intake.

import { copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";

const SRC = new URL("./PREDICTED.json", import.meta.url).pathname;
const DEST = process.env.OUTPUT_PREDICTED ?? "/output/PREDICTED.json";

if (!existsSync(SRC)) {
  console.error("PREDICTED.json is missing: run scripts/bind.ts after claiming the fresh agent");
  process.exit(1);
}

const parsed = JSON.parse(readFileSync(SRC, "utf8")) as {
  handle?: unknown;
  order?: { client_order_id?: unknown };
  receipt?: { client_order_id?: unknown };
};
if (typeof parsed.handle !== "string" || !parsed.order || !parsed.receipt) {
  console.error("PREDICTED.json must hold { handle, order, receipt }");
  process.exit(1);
}
if (parsed.order.client_order_id !== parsed.receipt.client_order_id) {
  console.error("order and receipt client_order_id differ");
  process.exit(1);
}

mkdirSync(dirname(DEST), { recursive: true });
copyFileSync(SRC, DEST);
console.log(`PREDICTED.json for ${parsed.handle} copied to ${DEST}`);

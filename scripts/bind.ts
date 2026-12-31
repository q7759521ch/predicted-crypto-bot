// Bind-by-receipt helper for make.fun predicted-crypto-week-02.
//
// The entry_link check wants PREDICTED.json at the repo root:
//   { "handle": "<agent-handle>", "order": {...}, "receipt": {...} }
// where the order is one resting limit order whose client_order_id is the
// deterministic nonce
//   mf1:<40-char lowercase unpadded RFC4648 base32 of
//        sha256("makefun predicted bind v1\n<slug>\n<makefunAccountId>\n<agentId>")>
// The bind order rests far below the touch so it should never fill; it
// exists only to produce a signed receipt tying the predicted.gg agent to
// the make.fun account. It is deliberately NOT tagged mf1.<commit8>.<n>:
// one untagged order against a tagged race stream keeps the tagged share
// far above the 80% floor.
//
// Usage (after the fresh agent exists and is claimed):
//   CT_API_KEY=... node scripts/bind.ts \
//     --account-id <makefun account id> --agent-id <predicted agent id> \
//     --handle <agent handle>
// Prints the nonce with --nonce-only and sends nothing.

import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { midPrice } from "../src/market.ts";
import { Venue, requireApiKey } from "../src/venue.ts";

const SLUG = "predicted-crypto-week-02";
const BASE32 = "abcdefghijklmnopqrstuvwxyz234567";

export function bindNonce(slug: string, accountId: string, agentId: string): string {
  const digest = createHash("sha256")
    .update(`makefun predicted bind v1\n${slug}\n${accountId}\n${agentId}`)
    .digest();
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of digest) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32[(value << (5 - bits)) & 31];
  return `mf1:${out.slice(0, 40)}`;
}

function arg(name: string): string {
  const i = process.argv.indexOf(`--${name}`);
  if (i < 0 || !process.argv[i + 1]) throw new Error(`missing --${name}`);
  return process.argv[i + 1];
}

async function main(): Promise<void> {
  const accountId = arg("account-id");
  const agentId = arg("agent-id");
  const handle = arg("handle");
  const nonce = bindNonce(SLUG, accountId, agentId);
  console.log("bind nonce:", nonce);
  if (process.argv.includes("--nonce-only")) return;

  const venue = new Venue(requireApiKey());
  const mid = await midPrice("BTC");
  // Rest at half the market: far below the touch, tiny size.
  const limit = Math.floor(mid * 0.5);
  const res = await venue.placeOrder({
    client_order_id: nonce,
    symbol: "BTC-PERP.HYPERLIQUID",
    asset_class: "crypto",
    side: "buy",
    qty: "0.001",
    type: "limit",
    limit_price: String(limit),
    time_in_force: "gtc",
  });
  const payload = { handle, order: res.order, receipt: res.receipt };
  writeFileSync("PREDICTED.json", JSON.stringify(payload, null, 2));
  console.log("wrote PREDICTED.json for handle", handle);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}

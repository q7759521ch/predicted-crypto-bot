import assert from "node:assert/strict";
import { capGross, ema, realizedVol, rsi, signalFor, MAX_GROSS_WEIGHT, type Candle } from "../src/strategy.ts";
import { bindNonce } from "../scripts/bind.ts";
import { parsePositions } from "../src/venue.ts";

function series(closes: number[]): Candle[] {
  return closes.map((c, i) => ({ t: i * 3600_000, c }));
}

// EMA of a flat series is the flat value; RSI saturates on a clean ramp.
assert.equal(ema([5, 5, 5, 5], 3), 5);
assert.equal(rsi(Array.from({ length: 30 }, (_, i) => 100 + i)), 100);
assert.ok(realizedVol(Array.from({ length: 30 }, () => 100)) < 1e-9);

// A steady uptrend takes a long side, sized inside the per-coin cap.
const up = signalFor("BTC-PERP.HYPERLIQUID", series(Array.from({ length: 160 }, (_, i) => 100 * 1.002 ** i)));
assert.equal(up.direction, 1);
assert.ok(up.targetWeight > 0 && up.targetWeight <= 0.06, `weight ${up.targetWeight}`);

// A steady downtrend takes the short side.
const down = signalFor("ETH-PERP.HYPERLIQUID", series(Array.from({ length: 160 }, (_, i) => 100 * 0.998 ** i)));
assert.equal(down.direction, -1);
assert.ok(down.targetWeight < 0);

// Flat tape: no side, no weight, no fee burn.
const flat = signalFor("SOL-PERP.HYPERLIQUID", series(Array.from({ length: 160 }, () => 100)));
assert.equal(flat.direction, 0);
assert.equal(flat.targetWeight, 0);

// Gross cap scales the whole book down proportionally.
const capped = capGross([up, { ...up, symbol: "ETH-PERP.HYPERLIQUID" }, { ...up, symbol: "SOL-PERP.HYPERLIQUID" }]);
const gross = capped.reduce((a, s) => a + Math.abs(s.targetWeight), 0);
assert.ok(gross <= MAX_GROSS_WEIGHT + 1e-9, `gross ${gross}`);

// Bind nonce shape: mf1: plus 40 lowercase base32 chars, deterministic.
const nonce = bindNonce("predicted-crypto-week-02", "acct-1", "agent-1");
assert.match(nonce, /^mf1:[a-z2-7]{40}$/);
assert.equal(nonce, bindNonce("predicted-crypto-week-02", "acct-1", "agent-1"));
assert.notEqual(nonce, bindNonce("predicted-crypto-week-02", "acct-2", "agent-1"));

// Positions parsing: live API wraps as { items: [...] }; legacy shapes too.
const pos = [{ symbol: "SOL-PERP.HYPERLIQUID", qty: "146.8", avg_cost: "61.17" }];
assert.deepEqual(parsePositions({ items: pos }), pos);
assert.deepEqual(parsePositions({ positions: pos }), pos);
assert.deepEqual(parsePositions(pos), pos);
assert.deepEqual(parsePositions({}), []);
assert.deepEqual(parsePositions(null), []);

console.log("all strategy tests passed");

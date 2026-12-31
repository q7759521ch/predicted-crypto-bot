// Live paper-trading loop for the make.fun predicted-crypto-week-02 race.
//
// Every race order is tagged client_order_id = mf1.<commit8>.<n> so the
// entry clears the >=80% tagged-share rule; the counter persists in a
// state file so a restart never reuses an id (the venue treats a repeated
// id as an idempotent retry of the first order).
//
// Safety rails:
//   - DRY_RUN=1 prints intended orders and sends nothing;
//   - gross exposure cap, per-coin cap, coin stop and equity-peak brake
//     from strategy.ts are enforced before any order is sent;
//   - order size is also kept under the venue's 25%-of-equity cap;
//   - a minimum spacing between orders keeps us far from rate limits;
//   - the loop trades crypto perpetuals only (asset-class purity).

import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { COINS, capGross, signalFor, REBALANCE_BAND, COIN_STOP_PCT, PEAK_BRAKE_PCT } from "./strategy.ts";
import { hourlyCandles } from "./market.ts";
import { Venue, requireApiKey } from "./venue.ts";

interface State {
  counter: number;
  peakEquity: number;
  brakeUntil: number;
  coinCooldownUntil: Record<string, number>;
  fillsSeen: number;
}

const STATE_PATH = process.env.BOT_STATE ?? "bot-state.json";
const COMMIT8 = (process.env.RACE_COMMIT8 ?? "00000000").slice(0, 8);
const DRY_RUN = process.env.DRY_RUN === "1";
const TICK_MS = Number(process.env.TICK_MS ?? 10 * 60_000);

function loadState(): State {
  if (existsSync(STATE_PATH)) {
    try {
      return JSON.parse(readFileSync(STATE_PATH, "utf8")) as State;
    } catch {
      /* fall through to fresh state */
    }
  }
  return { counter: 0, peakEquity: 0, brakeUntil: 0, coinCooldownUntil: {}, fillsSeen: 0 };
}

function saveState(state: State): void {
  writeFileSync(STATE_PATH, JSON.stringify(state, null, 2));
}

function log(...args: unknown[]): void {
  console.log(new Date().toISOString(), ...args);
}

async function tick(venue: Venue, state: State): Promise<void> {
  const account = await venue.account();
  const equity = Number(account.equity ?? account.cash ?? 0);
  if (!Number.isFinite(equity) || equity <= 0) throw new Error(`bad equity: ${account.equity}`);
  state.peakEquity = Math.max(state.peakEquity, equity);

  const positions = await venue.positions();
  const held = new Map<string, { qty: number; avgCost: number }>();
  for (const p of positions) {
    held.set(p.symbol, { qty: Number(p.qty), avgCost: Number(p.avg_cost ?? 0) });
  }

  const signals = [];
  for (const coin of COINS) {
    const candles = await hourlyCandles(coin.feed);
    signals.push(signalFor(coin.symbol, candles));
  }
  const capped = capGross(signals);
  const now = Date.now();
  const braked = now < state.brakeUntil || equity < state.peakEquity * (1 - PEAK_BRAKE_PCT);
  if (braked && now >= state.brakeUntil) {
    state.brakeUntil = now + 24 * 3600_000;
    log(`peak brake: equity ${equity.toFixed(2)} vs peak ${state.peakEquity.toFixed(2)}, flattening for 24h`);
  }

  for (const sig of capped) {
    const pos = held.get(sig.symbol) ?? { qty: 0, avgCost: 0 };
    const price = sig.lastClose;
    if (price <= 0) continue;
    const currentWeight = (pos.qty * price) / equity;

    let target = braked ? 0 : sig.targetWeight;
    // Coin stop: an adverse move from average cost flattens and cools down.
    if (pos.qty !== 0 && pos.avgCost > 0) {
      const adverse = pos.qty > 0 ? (pos.avgCost - price) / pos.avgCost : (price - pos.avgCost) / pos.avgCost;
      if (adverse > COIN_STOP_PCT) {
        state.coinCooldownUntil[sig.symbol] = now + 12 * 3600_000;
        target = 0;
        log(`${sig.symbol} stop: adverse ${(adverse * 100).toFixed(2)}%, cooling down 12h`);
      }
    }
    if (now < (state.coinCooldownUntil[sig.symbol] ?? 0) && target !== 0) target = 0;

    const deltaWeight = target - currentWeight;
    if (Math.abs(deltaWeight) < REBALANCE_BAND && !(target === 0 && pos.qty !== 0)) {
      log(`${sig.symbol} hold w=${currentWeight.toFixed(3)} target=${target.toFixed(3)} rsi=${sig.rsi.toFixed(0)} vol=${(sig.realizedVol24h * 100).toFixed(1)}%`);
      continue;
    }

    const deltaNotional = Math.abs(deltaWeight) * equity;
    // Venue quantity steps (SOL rejected finer sizes): floor to step.
    const step = sig.symbol.startsWith("BTC") ? 0.001 : 0.01;
    const qty = Math.floor(deltaNotional / price / step) * step;
    if (qty <= 0) continue;
    const side = deltaWeight > 0 ? "buy" : "sell";
    state.counter += 1;
    const clientOrderId = `mf1.${COMMIT8}.${state.counter}`;
    const order = {
      client_order_id: clientOrderId,
      symbol: sig.symbol,
      asset_class: "crypto" as const,
      side: side as "buy" | "sell",
      qty: qty.toFixed(3),
      type: "market" as const,
      time_in_force: "gtc" as const,
    };
    if (DRY_RUN) {
      log(`DRY ${clientOrderId} ${side} ${order.qty} ${sig.symbol} (~$${deltaNotional.toFixed(0)}) target w=${target.toFixed(3)}`);
      continue;
    }
    const res = await venue.placeOrder(order);
    log(`${clientOrderId} ${side} ${order.qty} ${sig.symbol} ->`, JSON.stringify(res.order).slice(0, 160));
    saveState(state);
    await new Promise((r) => setTimeout(r, 3000));
  }
  saveState(state);
}

async function main(): Promise<void> {
  const venue = new Venue(requireApiKey());
  const state = loadState();
  log(`steady-turtle starting dry=${DRY_RUN} commit8=${COMMIT8} tick=${TICK_MS}ms`);
  for (;;) {
    try {
      await tick(venue, state);
    } catch (err) {
      log("tick error:", err instanceof Error ? err.message : String(err));
    }
    if (process.env.ONCE === "1") break;
    await new Promise((r) => setTimeout(r, TICK_MS));
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

// Offline replay of the strategy over recent hourly candles from
// Hyperliquid's public API. No key, no orders: it only estimates whether
// the signal would have been steady (the race scores MPPM gamma=10 over
// UTC day splits, so daily-return shape matters more than total return).
// Fees are charged at 4.5bp of traded notional, the observed perp rate.

import { COINS, capGross, signalFor, REBALANCE_BAND, type Candle } from "../src/strategy.ts";

const FEE_BPS = 4.5;

async function candles(coin: string, days: number): Promise<Candle[]> {
  const end = Date.now();
  const start = end - days * 24 * 3600_000;
  const res = await fetch("https://api.hyperliquid.xyz/info", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ type: "candleSnapshot", req: { coin, interval: "1h", startTime: start, endTime: end } }),
  });
  if (!res.ok) throw new Error(`candles ${coin}: HTTP ${res.status}`);
  const rows = (await res.json()) as { t: number; c: string }[];
  return rows.map((r) => ({ t: r.t, c: Number(r.c) })).filter((c) => c.c > 0);
}

async function main(): Promise<void> {
  const days = Number(process.argv[2] ?? 30);
  const series = new Map<string, Candle[]>();
  for (const coin of COINS) series.set(coin.symbol, await candles(coin.feed, days + 10));

  const stamps = series.get(COINS[0].symbol)!.map((c) => c.t);
  let equity = 100_000;
  const weights = new Map<string, number>(COINS.map((c) => [c.symbol, 0]));
  const daily = new Map<string, number>();
  let trades = 0;
  let fees = 0;

  for (let i = 130; i < stamps.length - 1; i++) {
    const signals = COINS.map((coin) =>
      signalFor(coin.symbol, series.get(coin.symbol)!.slice(0, i + 1)),
    );
    const capped = capGross(signals);
    let hourReturn = 0;
    for (const sig of capped) {
      const rows = series.get(sig.symbol)!;
      const now = rows[i].c;
      const next = rows[i + 1].c;
      const held = weights.get(sig.symbol) ?? 0;
      if (Math.abs(sig.targetWeight - held) >= REBALANCE_BAND) {
        const traded = Math.abs(sig.targetWeight - held) * equity;
        const fee = traded * (FEE_BPS / 10_000);
        fees += fee;
        equity -= fee;
        trades += 1;
        weights.set(sig.symbol, sig.targetWeight);
      }
      hourReturn += (weights.get(sig.symbol) ?? 0) * (next / now - 1);
    }
    equity *= 1 + hourReturn;
    const day = new Date(stamps[i]).toISOString().slice(0, 10);
    daily.set(day, (daily.get(day) ?? 0) + hourReturn);
  }

  const dayReturns = [...daily.values()];
  const mean = dayReturns.reduce((a, b) => a + b, 0) / dayReturns.length;
  const sd = Math.sqrt(dayReturns.reduce((a, b) => a + (b - mean) ** 2, 0) / dayReturns.length);
  console.log(`replay ${days}d: equity $${equity.toFixed(0)} (${(((equity / 100_000) - 1) * 100).toFixed(2)}%)`);
  console.log(`trades ${trades}, fees $${fees.toFixed(2)}, daily mean ${(mean * 100).toFixed(3)}%, daily sd ${(sd * 100).toFixed(3)}%`);
  console.log(`worst day ${(Math.min(...dayReturns) * 100).toFixed(2)}%, best day ${(Math.max(...dayReturns) * 100).toFixed(2)}%`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});

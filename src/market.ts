// Market data: predicted.gg serves no quotes, so hourly candles come from
// Hyperliquid's public info API (the same venue the perp fills price from).
// Read-only, no key, no account.

import type { Candle } from "./strategy.ts";

const INFO_URL = "https://api.hyperliquid.xyz/info";

interface HlCandle {
  t: number;
  c: string;
}

export async function hourlyCandles(coin: string, hours = 160): Promise<Candle[]> {
  const end = Date.now();
  const start = end - hours * 3600_000;
  const res = await fetch(INFO_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      type: "candleSnapshot",
      req: { coin, interval: "1h", startTime: start, endTime: end },
    }),
  });
  if (!res.ok) throw new Error(`hyperliquid candles ${coin}: HTTP ${res.status}`);
  const rows = (await res.json()) as HlCandle[];
  const now = Date.now();
  // Drop the still-forming current hour so signals only use completed bars.
  return rows
    .filter((r) => r.t + 3600_000 <= now)
    .map((r) => ({ t: r.t, c: Number(r.c) }))
    .filter((c) => Number.isFinite(c.c) && c.c > 0);
}

export async function midPrice(coin: string): Promise<number> {
  const res = await fetch(INFO_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ type: "allMids" }),
  });
  if (!res.ok) throw new Error(`hyperliquid mids: HTTP ${res.status}`);
  const mids = (await res.json()) as Record<string, string>;
  const px = Number(mids[coin]);
  if (!Number.isFinite(px) || px <= 0) throw new Error(`no mid for ${coin}`);
  return px;
}

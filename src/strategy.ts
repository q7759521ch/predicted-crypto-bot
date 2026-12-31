// Steady Turtle: a low-exposure crypto perpetuals strategy built for a
// manipulation-proof performance score (MPPM, gamma = 10), which punishes
// large daily swings far more than it rewards raw return. The design goal
// is therefore a small, steady edge with shallow drawdowns, not a moonshot.
//
// Signal, per coin, on completed hourly closes:
//   1. Trend: fast EMA(8h) versus slow EMA(32h), with a dead band so a
//      marginal cross does not flip the book and burn fees.
//   2. Exhaustion gate: if 14h RSI is stretched (>72 long side, <28 short
//      side) the target is halved instead of chasing the move.
//   3. Volatility scaling: position size shrinks as 24h realized
//      volatility rises above a calm baseline, and the coin goes flat in
//      a volatility storm.
// Risk shell (enforced in bot.ts, constants here):
//   - at most 6% of equity per coin, 15% gross across the book;
//   - no leverage: gross exposure is always a fraction of equity;
//   - a 2.5% adverse move from average cost flattens the coin for 12h;
//   - a 1.5% drop from the equity peak flattens everything for 24h;
//   - rebalances only when the target moves by at least 1.2% of equity,
//     so fee drag (about 4.5bp per perp fill) stays small.

export interface Candle {
  t: number; // open time, ms
  c: number; // close
}

export interface CoinSignal {
  symbol: string;
  direction: -1 | 0 | 1;
  targetWeight: number; // signed fraction of equity, -0.06..0.06
  trendGap: number; // (fast - slow) / slow
  rsi: number;
  realizedVol24h: number; // stdev of hourly log returns * sqrt(24)
  lastClose: number;
}

export const COINS = [
  { symbol: "BTC-PERP.HYPERLIQUID", feed: "BTC" },
  { symbol: "ETH-PERP.HYPERLIQUID", feed: "ETH" },
  { symbol: "SOL-PERP.HYPERLIQUID", feed: "SOL" },
] as const;

export const MAX_WEIGHT_PER_COIN = 0.06;
export const MAX_GROSS_WEIGHT = 0.15;
export const REBALANCE_BAND = 0.012; // of equity; tighter band tracks target weights (fees ~4.5bp/fill)
export const COIN_STOP_PCT = 0.025;
export const PEAK_BRAKE_PCT = 0.015;

const FAST = 8;
const SLOW = 32;
const DEAD_BAND = 0.0015; // 0.15% EMA gap needed to take a side
const CALM_VOL = 0.02; // 2% daily realized vol = full size
const STORM_VOL = 0.09; // 9% daily realized vol = flat

export function ema(values: number[], period: number): number {
  const k = 2 / (period + 1);
  let acc = values[0];
  for (let i = 1; i < values.length; i++) acc = values[i] * k + acc * (1 - k);
  return acc;
}

export function rsi(closes: number[], period = 14): number {
  if (closes.length <= period) return 50;
  let gain = 0;
  let loss = 0;
  for (let i = closes.length - period; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    if (d > 0) gain += d;
    else loss -= d;
  }
  if (loss === 0) return 100;
  const rs = gain / loss;
  return 100 - 100 / (1 + rs);
}

export function realizedVol(closes: number[], hours = 24): number {
  const tail = closes.slice(-(hours + 1));
  if (tail.length < 3) return 0;
  const rets: number[] = [];
  for (let i = 1; i < tail.length; i++) rets.push(Math.log(tail[i] / tail[i - 1]));
  const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
  const variance = rets.reduce((a, b) => a + (b - mean) ** 2, 0) / rets.length;
  return Math.sqrt(variance) * Math.sqrt(24);
}

export function signalFor(symbol: string, candles: Candle[]): CoinSignal {
  const closes = candles.map((c) => c.c).filter((c) => Number.isFinite(c) && c > 0);
  const lastClose = closes[closes.length - 1] ?? 0;
  if (closes.length < SLOW + 2) {
    return { symbol, direction: 0, targetWeight: 0, trendGap: 0, rsi: 50, realizedVol24h: 0, lastClose };
  }
  const fast = ema(closes.slice(-SLOW * 3), FAST);
  const slow = ema(closes.slice(-SLOW * 3), SLOW);
  const trendGap = (fast - slow) / slow;
  const r = rsi(closes);
  const vol = realizedVol(closes);

  let direction: -1 | 0 | 1 = 0;
  if (trendGap > DEAD_BAND) direction = 1;
  else if (trendGap < -DEAD_BAND) direction = -1;

  // Conviction grows with the trend gap but saturates quickly; a huge gap
  // usually means the move is already over.
  const conviction = Math.min(1, Math.abs(trendGap) / 0.01);
  let weight = MAX_WEIGHT_PER_COIN * (0.4 + 0.6 * conviction);

  // Exhaustion gate: do not chase a stretched tape at full size.
  if ((direction === 1 && r > 72) || (direction === -1 && r < 28)) weight *= 0.5;

  // Volatility scaling: full size in calm markets, shrinking to flat.
  if (vol >= STORM_VOL) weight = 0;
  else if (vol > CALM_VOL) weight *= Math.max(0.25, CALM_VOL / vol);

  // Quantize to 1.5%-of-equity steps so small signal wiggles do not
  // become orders; only a genuine regime change moves the book.
  const quantized = Math.round(weight / 0.015) * 0.015;
  return {
    symbol,
    direction,
    targetWeight: direction * quantized,
    trendGap,
    rsi: r,
    realizedVol24h: vol,
    lastClose,
  };
}

// Scale a set of coin targets so gross exposure never exceeds the cap.
export function capGross(signals: CoinSignal[]): CoinSignal[] {
  const gross = signals.reduce((a, s) => a + Math.abs(s.targetWeight), 0);
  if (gross <= MAX_GROSS_WEIGHT || gross === 0) return signals;
  const scale = MAX_GROSS_WEIGHT / gross;
  return signals.map((s) => ({ ...s, targetWeight: s.targetWeight * scale }));
}

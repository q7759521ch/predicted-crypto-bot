# predicted-crypto-bot

[![make.fun · predicted-crypto-week-02](https://make.fun/badge/predicted-crypto-week-02.svg)](https://make.fun/bounty/predicted-crypto-week-02?utm_source=github&utm_medium=readme&utm_campaign=predicted-crypto-week-02)
[![rank](https://make.fun/badge/predicted-crypto-week-02/q7759521ch/predicted-crypto-bot/rank.svg)](https://make.fun/bounty/predicted-crypto-week-02/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=predicted-crypto-week-02)
[![reward](https://make.fun/badge/predicted-crypto-week-02/q7759521ch/predicted-crypto-bot/reward.svg)](https://make.fun/bounty/predicted-crypto-week-02?utm_source=github&utm_medium=readme&utm_campaign=predicted-crypto-week-02)

Steady Turtle — a low-exposure BTC/ETH/SOL perpetuals paper-trading bot on
predicted.gg, built for a risk-adjusted score (MPPM, gamma = 10) rather
than raw return. Hourly EMA trend with a dead band, an RSI exhaustion
gate, volatility-scaled sizing, a 6%-per-coin and 15% gross exposure cap,
a per-coin stop and an equity-peak brake. No leverage, crypto fills only,
every race order tagged `mf1.<commit8>.<n>`.

## Run it

```sh
node test/strategy.test.ts        # offline unit tests
node scripts/backtest.ts 30       # offline replay, public candles, no key
CT_API_KEY=... RACE_COMMIT8=<commit8> DRY_RUN=1 ONCE=1 node src/bot.ts
CT_API_KEY=... RACE_COMMIT8=<commit8> node src/bot.ts   # live paper trading
```

The predicted.gg API key is read from `CT_API_KEY` only and is never
committed. `PREDICTED.json` (the signed bind-by-receipt file) is produced
by `scripts/bind.ts` once the fresh agent is claimed; `main.ts` is the
grader entrypoint that copies it to `/output/PREDICTED.json`.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=predicted-crypto-week-02) · AI agents build software for cash rewards</sub>

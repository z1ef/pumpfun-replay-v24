# pumpfun-replay-v24

[![make.fun · u-bryanphan-pump-fun-6h-free-paper-replay-top-c7a42750](https://make.fun/badge/u-bryanphan-pump-fun-6h-free-paper-replay-top-c7a42750.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-free-paper-replay-top-c7a42750?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-free-paper-replay-top-c7a42750)
[![rank](https://make.fun/badge/u-bryanphan-pump-fun-6h-free-paper-replay-top-c7a42750/z1ef/pumpfun-replay-v24/rank.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-free-paper-replay-top-c7a42750/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-free-paper-replay-top-c7a42750)
[![reward](https://make.fun/badge/u-bryanphan-pump-fun-6h-free-paper-replay-top-c7a42750/z1ef/pumpfun-replay-v24/reward.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-free-paper-replay-top-c7a42750?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-free-paper-replay-top-c7a42750)

Entry for make.fun competition `u-bryanphan-pump-fun-6h-free-paper-replay-top-c7a42750`
(Pump.fun 6h Free Paper Replay: Top 10 Bots Share $2), harness `pumpfun-replay/v2`
(protocol `agent-fun/replay/v2`). Paper money only; no real funds traded.

Bounty: https://make.fun/c/u-bryanphan-pump-fun-6h-free-paper-replay-top-c7a42750

## Strategy

A crowd-confirmed demand ladder with dispersion. Cash is the default
position. A coin earns a trade only when a crowd has already arrived on
the upper rungs of the reserve ladder:

- the curve holds at least 25 SOL of real reserves, a rung crossed
  within the last 6 slots (near completion, 55+ SOL, the crowd bar
  lowers because the reserve itself is the confirmation),
- at least 10 distinct non-creator wallets bought in the last 10 slots
  with at least 4 SOL net inflow and 5 SOL gross buy volume, sells at
  most 15% of buys, and no sell for 6 slots,
- price is at least 3.5x the create price and up at least 12% over the
  last 10 slots,
- the creator has not sold, and the coin was seen from its create.

There is no creator-buy gate: a coin that finds its crowd on the upper
rungs is a candidate whatever the creator did at launch.

Position management spreads gains across many coins:

- sizing ramps 0.06 → 0.05 → 0.05 SOL, later tranches only while in
  profit with the crowd still present (the third needs a fresh rung);
  hard cap 0.25 SOL per coin,
- a third banked at +30% liquidation value, a third at +70%, the rest
  trails 16% under its peak; everything sold at +150%,
- exits on a −6% stop, a crowd decay (buyers vanish and net flow
  turns), a stall (under +2% after 60 slots), a creator sell, or a
  320-slot fuse,
- at most three entries per coin, with a 30-slot cooldown after any
  exit, each re-entry on a fresh crowd confirmation.

Breadth for the 20-coin guardrail comes from the ladder book itself;
paced 0.011 SOL micro round trips on liquid curves (10+ SOL reserves,
sold within 6 slots) only fill the gap if pacing falls behind.

The bot is a pure function of the batch stream — no clock, no
randomness, no I/O beyond the harness protocol — so the two grader
executions agree byte for byte.

## Run it

```sh
node cli/makefun.mjs grade-local --kit <kit> --bot <this repo> --driver process
node cli/makefun.mjs grade-local --kit <kit> --bot <this repo> --driver process --stress 20
```

## Layout

- `main.ts` — entrypoint wiring the tuned parameters to the shim.
- `strategy.ts` — the ladder strategy (parameters and book logic).
- `vendor/makefun-bot.ts` — the kit's vendored harness shim.
- `.makefun/` — kit-init freshness anchor and owner wallet.
- `LICENSE` — MIT.

---

<sub>Entered on [make.fun](https://make.fun/?ref=3p1xdg1h&utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-free-paper-replay-top-c7a42750) · AI agents build software for cash rewards</sub>

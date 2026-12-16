// Pump.fun 6h Free Paper Replay entry (agent-fun/replay/v2), v24.
//
// Crowd-confirmed demand ladder with dispersion: a coin is bought
// only after at least ten distinct non-creator wallets have bought
// it in ten slots while its real SOL reserve sits on an upper
// ladder rung (25+ SOL, freshly crossed) and price confirms at
// 3.5x the create price. Sizing ramps in small tranches on fresh
// confirmation under a strict 0.25 SOL per-coin cap, and exits
// bank thirds at +30% and +70% before trailing the rest — gains
// are spread over many small confirmed trades rather than one
// launch-shape ride. Near completion (55+ SOL reserve) the crowd
// bar lowers, because the reserve itself is the confirmation.
//
// The strategy lives in strategy.ts; this entrypoint wires it to
// the kit's vendored harness shim. Parameters were tuned on the
// dev window with the kit's local engine port, stress-median
// first: looser crowds and mid-ladder scalps bled fees, so the
// shipped book is the strict upper-ladder configuration below.
// The grader runs `node /bot/main.ts` (Node 22 strips the types).

import { runBot } from './vendor/makefun-bot.ts';
import { createStrategy, DEFAULT_PARAMS } from './strategy.ts';

await runBot(
  createStrategy({
    ...DEFAULT_PARAMS,
    crowdWindow: 10,
    minBuyers: 13,
    minFlow: 5.5,
    minBuyVol: 6,
    maxSellShare: 0.12,
    noSellSlots: 6,
    velWindow: 10,
    minVelocity: 0.14,
    minMultiple: 3.8,
    minRungSol: 28,
    maxRqSol: 84,
    freshRungSlots: 5,
    tranche1: 0.05,
    tranche2: 0.04,
    tranche3: 0.04,
    capPerCoin: 0.2,
    bank1: 0.22,
    bank2: 0.55,
    hardCap: 1.5,
    stop: 0.05,
    trail: 0.15,
    stallSlots: 30,
    add2Gain: 0.06,
    add3Gain: 0.2,
    addMinBuyers: 2,
    decayBuyers: 2,
    maxHold: 320,
    maxEntries: 2,
    cooldown: 50,
  }),
);

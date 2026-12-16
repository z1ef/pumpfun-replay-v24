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
    minBuyers: 10,
    minFlow: 4,
    minBuyVol: 5,
    maxSellShare: 0.15,
    noSellSlots: 6,
    velWindow: 10,
    minVelocity: 0.12,
    minMultiple: 3.5,
    minRungSol: 25,
    maxRqSol: 84,
    freshRungSlots: 6,
    tranche1: 0.06,
    tranche2: 0.05,
    tranche3: 0.05,
    capPerCoin: 0.25,
    bank1: 0.3,
    bank2: 0.7,
    hardCap: 1.5,
    stop: 0.06,
    trail: 0.16,
    stallSlots: 60,
    decayBuyers: 1,
    maxHold: 320,
  }),
);

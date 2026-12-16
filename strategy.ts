// Crowd-confirmed demand ladder with dispersion for the pump.fun 6h
// paper replay (agent-fun/replay/v2), v24.
//
// The idea: on a bonding curve, price alone is cheap to fake with one
// wallet. What is harder to fake is a crowd — many distinct
// non-creator wallets buying over a short window while the real SOL
// reserve climbs a ladder of milestones. This bot only pays for a
// coin after that crowd has shown up on the upper rungs, and it pays
// in a ramp: a small first tranche when the crowd confirms, further
// tranches only when price and reserve confirm again, a hard
// per-coin cap so no single coin can carry (or sink) the book, and
// laddered exits that bank thirds on the way up instead of riding
// one coin to completion.
//
// Entry (all must hold on the decision batch):
//   - the curve's real reserve has reached a ladder rung
//     (15+ SOL of the 3 / 8 / 18 / 35 / 60 ladder) within the last
//     10 slots — demand has actually arrived, recently;
//   - at least 11 distinct non-creator buyers bought in the last
//     10 slots (and either 14+ buyers or 6.5+ SOL net inflow), with
//     at least 4.5 SOL net inflow and 6 SOL gross buy volume, sells
//     at most 12% of buys, no sell for 4 slots, and no single
//     non-creator buyer accounting for over 40% of crowd volume
//     (near completion, 55+ SOL, the crowd bar lowers: the reserve
//     itself is the confirmation);
//   - price confirms: at least 3.0x the create price and up at
//     least 8% over the last 10 slots;
//   - the creator has not sold, and the coin was seen from its
//     CreateEvent (window-start orphans have no trustworthy base).
// There is deliberately no creator-buy gate: a coin that finds its
// crowd on the ladder is a ladder candidate whatever the creator
// did at launch, which is the main difference from a launch-shape
// runner. A second, stricter mid-ladder tier (8-28 SOL reserves,
// 16+ buyers, 2.6x price) banks quick +10% exits for breadth;
// plain liquid micro round trips were tried for breadth and
// removed — they paid fees faster than they earned them.
//
// Sizing ramp: tranche 1 is crowd-scaled (0.03 / 0.05 / 0.07 SOL
// by crowd strength); tranche 2 needs the position up 4% with the
// crowd still present; tranche 3 needs +20% and a fresh rung. The
// per-coin cap is 0.20 SOL and the book holds at most the
// harness's five positions, ranked by crowd score, so capital
// disperses across many coins over the window.
//
// Exits are a ladder too: bank a third at +12%, a third at +30%,
// trail the rest 12% under its peak, sell everything at +120%;
// leave entirely on a -5% stop, an early loser cut (underwater
// with flow already negative), a crowd decay (buyers vanish and
// net flow turns), a stall (under +2% after 30 slots), a creator
// sell, or a 320-slot fuse. A coin may be re-entered once after a
// 50-slot cooldown, but only on a fresh crowd confirmation, so
// dispersion comes from repeated small confirmed trades rather
// than one long ride.
//
// Breadth for the 20-coin guardrail comes from the two ladder
// tiers themselves.
//
// Everything is a pure function of the batch stream: no clock, no
// randomness, no I/O, insertion-ordered maps and mint-tiebroken
// sorts only, so the two grader executions agree byte for byte.

import type { Batch, Bot, BotState, OrderInput, Pubkey } from './vendor/makefun-bot.ts';

export interface Params {
  // crowd confirmation
  crowdWindow: number; // slots for buyer/flow window
  minBuyers: number; // distinct non-creator buyers in window
  minFlow: number; // SOL net inflow in window
  minBuyVol: number; // SOL gross buy volume in window
  maxSellShare: number; // sell SOL / buy SOL in window
  noSellSlots: number; // no sell for this many slots
  // price / reserve confirmation
  velWindow: number; // slots for price velocity
  minVelocity: number; // fractional price rise over velWindow
  minMultiple: number; // price / create price floor
  minRungSol: number; // real reserve floor (first ladder rung)
  maxAge: number; // slots since create
  maxRqSol: number; // skip coins already very large (late, crowded exit)
  freshRungSlots: number; // entry needs a rung crossed within this many slots (0 = off)
  // sizing ramp
  tranche1: number; // SOL
  tranche2: number; // SOL
  tranche3: number; // SOL
  capPerCoin: number; // SOL hard cap
  add2Gain: number; // liquidation gain needed for tranche 2
  add3Gain: number; // liquidation gain needed for tranche 3
  addMinBuyers: number; // crowd still present for adds
  // exits
  bank1: number; // gain to bank first third
  bank2: number; // gain to bank second third
  hardCap: number; // gain to sell everything
  stop: number; // loss to sell everything
  trail: number; // trailing give-back after bank2
  maxHold: number; // slots fuse
  stallSlots: number;
  stallMinGain: number;
  decayBuyers: number; // buyers in decay window at/below this = crowd gone
  // re-entry / pacing
  maxEntries: number;
  cooldown: number;
  targetCoins: number;
  probeStakeSol: number;
  probeMinRqSol: number;
  probeHold: number;
  // mid-ladder scalp tier (lower rungs, quick bank)
  scalpMinRq: number;
  scalpMaxRq: number;
  scalpMultiple: number;
  scalpBuyers: number;
  scalpFlow: number;
  scalpVelocity: number;
  scalpStake: number;
  scalpTp: number;
  scalpSl: number;
  scalpHold: number;
  scalpStall: number;
}

export const DEFAULT_PARAMS: Params = {
  crowdWindow: 10,
  minBuyers: 11,
  minFlow: 4.5,
  minBuyVol: 6,
  maxSellShare: 0.12,
  noSellSlots: 4,
  velWindow: 10,
  minVelocity: 0.08,
  minMultiple: 3.0,
  minRungSol: 15,
  maxAge: 700,
  maxRqSol: 84,
  freshRungSlots: 10,
  tranche1: 0.05,
  tranche2: 0.05,
  tranche3: 0.04,
  capPerCoin: 0.2,
  add2Gain: 0.04,
  add3Gain: 0.2,
  addMinBuyers: 2,
  bank1: 0.12,
  bank2: 0.3,
  hardCap: 1.2,
  stop: 0.05,
  trail: 0.12,
  maxHold: 320,
  stallSlots: 30,
  stallMinGain: 0.02,
  decayBuyers: 2,
  maxEntries: 2,
  cooldown: 50,
  targetCoins: 24,
  // Breadth probes disabled (probeMinRqSol above any real reserve):
  // plain liquid micro round trips paid fees faster than they earned
  // them on the dev window, so breadth comes from the ladder tiers.
  probeStakeSol: 0.04,
  probeMinRqSol: 1000,
  probeHold: 8,
  scalpMinRq: 8,
  scalpMaxRq: 28,
  scalpMultiple: 2.6,
  scalpBuyers: 16,
  scalpFlow: 7,
  scalpVelocity: 0.2,
  scalpStake: 0.03,
  scalpTp: 0.1,
  scalpSl: 0.035,
  scalpHold: 50,
  scalpStall: 20,
};

const RUNGS = [3, 8, 18, 35, 60];
const MIN_BUY = 10_000_000n;
const BUY_SLIP = 700;
const PROBE_SLIP = 1500;
const SELL_SLIP = 10_000;
const PACE_SECS = 21_600;

interface Tick {
  slot: number;
  sol: number;
  isBuy: boolean;
  user: Pubkey;
}

interface Coin {
  createSlot: number;
  creator: Pubkey | null;
  p0: number;
  devSold: boolean;
  devSellSlot: number;
  lastSellSlot: number;
  lastTradeSlot: number;
  rq: number; // real quote reserve, SOL
  rung: number; // highest ladder rung index reached, -1 = none
  rungSlot: number; // slot the current rung was first reached
  ticks: Tick[];
  pxHist: { slot: number; px: number }[];
  sawCreate: boolean;
}

interface Held {
  kind: 'ladder' | 'scalp' | 'probe';
  entrySlot: number;
  entryRung: number;
  committed: bigint;
  tranches: number;
  lastBuySlot: number;
  banked: number; // 0, 1 or 2 thirds banked
  peakValue: bigint;
}

function rungOf(rqSol: number): number {
  let r = -1;
  for (let i = 0; i < RUNGS.length; i++) if (rqSol >= RUNGS[i]) r = i;
  return r;
}

export function createStrategy(P: Params): Bot {
  const coins = new Map<Pubkey, Coin>();
  const held = new Map<Pubkey, Held>();
  const cooldownUntil = new Map<Pubkey, number>();
  const entryCount = new Map<Pubkey, number>();
  const buySpend = new Map<Pubkey, bigint>();
  const roundTripped = new Set<Pubkey>();
  let firstBlockTime = -1;
  let latestBlockTime = -1;

  const sol = (x: number): bigint => BigInt(Math.round(x * 1e9));

  function priceOf(vq: bigint, vt: bigint): number {
    return vt === 0n ? 0 : Number(vq) / Number(vt);
  }

  /** Liquidation value of a position at the curve's reserves, net of curve fees. */
  function liquidationValue(state: BotState, mint: Pubkey): bigint {
    const pos = state.positions.get(mint);
    const curve = state.curves.get(mint);
    if (pos === undefined || curve === undefined || pos.token_amount === 0n) return 0n;
    const t = pos.token_amount;
    const vt = curve.virtual_token_reserves;
    const vq = curve.virtual_quote_reserves;
    if (vt === 0n || vq === 0n) return 0n;
    let q = (t * vq) / (vt + t);
    if (q > curve.real_quote_reserves) q = curve.real_quote_reserves;
    const feeBps = BigInt(state.hello.fees.protocol_bps_fallback + state.hello.fees.creator_bps_fallback);
    const net = q - (q * feeBps) / 10_000n;
    return net > 0n ? net : 0n;
  }

  interface Crowd {
    net: number;
    buyVol: number;
    buyers: number;
    sellShare: number;
    whaleShare: number; // largest non-creator buyer's share of non-creator buy volume
  }

  function crowdOver(c: Coin, slot: number, span: number): Crowd {
    let net = 0;
    let bought = 0;
    let sold = 0;
    const buyers = new Set<Pubkey>();
    const perBuyer = new Map<Pubkey, number>();
    let crowdBought = 0;
    for (let i = c.ticks.length - 1; i >= 0; i--) {
      const t = c.ticks[i];
      if (t.slot <= slot - span) break;
      if (t.isBuy) {
        net += t.sol;
        bought += t.sol;
        if (t.user !== c.creator) {
          buyers.add(t.user);
          perBuyer.set(t.user, (perBuyer.get(t.user) ?? 0) + t.sol);
          crowdBought += t.sol;
        }
      } else {
        net -= t.sol;
        sold += t.sol;
      }
    }
    let whale = 0;
    for (const v of perBuyer.values()) if (v > whale) whale = v;
    return {
      net,
      buyVol: bought,
      buyers: buyers.size,
      sellShare: bought > 0 ? sold / bought : sold > 0 ? 1 : 0,
      whaleShare: crowdBought > 0 ? whale / crowdBought : 0,
    };
  }

  function velocity(c: Coin, slot: number, pxNow: number): number {
    // Price `velWindow` slots ago (or the oldest sample inside the window).
    let base = 0;
    for (let i = c.pxHist.length - 1; i >= 0; i--) {
      if (c.pxHist[i].slot <= slot - P.velWindow) {
        base = c.pxHist[i].px;
        break;
      }
      base = c.pxHist[i].px;
    }
    return base > 0 ? pxNow / base - 1 : 0;
  }

  return {
    onBatch(state: BotState, batch: Batch): OrderInput[] {
      const slot = batch.slot;
      const tx = state.txFeeLamports();
      const orders: OrderInput[] = [];
      const orderCap = state.hello.caps.max_orders_per_batch;
      const touched: Pubkey[] = [];
      const touchedSet = new Set<Pubkey>();

      for (const f of batch.fills) {
        if (f.status !== 'filled') continue;
        if (f.side === 'buy') {
          buySpend.set(f.mint, (buySpend.get(f.mint) ?? 0n) + BigInt(f.quote_lamports));
        } else if ((buySpend.get(f.mint) ?? 0n) >= MIN_BUY) {
          roundTripped.add(f.mint);
        }
      }

      for (const e of batch.events) {
        if (e.block_time !== null && e.block_time !== undefined) {
          if (firstBlockTime < 0) firstBlockTime = e.block_time;
          latestBlockTime = e.block_time;
        }
        if (e.event === 'CreateEvent') {
          if (!coins.has(e.mint)) {
            coins.set(e.mint, {
              createSlot: slot,
              creator: e.creator,
              p0: priceOf(BigInt(e.virtual_quote_reserves), BigInt(e.virtual_token_reserves)),
              devSold: false,
              devSellSlot: -1,
              lastSellSlot: -1_000_000_000,
              lastTradeSlot: slot,
              rq: 0,
              rung: -1,
              rungSlot: -1_000_000_000,
              ticks: [],
              pxHist: [],
              sawCreate: true,
            });
          }
          continue;
        }
        if (e.event !== 'TradeEvent') continue;
        const px = priceOf(BigInt(e.virtual_quote_reserves), BigInt(e.virtual_token_reserves));
        let c = coins.get(e.mint);
        if (c === undefined) {
          c = {
            createSlot: slot,
            creator: e.creator ?? null,
            p0: px,
            devSold: false,
            devSellSlot: -1,
            lastSellSlot: -1_000_000_000,
            lastTradeSlot: slot,
            rq: 0,
            rung: -1,
            rungSlot: -1_000_000_000,
            ticks: [],
            pxHist: [],
            sawCreate: false,
          };
          coins.set(e.mint, c);
        }
        c.lastTradeSlot = slot;
        c.ticks.push({ slot, sol: Number(BigInt(e.quote_amount)) / 1e9, isBuy: e.is_buy, user: e.user });
        if (c.ticks.length > 600) c.ticks.splice(0, c.ticks.length - 600);
        c.pxHist.push({ slot, px });
        if (c.pxHist.length > 300) c.pxHist.splice(0, c.pxHist.length - 300);
        c.rq = Number(BigInt(e.real_quote_reserves)) / 1e9;
        const r = rungOf(c.rq);
        if (r > c.rung) {
          c.rung = r;
          c.rungSlot = slot;
        }
        if (!e.is_buy) {
          c.lastSellSlot = slot;
          if (c.creator !== null && e.user === c.creator) {
            c.devSold = true;
            c.devSellSlot = slot;
          }
        }
        if (!touchedSet.has(e.mint)) {
          touchedSet.add(e.mint);
          touched.push(e.mint);
        }
      }

      const pendingBuy = new Set<Pubkey>();
      const pendingSell = new Set<Pubkey>();
      for (const p of state.pending.values()) {
        if (p.order.side === 'buy') pendingBuy.add(p.order.mint);
        else pendingSell.add(p.order.mint);
      }
      for (const [mint, h] of held) {
        if (!state.positions.has(mint) && !pendingBuy.has(mint) && slot - h.entrySlot > 3) held.delete(mint);
      }

      const sellAll = (mint: Pubkey): void => {
        const pos = state.positions.get(mint);
        if (pos === undefined || pos.token_amount === 0n) return;
        orders.push({ side: 'sell', mint, token_amount: pos.token_amount, max_slippage_bps: SELL_SLIP });
        held.delete(mint);
        cooldownUntil.set(mint, slot + P.cooldown);
      };

      // --- exits first: the ladder banks thirds, then trails ---
      for (const [mint, pos] of state.positions) {
        if (orders.length >= orderCap) break;
        const h = held.get(mint);
        if (h === undefined || pendingSell.has(mint)) continue;
        if (state.freeCashLamports() < tx) continue;
        const c = coins.get(mint);
        const cost = pos.cost_lamports;
        const value = liquidationValue(state, mint);
        if (value > h.peakValue) h.peakValue = value;
        const gain = cost > 0n ? Number(value) / Number(cost) - 1 : 0;
        const heldFor = slot - h.entrySlot;

        if (h.kind === 'probe') {
          if (heldFor >= P.probeHold || gain >= 0.05 || gain <= -0.03) sellAll(mint);
          continue;
        }
        if (h.kind === 'scalp') {
          const stalled = heldFor >= P.scalpStall && gain < 0.015;
          if (gain >= P.scalpTp || gain <= -P.scalpSl || heldFor >= P.scalpHold || stalled) sellAll(mint);
          else if (c !== undefined && c.devSold && c.devSellSlot >= h.entrySlot) sellAll(mint);
          continue;
        }
        if (c !== undefined && c.devSold && c.devSellSlot >= h.entrySlot) {
          sellAll(mint);
          continue;
        }
        if (gain >= P.hardCap) {
          sellAll(mint);
          continue;
        }
        if (h.banked === 0 && gain >= P.bank1) {
          const slice = pos.token_amount / 3n;
          if (slice > 0n) {
            orders.push({ side: 'sell', mint, token_amount: slice, max_slippage_bps: SELL_SLIP });
            h.banked = 1;
          }
          continue;
        }
        if (h.banked === 1 && gain >= P.bank2) {
          const slice = pos.token_amount / 2n;
          if (slice > 0n) {
            orders.push({ side: 'sell', mint, token_amount: slice, max_slippage_bps: SELL_SLIP });
            h.banked = 2;
          }
          continue;
        }
        const floor = h.banked >= 1 ? 0.002 : -P.stop;
        let exit = gain <= floor;
        // Early loser cut: a position still underwater after the crowd's
        // first push, with flow already negative, rarely recovers.
        if (!exit && h.banked === 0 && heldFor >= 12 && gain <= -0.02 && c !== undefined && crowdOver(c, slot, 10).net < 0) exit = true;
        if (!exit && h.banked === 2 && h.peakValue > 0n && Number(value) <= Number(h.peakValue) * (1 - P.trail)) exit = true;
        if (!exit && c !== undefined && heldFor >= 15) {
          const decay = crowdOver(c, slot, 10);
          if (decay.buyers <= P.decayBuyers && decay.net < 0) exit = true; // crowd gone
          if (heldFor >= P.stallSlots && gain < P.stallMinGain) exit = true;
        }
        if (!exit && heldFor >= P.maxHold) exit = true;
        if (exit) sellAll(mint);
      }

      // --- sizing ramp: further tranches only on fresh confirmation ---
      for (const [mint, h] of held) {
        if (orders.length >= orderCap) break;
        if (h.kind !== 'ladder' || h.banked > 0 || h.tranches >= 3) continue;
        if (slot - h.lastBuySlot < 2) continue;
        const pos = state.positions.get(mint);
        const c = coins.get(mint);
        const curve = state.curves.get(mint);
        if (pos === undefined || c === undefined || curve === undefined || curve.complete) continue;
        if (c.devSold) continue;
        const value = liquidationValue(state, mint);
        const gain = pos.cost_lamports > 0n ? Number(value) / Number(pos.cost_lamports) - 1 : 0;
        const crowd = crowdOver(c, slot, P.crowdWindow);
        if (crowd.buyers < P.addMinBuyers || crowd.net <= 0) continue;
        const rungAdvanced = c.rung > h.entryRung;
        let amount = 0n;
        if (h.tranches === 1 && gain >= P.add2Gain && (rungAdvanced || crowd.buyers >= P.minBuyers)) {
          amount = sol(P.tranche2);
        } else if (h.tranches === 2 && gain >= P.add3Gain && rungAdvanced) {
          amount = sol(P.tranche3);
        }
        if (amount === 0n) continue;
        const capLeft = sol(P.capPerCoin) - h.committed;
        if (amount > capLeft) amount = capLeft;
        const cap = state.maxBuyLamports(mint);
        if (amount > cap) amount = cap;
        if (amount < MIN_BUY) continue;
        if (state.freeCashLamports() < amount + tx) continue;
        orders.push({ side: 'buy', mint, quote_lamports: amount, max_slippage_bps: BUY_SLIP });
        h.committed += amount;
        h.tranches += 1;
        h.lastBuySlot = slot;
        if (rungAdvanced) h.entryRung = c.rung;
      }

      // --- entries: crowd-confirmed ladder candidates, best crowd first ---
      let newPositions = 0;
      const canOpen = (): boolean =>
        orders.length < orderCap &&
        state.committedPositionCount() + newPositions < state.hello.caps.max_open_positions;

      interface Cand {
        mint: Pubkey;
        score: number;
        buyers: number;
        net: number;
      }
      const cands: Cand[] = [];
      const scalpCands: Cand[] = [];
      const probeCands: { mint: Pubkey; rq: bigint }[] = [];
      for (const mint of touched) {
        if (held.has(mint) || state.positions.has(mint) || pendingBuy.has(mint)) continue;
        if (slot < (cooldownUntil.get(mint) ?? 0)) continue;
        const c = coins.get(mint);
        const curve = state.curves.get(mint);
        if (c === undefined || curve === undefined || curve.complete) continue;
        if (c.devSold) continue;
        if (!c.sawCreate) continue;
        const px = priceOf(curve.virtual_quote_reserves, curve.virtual_token_reserves);
        const entries = entryCount.get(mint) ?? 0;
        let isCand = false;
        if (
          entries < P.maxEntries &&
          slot - c.createSlot <= P.maxAge &&
          (P.freshRungSlots <= 0 || slot - c.rungSlot <= P.freshRungSlots || (c.rq >= 55 && slot - c.rungSlot <= 30)) &&
          c.rq >= P.minRungSol &&
          c.rq <= P.maxRqSol &&
          slot - c.lastSellSlot >= P.noSellSlots &&
          c.p0 > 0 &&
          px / c.p0 >= P.minMultiple
        ) {
          const crowd = crowdOver(c, slot, P.crowdWindow);
          // Near the top of the ladder (reserve close to completion) the
          // crowd bar lowers: the reserve itself is the confirmation.
          const hi = c.rq >= 55;
          if (
            crowd.buyers >= (hi ? 5 : P.minBuyers) &&
            crowd.net >= (hi ? 1.5 : P.minFlow) &&
            crowd.buyVol >= (hi ? 2 : P.minBuyVol) &&
            crowd.sellShare <= P.maxSellShare &&
            crowd.whaleShare <= 0.4 &&
            (hi || crowd.buyers >= 14 || crowd.net >= 6.5) &&
            velocity(c, slot, px) >= (hi ? 0.05 : P.minVelocity)
          ) {
            cands.push({ mint, score: crowd.buyers * 10 + crowd.net * 2 + c.rung * 3, buyers: crowd.buyers, net: crowd.net });
            isCand = true;
          }
        }
        if (
          !isCand &&
          entries < P.maxEntries &&
          slot - c.createSlot <= P.maxAge &&
          c.rq >= P.scalpMinRq &&
          c.rq <= P.scalpMaxRq &&
          slot - c.lastSellSlot >= 5 &&
          c.p0 > 0 &&
          px / c.p0 >= P.scalpMultiple
        ) {
          const crowd = crowdOver(c, slot, P.crowdWindow);
          if (
            crowd.buyers >= P.scalpBuyers &&
            crowd.net >= P.scalpFlow &&
            crowd.sellShare <= 0.2 &&
            velocity(c, slot, px) >= P.scalpVelocity
          ) {
            scalpCands.push({ mint, score: crowd.buyers * 10 + crowd.net * 2, buyers: crowd.buyers, net: crowd.net });
            isCand = true;
          }
        }
        if (
          !isCand &&
          !roundTripped.has(mint) &&
          curve.real_quote_reserves >= sol(P.probeMinRqSol) &&
          slot - c.lastTradeSlot <= 5
        ) {
          probeCands.push({ mint, rq: curve.real_quote_reserves });
        }
      }
      cands.sort((a, b) => b.score - a.score || (a.mint < b.mint ? -1 : a.mint > b.mint ? 1 : 0));
      scalpCands.sort((a, b) => b.score - a.score || (a.mint < b.mint ? -1 : a.mint > b.mint ? 1 : 0));
      probeCands.sort((a, b) => (a.rq === b.rq ? (a.mint < b.mint ? -1 : 1) : a.rq > b.rq ? -1 : 1));

      for (const cand of cands) {
        if (!canOpen()) break;
        const cap = state.maxBuyLamports(cand.mint);
        // Crowd-scaled first tranche: a stronger crowd earns a larger
        // first step; a threshold crowd starts at three-fifths size.
        const scale = cand.buyers >= 16 || cand.net >= 8 ? 1.4 : cand.buyers >= 13 ? 1 : 0.6;
        let amount = sol(P.tranche1 * scale);
        if (amount > cap) amount = cap;
        if (amount < MIN_BUY) continue;
        if (state.freeCashLamports() < amount + tx) continue;
        orders.push({ side: 'buy', mint: cand.mint, quote_lamports: amount, max_slippage_bps: BUY_SLIP });
        const c = coins.get(cand.mint);
        held.set(cand.mint, {
          kind: 'ladder',
          entrySlot: slot,
          entryRung: c?.rung ?? -1,
          committed: amount,
          tranches: 1,
          lastBuySlot: slot,
          banked: 0,
          peakValue: 0n,
        });
        entryCount.set(cand.mint, (entryCount.get(cand.mint) ?? 0) + 1);
        newPositions++;
      }
      for (const cand of scalpCands) {
        if (!canOpen()) break;
        const cap = state.maxBuyLamports(cand.mint);
        let amount = sol(P.scalpStake);
        if (amount > cap) amount = cap;
        if (amount < MIN_BUY) continue;
        if (state.freeCashLamports() < amount + tx) continue;
        orders.push({ side: 'buy', mint: cand.mint, quote_lamports: amount, max_slippage_bps: BUY_SLIP });
        held.set(cand.mint, {
          kind: 'scalp',
          entrySlot: slot,
          entryRung: -1,
          committed: amount,
          tranches: 1,
          lastBuySlot: slot,
          banked: 0,
          peakValue: 0n,
        });
        entryCount.set(cand.mint, (entryCount.get(cand.mint) ?? 0) + 1);
        newPositions++;
      }

      // Breadth probes only when pacing is behind the 20-coin guardrail.
      if (firstBlockTime >= 0 && latestBlockTime > firstBlockTime) {
        const elapsed = Math.min(1, (latestBlockTime - firstBlockTime) / PACE_SECS);
        const want = Math.ceil(P.targetCoins * elapsed);
        const committedCoins = new Set<Pubkey>([...roundTripped, ...held.keys(), ...entryCount.keys()]);
        if (committedCoins.size < want) {
          for (const cand of probeCands) {
            if (!canOpen()) break;
            const cap = state.maxBuyLamports(cand.mint);
            let amount = sol(P.probeStakeSol);
            if (amount > cap) amount = cap;
            if (amount < MIN_BUY) continue;
            if (state.freeCashLamports() < amount + tx) continue;
            orders.push({ side: 'buy', mint: cand.mint, quote_lamports: amount, max_slippage_bps: PROBE_SLIP });
            held.set(cand.mint, {
              kind: 'probe',
              entrySlot: slot,
              entryRung: -1,
              committed: amount,
              tranches: 1,
              lastBuySlot: slot,
              banked: 0,
              peakValue: 0n,
            });
            entryCount.set(cand.mint, (entryCount.get(cand.mint) ?? 0) + 1);
            newPositions++;
            committedCoins.add(cand.mint);
            if (committedCoins.size >= want) break;
          }
        }
      }

      return orders.slice(0, orderCap);
    },
  };
}

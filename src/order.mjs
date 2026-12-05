import {
  halfSpan,
  baseHeight,
  liftPitch,
  windingPitch,
  maxLift,
  shortestFree,
  floor,
  forceLimit,
} from './stock.mjs';
import {mount, operate, reading} from './rig.mjs';

/**
 * The outgoing-line work order fixed for this shift (Brack batch).
 * All thresholds are the real work-order values; the model is the exact
 * catenary in src/catenary.mjs - never a PNG pixel pick and never a
 * parabola substituted for the whole actual line.
 */
export const WORK_ORDER = Object.freeze({
  id: 'catenary-dock-outgoing-471',
  sheetTitle: '出线班单',
  cord: 'brack',
  cordLabel: 'Brack · 10.00',
  startLength: 10,
  startHeight: baseHeight,
  span: 2 * halfSpan,
  halfSpan,
  unitWeight: 1,
  floor, // required true lowest coordinate (rig y coordinate)
  forceLimit, // every end resultant may not exceed this
  liftPitch, // one real raise = the physical half-unit stroke
  windingPitch, // one real take-up gear removes a quarter unit of free cord
  maxLift,
  shortestFree,
  clampPreload: 4,
  clampFriction: 0.5,
  returnLabelAbsTilt: 45,
});

export const ACTION_LABELS = Object.freeze({
  lift: '升钩一次',
  wind: '收索一档',
});

export function maxWinds(order = WORK_ORDER) {
  return Math.floor((order.startLength - order.shortestFree) / order.windingPitch + 1e-12);
}

/** Reconstruct the deterministic rig state for a gear count pair. */
export function gearState(lifts, winds, order = WORK_ORDER) {
  return {...mount(order.cord), lift: lifts, winds};
}

/**
 * Evaluate every reachable gear combination (lifts 0..maxLift,
 * take-up gears 0..maxWinds) with the exact catenary reading.
 */
export function enumerateGearGrid(order = WORK_ORDER) {
  const cells = [];
  for (let lifts = 0; lifts <= order.maxLift; lifts += 1) {
    for (let winds = 0; winds <= maxWinds(order); winds += 1) {
      const r = reading(gearState(lifts, winds, order));
      const clearanceOk = r.clearance >= 0;
      const forceOk = r.anchorForce <= order.forceLimit;
      const reasons = [];
      if (!clearanceOk) reasons.push(`真最低 ${r.minimum.toFixed(6)} < ${order.floor.toFixed(2)}`);
      if (!forceOk) reasons.push(`端合力 ${r.anchorForce.toFixed(6)} > ${order.forceLimit.toFixed(2)}`);
      cells.push(Object.freeze({
        key: `${lifts}:${winds}`,
        lifts,
        winds,
        actions: [...Array(lifts).fill('lift'), ...Array(winds).fill('wind')],
        length: r.length,
        height: r.height,
        minimum: r.minimum,
        clearance: r.clearance,
        endForce: r.anchorForce,
        horizontal: r.a,
        vertical: r.down,
        woundLength: r.original - r.length, // the free length really taken in
        clearanceOk,
        forceOk,
        passes: clearanceOk && forceOk,
        blockedByClearance: !clearanceOk,
        blockedByForce: !forceOk,
        reasons: Object.freeze(reasons),
      }));
    }
  }
  return Object.freeze(cells);
}

/**
 * Pareto frontier over the two shift objectives, both to be minimised:
 *   1. number of hook raises (lifts)
 *   2. actual free length taken up (woundLength)
 * A plan is kept when no other feasible plan is no worse on both and
 * strictly better on at least one.
 */
export function paretoFrontier(cells) {
  const feasible = cells.filter(cell => cell.passes);
  return feasible.filter(cell => !feasible.some(other =>
    other.key !== cell.key
    && other.lifts <= cell.lifts
    && other.woundLength <= cell.woundLength
    && (other.lifts < cell.lifts || other.woundLength < cell.woundLength),
  ));
}

const PLAN_META = Object.freeze({
  '2:0': {
    id: 'preserve-original-length',
    code: 'P3',
    kind: 'preserve-original-length',
    title: '保原长 · 升钩两次',
    short: '保原长方案',
    costNote: '不收走任何自由长度，代价是两次真实升钩行程。',
  },
  '1:3': {
    id: 'one-lift-three-wind',
    code: 'P2',
    kind: 'single-raise',
    title: '一升钩 · 收索三档',
    short: '折中方案',
    costNote: '一次半程升钩加三档真实收索，两项代价居中。',
  },
  '0:5': {
    id: 'no-raise-five-wind',
    code: 'P1',
    kind: 'no-raise',
    title: '不升台 · 收索五档',
    short: '不升台方案',
    costNote: '不动升钩，代价是真实收走 1.25 自由长度，端力余量很小。',
  },
});

/** The three deliverable Pareto plans, ordered by raise count then wound length. */
export function buildPlans(order = WORK_ORDER) {
  const frontier = paretoFrontier(enumerateGearGrid(order))
    .sort((a, b) => a.lifts - b.lifts || a.woundLength - b.woundLength);
  return Object.freeze(frontier.map(cell => {
    const meta = PLAN_META[cell.key] ?? {
      id: `plan-${cell.key}`, code: 'P?', kind: 'generic',
      title: `${cell.lifts} 升 / ${cell.winds} 收`, short: '候选方案', costNote: '',
    };
    return Object.freeze({
      ...meta,
      key: cell.key,
      actions: Object.freeze([...cell.actions]),
      lifts: cell.lifts,
      winds: cell.winds,
      woundLength: cell.woundLength,
      finalLength: cell.length,
      finalHeight: cell.height,
      minimum: cell.minimum,
      clearance: cell.clearance,
      endForce: cell.endForce,
      horizontal: cell.horizontal,
      vertical: cell.vertical,
      clearanceMargin: cell.clearance,
      forceMargin: order.forceLimit - cell.endForce,
      passes: true,
    });
  }));
}

export function findPlan(plans, id) {
  const plan = plans.find(plan => plan.id === id || plan.key === id || plan.code === id);
  if (!plan) throw new RangeError(`Unknown shift plan: ${id}`);
  return plan;
}

/**
 * The mandated mid-shift state: one real half-stroke raise plus two
 * take-up gears (the prefix of the P2 plan). Its true minimum sits just
 * below the 4.25 line, so the sheet must show "not clear" by measurement.
 */
export function halfStrokeState() {
  return ['lift', 'wind', 'wind'].reduce((state, action) => operate(state, action), mount(WORK_ORDER.cord));
}

/**
 * The two stock cords on the original rig share the same end hook and the
 * same old straight-chord PNG (both are drawn at the equal anchor height 6),
 * but their real hanging lines differ. This is the evidence that one chord
 * photo cannot sign both cords off for passage past the 4.25 edge.
 */
export function stockComparison(order = WORK_ORDER) {
  return ['brack', 'rill'].map(cord => {
    const r = reading(mount(cord));
    return Object.freeze({
      cord,
      label: cord === 'brack' ? 'Brack · 10.00' : 'Rill · 8.75',
      originalLength: r.original,
      oldChordHeight: r.height, // the identical straight chord is the horizontal line at this height
      minimum: r.minimum,
      clearance: r.clearance,
      endForce: r.anchorForce,
      approved: r.approved,
    });
  });
}

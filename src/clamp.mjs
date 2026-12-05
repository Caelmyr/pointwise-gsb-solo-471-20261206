import {mount, operate, reading} from './rig.mjs';

/**
 * Inclined connecting clamps for the outgoing-line bench.
 *
 * Coordinate convention for the directed end force F (fixed by the work
 * card): x points toward the span centre, y points downward. At the LEFT
 * end that is exactly the trace CSV row at x = -4:
 *   F = (world_force_x = +a, world_force_down = L/2).
 *
 * Clamp number s is +1 or -1. The real normal / tangent directions are
 *   n = (1, s)/sqrt(2)
 *   t = (-s, 1)/sqrt(2)
 * with pre-tension 4 and friction coefficient 0.5 for both clamps.
 * Contact needs N = 4 + F.n > 0; the clamp holds iff |F.t| <= 0.5 N.
 */

export const CLAMP_PRELOAD = 4;
export const CLAMP_FRICTION = 0.5;
export const RETURN_LABEL_ABS_TILT = 45;
const INV_SQRT2 = 1 / Math.SQRT2;

export function clampVectors(s) {
  if (s !== 1 && s !== -1) throw new RangeError('Clamp sign s must be +1 or -1.');
  return Object.freeze({
    n: Object.freeze({x: INV_SQRT2, y: s * INV_SQRT2}),
    t: Object.freeze({x: -s * INV_SQRT2, y: INV_SQRT2}),
  });
}

function finiteVector(force) {
  if (!force || !Number.isFinite(force.x) || !Number.isFinite(force.y)) {
    throw new RangeError('A finite directed end force {x,y} is required.');
  }
  return {x: force.x, y: force.y};
}

/**
 * Verify one inclined clamp against one intact end record.
 * Returns every quantity the shift sheet must show: contact, the signed
 * tangential load, its magnitude, the normal load and the true hold/slip
 * verdict. This is a pure derivation - it never mutates the evidence.
 */
export function checkClamp(force, s, options = {}) {
  const F = finiteVector(force);
  const preload = options.preload ?? CLAMP_PRELOAD;
  const friction = options.friction ?? CLAMP_FRICTION;
  const {n, t} = clampVectors(s);
  const fn = F.x * n.x + F.y * n.y;
  const ft = F.x * t.x + F.y * t.y;
  const normalLoad = preload + fn;
  const capacity = friction * normalLoad;
  const tangentialMagnitude = Math.abs(ft);
  const contact = normalLoad > 0;
  const held = contact && tangentialMagnitude <= capacity;
  return Object.freeze({
    s,
    sLabel: s === 1 ? '+1' : '-1',
    n,
    t,
    force: Object.freeze(F),
    forceNormal: fn, // F.n
    forceTangent: ft, // signed F.t
    tangentialLoad: ft,
    tangentialMagnitude,
    preload,
    normalLoad: normalLoad, // N
    friction,
    capacity, // 0.5 N
    normalRatio: normalLoad > 0 ? tangentialMagnitude / normalLoad : Infinity,
    utilization: capacity > 0 ? tangentialMagnitude / capacity : Infinity, // |F.t| / (mu N), <= 1 holds
    contact,
    held,
    slip: contact && !held,
  });
}

/** Real verification of BOTH physical clamps against the same end record. */
export function verifyBothClamps(force, options = {}) {
  return Object.freeze([checkClamp(force, 1, options), checkClamp(force, -1, options)]);
}

/**
 * The return label only reports the absolute inclination |angle| = 45,
 * which is compatible with BOTH s = +1 and s = -1. Give both judgments
 * rather than guessing s or signing off on the resultant magnitude alone.
 */
export function returnLabelJudgments(force, label = {absTilt: RETURN_LABEL_ABS_TILT}, options = {}) {
  const absTilt = label?.absTilt ?? RETURN_LABEL_ABS_TILT;
  const checks = verifyBothClamps(force, options);
  const compatibleSigns = absTilt === 45 ? [1, -1] : [];
  return Object.freeze({
    label: Object.freeze({absTilt}),
    compatibleSigns: Object.freeze(compatibleSigns),
    checks,
    verdict: compatibleSigns.length === 2
      ? 'two-compatible'
      : 'label-does-not-match',
    conclusion: absTilt === 45
      ? '返标只有倾角绝对值 45°，与 s=+1、s=-1 两种实斜夹都相容；必须对同一端记录分别实核两夹，不能只看合力签字。'
      : '返标倾角与两种 45° 实斜夹均不相容。',
  });
}

/** Both directed end forces of a symmetric equal-height reading. */
export function bothEndForces(r) {
  return Object.freeze([
    Object.freeze({end: 'left', x: r.a, y: r.down, resultant: r.anchorForce}),
    Object.freeze({end: 'right', x: -r.a, y: r.down, resultant: r.anchorForce}),
  ]);
}

/** Left-end directed force in the card convention (x -> centre, y down). */
export function leftEndForce(r) {
  return Object.freeze({x: r.a, y: r.down});
}

/* ------------------------------------------------------------------ */
/* Frozen original evidence: the fully correct preserve-original-length */
/* Brack batch = two real raises, zero take-up (actions ['lift','lift']). */
/* ------------------------------------------------------------------ */

export const PRESERVE_LENGTH_BATCH = Object.freeze({
  cord: 'brack',
  actions: Object.freeze(['lift', 'lift']),
  name: '保全原长 Brack 批次',
  description: 'Brack 自由长保持 10.00，两端等高由 6.00 经两次真实升钩到 7.00。',
  end: 'left',
});

export function preserveLengthState() {
  return PRESERVE_LENGTH_BATCH.actions.reduce((state, action) => operate(state, action), mount('brack'));
}

export function preserveLengthReading() {
  return reading(preserveLengthState());
}

function stableStringify(value) {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    return `{${Object.keys(value).sort()
      .map(key => `${JSON.stringify(key)}:${stableStringify(value[key])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

function fnv1aHex(text) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

/** Content seal over the record excluding its own seal field. */
export function evidenceSeal(record) {
  const {seal, ...body} = record;
  void seal;
  return fnv1aHex(stableStringify(body));
}

/**
 * Build the immutable "sender record" for the fixed connecting station.
 * The F here is the true directed left-end force of the preserved-length
 * Brack batch, taken from the same model that writes the trace CSV.
 */
export function buildEndRecord(overrides = {}) {
  const r = preserveLengthReading();
  const record = {
    recordId: 'CD-END-BRACK-PRESERVE-LENGTH-LEFT',
    kind: 'directed-end-force-original',
    cord: PRESERVE_LENGTH_BATCH.cord,
    batch: 'preserve-original-length',
    batchName: PRESERVE_LENGTH_BATCH.name,
    batchDescription: PRESERVE_LENGTH_BATCH.description,
    end: 'left',
    coordinateConvention: 'x points toward span centre; y points downward',
    units: 'catenary model units',
    source: 'trace CSV left row x=-4: world_force_x, world_force_down',
    actions: [...PRESERVE_LENGTH_BATCH.actions],
    boundary: {lift: r.lift, winds: r.winds, freeLength: r.length, anchorHeight: r.height},
    F: leftEndForce(r),
    resultant: r.anchorForce,
    workOrderForceLimit: 7,
    minimum: r.minimum,
    approved: r.approved,
    createdAt: null,
    ...overrides,
  };
  record.seal = evidenceSeal(record);
  return Object.freeze(deepFreeze(record));
}

function deepFreeze(value) {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value)) deepFreeze(value[key]);
  }
  return value;
}

/** Recompute the seal; returns false if the original evidence was altered. */
export function verifyEvidenceSeal(record) {
  return !!record && typeof record.seal === 'string' && evidenceSeal(record) === record.seal;
}

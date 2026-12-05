import {mount, operate, reading} from './rig.mjs';
import {WORK_ORDER, ACTION_LABELS, buildPlans, findPlan} from './order.mjs';
import {buildEndRecord, verifyEvidenceSeal} from './clamp.mjs';

export const SHIFT_VERSION = 'catenary-dock-shift-v2';
export const SHIFT_KIND = 'outgoing-line-shift';
export const SHIFT_HANDOFF_KEY = 'catenary-dock:shift-handoff:v2';

/**
 * A shift sheet bundles:
 *   workOrder   - the fixed acceptance values for this shift
 *   plans       - the original Pareto candidate plans (never rewritten)
 *   rig.actions - the single authoritative real action ledger
 *   progress    - one measured entry per ACTUALLY performed action
 *   evidence    - the sealed left-end original force record (immutable)
 *   clampLog    - explicit clamp verification runs (derived evidence views)
 *   artifacts   - original photos / tables carried with the shift
 * Changing the selected clamp or re-reading only adds derived views; it
 * never mutates `evidence`.
 */
export function createShift(init = {}) {
  const actions = Array.isArray(init.actions) ? [...init.actions] : [];
  const doc = {
    version: SHIFT_VERSION,
    kind: SHIFT_KIND,
    sheetNo: init.sheetNo ?? null,
    createdAt: init.createdAt ?? null,
    workOrder: init.workOrder ?? WORK_ORDER,
    plans: Array.isArray(init.plans) && init.plans.length ? init.plans : buildPlans(),
    selectedPlanId: init.selectedPlanId ?? null,
    rig: {
      cord: init.cord ?? WORK_ORDER.cord,
      actions,
    },
    progress: Array.isArray(init.progress) ? init.progress.map(entry => ({...entry})) : [],
    clampLog: Array.isArray(init.clampLog) ? init.clampLog.map(entry => ({...entry})) : [],
    artifacts: init.artifacts && typeof init.artifacts === 'object' ? {...init.artifacts} : {},
    notes: init.notes ?? '',
    evidence: init.evidence ?? buildEndRecord(),
  };
  return doc;
}

/** Reconstruct the live rig state from the authoritative action ledger. */
export function shiftState(doc) {
  return doc.rig.actions.reduce((state, action) => operate(state, action), mount(doc.rig.cord));
}

/** Full-precision reading of the sheet's current rig. */
export function shiftReading(doc) {
  return reading(shiftState(doc));
}

export function actionLabel(action) {
  return ACTION_LABELS[action] ?? action;
}

function snapshot(r) {
  const reasons = [];
  if (r.clearance < 0) reasons.push('净空不足');
  if (r.overloaded) reasons.push('端力超限');
  return {
    lift: r.lift,
    winds: r.winds,
    length: r.length,
    height: r.height,
    minimum: r.minimum,
    clearance: r.clearance,
    endForce: r.anchorForce,
    horizontal: r.a,
    vertical: r.down,
    approved: r.approved,
    blockedBy: reasons,
  };
}

/**
 * Perform ONE real rig action through the same physical stops as the
 * original dock controls and write it into the process ledger together
 * with the measured reading. Invalid/stop actions throw and write nothing.
 */
export function applyShiftAction(doc, action, at = null) {
  const state = shiftState(doc);
  const next = operate(state, action); // throws outside the mechanical stops
  const r = reading(next);
  doc.rig.actions = [...next.actions];
  doc.progress.push({
    seq: doc.progress.length + 1,
    action,
    label: actionLabel(action),
    at,
    ...snapshot(r),
  });
  return doc;
}

export function selectPlan(doc, planId) {
  if (planId !== null && planId !== undefined) findPlan(doc.plans, planId);
  doc.selectedPlanId = planId ?? null;
  return doc;
}

export function selectedPlan(doc) {
  return doc.selectedPlanId ? findPlan(doc.plans, doc.selectedPlanId) : null;
}

/**
 * Next genuinely-real action needed to finish a target plan, chosen from
 * the gear counts (order of manual actions is the worker's own). Returns
 * null when the target counts are already reached.
 */
export function nextGuidedAction(doc, plan = selectedPlan(doc)) {
  if (!plan) return null;
  const r = shiftReading(doc);
  if (r.lift < plan.lifts) return 'lift';
  if (r.winds < plan.winds) return 'wind';
  return null;
}

/** Count-level progress against a target plan. */
export function planProgress(doc, plan = selectedPlan(doc)) {
  if (!plan) return null;
  const r = shiftReading(doc);
  return {
    plan,
    lifts: r.lift,
    winds: r.winds,
    liftsRequired: plan.lifts,
    windsRequired: plan.winds,
    liftsDone: r.lift >= plan.lifts,
    windsDone: r.winds >= plan.winds,
    complete: r.lift === plan.lifts && r.winds === plan.winds,
    guidedNext: nextGuidedAction(doc, plan),
  };
}

/** The Pareto plan whose exact counts match the current live state, if any. */
export function matchingPlan(doc) {
  const r = shiftReading(doc);
  return doc.plans.find(p => p.lifts === r.lift && p.winds === r.winds) ?? null;
}

/** Append an explicit clamp verification run; the evidence itself is untouched. */
export function logClampRun(doc, checks, at = null) {
  const summary = checks.map(check => ({
    s: check.s,
    contact: check.contact,
    normalLoad: check.normalLoad,
    tangentialMagnitude: check.tangentialMagnitude,
    capacity: check.capacity,
    held: check.held,
    slip: check.slip,
  }));
  doc.clampLog.push({
    seq: doc.clampLog.length + 1,
    at,
    evidenceRecordId: doc.evidence?.recordId ?? null,
    evidenceSeal: doc.evidence?.seal ?? null,
    evidenceSealValid: verifyEvidenceSeal(doc.evidence),
    results: summary,
  });
  return doc;
}

export function setArtifact(doc, key, value) {
  doc.artifacts[key] = value;
  return doc;
}

/** True when the archived original end record still seals. */
export function evidenceIntact(doc) {
  return verifyEvidenceSeal(doc.evidence);
}

import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {
  WORK_ORDER,
  enumerateGearGrid,
  paretoFrontier,
  buildPlans,
  halfStrokeState,
  maxWinds,
  stockComparison,
} from '../src/order.mjs';
import {
  checkClamp,
  verifyBothClamps,
  returnLabelJudgments,
  buildEndRecord,
  verifyEvidenceSeal,
  leftEndForce,
  preserveLengthReading,
  bothEndForces,
} from '../src/clamp.mjs';
import {
  createShift,
  applyShiftAction,
  selectPlan,
  nextGuidedAction,
  planProgress,
  matchingPlan,
  logClampRun,
  shiftReading,
  SHIFT_VERSION,
} from '../src/shift.mjs';
import {saveShift, openShift, save, reopen} from '../src/archive.mjs';
import {mount, operate, reading} from '../src/rig.mjs';
import {plate, traceCsv} from '../src/records.mjs';

const near = (actual, expected, tolerance = 1e-7) =>
  assert.ok(Math.abs(actual - expected) < tolerance, `${actual} ≈ ${expected} (Δ=${Math.abs(actual - expected)})`);
const winds = count => Array(count).fill('wind');

function walkPlan(doc, plan) {
  selectPlan(doc, plan.id);
  for (;;) {
    const next = nextGuidedAction(doc, plan);
    if (!next) break;
    applyShiftAction(doc, next, '2026-12-05T10:00:00.000Z');
  }
  return doc;
}

test('order | fixed work order starts from Brack length 10 and equal height 6', () => {
  assert.equal(WORK_ORDER.cord, 'brack');
  assert.equal(WORK_ORDER.startLength, 10);
  assert.equal(WORK_ORDER.startHeight, 6);
  assert.equal(WORK_ORDER.span, 8);
  assert.equal(WORK_ORDER.floor, 4.25);
  assert.equal(WORK_ORDER.forceLimit, 7);
  assert.equal(WORK_ORDER.liftPitch, 0.5);
  assert.equal(WORK_ORDER.windingPitch, 0.25);
  assert.equal(WORK_ORDER.clampPreload, 4);
  assert.equal(WORK_ORDER.clampFriction, 0.5);
  assert.equal(WORK_ORDER.returnLabelAbsTilt, 45);
  assert.equal(maxWinds(), 7);
  const start = reading(mount('brack'));
  near(start.minimum, 3.345624909);
  assert.equal(start.approved, false);
});

test('order | the gear grid has 24 real states and classifies both gates', () => {
  const grid = enumerateGearGrid();
  assert.equal(grid.length, 3 * 8);
  const half = grid.find(c => c.key === '1:2');
  near(half.minimum, 4.244171224);
  assert.equal(half.passes, false);
  assert.equal(half.blockedByClearance, true);
  const sixth = grid.find(c => c.key === '0:6');
  assert.equal(sixth.clearanceOk, true);
  assert.equal(sixth.forceOk, false);
  assert.equal(sixth.passes, false);
  assert.match(sixth.reasons[0] ?? '', /端合力/);
  const fifth = grid.find(c => c.key === '0:5');
  assert.equal(fifth.passes, true);
  near(fifth.endForce, 6.955121050, 1e-6);
});

test('order | exactly three Pareto plans trade raises against taken free length', () => {
  const plans = buildPlans();
  assert.deepEqual(plans.map(p => p.id), [
    'no-raise-five-wind',
    'one-lift-three-wind',
    'preserve-original-length',
  ]);
  const [p1, p2, p3] = plans;
  assert.deepEqual([p1.lifts, p1.winds, p1.woundLength], [0, 5, 1.25]);
  assert.deepEqual([p2.lifts, p2.winds, p2.woundLength], [1, 3, 0.75]);
  assert.deepEqual([p3.lifts, p3.winds, p3.woundLength], [2, 0, 0]);
  assert.deepEqual(p3.actions, ['lift', 'lift']);
  assert.deepEqual(p2.actions, ['lift', 'wind', 'wind', 'wind']);
  assert.deepEqual(p1.actions, ['wind', 'wind', 'wind', 'wind', 'wind']);
  near(p1.minimum, 4.451641736, 1e-6);
  near(p1.endForce, 6.955121050, 1e-6);
  near(p2.minimum, 4.460621744, 1e-6);
  near(p2.endForce, 6.264087743, 1e-6);
  near(p3.minimum, 4.345624909, 1e-6);
  near(p3.endForce, 6.036393882, 1e-6);
  for (const p of plans) {
    assert.ok(p.minimum >= 4.25);
    assert.ok(p.endForce <= 7);
    assert.equal(p.passes, true);
  }
  // Each Pareto point is non-dominated inside the feasible set.
  const grid = enumerateGearGrid();
  const frontier = paretoFrontier(grid);
  assert.equal(frontier.length, 3);
  for (const p of plans) {
    const dominated = grid.filter(c => c.passes && c.key !== p.key
      && c.lifts <= p.lifts && c.woundLength <= p.woundLength
      && (c.lifts < p.lifts || c.woundLength < p.woundLength));
    assert.equal(dominated.length, 0, `${p.id} must be non-dominated`);
  }
  // Every other feasible cell is dominated by one of the three.
  const feasible = grid.filter(c => c.passes && !plans.some(p => p.key === c.key));
  for (const c of feasible) {
    assert.ok(plans.some(p => p.lifts <= c.lifts && p.woundLength <= c.woundLength
      && (p.lifts < c.lifts || p.woundLength < c.woundLength)), `${c.key} should be dominated`);
  }
});

test('order | Rill and Brack share the old chord but only Rill clears at original mount', () => {
  const [brack, rill] = stockComparison();
  assert.equal(brack.cord, 'brack');
  assert.equal(rill.cord, 'rill');
  assert.equal(brack.oldChordHeight, 6);
  assert.equal(rill.oldChordHeight, 6); // identical straight chord photo
  near(brack.minimum, 3.345624909);
  assert.equal(brack.approved, false);
  near(rill.minimum, 4.451641736, 1e-6);
  near(rill.endForce, 6.955121050, 1e-6);
  assert.equal(rill.approved, true);
  // The two OLD chord plates are byte-identical even though live results differ
  // (the same guarantee is pinned by the original records test).
  assert.deepEqual(plate(reading(mount('brack')), 'old'), plate(reading(mount('rill')), 'old'));
  assert.notDeepEqual(plate(reading(mount('brack')), 'live'), plate(reading(mount('rill')), 'live'));
});

test('shift flow | the mandated half-stroke save reopens below the line then next gear passes', () => {
  const prefix = halfStrokeState();
  assert.deepEqual(prefix.actions, ['lift', 'wind', 'wind']);
  const before = reading(prefix);
  near(before.minimum, 4.244171224);
  assert.ok(before.minimum < 4.25);
  assert.equal(before.approved, false);
  const after = reading(operate(prefix, 'wind'));
  near(after.minimum, 4.460621744, 1e-6);
  near(after.anchorForce, 6.264087743, 1e-6);
  assert.equal(after.approved, true);
});

test('shift flow | clearance without force still blocks at six winds', () => {
  const run = reading(['wind', ...winds(6)].reduce(operate, mount('brack')));
  assert.ok(run.clearance > 0);
  assert.equal(run.overloaded, true);
  assert.equal(run.approved, false);
});

test('clamp | the sealed evidence is the Brack preserve-length left-end directed force', () => {
  const record = buildEndRecord();
  assert.equal(record.cord, 'brack');
  assert.equal(record.batch, 'preserve-original-length');
  assert.equal(record.end, 'left');
  assert.deepEqual(record.actions, ['lift', 'lift']);
  const r = preserveLengthReading();
  const F = leftEndForce(r);
  near(F.x, 3.382018791, 1e-8);
  near(F.y, 5);
  near(record.F.x, F.x);
  near(record.F.y, F.y);
  near(record.resultant, 6.036393882, 1e-6);
  const ends = bothEndForces(r);
  assert.equal(ends[0].end, 'left');
  assert.ok(ends[0].x > 0); // x toward span centre at the left end
  assert.ok(ends[1].x < 0);
  near(ends[0].resultant, ends[1].resultant);
  assert.equal(verifyEvidenceSeal(record), true);
  assert.throws(() => { record.F.x = 1; }, TypeError); // frozen original evidence
});

test('clamp | s=+1 contacts and holds; s=-1 contacts but slips, with exact loads', () => {
  const record = buildEndRecord();
  const [plus, minus] = verifyBothClamps(record.F);
  assert.equal(plus.s, 1);
  assert.equal(minus.s, -1);

  near(plus.n.x, 1 / Math.SQRT2, 1e-12);
  near(plus.n.y, 1 / Math.SQRT2, 1e-12);
  near(plus.t.x, -1 / Math.SQRT2, 1e-12);
  near(plus.t.y, 1 / Math.SQRT2, 1e-12);
  near(plus.forceNormal, 5.926982327, 1e-6);
  near(plus.normalLoad, 9.926982327, 1e-6);
  assert.equal(plus.contact, true);
  near(plus.forceTangent, 1.144085485, 1e-6);
  near(plus.tangentialMagnitude, 1.144085485, 1e-6);
  near(plus.capacity, 4.963491164, 1e-6);
  assert.equal(plus.held, true);
  assert.equal(plus.slip, false);

  near(minus.n.y, -1 / Math.SQRT2, 1e-12);
  near(minus.t.x, 1 / Math.SQRT2, 1e-12);
  near(minus.forceNormal, -1.144085485, 1e-6);
  near(minus.normalLoad, 2.855914515, 1e-6);
  assert.equal(minus.contact, true); // N = 2.856 > 0
  near(minus.forceTangent, 5.926982327, 1e-6);
  near(minus.tangentialMagnitude, 5.926982327, 1e-6);
  near(minus.capacity, 1.427957258, 1e-6);
  assert.equal(minus.held, false);
  assert.equal(minus.slip, true);

  assert.throws(() => checkClamp(record.F, 0), /s must be/);
  assert.throws(() => checkClamp({x: NaN, y: 1}, 1), /finite/);
});

test('clamp | the 45-degree return label keeps both sign-compatible verdicts', () => {
  const record = buildEndRecord();
  const label = returnLabelJudgments(record.F, {absTilt: 45});
  assert.deepEqual(label.compatibleSigns, [1, -1]);
  assert.equal(label.checks[0].held, true);
  assert.equal(label.checks[1].held, false);
  assert.match(label.conclusion, /两种/);
  // The other cable's original end force is a different record and must not
  // be substituted: Rill-at-10? -> Rill stock length 8.75 base height.
  const rill = reading(mount('rill'));
  assert.notEqual(rill.a, record.F.x);
  const rillChecks = verifyBothClamps(leftEndForce(rill));
  near(rillChecks[1].tangentialMagnitude, 6.9168, 1e-3); // different load story
  const brackMinus = checkClamp(record.F, -1);
  assert.ok(Math.abs(brackMinus.tangentialMagnitude - rillChecks[1].tangentialMagnitude) > 0.5);
});

test('shift sheet | guided walks realise all three plans and only real actions enter the ledger', () => {
  for (const planId of ['preserve-original-length', 'no-raise-five-wind', 'one-lift-three-wind']) {
    const doc = createShift();
    const plan = doc.plans.find(p => p.id === planId);
    const walked = walkPlan(doc, plan);
    const r = shiftReading(walked);
    assert.equal(walked.progress.length, plan.actions.length);
    assert.deepEqual(walked.rig.actions, [...plan.actions]);
    assert.equal(r.approved, true);
    assert.ok(r.minimum >= 4.25 && r.anchorForce <= 7);
    const matched = matchingPlan(walked);
    assert.equal(matched?.id, planId);
    // Every progress entry carries the measured truth from that real step.
    for (const entry of walked.progress) {
      assert.ok(Number.isFinite(entry.minimum) && Number.isFinite(entry.endForce));
      assert.equal(typeof entry.approved, 'boolean');
    }
  }
});

test('shift sheet | actions at mechanical stops throw and write no progress', () => {
  const doc = createShift({actions: ['lift', 'lift']});
  assert.throws(() => applyShiftAction(doc, 'lift'), /outside the rig stops|stops/);
  assert.equal(doc.progress.length, 0); // nothing was acted through the sheet yet
  const full = createShift({actions: winds(7)});
  assert.throws(() => applyShiftAction(full, 'wind'));
  assert.equal(full.progress.length, 0);
});

test('shift sheet | clamp runs and re-reads never rewrite the sealed evidence', () => {
  const doc = createShift();
  const before = JSON.stringify(doc.evidence);
  const checks = verifyBothClamps(doc.evidence.F);
  logClampRun(doc, checks, '2026-12-05T11:00:00Z');
  logClampRun(doc, verifyBothClamps(doc.evidence.F), '2026-12-05T11:05:00Z');
  assert.equal(JSON.stringify(doc.evidence), before);
  assert.equal(doc.clampLog.length, 2);
  assert.equal(doc.clampLog[0].evidenceSeal, doc.evidence.seal);
  assert.equal(doc.clampLog[0].results[0].held, true);
  assert.equal(doc.clampLog[0].results[1].slip, true);
});

test('archive | shift JSON round-trips plans, progress, evidence and clamp log', () => {
  const doc = createShift();
  applyShiftAction(doc, 'lift', 't1');
  applyShiftAction(doc, 'wind', 't2');
  applyShiftAction(doc, 'wind', 't3');
  logClampRun(doc, verifyBothClamps(doc.evidence.F), 't4');
  doc.artifacts.png = {currentLive: 'data:image/png;base64,AAAA'};
  const text = saveShift(doc);
  assert.match(text, /"version": "catenary-dock-shift-v2"/);
  const restored = openShift(text);
  assert.equal(restored.version, SHIFT_VERSION);
  assert.deepEqual(restored.rig.actions, ['lift', 'wind', 'wind']);
  assert.equal(restored.progress.length, 3);
  assert.equal(restored.clampLog.length, 1);
  assert.equal(restored.evidence.recordId, doc.evidence.recordId);
  assert.equal(verifyEvidenceSeal(restored.evidence), true);
  assert.equal(restored.artifacts.png.currentLive, 'data:image/png;base64,AAAA');
  const r = shiftReading(restored);
  near(r.minimum, 4.244171224);
  assert.equal(r.approved, false);
  // Continue the mandated next gear on the reopened sheet.
  applyShiftAction(restored, 'wind', 't5');
  assert.equal(shiftReading(restored).approved, true);
  near(shiftReading(restored).minimum, 4.460621744, 1e-6);
});

test('archive | opening the original v1 rig save in the shift page yields the half-stroke state', () => {
  const rigState = halfStrokeState();
  const v1 = save(rigState);
  const doc = openShift(v1);
  assert.equal(doc.kind, 'outgoing-line-shift');
  assert.deepEqual(doc.rig.actions, ['lift', 'wind', 'wind']);
  assert.equal(shiftReading(doc).approved, false);
  applyShiftAction(doc, 'wind');
  assert.equal(shiftReading(doc).approved, true);
  // The old rig Open path still returns the exact state.
  assert.deepEqual(reopen(v1), rigState);
});

test('archive | invalid shift documents are refused and derived approval cannot fake', () => {
  assert.throws(() => openShift('{not json'), SyntaxError);
  assert.throws(() => openShift(JSON.stringify({version: 'catenary-dock-shift-v2'})), /valid/);
  assert.throws(() => openShift(JSON.stringify({
    version: SHIFT_VERSION, kind: 'outgoing-line-shift',
    rig: {cord: 'brack', actions: winds(8)},
  })), /stops|valid/);
  const doc = createShift();
  const raw = JSON.parse(saveShift(doc));
  raw.rig.actions = ['lift', 'lift', 'wind', 'wind', 'wind'];
  raw.progress = [];
  const reopened = openShift(JSON.stringify(raw));
  assert.equal(shiftReading(reopened).approved, true); // replayed truth, not a flag
  const fake = JSON.parse(saveShift(createShift()));
  fake.evidence.F = {x: 999, y: 999};
  const tampered = openShift(JSON.stringify(fake));
  assert.equal(verifyEvidenceSeal(tampered.evidence), false);
});

test('records | the preserved batch trace CSV carries the same directed left force', () => {
  const csv = traceCsv(preserveLengthReading()).trim().split('\n');
  const header = csv[0].split(',');
  assert.deepEqual(header.slice(0, 4), ['x', 'y', 'world_force_x', 'world_force_down']);
  const left = csv[1].split(',');
  assert.equal(Number(left[0]), -4);
  near(Number(left[2]), buildEndRecord().F.x, 1e-9);
  assert.equal(Number(left[3]), 5);
  const right = csv[33].split(',');
  near(Number(right[2]), -buildEndRecord().F.x, 1e-9);
});

/* --------------------------- UI source guards --------------------------- */

const panelSrc = readFileSync(new URL('../src/panel.mjs', import.meta.url), 'utf8');
const sheetSrc = readFileSync(new URL('../src/shift-panel.mjs', import.meta.url), 'utf8');
const clampSrc = readFileSync(new URL('../src/clamp.mjs', import.meta.url), 'utf8');
const pageBoot = readFileSync(new URL('../src/shift-page.mjs', import.meta.url), 'utf8');
const indexHtml = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const shiftHtml = readFileSync(new URL('../shift.html', import.meta.url), 'utf8');

test('panel wiring | original dock keeps its tested dispatch and mounts the new sheet', () => {
  assert.match(panelSrc, /\['lift','wind'\]/);
  assert.match(panelSrc, /state=operate\(state,action\)/);
  assert.match(panelSrc, /state=reopen\(await file\.text\(\)\);\s*render\(\);/);
  assert.match(panelSrc, /\['old','live'\]/);
  assert.match(panelSrc, /draw\('native',reading\(state\),mode\)/);
  assert.match(panelSrc, /stamp\.dataset\.approved=String\(result\.approved\)/);
  assert.match(panelSrc, /mountShiftSheet\(byId\('shift-sheet'\)\)/);
  assert.match(indexHtml, /id="shift-sheet"/);
  assert.match(indexHtml, /id="lift"/);
  assert.match(indexHtml, /id="wind"/);
  assert.match(indexHtml, /id="native" width="161" height="181"/);
});

test('shift page | a dedicated new page boots the same sheet controller', () => {
  assert.match(shiftHtml, /src="src\/shift-page\.mjs"/);
  assert.match(shiftHtml, /href="style\.css"/);
  assert.match(shiftHtml, /id="sheet-root"/);
  assert.match(pageBoot, /getElementById\('sheet-root'\)/);
  assert.match(pageBoot, /mountShiftSheet\(root,\s*\{standalone:\s*true\}\)/);
});

test('shift sheet UI | exposes every required work-order, plan, progress and clamp hook', () => {
  for (const id of ['sh-stamp', 'sh-min', 'sh-fl', 'sh-fr', 'sh-lift', 'sh-wind', 'sh-plans',
    'sh-target', 'sh-geargrid', 'sh-log', 'sh-save', 'sh-open', 'sh-handoff', 'sh-status',
    'sh-evidence', 'sh-clamps', 'sh-labelcard', 'sh-reread', 'sh-record-clamps', 'sh-originals',
    'sh-png-old', 'sh-png-live', 'sh-csv', 'sh-new', 'sh-contrast-rows', 'sh-goto-rig']) {
    assert.match(sheetSrc, new RegExp(`id="${id}"`), `missing #${id}`);
  }
  // The clamp decision rule is implemented from the given vectors, not a
  // resultant-only sign-off.
  assert.match(clampSrc, /const normalLoad = preload \+ fn;/);
  assert.match(clampSrc, /const capacity = friction \* normalLoad;/);
  assert.match(clampSrc, /const held = contact && tangentialMagnitude <= capacity;/);
  assert.match(clampSrc, /n: Object\.freeze\(\{x: INV_SQRT2, y: s \* INV_SQRT2\}\)/);
  assert.match(clampSrc, /t: Object\.freeze\(\{x: -s \* INV_SQRT2, y: INV_SQRT2\}\)/);
  assert.match(sheetSrc, /check\.tangentialMagnitude <= check\.capacity/);
  assert.match(sheetSrc, /verifyBothClamps\(doc\.evidence\.F\)/);
  // The mandated narrative figures appear as real computed readings, and
  // the source keeps the anti-parabola / anti-PNG-pick promises.
  assert.match(sheetSrc, /new ImageData\(plate\(r, viewSelect\.value\), width, height\)/);
  assert.match(sheetSrc, /data-act="guided"/);
});

test('alias modules | alternate entry names resolve to the same pure behaviour', async () => {
  const plans = await import('../src/plans.mjs');
  const workorder = await import('../src/workorder.mjs');
  const connector = await import('../src/connector.mjs');
  const sheetAlias = await import('../src/sheet.mjs');
  assert.equal(plans.buildPlans().length, 3);
  assert.equal(workorder.WORK_ORDER.floor, 4.25);
  assert.equal(connector.checkClamp(buildEndRecord().F, -1).slip, true);
  assert.equal(typeof sheetAlias.mountShiftSheet, 'function');
  assert.equal(sheetAlias.SHIFT_VERSION, SHIFT_VERSION);
});

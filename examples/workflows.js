import assert from 'node:assert/strict';

function close(value, expected, tolerance = 1e-8) {
  assert.ok(Math.abs(value - expected) <= tolerance, `Expected ${value} within ${tolerance} of ${expected}`);
}

import { createFlow, compileSpline, compileLayer, mixture, weightedLikelihood, compareDensity, roundTrip, compareJacobian, compareTrace, auditTraceReport } from '../src/index.js';

const spline = { x: [-2, -0.3, 0.7, 2], y: [-3, -0.8, 1.1, 3], derivatives: [1, 0.4, 2.6, 1] };
const flow = createFlow({ dimension: 2, layers: [
  { kind: 'coupling', mask: [0], channels: [{ spline, shift: { weights: [0.7], bias: 0.1 } }] },
  { kind: 'permutation', order: [1, 0] },
  { kind: 'affine', scales: [-1.2, 0.8], offsets: [0.4, 0.1] },
  { kind: 'marginal', splines: [spline, spline] },
] });
const identity = createFlow({ dimension: 2, layers: [] });
const observation = [0.2, -0.7];
const samples = [{ observation, weight: 2 }, { observation: [1.4, -0.2] }, { observation: [], weight: 0 }];
const workflows = {
  knots() {
    const curve = compileSpline(spline);
    spline.x.forEach((x, i) => close(curve.forward(x).value, spline.y[i]));
    close(curve.inverse(7).value, 6);
    assert.throws(() => compileSpline({ ...spline, x: [0, 0] }), RangeError);
    return { knots: spline.x, tail: curve.inverse(7) };
  },
  roundtrip() {
    const grid = Array.from({ length: 301 }, (_, i) => [(i - 150) / 31, Math.sin(i) * 3]);
    const report = roundTrip(flow, grid);
    close(report.coordinateError, 0);
    close(report.determinantError, 0);
    assert.throws(() => flow.inverse([0]), RangeError);
    return report;
  },
  jacobian() {
    const report = compareJacobian(flow, [0.4, -0.6]);
    close(report.error, 0, 1e-6);
    return report;
  },
  trace() {
    const forward = flow.forward(observation, true);
    const inverse = flow.inverse(forward.output, true);
    assert.deepEqual(inverse.trace.map(({ index }) => index), [3, 2, 1, 0]);
    close(inverse.trace.reduce((sum, row) => sum + row.increment, 0), -forward.logDet);
    return inverse;
  },
  density() {
    const scaled = createFlow({ dimension: 1, layers: [{ kind: 'affine', scales: [-2], offsets: [3] }] });
    const report = scaled.score([3]);
    close(report.logDensity, -Math.log(Math.sqrt(2 * Math.PI) * 2));
    return report;
  },
  draws() {
    const draws = flow.sample(40, 71);
    assert.deepEqual(draws, flow.sample(40, 71));
    for (const draw of draws) close(draw.logDensity, flow.score(draw.observation).logDensity);
    assert.throws(() => flow.sample(-1, 71), RangeError);
    return draws[0];
  },
  mixture() {
    const score = mixture([{ weight: 2, flow }, { weight: 3, flow: identity }]);
    const result = score(observation);
    const a = 0.4 * Math.exp(flow.score(observation).logDensity);
    const b = 0.6 * Math.exp(identity.score(observation).logDensity);
    close(result.logDensity, Math.log(a + b));
    close(result.posterior[0], a / (a + b));
    assert.throws(() => mixture([{ weight: 0, flow }]), RangeError);
    return result;
  },
  comparison() {
    const result = compareDensity(flow, identity, samples);
    close(result.advantage, result.candidate.mean - result.baseline.mean);
    close(result.candidate.total, 2 * flow.score(observation).logDensity + flow.score(samples[1].observation).logDensity);
    assert.throws(() => weightedLikelihood(flow, [{ observation, weight: 0 }]), RangeError);
    return result;
  },
  extreme() {
    // Adjacent input spans differ by 1e12; nodes and endpoint slopes stay
    // legal and tail-matched.  The old segment check rejected even more
    // extreme but legal ratios and the fragile inverse could land on endpoints.
    const harsh = { x: [0, 1e-12, 1, 2], y: [0, 1, 2, 3], derivatives: [1, 1, 1, 1], tails: { left: 1, right: 1 } };
    assert.doesNotThrow(() => compileSpline(harsh));
    assert.doesNotThrow(() => compileSpline({ x: [0, 1, 2], y: [0, 1e-308, 1], derivatives: [1, 1, 1], tails: { left: 1, right: 1 } }));
    assert.doesNotThrow(() => compileSpline({ x: [0, 1e-309, 1], y: [0, 1, 2], derivatives: [1, 1, 1] }));

    const curve = compileSpline(harsh);
    let coordinateError = 0;
    let determinantCancel = 0;
    for (const t of [0.05, 0.25, 0.5, 0.75, 0.95]) {
      const q = harsh.x[0] + t * (harsh.x[1] - harsh.x[0]);
      const forward = curve.forward(q);
      const back = curve.inverse(forward.value);
      coordinateError = Math.max(coordinateError, Math.abs(back.value - q) / Math.max(1, q));
      determinantCancel = Math.max(determinantCancel, Math.abs(forward.logDet + back.logDet));
    }
    assert.ok(coordinateError < 1e-12, `harsh roundtrip relative error ${coordinateError}`);
    assert.ok(determinantCancel < 1e-10, `harsh log cancellation ${determinantCancel}`);
    harsh.x.forEach((x, i) => close(curve.forward(x).value, harsh.y[i], 0));
    close(curve.inverse(7).value, 6, 0);

    // Independent local rate from a scale-matched central difference.
    const q = 5e-13;
    const h = 1e-15;
    const finiteRate = Math.log(Math.abs((curve.forward(q + h).value - curve.forward(q - h).value) / (2 * h)));
    close(finiteRate, curve.forward(q).logDet, 1e-5);

    // A genuinely resolution-collapsed segment: float neighbours at the query
    // scale cannot form a local reference.  The Jacobian report names the check;
    // the coordinate round-trip report stays readable on its own.
    const collapsed = { x: [0, 1, 2], y: [0, 1e-12, 1], derivatives: [1, 1, 1], tails: { left: 1, right: 1 } };
    const collapsedFlow = createFlow({ dimension: 1, layers: [{ kind: 'marginal', splines: [collapsed] }] });
    const jac = compareJacobian(collapsedFlow, [0.5], 1e-5);
    assert.equal(jac.resolution.sufficient, false);
    assert.deepEqual(jac.resolution.insufficientCoordinates, [0]);
    const round = roundTrip(collapsedFlow, [[0.5], [0.25], [0.75]]);
    assert.ok(Number.isFinite(round.coordinateError) && Number.isFinite(round.determinantError));

    // The same harsh spline inside a multi-layer flow keeps the full chain sane.
    const harshFlow = createFlow({ dimension: 3, layers: [
      { kind: 'coupling', mask: [0, 1], channels: [{ spline: harsh, shift: { weights: [0.3, 0.2], bias: 0.05 } }] },
      { kind: 'permutation', order: [2, 0, 1] },
      { kind: 'affine', scales: [-1.3, 0.7, 2.1], offsets: [0.2, -0.1, 0.4] },
      { kind: 'marginal', splines: [harsh, harsh, harsh] },
    ] });
    const grid = Array.from({ length: 121 }, (_, i) => [(i - 60) / 30, Math.sin(i * 1.7) * 2, (i % 7) / 3 - 1]);
    const report = roundTrip(harshFlow, grid);
    close(report.coordinateError, 0, 1e-8);
    close(report.determinantError, 0, 1e-8);

    return {
      spanRatio: (harsh.x[1] - harsh.x[0]) / (harsh.x[2] - harsh.x[1]),
      singleRoundtripRelativeError: coordinateError,
      singleLogCancel: determinantCancel,
      localRateFd: finiteRate,
      localRateAnalytic: curve.forward(q).logDet,
      collapsedResolution: jac.resolution.checks.map((check) => ({ coordinate: check.coordinate, status: check.status })),
      collapsedRoundtrip: { coordinateError: round.coordinateError, determinantError: round.determinantError },
      flowRoundtrip: { coordinateError: report.coordinateError, determinantError: report.determinantError },
    };
  },
  'trace-audit'() {
    const auditConfigs = [
      { kind: 'coupling', mask: [0], channels: [{ spline, shift: { weights: [0.7], bias: 0.1 } }] },
      { kind: 'permutation', order: [1, 0] },
      { kind: 'affine', scales: [-1.2, 0.8], offsets: [0.4, 0.1] },
      { kind: 'marginal', splines: [spline, spline] },
    ];
    const auditFlow = createFlow({ dimension: 2, layers: auditConfigs });
    const references = auditConfigs.map((config) => compileLayer(config, 2));
    const input = [0.2, -0.7];

    const forwardAudit = compareTrace(auditFlow, input, references, { direction: 'forward' });
    assert.equal(forwardAudit.ok, true);
    const tracedForward = auditFlow.forward(input, true);
    const inverseAudit = auditTraceReport({
      input: tracedForward.output,
      report: auditFlow.inverse(tracedForward.output, true),
      references,
      direction: 'inverse',
    });
    assert.equal(inverseAudit.ok, true);

    // Inject a wrong standalone affine reference (layer index 2): the checker
    // must locate it at execution position 2 in the forward direction.
    const badForwardRefs = [...references];
    badForwardRefs[2] = (stage, direction) => {
      const result = references[2](stage, direction);
      return { output: result.output.map((value, i) => (i === 0 ? value + 0.5 : value)), logDet: result.logDet };
    };
    const badForward = compareTrace(auditFlow, input, badForwardRefs, { direction: 'forward' });
    assert.equal(badForward.ok, false);
    assert.equal(badForward.firstDeviation.position, 2);
    assert.equal(badForward.firstDeviation.index, 2);

    // Inverse executes layers 3,2,1,0; tamper the marginal reference (index 3),
    // which is the first executed inverse layer (position 0).
    const badInverseRefs = [...references];
    badInverseRefs[3] = (stage) => ({ output: stage.map((value) => value + 1), logDet: 0 });
    const inverseReport = auditFlow.inverse(tracedForward.output, true);
    const badInverse = auditTraceReport({
      input: tracedForward.output, report: inverseReport, references: badInverseRefs, direction: 'inverse',
    });
    assert.equal(badInverse.ok, false);
    assert.equal(badInverse.firstDeviation.position, 0);
    assert.equal(badInverse.firstDeviation.index, 3);

    return {
      cleanForward: forwardAudit.ok,
      cleanInverse: inverseAudit.ok,
      firstForwardDeviation: { position: badForward.firstDeviation.position, index: badForward.firstDeviation.index, field: badForward.firstDeviation.field },
      firstInverseDeviation: { position: badInverse.firstDeviation.position, index: badInverse.firstDeviation.index, field: badInverse.firstDeviation.field },
      layerOrder: inverseReport.trace.map((row) => row.index),
    };
  },
};

const selected = process.argv[2] ?? 'all';
const names = selected === 'all' ? Object.keys(workflows) : [selected];
for (const name of names) {
  if (!Object.hasOwn(workflows, name)) throw new Error(`Unknown workflow: ${name}`);
  console.log(JSON.stringify({ workflow: name, result: workflows[name]() }));
}

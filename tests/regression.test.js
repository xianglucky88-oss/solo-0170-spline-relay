import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createFlow,
  compileSpline,
  compileLayer,
  roundTrip,
  compareJacobian,
  compareTrace,
  auditTraceReport,
  jacobianResolution,
} from '../src/index.js';

// Spline whose two adjacent input spans differ by 1e12 while the output spans
// stay ordinary: the shared knot derivative (1) is legal and tail-matched.
const narrowFirst = {
  x: [0, 1e-12, 1, 2],
  y: [0, 1, 2, 3],
  derivatives: [1, 1, 1, 1],
  tails: { left: 1, right: 1 },
};

test('legal extreme-span nodes and slopes no longer rejected at load', () => {
  assert.doesNotThrow(() => compileSpline(narrowFirst));
  // Raw normalized ratios overflowed the old validation (left + right = Infinity).
  assert.doesNotThrow(() => compileSpline({
    x: [0, 1, 2], y: [0, 1e-308, 1], derivatives: [1, 1, 1], tails: { left: 1, right: 1 },
  }));
  // Secant itself overflowed in the old segment check.
  assert.doesNotThrow(() => compileSpline({
    x: [0, 1e-309, 1], y: [0, 1, 2], derivatives: [1, 1, 1], tails: { left: 1, right: 1 },
  }));
  assert.throws(() => compileSpline({ x: [0, 0], y: [0, 1], derivatives: [1, 1] }), RangeError);
});

test('resolvable extreme interior points round-trip to the same parameter and logs cancel', () => {
  const curve = compileSpline(narrowFirst);
  for (const t of [0.05, 0.25, 0.5, 0.75, 0.95]) {
    const q = narrowFirst.x[0] + t * (narrowFirst.x[1] - narrowFirst.x[0]);
    const forward = curve.forward(q);
    const back = curve.inverse(forward.value);
    assert.ok(Math.abs(back.value - q) <= 1e-12 * Math.max(1, q), `roundtrip t=${t}`);
    assert.ok(Math.abs(forward.logDet + back.logDet) < 1e-10, `log cancel t=${t}`);
  }
  // Knots map to their paired values and the linear tails keep the old definition.
  narrowFirst.x.forEach((x, i) => assert.equal(curve.forward(x).value, narrowFirst.y[i]));
  assert.equal(curve.inverse(3).value, 2); // right tail slope 1 from (2,3)
  assert.equal(curve.inverse(7).value, 6);
  assert.equal(curve.forward(-4).value, -4);
});

test('extreme-segment log Jacobian matches an independent local rate', () => {
  const curve = compileSpline(narrowFirst);
  const q = 5e-13;
  const h = 1e-15;
  const fd = Math.log(Math.abs((curve.forward(q + h).value - curve.forward(q - h).value) / (2 * h)));
  assert.ok(Math.abs(fd - curve.forward(q).logDet) < 1e-5);
});

const harshFlowConfig = [
  { kind: 'coupling', mask: [0, 1], channels: [{ spline: narrowFirst, shift: { weights: [0.3, 0.2], bias: 0.05 } }] },
  { kind: 'permutation', order: [2, 0, 1] },
  { kind: 'affine', scales: [-1.3, 0.7, 2.1], offsets: [0.2, -0.1, 0.4] },
  { kind: 'marginal', splines: [narrowFirst, narrowFirst, narrowFirst] },
];

test('whole multi-layer flow containing the harsh spline round-trips and cancels determinants', () => {
  const flow = createFlow({ dimension: 3, layers: harshFlowConfig });
  const grid = Array.from({ length: 121 }, (_, i) => {
    const u = (i - 60) / 30;
    return [u, Math.sin(i * 1.7) * 2, (i % 7) / 3 - 1];
  });
  const report = roundTrip(flow, grid);
  assert.ok(report.coordinateError < 1e-8, `coordinateError=${report.coordinateError}`);
  assert.ok(report.determinantError < 1e-8, `determinantError=${report.determinantError}`);
  assert.ok(Number.isFinite(report.relativeCoordinateError));
});

test('traced layer coordinates and increments equal standalone layer execution', () => {
  const flow = createFlow({ dimension: 3, layers: harshFlowConfig });
  const input = [0.3, -0.8, 0.15];
  const references = harshFlowConfig.map((config) => compileLayer(config, 3));

  const forward = flow.forward(input, true);
  const forwardAudit = compareTrace(flow, input, references, { direction: 'forward' });
  assert.equal(forwardAudit.ok, true, JSON.stringify(forwardAudit.firstDeviation));

  const inverse = flow.inverse(forward.output, true);
  const inverseAudit = auditTraceReport({
    input: forward.output, report: inverse, references, direction: 'inverse',
  });
  assert.equal(inverseAudit.ok, true, JSON.stringify(inverseAudit.firstDeviation));

  // Exposed compiled layers are the same standalone transforms.
  assert.equal(flow.layers.length, harshFlowConfig.length);
  const standalone = flow.layers[0](input, 'forward');
  assert.deepEqual(standalone.output, forward.trace[0].point);
  assert.equal(standalone.logDet, forward.trace[0].increment);
});

test('trace audit reports the first deviating layer in execution direction', () => {
  const flow = createFlow({ dimension: 3, layers: harshFlowConfig });
  const input = [0.3, -0.8, 0.15];
  const references = harshFlowConfig.map((config) => compileLayer(config, 3));

  // Forward execution order is config order; tamper layer index 2.
  const tamperedForward = [...references];
  tamperedForward[2] = (stage, direction) => {
    const result = references[2](stage, direction);
    return { output: result.output.map((v, i) => (i === 0 ? v + 0.5 : v)), logDet: result.logDet };
  };
  const forwardAudit = compareTrace(flow, input, tamperedForward, { direction: 'forward' });
  assert.equal(forwardAudit.ok, false);
  assert.equal(forwardAudit.firstDeviation.position, 2);
  assert.equal(forwardAudit.firstDeviation.index, 2);

  // Inverse execution runs indices 3,2,1,0; tamper the first executed layer (3).
  const forward = flow.forward(input, true);
  const tamperedInverse = [...references];
  tamperedInverse[3] = (stage) => ({ output: stage.map((v) => v + 1), logDet: 0 });
  const inverseReport = flow.inverse(forward.output, true);
  const inverseAudit = auditTraceReport({
    input: forward.output, report: inverseReport, references: tamperedInverse, direction: 'inverse',
  });
  assert.equal(inverseAudit.ok, false);
  assert.equal(inverseAudit.firstDeviation.position, 0);
  assert.equal(inverseAudit.firstDeviation.index, 3);
});

test('Jacobian check keeps the independent log-volume comparison on resolvable points', () => {
  const demoSpline = {
    x: [-2, -0.3, 0.7, 2], y: [-3, -0.8, 1.1, 3],
    derivatives: [1, 0.4, 2.6, 1],
  };
  const flow = createFlow({ dimension: 2, layers: [
    { kind: 'coupling', mask: [0], channels: [{ spline: demoSpline, shift: { weights: [0.7], bias: 0.1 } }] },
    { kind: 'permutation', order: [1, 0] },
    { kind: 'affine', scales: [-1.2, 0.8], offsets: [0.4, 0.1] },
    { kind: 'marginal', splines: [demoSpline, demoSpline] },
  ] });
  const report = compareJacobian(flow, [0.4, -0.6], 1e-5);
  assert.ok(report.error < 1e-6, `error=${report.error}`);
  assert.equal(report.resolution.sufficient, true);
  assert.deepEqual(report.resolution.insufficientCoordinates, []);
  assert.equal(typeof report.estimated, 'number');
  assert.equal(typeof report.analytic, 'number');
});

test('resolution audit names the coordinate whose float neighbours lack a local reference', () => {
  const flat = { x: [0, 1, 2], y: [0, 1e-12, 1], derivatives: [1, 1, 1], tails: { left: 1, right: 1 } };
  const flow = createFlow({ dimension: 1, layers: [{ kind: 'marginal', splines: [flat] }] });
  const resolution = jacobianResolution(flow, [0.5], 1e-5);
  assert.equal(resolution.sufficient, false);
  assert.deepEqual(resolution.insufficientCoordinates, [0]);
  assert.equal(resolution.checks[0].status, 'output-below-resolution');

  const report = compareJacobian(flow, [0.5], 1e-5);
  assert.equal(report.resolution.insufficientCoordinates[0], 0);

  // The coordinate round-trip report stays independently readable.
  const round = roundTrip(flow, [[0.5], [0.25], [0.75]]);
  assert.ok(Number.isFinite(round.coordinateError));
  assert.ok(Number.isFinite(round.determinantError));
  assert.equal(round.points, 3);
});

test('trace audit accepts one-layer flows as standalone references', () => {
  const flow = createFlow({ dimension: 3, layers: harshFlowConfig });
  const input = [0.3, -0.8, 0.15];
  // Provide each layer as its own one-layer flow (the natural "single-layer
  // reference" built from the same configuration).
  const singleLayerFlows = harshFlowConfig.map((config) => createFlow({ dimension: 3, layers: [config] }));
  const audit = compareTrace(flow, input, singleLayerFlows, { direction: 'forward' });
  assert.equal(audit.ok, true, JSON.stringify(audit.firstDeviation));

  // The flow's own compiled layer functions are also valid references.
  const ownAudit = compareTrace(flow, input, flow.layers, { direction: 'forward' });
  assert.equal(ownAudit.ok, true);
});

test('verification rejects invalid differential input and dimension mismatches', () => {
  const flow = createFlow({ dimension: 1, layers: [] });
  assert.throws(() => compareJacobian(flow, [0], 0), RangeError);
  assert.throws(() => compareJacobian(flow, [0], -1), RangeError);
  assert.throws(() => roundTrip(flow, [[1, 2]]), RangeError);
});

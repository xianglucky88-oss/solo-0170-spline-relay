import assert from 'node:assert/strict';

function close(value, expected, tolerance = 1e-8) {
  assert.ok(Math.abs(value - expected) <= tolerance, `Expected ${value} within ${tolerance} of ${expected}`);
}

import { createFlow, compileSpline, mixture, weightedLikelihood, compareDensity, roundTrip, compareJacobian, relativeScore, compareObservation } from '../src/index.js';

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
  tail() {
    // Tail observations make each model's absolute log density overflow to
    // -Infinity, while the paired inverse-coordinate difference stays finite.
    const tailObservation = [1e160];
    const unitTail = createFlow({ dimension: 1, layers: [{ kind: 'affine', scales: [1], offsets: [0] }] });
    const shiftedTail = createFlow({ dimension: 1, layers: [{ kind: 'affine', scales: [1 + Number.EPSILON], offsets: [0] }] });
    assert.equal(unitTail.score(tailObservation).logDensity, -Infinity);
    assert.equal(shiftedTail.score(tailObservation).logDensity, -Infinity);

    const delta = relativeScore(unitTail, shiftedTail, tailObservation);
    assert.ok(Number.isFinite(delta) && delta < 0);
    assert.equal(relativeScore(shiftedTail, unitTail, tailObservation), -delta);
    assert.equal(relativeScore(unitTail, unitTail, tailObservation), 0);
    const report = compareObservation(unitTail, shiftedTail, tailObservation);
    assert.equal(report.status, 'resolved');
    assert.equal(report.difference, delta);

    const tailMix = mixture([{ weight: 1, flow: unitTail }, { weight: 1, flow: shiftedTail }])(tailObservation);
    assert.equal(tailMix.status, 'recovered');
    assert.deepEqual(tailMix.posterior, [0, 1]);

    const tailBatch = [
      { observation: tailObservation, weight: 2 },
      { observation: [5e159], weight: 1 },
      { observation: [0.5], weight: 0 },
    ];
    const tailCompare = compareDensity(unitTail, shiftedTail, tailBatch);
    assert.equal(tailCompare.status, 'recovered');
    assert.ok(Number.isFinite(tailCompare.advantage));
    assert.equal(tailCompare.rows[2].skipped, true);
    const tailSwapped = compareDensity(shiftedTail, unitTail, tailBatch);
    assert.equal(tailSwapped.advantage, -tailCompare.advantage);
    assert.equal(compareDensity(unitTail, unitTail, tailBatch).advantage, 0);

    // Custom scorers with finite log scores keep using the original path.
    const customA = { dimension: 1, score: (o) => ({ logDensity: -2 + o[0] }) };
    const customB = { dimension: 1, score: (o) => ({ logDensity: -3 + o[0] * 0.5 }) };
    const customMix = mixture([{ weight: 1, flow: customA }, { weight: 1, flow: customB }])([1]);
    assert.equal(customMix.status, 'ok');
    const customCompare = compareDensity(customA, customB, [{ observation: [1], weight: 1 }]);
    assert.equal(customCompare.advantage, customCompare.candidate.mean - customCompare.baseline.mean);

    // Only -Infinity evidence: name the undeterminable conclusion instead of
    // reporting a tie or a zero posterior.
    const deadScorer = { dimension: 1, score: () => ({ logDensity: -Infinity }) };
    const deadMix = mixture([{ weight: 1, flow: deadScorer }, { weight: 1, flow: deadScorer }])([1]);
    assert.equal(deadMix.status, 'undetermined');
    assert.equal(deadMix.posterior, null);
    const deadCompare = compareDensity(deadScorer, deadScorer, [{ observation: [1], weight: 1 }]);
    assert.equal(deadCompare.status, 'undetermined');
    assert.deepEqual(deadCompare.undetermined.rows, [0]);

    const jsonSafeDifference = (value) => (Number.isFinite(value) ? value : value === -Infinity ? '-Infinity' : value === Infinity ? 'Infinity' : null);
    return {
      tailObservation,
      perObservation: { difference: delta, swappedDifference: -delta, sameModelDifference: 0, winner: report.winner, basis: report.basis },
      mixture: { status: tailMix.status, posterior: tailMix.posterior },
      comparison: {
        status: tailCompare.status,
        advantage: tailCompare.advantage,
        swappedAdvantage: tailSwapped.advantage,
        sameModelAdvantage: 0,
        rows: tailCompare.rows.map((row) => ({
          index: row.index, skipped: row.skipped === true, status: row.status, difference: jsonSafeDifference(row.difference),
        })),
      },
      customScorers: { mixtureStatus: customMix.status, mixturePosterior: customMix.posterior, advantage: customCompare.advantage },
      undetermined: { mixtureStatus: deadMix.status, comparisonStatus: deadCompare.status, conclusion: deadCompare.undetermined.conclusion },
    };
  },
};

const selected = process.argv[2] ?? 'all';
const names = selected === 'all' ? Object.keys(workflows) : [selected];
for (const name of names) {
  if (!Object.hasOwn(workflows, name)) throw new Error(`Unknown workflow: ${name}`);
  console.log(JSON.stringify({ workflow: name, result: workflows[name]() }));
}

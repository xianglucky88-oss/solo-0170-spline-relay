import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createFlow,
  mixture,
  compareDensity,
  weightedLikelihood,
  relativeScore,
  compareObservation,
  scoreDifference,
  relativeLogDensity,
  pairScore,
  isLibraryFlow,
} from '../src/index.js';

const TAIL = [1e160];

// Two one-dimensional affine flows whose inverse coordinates differ by one
// float ulp at the tail scale.  Both absolute Gaussian log densities overflow
// to -Infinity (z*z overflows), but their paired difference stays finite.
function adjacentScaleFlows() {
  const left = createFlow({ dimension: 1, layers: [{ kind: 'affine', scales: [1], offsets: [0] }] });
  const right = createFlow({ dimension: 1, layers: [{ kind: 'affine', scales: [1 + Number.EPSILON], offsets: [0] }] });
  return { left, right };
}

function independentFactoredDelta(left, right, observation) {
  const sl = left.score(observation);
  const sr = right.score(observation);
  const ql = sl.latent[0];
  const qr = sr.latent[0];
  return -0.5 * (ql - qr) * (ql + qr) + (sl.inverseLogDet - sr.inverseLogDet);
}

test('tail premise: individually reported log densities are -Infinity', () => {
  const { left, right } = adjacentScaleFlows();
  assert.equal(left.score(TAIL).logDensity, -Infinity);
  assert.equal(right.score(TAIL).logDensity, -Infinity);
  assert.ok(isLibraryFlow(left));
  assert.ok(!isLibraryFlow({ dimension: 1, score: () => ({ logDensity: 0 }) }));
});

test('relativeScore recovers the representable paired density difference', () => {
  const { left, right } = adjacentScaleFlows();
  const delta = relativeScore(left, right, TAIL);
  const reference = independentFactoredDelta(left, right, TAIL);

  assert.ok(Number.isFinite(delta), `expected finite delta, got ${delta}`);
  assert.ok(delta < 0, 'left (unit scale) maps the tail farther out and is worse');
  assert.ok(Math.abs(delta - reference) <= 1e-10 * Math.max(1, Math.abs(reference)));
  assert.equal(scoreDifference(left, right, TAIL), delta);
  assert.equal(relativeLogDensity(left, right, TAIL), delta);
  assert.equal(pairScore(left, right, TAIL), delta);

  const report = compareObservation(left, right, TAIL);
  assert.equal(report.status, 'resolved');
  assert.equal(report.ok, true);
  assert.equal(report.determinable, true);
  assert.equal(report.basis, 'inverse-coordinates');
  assert.equal(report.difference, delta);
  assert.equal(report.delta, delta);
  assert.equal(report.advantage, delta);
  assert.equal(report.winner, 'right');
  assert.equal(report.sign, -1);
  assert.ok(Array.isArray(report.left.latent) && Number.isFinite(report.left.inverseLogDet));
  assert.ok(Array.isArray(report.right.latent) && Number.isFinite(report.right.inverseLogDet));
  assert.equal(report.undetermined, null);
  // The report also coerces numerically for arithmetic-style callers.
  assert.ok(Math.abs(report - delta) === 0 || Number(report) === delta);
});

test('same model scores zero and swapping order only negates the difference', () => {
  const { left, right } = adjacentScaleFlows();
  assert.equal(relativeScore(left, left, TAIL), 0);
  const forward = relativeScore(left, right, TAIL);
  const backward = relativeScore(right, left, TAIL);
  assert.equal(backward, -forward);

  const batch = [{ observation: TAIL, weight: 1 }];
  assert.equal(compareDensity(left, left, batch).advantage, 0);
  const ab = compareDensity(left, right, batch);
  const ba = compareDensity(right, left, batch);
  assert.equal(ba.advantage, -ab.advantage);
  assert.equal(ab.rows[0].difference, forward);
  assert.equal(ba.rows[0].difference, backward);
});

test('mixture restores component assignment for tail observations', () => {
  const { left, right } = adjacentScaleFlows();
  const score = mixture([{ weight: 1, flow: left }, { weight: 1, flow: right }]);
  const result = score(TAIL);

  assert.equal(result.status, 'recovered');
  assert.equal(result.recovered, true);
  assert.equal(result.ok, true);
  assert.ok(Array.isArray(result.posterior));
  assert.equal(result.posterior.length, 2);
  assert.ok(Math.abs(result.posterior[0] + result.posterior[1] - 1) < 1e-12);
  assert.equal(result.posterior[0], 0, 'worse overflowing component gets no mass');
  assert.equal(result.posterior[1], 1, 'distinguishable better component wins');
  assert.equal(result.relative[1].relativeToAnchor, relativeScore(right, left, TAIL));

  // Reversing component order maps the assignment back to the same models.
  const reversed = mixture([{ weight: 1, flow: right }, { weight: 1, flow: left }])(TAIL);
  assert.deepEqual(reversed.posterior, [1, 0]);

  // Finite weight ratios are included but cannot overturn an enormous gap.
  const weighted = mixture([{ weight: 10, flow: left }, { weight: 1, flow: right }])(TAIL);
  assert.ok(weighted.posterior[1] > weighted.posterior[0]);
  assert.ok(Math.abs(weighted.posterior[0] + weighted.posterior[1] - 1) < 1e-12);
});

test('ordinary observations keep absolute density, posterior and weighted results', () => {
  const spline = { x: [-2, -0.3, 0.7, 2], y: [-3, -0.8, 1.1, 3], derivatives: [1, 0.4, 2.6, 1] };
  const flow = createFlow({ dimension: 2, layers: [
    { kind: 'coupling', mask: [0], channels: [{ spline, shift: { weights: [0.7], bias: 0.1 } }] },
    { kind: 'permutation', order: [1, 0] },
    { kind: 'affine', scales: [-1.2, 0.8], offsets: [0.4, 0.1] },
    { kind: 'marginal', splines: [spline, spline] },
  ] });
  const identity = createFlow({ dimension: 2, layers: [] });
  const observation = [0.2, -0.7];

  const result = mixture([{ weight: 2, flow }, { weight: 3, flow: identity }])(observation);
  const densityA = Math.exp(flow.score(observation).logDensity);
  const densityB = Math.exp(identity.score(observation).logDensity);
  const a = 0.4 * densityA;
  const b = 0.6 * densityB;
  assert.equal(result.status, 'ok');
  assert.equal(result.recovered, false);
  assert.ok(Math.abs(result.logDensity - Math.log(a + b)) < 1e-10);
  assert.ok(Math.abs(result.posterior[0] - a / (a + b)) < 1e-10);
  assert.ok(Math.abs(result.posterior[1] - b / (a + b)) < 1e-10);

  const samples = [
    { observation, weight: 2 },
    { observation: [1.4, -0.2] },
    { observation: [], weight: 0 },
  ];
  const comparison = compareDensity(flow, identity, samples);
  assert.equal(comparison.status, 'ok');
  assert.equal(comparison.advantage, comparison.candidate.mean - comparison.baseline.mean);
  assert.ok(Math.abs(comparison.candidate.total -
    (2 * flow.score(observation).logDensity + flow.score([1.4, -0.2]).logDensity)) < 1e-10);
  assert.equal(comparison.rows[2].status, 'skipped');
});

test('custom scorers with finite log scores still participate', () => {
  const a = { dimension: 1, score: (observation) => ({ logDensity: -2.5 + observation[0] * 0.1 }) };
  const b = { dimension: 1, score: (observation) => ({ logDensity: -3.0 + observation[0] * 0.05 }) };
  const observation = [1];

  const mixed = mixture([{ weight: 1, flow: a }, { weight: 1, flow: b }])(observation);
  assert.equal(mixed.status, 'ok');
  assert.ok(Number.isFinite(mixed.logDensity));
  const expectedPosteriorA = 1 / (1 + Math.exp(-(a.score(observation).logDensity - b.score(observation).logDensity)));
  assert.ok(Math.abs(mixed.posterior[0] - expectedPosteriorA) < 1e-12);

  const comparison = compareDensity(a, b, [{ observation: [1], weight: 1 }, { observation: [2], weight: 2 }]);
  assert.equal(comparison.status, 'ok');
  assert.equal(comparison.advantage, comparison.candidate.mean - comparison.baseline.mean);
  const perRow = relativeScore(a, b, [1]);
  assert.equal(comparison.rows[0].difference, perRow);
});

test('inputs that only return -Infinity are reported undetermined, never as tie or zero posterior', () => {
  const deadA = { dimension: 1, score: () => ({ logDensity: -Infinity }) };
  const deadB = { dimension: 1, score: () => ({ logDensity: -Infinity }) };

  const mixed = mixture([{ weight: 1, flow: deadA }, { weight: 1, flow: deadB }])([123]);
  assert.equal(mixed.status, 'undetermined');
  assert.equal(mixed.ok, false);
  assert.equal(mixed.determinable, false);
  assert.equal(mixed.posterior, null);
  assert.ok(mixed.undetermined && typeof mixed.undetermined.conclusion === 'string');
  assert.match(mixed.undetermined.conclusion, /posterior|assignment|component/i);
  assert.ok(mixed.undetermined.reason.length > 0);

  const single = mixture([{ weight: 1, flow: deadA }])([123]);
  assert.equal(single.status, 'undetermined');
  assert.equal(single.posterior, null);

  const query = compareObservation(deadA, deadB, [123]);
  assert.equal(query.status, 'undetermined');
  assert.equal(query.winner, 'undetermined');
  assert.ok(Number.isNaN(query.difference));
  assert.ok(Number.isNaN(relativeScore(deadA, deadB, [123])));
  assert.equal(query.undetermined.conclusion, 'relative-score');

  const comparison = compareDensity(deadA, deadB, [
    { observation: [1], weight: 1 },
    { observation: [2], weight: 1 },
  ]);
  assert.equal(comparison.status, 'undetermined');
  assert.equal(comparison.ok, false);
  assert.ok(Number.isNaN(comparison.advantage));
  assert.equal(comparison.undetermined.conclusion, 'weighted-mean-log-likelihood-advantage');
  assert.deepEqual(comparison.undetermined.rows, [0, 1]);
  assert.equal(comparison.rows[0].status, 'undetermined');
  assert.equal(comparison.rows[1].status, 'undetermined');
});

test('finite score against -Infinity is a decisive distinction', () => {
  const finite = { dimension: 1, score: () => ({ logDensity: -1.5 }) };
  const dead = { dimension: 1, score: () => ({ logDensity: -Infinity }) };
  const report = compareObservation(finite, dead, [0]);
  assert.equal(report.status, 'resolved');
  assert.equal(report.difference, Infinity);
  const comparison = compareDensity(finite, dead, [{ observation: [0], weight: 2 }]);
  assert.equal(comparison.ok, true);
  assert.equal(comparison.advantage, Infinity);
});

test('compareDensity aggregates the same per-row relative scores with original skip rules', () => {
  const { left, right } = adjacentScaleFlows();
  const secondTail = [5e159];
  const samples = [
    { observation: TAIL, weight: 2 },
    { observation: secondTail, weight: 1 },
    { observation: [], weight: 0 },
  ];
  const comparison = compareDensity(left, right, samples);

  assert.equal(comparison.status, 'recovered');
  assert.equal(comparison.recovered, true);
  assert.ok(Number.isFinite(comparison.advantage));
  assert.ok(comparison.advantage < 0);
  assert.equal(comparison.rows.length, 3);
  assert.equal(comparison.rows[2].skipped, true);

  const expected = (
    2 * relativeScore(left, right, TAIL) +
    1 * relativeScore(left, right, secondTail)
  ) / 3;
  assert.ok(Math.abs(comparison.advantage - expected) <= 1e-12 * Math.max(1, Math.abs(expected)));
  assert.ok(Math.abs(comparison.relative.mean - expected) <= 1e-12 * Math.max(1, Math.abs(expected)));
  comparison.rows.slice(0, 2).forEach((row) => {
    assert.equal(row.difference, relativeScore(left, right, row.observation));
  });

  assert.throws(() => compareDensity(left, right, [{ observation: TAIL, weight: 0 }]), RangeError);
  assert.throws(() => weightedLikelihood(left, [{ observation: TAIL, weight: 0 }]), RangeError);
  assert.throws(() => compareDensity(left, right, [{ observation: TAIL, weight: -1 }]), RangeError);
  assert.throws(() => compareDensity(left, right, [{ observation: TAIL, weight: Number.NaN }]), RangeError);
});

test('dimension mismatches are rejected by the new query and comparison', () => {
  const one = createFlow({ dimension: 1, layers: [] });
  const two = createFlow({ dimension: 2, layers: [] });
  assert.throws(() => relativeScore(one, two, [1]), RangeError);
  assert.throws(() => compareObservation(one, two, [1]), RangeError);
  assert.throws(() => compareDensity(one, two, [{ observation: [1], weight: 1 }]), RangeError);
});

test('multi-dimensional tail differences stay sign-symmetric', () => {
  const left = createFlow({ dimension: 2, layers: [{ kind: 'affine', scales: [1, 1], offsets: [0, 0] }] });
  const right = createFlow({ dimension: 2, layers: [{ kind: 'affine', scales: [1 + Number.EPSILON, 1 - Number.EPSILON], offsets: [0, 0] }] });
  const observation = [1e160, -1e160];
  const delta = relativeScore(left, right, observation);
  assert.ok(Number.isFinite(delta));
  assert.notEqual(delta, 0);
  assert.equal(relativeScore(right, left, observation), -delta);
});

test('spline tail flows expose coordinate/Jacobian evidence and recover a finite gap', () => {
  const tailSpline = (slope) => createFlow({ dimension: 1, layers: [{ kind: 'marginal', splines: [{
    x: [-2, 2], y: [-3, 3], derivatives: [slope, slope], tails: { left: slope, right: slope },
  }] }] });
  const gentle = tailSpline(1);
  const steepish = tailSpline(1 + Number.EPSILON);
  const observation = [1e155];
  assert.equal(gentle.score(observation).logDensity, -Infinity);
  assert.equal(steepish.score(observation).logDensity, -Infinity);

  const delta = relativeScore(gentle, steepish, observation);
  const reference = independentFactoredDelta(gentle, steepish, observation);
  assert.ok(Number.isFinite(delta), `spline tail delta ${delta}`);
  assert.ok(delta < 0);
  assert.ok(Math.abs(delta - reference) <= 1e-10 * Math.max(1, Math.abs(reference)));
  assert.equal(relativeScore(steepish, gentle, observation), -delta);

  const comparison = compareDensity(gentle, steepish, [{ observation, weight: 1 }]);
  assert.equal(comparison.ok, true);
  assert.ok(Math.abs(comparison.advantage - delta) <= 1e-12 * Math.max(1, Math.abs(delta)));

  // Flow instances expose the resolved base and method-style queries.
  assert.deepEqual(gentle.base.mean, [0]);
  assert.deepEqual(gentle.base.std, [1]);
  assert.equal(typeof gentle.relativeScore, 'function');
  assert.equal(gentle.relativeScore(steepish, observation), delta);
  assert.equal(gentle.compareObservation(steepish, observation).difference, delta);
});

test('mixture validation still rejects non-positive weights and bad components', () => {
  const flow = createFlow({ dimension: 1, layers: [] });
  assert.throws(() => mixture([{ weight: 0, flow }]), RangeError);
  assert.throws(() => mixture([{ weight: -2, flow }]), RangeError);
  assert.throws(() => mixture([{ weight: 1, flow: {} }]), RangeError);
  assert.throws(() => mixture([]), RangeError);
});

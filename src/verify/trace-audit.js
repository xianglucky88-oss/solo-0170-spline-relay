import { point } from '../flow/point.js';

function maxCoordinateError(actual, expected) {
  let error = 0;
  for (let i = 0; i < actual.length; i++) {
    const diff = Math.abs(actual[i] - expected[i]);
    if (Number.isFinite(diff)) error = Math.max(error, diff);
  }
  return error;
}

// A single-layer reference may be a raw compiled transform
// `(stage, direction) => ({ output, logDet })` or a one-layer `createFlow`
// object exposing `forward(stage)` / `inverse(stage)`.
function runReference(reference, stage, direction) {
  if (typeof reference === 'function') return reference(stage, direction);
  if (reference && typeof reference[direction] === 'function') return reference[direction](stage);
  if (reference && typeof reference.forward === 'function') {
    return direction === 'forward' ? reference.forward(stage) : reference.inverse(stage);
  }
  throw new RangeError('Unsupported single-layer reference');
}

// Cross-check a traced whole-flow report against independent single-layer
// references.
//
// `report` is the object returned by `flow.forward(input, true)` or
// `flow.inverse(input, true)`; its `trace` rows are already stored in the
// order the layers executed (forward: layer indices 0..n-1, inverse: n-1..0).
// `references` is an array indexed by layer config index; each entry is a
// standalone layer transform `(stage, direction) => { output, logDet }`, such
// as one compiled via compileLayer from the same layer configuration.
//
// The audit replays the execution chain from the original input, compares each
// row's post-layer coordinates and per-layer log increment with the standalone
// execution, and reports the FIRST deviating position in execution order.
export function auditTraceReport({
  input,
  report,
  references,
  direction,
  coordinateTolerance = 1e-9,
  logTolerance = 1e-9,
}) {
  if (!report || !Array.isArray(report.trace)) throw new RangeError('A traced flow report is required');
  const dir = direction ?? (report.direction ?? 'forward');
  if (dir !== 'forward' && dir !== 'inverse') throw new RangeError('Invalid trace direction');
  if (!Array.isArray(references)) throw new RangeError('Single-layer references must be an array');

  const dimension = input.length;
  let stage = [...point(input, dimension)];
  const layers = [];
  let firstDeviation = null;
  let referenceTotalLogDet = 0;

  for (let position = 0; position < report.trace.length; position++) {
    const row = report.trace[position];
    const reference = references[row.index];
    const check = {
      position,
      index: row.index,
      direction: dir,
      ok: false,
      pointError: null,
      logDetError: null,
      reason: null,
    };

    const hasReference = typeof reference === 'function' ||
      (reference && (typeof reference[dir] === 'function' || typeof reference.forward === 'function'));
    if (!hasReference) {
      check.reason = `No standalone reference for layer index ${row.index}`;
      if (!firstDeviation) {
        firstDeviation = { position, index: row.index, field: 'reference', reason: check.reason };
      }
      layers.push(check);
      stage = [...row.point];
      continue;
    }

    const expected = runReference(reference, stage, dir);
    const expectedPoint = point(expected.output, dimension);
    const pointError = maxCoordinateError(row.point, expectedPoint);
    const logDetError = Math.abs(row.increment - expected.logDet);
    const pointOk = pointError <= coordinateTolerance;
    const logOk = Number.isFinite(logDetError) && logDetError <= logTolerance;
    check.pointError = pointError;
    check.logDetError = logDetError;
    check.expectedPoint = expectedPoint;
    check.expectedLogDet = expected.logDet;
    check.ok = pointOk && logOk;
    if (check.ok) referenceTotalLogDet += expected.logDet;

    if (!check.ok && !firstDeviation) {
      firstDeviation = {
        position,
        index: row.index,
        field: !pointOk && !logOk ? 'both' : !pointOk ? 'point' : 'logDet',
        reason: !pointOk
          ? `Layer ${row.index} coordinates differ from its standalone execution by ${pointError}`
          : `Layer ${row.index} log increment differs by ${logDetError}`,
        pointError,
        logDetError,
        actualPoint: [...row.point],
        expectedPoint: [...expectedPoint],
        actualLogDet: row.increment,
        expectedLogDet: expected.logDet,
        coordinateTolerance,
        logTolerance,
      };
    }

    // Continue the chain from the traced (whole-flow) intermediate so later
    // rows are compared at exactly the stage the whole flow used.
    stage = [...row.point];
    layers.push(check);
  }

  return {
    ok: firstDeviation === null,
    direction: dir,
    firstDeviation,
    layers,
    totalLogDet: report.logDet,
    referenceTotalLogDet,
    totalLogDetError: Math.abs(report.logDet - referenceTotalLogDet),
  };
}

// Run a flow with tracing and immediately audit it against references.
export function compareTrace(flow, input, references, options = {}) {
  const direction = options.direction ?? 'forward';
  const report = flow[direction](input, true);
  return auditTraceReport({ input, report, references, direction, ...options });
}

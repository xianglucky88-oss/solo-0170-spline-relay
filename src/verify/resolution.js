// Floating-point neighbour and resolution helpers for independent finite
// difference audits.  All bit manipulation stays inside this module so the
// public verification surface only deals with plain numbers and reports.

const buffer = new ArrayBuffer(8);
const dataView = new DataView(buffer);

function bitsOf(value) {
  dataView.setFloat64(0, value, true);
  return dataView.getBigUint64(0, true);
}

function valueOfBits(bits) {
  dataView.setBigUint64(0, bits, true);
  return dataView.getFloat64(0, true);
}

// Smallest positive float at the magnitude of x (the spacing of doubles near
// x); returns Number.MIN_VALUE for zero/subnormal arguments.
export function ulpOf(x) {
  if (!Number.isFinite(x)) return NaN;
  if (x === 0) return Number.MIN_VALUE;
  const exponent = Math.floor(Math.log2(Math.abs(x)));
  return Math.pow(2, exponent - 52);
}

// Exact next representable double above/below x (IEEE-754 ordered bit walk).
export function nextUp(x) {
  if (Number.isNaN(x)) return NaN;
  if (x === Infinity) return Infinity;
  if (x === -Infinity) return -Number.MAX_VALUE;
  if (x === 0) return Number.MIN_VALUE; // covers +0 and -0
  const bits = bitsOf(x);
  return valueOfBits(x > 0 ? bits + 1n : bits - 1n);
}

export function nextDown(x) {
  if (Number.isNaN(x)) return NaN;
  if (x === -Infinity) return -Infinity;
  if (x === Infinity) return Number.MAX_VALUE;
  if (x === 0) return -Number.MIN_VALUE;
  const bits = bitsOf(x);
  return valueOfBits(x > 0 ? bits - 1n : bits + 1n);
}

// A central difference numerator is only trustworthy once the output change
// spans several output ulps; below this the subtraction is rounding noise.
export const SIGNAL_ULP_FLOOR = 16;

export function finiteStepAt(x, step) {
  if (!(step > 0 && Number.isFinite(step))) throw new RangeError('Invalid finite difference step');
  return step * Math.max(1, Math.abs(x));
}

function probeColumn(flow, input, coordinate, plusValue, minusValue) {
  const plus = [...input];
  const minus = [...input];
  plus[coordinate] = plusValue;
  minus[coordinate] = minusValue;
  const upper = flow.forward(plus).output;
  const lower = flow.forward(minus).output;
  return upper.map((upperRow, row) => {
    const lowerRow = lower[row];
    const delta = upperRow - lowerRow;
    const scale = Math.max(ulpOf(upperRow), ulpOf(lowerRow), Number.MIN_VALUE);
    return { row, delta, outputUlp: scale, signalUlps: Math.abs(delta) / scale };
  });
}

// Assess one perturbed input coordinate.  The verdict is derived solely from
// the finite-difference probes (never from the analytic Jacobian), so it can
// independently decide whether the local rate is observable at this scale.
export function assessCoordinateResolution(flow, input, coordinate, step) {
  const x = input[coordinate];
  const h = finiteStepAt(x, step);
  const plusValue = x + h;
  const minusValue = x - h;
  const inputMoved = plusValue !== x && minusValue !== x &&
    Number.isFinite(plusValue) && Number.isFinite(minusValue);

  const rows = probeColumn(flow, input, coordinate, plusValue, minusValue);
  const finiteRows = rows.filter((row) => Number.isFinite(row.delta));
  let bestSignal = 0;
  let bestRow = -1;
  for (const row of finiteRows) {
    if (row.signalUlps > bestSignal) {
      bestSignal = row.signalUlps;
      bestRow = row.row;
    }
  }

  // Finest available local comparison: one float neighbour on each side.
  const up = nextUp(x);
  const down = nextDown(x);
  let neighborProbe = null;
  if (Number.isFinite(up) && Number.isFinite(down) && up !== x && down !== x) {
    const neighborRows = probeColumn(flow, input, coordinate, up, down);
    const neighborBest = neighborRows.reduce((best, row) => Math.max(best, row.signalUlps), 0);
    neighborProbe = {
      up, down,
      moved: true,
      bestSignalUlps: neighborBest,
      reliable: neighborBest >= SIGNAL_ULP_FLOOR,
    };
  } else {
    neighborProbe = { up, down, moved: false, bestSignalUlps: 0, reliable: false };
  }

  let status;
  let reason;
  if (!inputMoved) {
    status = 'input-neighbor-collapsed';
    reason = `The step h=${h} at x=${x} does not move the coordinate to distinct finite floats`;
  } else if (finiteRows.length === 0) {
    status = 'non-finite-output';
    reason = 'Perturbing the coordinate produced non-finite outputs';
  } else if (bestSignal < SIGNAL_ULP_FLOOR) {
    status = 'output-below-resolution';
    reason = `Output changes stay below ${SIGNAL_ULP_FLOOR} ulps across all rows (largest signal ${bestSignal.toExponential(3)} ulps at row ${bestRow}); the finite-difference rate is rounding-dominated at this input scale`;
  } else {
    status = 'sufficient';
    reason = `Central difference signal reaches ${bestSignal.toExponential(3)} output ulps`;
  }

  return {
    coordinate,
    x,
    step: h,
    inputMoved,
    status,
    sufficient: status === 'sufficient',
    reason,
    bestSignalUlps: bestSignal,
    bestSignalRow: bestRow,
    rows,
    floatNeighbors: neighborProbe,
  };
}

export function jacobianResolution(flow, input, step = 1e-5) {
  if (!Array.isArray(input) || input.length === 0 || input.some((v) => !Number.isFinite(v))) {
    throw new RangeError('Expected a finite point vector');
  }
  const checks = input.map((_, coordinate) => assessCoordinateResolution(flow, input, coordinate, step));
  const insufficient = checks.filter((check) => !check.sufficient).map((check) => check.coordinate);
  return {
    sufficient: insufficient.length === 0,
    // Aliases for callers that read an ok/failed style report.
    ok: insufficient.length === 0,
    reliable: insufficient.length === 0,
    resolved: insufficient.length === 0,
    signalUlpFloor: SIGNAL_ULP_FLOOR,
    checks,
    insufficientCoordinates: insufficient,
    failed: insufficient,
  };
}

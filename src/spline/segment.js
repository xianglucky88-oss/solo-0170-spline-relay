// Build one rational-quadratic segment.
//
// Knots and derivatives are validated upstream as finite strictly-increasing
// nodes and positive finite slopes.  Span disparity must not turn legal data
// into a load failure: the chord secant and the normalized slope ratios are
// additionally carried in log form so queries and Jacobians stay representable
// when the raw quantities overflow or underflow.
export function segment(x, y, slope, i) {
  const x0 = x[i];
  const x1 = x[i + 1];
  const y0 = y[i];
  const y1 = y[i + 1];
  const width = x1 - x0;
  const height = y1 - y0;
  const secant = height / width;
  if (!(width > 0 && Number.isFinite(width)) || !(height > 0 && Number.isFinite(height))) {
    throw new RangeError('Unrepresentable local span');
  }

  const d0 = slope[i];
  const d1 = slope[i + 1];
  if (!(d0 > 0 && Number.isFinite(d0)) || !(d1 > 0 && Number.isFinite(d1))) {
    throw new RangeError('A positive finite slope is required at each knot');
  }

  // Raw normalized ratios for the ordinary fast path; they may be 0 or
  // Infinity for extreme spans, in which case the log-scaled evaluator runs.
  const left = Number.isFinite(secant) && secant > 0 ? d0 / secant : NaN;
  const right = Number.isFinite(secant) && secant > 0 ? d1 / secant : NaN;

  const logWidth = Math.log(width);
  const logHeight = Math.log(height);
  const logSecant = logHeight - logWidth;
  const logLeft = Math.log(d0) + logWidth - logHeight;
  const logRight = Math.log(d1) + logWidth - logHeight;
  if (![logSecant, logLeft, logRight].every(Number.isFinite)) {
    throw new RangeError('Unrepresentable local slope scale');
  }

  return Object.freeze({
    x: x0, y: y0, width, height, secant, left, right,
    logSecant, logLeft, logRight,
  });
}

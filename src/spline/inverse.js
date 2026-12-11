import { ratioAt } from './rational.js';

// Stable closed-form root of the inverse RQS equation.
// For target q the normalized coefficients satisfy
//   a2 t^2 + b2 t - q = 0
// with a2 = 1 - left + q*(left + right - 2) and
//      b2 = left - q*(left + right - 2).
// Coefficients are rescaled before the discriminant so extreme secants do not
// overflow.  Returns NaN when the raw ratios are not representable.
function analyticCandidate(q, bin) {
  const { left: a, right: b } = bin;
  if (!Number.isFinite(a) || !Number.isFinite(b)) return NaN;
  const curvature = a + b - 2;
  if (!Number.isFinite(curvature)) return NaN;
  const a2 = 1 - a + q * curvature;
  const b2 = a - q * curvature;
  const scale = Math.max(Math.abs(a2), Math.abs(b2), q);
  if (!(scale > 0 && Number.isFinite(scale))) return NaN;
  const A = a2 / scale;
  const B = b2 / scale;
  const Q = q / scale;
  const discriminant = B * B + 4 * A * Q;
  if (!Number.isFinite(discriminant)) return NaN;
  const root = Math.sqrt(Math.max(0, discriminant));
  const candidate = b2 >= 0
    ? (2 * Q) / (B + root)
    : (root - B) / (2 * A);
  return Number.isFinite(candidate) ? candidate : NaN;
}

// Bisection fallback on the shared stable evaluator.  It is monotone for a
// genuine bijection and still returns a bounded parameter when floating-point
// output neighbours have collapsed onto one double.
function bisectTarget(q, bin) {
  let low = 0;
  let high = 1;
  for (let step = 0; step < 64; step++) {
    const mid = (low + high) / 2;
    if (ratioAt(mid, bin) < q) low = mid;
    else high = mid;
  }
  return (low + high) / 2;
}

export function invertFraction(target, bin) {
  if (!Number.isFinite(target)) throw new RangeError('Non-finite inverse target');
  const q = target <= 0 ? 0 : target >= 1 ? 1 : target;
  if (q === 0 || q === 1) return q;

  const candidate = analyticCandidate(q, bin);
  if (candidate > 0 && candidate < 1) {
    const residual = Math.abs(ratioAt(candidate, bin) - q);
    // The tight residual check only rejects formula blow-ups; plateau regimes
    // where every interior parameter rounds to the same ratio are reported by
    // the Jacobian resolution audit rather than "fixed" by an invented root.
    if (residual <= 8e-15) return candidate;
  }
  return bisectTarget(q, bin);
}

import { logAdd } from './rational.js';

// Logarithm of the local derivative dy/dx of one segment.
//
// With R(t) the normalized rational map and D its denominator,
//   dR/dt = (b t^2 + 2 t(1-t) + a (1-t)^2) / D^2,
//   dy/dx = secant * dR/dt.
// The direct expression is used on ordinary scales; otherwise every positive
// polynomial sum is evaluated in log space with log-sum-exp so rates far
// outside the double range remain finite and keep their local magnitude.
export function stableLogSlope(t, bin) {
  if (t <= 0) return bin.logSecant + bin.logLeft;
  if (t >= 1) return bin.logSecant + bin.logRight;

  const u = 1 - t;
  const logT = Math.log(t);
  const logU = Math.log(u);

  const logDerivativeNumerator = logAdd(
    logAdd(bin.logRight + 2 * logT, Math.LN2 + logT + logU),
    bin.logLeft + 2 * logU,
  );
  const logDenominator = logAdd(
    logAdd(2 * logT, 2 * logU),
    logAdd(bin.logLeft, bin.logRight) + Math.log(t * u),
  );

  return bin.logSecant + logDerivativeNumerator - 2 * logDenominator;
}

// Backwards-compatible entry point.  On ordinary scales the original direct
// arithmetic (including an optionally supplied denominator) is preserved
// exactly; extreme scales fall back to the log-space evaluation.
export function logSlope(t, bin, denominator) {
  if (Number.isFinite(bin.left) && Number.isFinite(bin.right) && Number.isFinite(bin.secant)) {
    const u = 1 - t;
    const cross = t * u;
    const den = denominator ?? (t * t + u * u + (bin.left + bin.right) * cross);
    const derivative = bin.right * t * t + 2 * t * u + bin.left * u * u;
    const direct = Math.log(bin.secant) + Math.log(derivative) - 2 * Math.log(den);
    if (Number.isFinite(direct)) return direct;
  }
  return stableLogSlope(t, bin);
}

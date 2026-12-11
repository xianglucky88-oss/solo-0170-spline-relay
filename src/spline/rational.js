// Stable evaluation of the bounded rational-quadratic mapping.
//
// The normalized segment map is
//   R(t) = (t^2 + a t(1-t)) / (t^2 + (1-t)^2 + (a + b) t(1-t)),
// where a = d_left / secant and b = d_right / secant are the knot derivatives
// divided by the local chord slope.  When the two spans adjacent to a knot are
// very different these ratios can span hundreds of orders of magnitude, so the
// raw polynomials overflow/underflow and the direct formula either rejects a
// legal segment or collapses distinguishable parameters onto an endpoint.
// The fast path keeps the original arithmetic for ordinary scales; the scaled
// log-sum path stays finite for every legal positive knot/slope combination.

export function logAdd(logA, logB) {
  if (!Number.isFinite(logA)) return logB;
  if (!Number.isFinite(logB)) return logA;
  if (logA < logB) {
    const swap = logA;
    logA = logB;
    logB = swap;
  }
  return logA + Math.log1p(Math.exp(logB - logA));
}

// Original direct evaluation, retained as the exact fast path and for callers
// that already hold a safely-scaled bin.
export function fraction(t, bin) {
  const u = 1 - t;
  const cross = t * u;
  const denominator = t * t + u * u + (bin.left + bin.right) * cross;
  return { ratio: (t * t + bin.left * cross) / denominator, denominator };
}

function directIsSafe(t, bin) {
  const { left: a, right: b } = bin;
  if (![a, b].every((v) => Number.isFinite(v) && v > 0)) return false;
  const sum = a + b;
  if (!Number.isFinite(sum)) return false;
  const u = 1 - t;
  const cross = t * u;
  if (!Number.isFinite(sum * cross) || !Number.isFinite(a * cross) || !Number.isFinite(b * t * t) ||
      !Number.isFinite(a * u * u)) {
    return false;
  }
  return true;
}

// Scale-stable R(t); always returns a number in [0, 1] for t in [0, 1].
export function ratioAt(t, bin) {
  if (!Number.isFinite(t)) throw new RangeError('Non-finite spline parameter');
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  if (directIsSafe(t, bin)) return fraction(t, bin).ratio;

  const u = 1 - t;
  const cross = t * u;
  const { left: a, right: b } = bin;

  // Overflow-safe direct evaluation: add the two cross contributions separately
  // instead of materializing (a + b), which can overflow for the huge ratio
  // pairs produced by highly asymmetric spans.  Every product is at most a/4
  // because cross <= 1/4, so the split sum stays finite for finite ratios.
  if (Number.isFinite(a) && a > 0 && Number.isFinite(b) && b > 0) {
    const crossLeft = a * cross;
    const crossRight = b * cross;
    if (Number.isFinite(crossLeft) && Number.isFinite(crossRight)) {
      const numerator = t * t + crossLeft;
      const denominator = t * t + u * u + crossLeft + crossRight;
      if (Number.isFinite(numerator) && Number.isFinite(denominator) && denominator > 0) {
        const ratio = numerator / denominator;
        if (Number.isFinite(ratio)) return ratio > 1 ? 1 : ratio < 0 ? 0 : ratio;
      }
    }
  }

  // Final scale-invariant path for ratios beyond the double range: log-sum-exp
  // with the largest denominator term as the common scale.
  const logT = Math.log(t);
  const logU = Math.log(u);
  const logCross = Math.log(cross);

  const logDenT2 = 2 * logT;
  const logDenU2 = 2 * logU;
  const logDenCross = logAdd(bin.logLeft, bin.logRight) + logCross;
  const logScale = Math.max(logDenT2, logDenU2, logDenCross);

  const denSum = Math.exp(logDenT2 - logScale)
    + Math.exp(logDenU2 - logScale)
    + Math.exp(logDenCross - logScale);
  const numSum = Math.exp(logDenT2 - logScale)
    + Math.exp(bin.logLeft + logCross - logScale);

  const ratio = numSum / denSum;
  if (!(ratio > 0)) return 0;
  if (ratio >= 1) return 1;
  return ratio;
}

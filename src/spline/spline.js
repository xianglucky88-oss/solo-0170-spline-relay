import { knots } from './knots.js';
import { slopes } from './slopes.js';
import { tail, extrapolate } from './tails.js';
import { containingBin } from './locate.js';
import { segment } from './segment.js';
import { ratioAt } from './rational.js';
import { invertFraction } from './inverse.js';
import { logSlope } from './derivative.js';

// Normalized-target zone within which an inverse query is reconciled to the
// adjacent endpoint knot.  Downstream layers (affine/permutation round-trips
// and coupling shift cancellation) can leave a few ulps of residual at a
// boundary; on a segment whose span contrasts sharply with its neighbour that
// residual would otherwise be routed into a hypersensitive hook and produce a
// spurious, non-cancelling log Jacobian.  Genuine interior targets sit far
// outside this machine-epsilon zone.
const ENDPOINT_RECONCILE = 16 * Number.EPSILON;

export function compileSpline({ x, y, derivatives, tails }) {
  const input = knots(x, 'x');
  const output = knots(y, 'y');
  if (input.length !== output.length) throw new RangeError('Unequal knot counts');
  const ends = tail(tails);
  const gradient = slopes(derivatives, input.length, ends.left, ends.right);
  const bins = input.slice(1).map((_, i) => segment(input, output, gradient, i));

  function evaluate(value, inverse) {
    if (!Number.isFinite(value)) throw new RangeError('Non-finite spline input');
    const axis = inverse ? output : input;
    // Outer linear tails keep the original definition: endpoint knot values
    // are included by the <= / >= branches and extension is C1 with the
    // configured tail slope (which must equal the end knot derivative).
    if (value <= axis[0]) return extrapolate(value, input[0], output[0], ends.left, inverse);
    if (value >= axis.at(-1)) return extrapolate(value, input.at(-1), output.at(-1), ends.right, inverse);
    const bin = bins[containingBin(axis, value)];
    if (inverse) {
      const target = (value - bin.y) / bin.height;
      // Reconcile roundoff residuals sitting on the boundary knots with the
      // same endpoint/tail definition used by the exact knot branches.
      if (bin === bins[0] && target <= ENDPOINT_RECONCILE) {
        return extrapolate(output[0], input[0], output[0], ends.left, true);
      }
      if (bin === bins.at(-1) && target >= 1 - ENDPOINT_RECONCILE) {
        return extrapolate(output.at(-1), input.at(-1), output.at(-1), ends.right, true);
      }
      const t = invertFraction(target, bin);
      const logDet = logSlope(t, bin);
      return { value: bin.x + t * bin.width, logDet: -logDet };
    }
    const t = (value - bin.x) / bin.width;
    const ratio = ratioAt(t, bin);
    const logDet = logSlope(t, bin);
    return { value: bin.y + ratio * bin.height, logDet };
  }
  return Object.freeze({ forward: (value) => evaluate(value, false), inverse: (value) => evaluate(value, true) });
}

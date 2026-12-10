import { knots } from './knots.js';
import { slopes } from './slopes.js';
import { tail, extrapolate } from './tails.js';
import { containingBin } from './locate.js';
import { segment } from './segment.js';
import { fraction } from './rational.js';
import { invertFraction } from './inverse.js';
import { logSlope } from './derivative.js';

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
    if (value <= axis[0]) return extrapolate(value, input[0], output[0], ends.left, inverse);
    if (value >= axis.at(-1)) return extrapolate(value, input.at(-1), output.at(-1), ends.right, inverse);
    const bin = bins[containingBin(axis, value)];
    const t = inverse ? invertFraction((value - bin.y) / bin.height, bin) : (value - bin.x) / bin.width;
    const { ratio, denominator } = fraction(t, bin);
    const logDet = logSlope(t, bin, denominator);
    return inverse ? { value: bin.x + t * bin.width, logDet: -logDet } : { value: bin.y + ratio * bin.height, logDet };
  }
  return Object.freeze({ forward: (value) => evaluate(value, false), inverse: (value) => evaluate(value, true) });
}

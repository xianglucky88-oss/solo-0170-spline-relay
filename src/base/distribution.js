import { point } from '../flow/point.js';
import { normalPair, normalLogDensity } from './normal.js';

export function diagonalNormal(spec, dimension) {
  const mean = [...point(spec?.mean ?? Array(dimension).fill(0), dimension)];
  const std = [...point(spec?.std ?? Array(dimension).fill(1), dimension)];
  if (std.some((n) => n <= 0)) throw new RangeError('Standard deviations must be positive');
  return {
    score(z) {
      return z.reduce((sum, value, i) => sum + normalLogDensity((value - mean[i]) / std[i]) - Math.log(std[i]), 0);
    },
    draw(uniform) {
      const values = [];
      while (values.length < dimension) values.push(...normalPair(uniform));
      return mean.map((value, i) => value + std[i] * values[i]);
    },
  };
}

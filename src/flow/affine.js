import { point } from './point.js';

export function affine({ scales, offsets }, dimension) {
  const scale = [...point(scales, dimension)];
  const offset = [...point(offsets, dimension)];
  if (scale.includes(0)) throw new RangeError('Affine scales must be nonzero');
  const magnitude = scale.reduce((sum, value) => sum + Math.log(Math.abs(value)), 0);
  return (input, direction) => direction === 'forward'
    ? { output: input.map((value, i) => value * scale[i] + offset[i]), logDet: magnitude }
    : { output: input.map((value, i) => (value - offset[i]) / scale[i]), logDet: -magnitude };
}

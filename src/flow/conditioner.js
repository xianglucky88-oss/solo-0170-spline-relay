import { point } from './point.js';

export function boundedShift({ weights, bias = 0, limit = 1 }, size) {
  const vector = [...point(weights, size)];
  if (!Number.isFinite(bias) || !Number.isFinite(limit) || limit < 0) throw new RangeError('Invalid conditioner');
  return (context) => {
    const signal = vector.reduce((sum, w, i) => sum + w * Math.tanh(context[i]), bias);
    if (Number.isNaN(signal)) throw new RangeError('Unrepresentable conditioning signal');
    return limit * Math.tanh(signal);
  };
}

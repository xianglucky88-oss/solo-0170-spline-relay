import { point } from './point.js';

// Compensated (Kahan) accumulation keeps the whole-flow log determinant as the
// faithful net sum of the per-layer increments even when large opposite changes
// cancel down to a small representable remainder.  Trace rows still record the
// raw per-layer increment and the current accumulated total.
function compensatedSum() {
  let sum = 0;
  let correction = 0;
  return {
    add(value) {
      const adjusted = value - correction;
      const next = sum + adjusted;
      correction = (next - sum) - adjusted;
      sum = next;
      return sum;
    },
    value: () => sum,
  };
}

export function traverse(input, dimension, layers, direction, traced) {
  let output = [...point(input, dimension)];
  const accumulator = compensatedSum();
  const trace = [];
  for (let step = 0; step < layers.length; step++) {
    const index = direction === 'forward' ? step : layers.length - 1 - step;
    const result = layers[index](output, direction);
    output = point(result.output, dimension);
    if (!Number.isFinite(result.logDet)) throw new RangeError(`Invalid determinant in layer ${index}`);
    const logDet = accumulator.add(result.logDet);
    if (traced) trace.push({ index, point: [...output], logDet, increment: result.logDet });
  }
  const logDet = accumulator.value();
  return traced ? { output, logDet, trace } : { output, logDet };
}

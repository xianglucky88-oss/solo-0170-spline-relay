import { point } from './point.js';

export function traverse(input, dimension, layers, direction, traced) {
  let output = [...point(input, dimension)];
  let logDet = 0;
  const trace = [];
  for (let step = 0; step < layers.length; step++) {
    const index = direction === 'forward' ? step : layers.length - 1 - step;
    const result = layers[index](output, direction);
    output = point(result.output, dimension);
    if (!Number.isFinite(result.logDet)) throw new RangeError(`Invalid determinant in layer ${index}`);
    logDet += result.logDet;
    if (traced) trace.push({ index, point: [...output], logDet, increment: result.logDet });
  }
  return traced ? { output, logDet, trace } : { output, logDet };
}

import { partition } from './partition.js';
import { boundedShift } from './conditioner.js';
import { compileSpline } from '../spline/spline.js';

export function coupling(dimension, { mask, channels }) {
  const { context, transformed } = partition(mask, dimension);
  if (channels.length !== transformed.length) throw new RangeError('Channel count does not match mask');
  const definitions = channels.map(({ spline, shift }) => ({
    transport: compileSpline(spline), shift: boundedShift(shift, context.length),
  }));
  return (input, direction) => {
    const fixed = context.map((i) => input[i]);
    const output = [...input];
    let logDet = 0;
    for (const [k, coordinate] of transformed.entries()) {
      const channel = definitions[k];
      const shift = channel.shift(fixed);
      const result = direction === 'forward'
        ? channel.transport.forward(input[coordinate])
        : channel.transport.inverse(input[coordinate] - shift);
      output[coordinate] = direction === 'forward' ? result.value + shift : result.value;
      logDet += result.logDet;
    }
    return { output, logDet };
  };
}

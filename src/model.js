import { compileLayer } from './flow/layers.js';
import { traverse } from './flow/traverse.js';
import { diagonalNormal } from './base/distribution.js';
import { scoreObservation } from './density/score.js';
import { drawObservations } from './density/sample.js';

export function createFlow({ dimension, layers, base }) {
  if (!Number.isInteger(dimension) || dimension < 1 || dimension > 128 || !Array.isArray(layers) || layers.length > 128) {
    throw new RangeError('Invalid flow shape');
  }
  const distribution = diagonalNormal(base, dimension);
  const compiled = layers.map((config) => compileLayer(config, dimension));
  const forward = (input, traced = false) => traverse(input, dimension, compiled, 'forward', traced);
  const inverse = (input, traced = false) => traverse(input, dimension, compiled, 'inverse', traced);
  return Object.freeze({ dimension, forward, inverse,
    score: (observation) => scoreObservation(inverse, distribution, observation),
    sample: (count, seed) => drawObservations(forward, distribution, count, seed),
  });
}

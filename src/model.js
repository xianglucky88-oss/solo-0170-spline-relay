import { compileLayer } from './flow/layers.js';
import { traverse } from './flow/traverse.js';
import { diagonalNormal } from './base/distribution.js';
import { scoreObservation } from './density/score.js';
import { drawObservations } from './density/sample.js';
import { relativeScore, compareObservation } from './density/relative.js';

export function createFlow({ dimension, layers, base }) {
  if (!Number.isInteger(dimension) || dimension < 1 || dimension > 128 || !Array.isArray(layers) || layers.length > 128) {
    throw new RangeError('Invalid flow shape');
  }
  const distribution = diagonalNormal(base, dimension);
  const compiled = layers.map((config) => compileLayer(config, dimension));
  const forward = (input, traced = false) => traverse(input, dimension, compiled, 'forward', traced);
  const inverse = (input, traced = false) => traverse(input, dimension, compiled, 'inverse', traced);
  const flow = {
    dimension,
    // Resolved base distribution (mean/std) so stable relative scoring can
    // rebuild Gaussian terms from inverse coordinates.
    base: distribution,
    // Compiled layer transforms in config order; each has the signature
    // (stage, direction) => { output, logDet }.
    layers: compiled,
    forward,
    inverse,
    score: (observation) => scoreObservation(inverse, distribution, observation),
    sample: (count, seed) => drawObservations(forward, distribution, count, seed),
    // Convenience per-observation relative queries against another flow.
    relativeScore: (other, observation) => relativeScore(flow, other, observation),
    compareObservation: (other, observation) => compareObservation(flow, other, observation),
  };
  return Object.freeze(flow);
}

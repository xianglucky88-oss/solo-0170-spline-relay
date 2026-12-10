import { affine } from './affine.js';
import { coupling } from './coupling.js';
import { marginal } from './marginal.js';
import { permutation } from './permutation.js';

export function compileLayer(config, dimension) {
  const transform = {
    affine: () => affine(config, dimension),
    coupling: () => coupling(dimension, config),
    marginal: () => marginal(config.splines, dimension),
    permutation: () => permutation(config.order, dimension),
  };
  if (!Object.hasOwn(transform, config.kind)) throw new RangeError('Unknown layer type');
  return transform[config.kind]();
}

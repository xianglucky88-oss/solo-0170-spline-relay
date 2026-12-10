import { seededUniform } from '../base/seed.js';

export function drawObservations(forward, base, count, seed) {
  if (!Number.isInteger(count) || count < 0 || count > 100000) throw new RangeError('Invalid draw count');
  const uniform = seededUniform(seed);
  return Array.from({ length: count }, () => {
    const latent = base.draw(uniform);
    const { output, logDet } = forward(latent);
    return { observation: output, latent, forwardLogDet: logDet, logDensity: base.score(latent) - logDet };
  });
}

import { weightedLikelihood } from './weighted.js';

export function compareDensity(contender, reference, samples) {
  if (contender.dimension !== reference.dimension) throw new RangeError('Dimension mismatch');
  const rows = [...samples];
  const candidate = weightedLikelihood(contender, rows);
  const baseline = weightedLikelihood(reference, rows);
  return { candidate, baseline, advantage: candidate.mean - baseline.mean };
}

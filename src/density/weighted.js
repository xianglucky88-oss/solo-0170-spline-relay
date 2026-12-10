export function weightedLikelihood(flow, samples) {
  let total = 0;
  let weightSum = 0;
  for (const { observation, weight = 1 } of samples) {
    if (!Number.isFinite(weight) || weight < 0) throw new RangeError('Invalid sample weight');
    if (weight === 0) continue;
    total += weight * flow.score(observation).logDensity;
    weightSum += weight;
  }
  if (!(weightSum > 0 && Number.isFinite(weightSum))) throw new RangeError('Unusable positive sample weight');
  return { total, weight: weightSum, mean: total / weightSum };
}

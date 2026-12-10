export function scoreObservation(inverse, base, observation) {
  const { output: latent, logDet } = inverse(observation);
  const baseLogDensity = base.score(latent);
  return { latent, inverseLogDet: logDet, baseLogDensity, logDensity: baseLogDensity + logDet };
}

export function scoreObservation(inverse, base, observation) {
  const { output: latent, logDet } = inverse(observation);
  const baseLogDensity = base.score(latent);
  return { latent, inverseLogDet: logDet, baseLogDensity, logDensity: baseLogDensity + logDet };
}

// Stable per-observation relative scoring between two density sources,
// re-exported here for callers that import the scoring module directly.
export {
  relativeScore,
  compareObservation,
  evaluateRelative,
  scoreDifference,
} from './relative.js';

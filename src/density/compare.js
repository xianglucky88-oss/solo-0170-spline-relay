import { weightedLikelihood } from './weighted.js';
import { evaluateRelative } from './relative.js';

export {
  evaluateRelative,
  relativeScore,
  compareObservation,
  compareScores,
  scoreDifference,
} from './relative.js';

export function compareDensity(contender, reference, samples) {
  if (contender.dimension !== reference.dimension) throw new RangeError('Dimension mismatch');
  const rows = [...samples];

  // Original aggregate interface: raw reported log densities, zero-weight
  // skipping and the all-zero-weight rejection live in weightedLikelihood and
  // keep their exact semantics.
  const candidate = weightedLikelihood(contender, rows);
  const baseline = weightedLikelihood(reference, rows);

  const auditRows = [];
  const issues = [];
  let resolvedSum = 0;
  let resolvedWeight = 0;
  let activeWeight = 0;
  let infiniteSign = 0;
  let conflictingInfinite = false;

  rows.forEach((sample, index) => {
    const weight = sample.weight ?? 1;
    if (weight === 0) {
      auditRows.push({ index, weight, skipped: true, difference: null, status: 'skipped' });
      return;
    }
    activeWeight += weight;

    const report = evaluateRelative(contender, reference, sample.observation);
    const row = {
      index,
      weight,
      observation: sample.observation,
      difference: report.difference,
      delta: report.delta,
      basis: report.basis,
      status: report.status,
      determinable: report.determinable,
      winner: report.winner,
      sign: report.sign,
      rawContenderLogDensity: report.left.logDensity,
      rawReferenceLogDensity: report.right.logDensity,
      reason: report.reason,
    };
    auditRows.push(row);

    const difference = report.difference;
    if (Number.isFinite(difference)) {
      resolvedSum += weight * difference;
      resolvedWeight += weight;
    } else if (difference === Infinity || difference === -Infinity) {
      const sign = difference > 0 ? 1 : -1;
      if (infiniteSign === 0) infiniteSign = sign;
      else if (infiniteSign !== sign) conflictingInfinite = true;
      resolvedSum += weight * difference;
      resolvedWeight += weight;
    } else {
      issues.push({ index, reason: report.undetermined?.reason ?? report.reason ?? 'Relative score is not determinable' });
    }
  });

  const rawAdvantage = candidate.mean - baseline.mean;
  const rawUsable = Number.isFinite(candidate.mean) && Number.isFinite(baseline.mean);
  const relativeMean = resolvedWeight > 0 ? resolvedSum / resolvedWeight : null;
  const fullyDeterminable = issues.length === 0 && !conflictingInfinite;

  let advantage;
  let status;
  let undetermined = null;

  if (fullyDeterminable && rawUsable) {
    // Ordinary batch: keep the original paired means difference exactly.
    advantage = rawAdvantage;
    status = 'ok';
  } else if (fullyDeterminable) {
    // Tail-poisoned raw means but the paired coordinate/score differences are
    // recoverable for every active row.
    advantage = relativeMean;
    status = 'recovered';
  } else {
    advantage = NaN;
    status = 'undetermined';
    const reasons = [];
    if (issues.length > 0) {
      reasons.push(`row(s) ${issues.map((issue) => `#${issue.index} (${issue.reason})`).join('; ')} only return non-finite scores and cannot be distinguished`);
    }
    if (conflictingInfinite) {
      reasons.push('recoverable row differences point in conflicting beyond-range directions, so their weighted sum is not representable');
    }
    undetermined = {
      conclusion: 'weighted-mean-log-likelihood-advantage',
      reason: reasons.join('; '),
      rows: issues.map((issue) => issue.index),
      issues,
    };
  }

  return {
    candidate,
    baseline,
    // Weighted mean log-likelihood difference contender minus reference.
    // For ordinary batches this equals candidate.mean - baseline.mean; for
    // tail batches it is rebuilt from per-observation relative scores.
    advantage,
    status,
    ok: status !== 'undetermined',
    determinable: status !== 'undetermined',
    resolved: status !== 'undetermined',
    indeterminate: status === 'undetermined',
    recovered: status === 'recovered',
    // Per-row audit trail; each `difference` is exactly the value returned by
    // relativeScore(contender, reference, observation) for that row.
    rows: auditRows,
    relative: {
      total: resolvedSum,
      weight: resolvedWeight,
      activeWeight,
      mean: relativeMean,
      allRowsDeterminable: fullyDeterminable,
    },
    undetermined,
    unresolved: undetermined,
    warnings: status === 'recovered'
      ? ['Raw component means overflowed to -Infinity/NaN; advantage was recovered from paired per-observation scores']
      : [],
  };
}

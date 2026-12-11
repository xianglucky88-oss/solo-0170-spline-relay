// Per-observation relative log-score between two density sources.
//
// A library-built flow (the object returned by createFlow) scores an
// observation through the change-of-variables formula
//
//   log p(x) = sum_i [-0.5 * q_i^2 - 0.5*log(2*pi) - log sigma_i] + logDet
//
// where z = flow.inverse(x).output are the inverse-transform coordinates,
// q_i = (z_i - mean_i) / sigma_i and logDet is the inverse log Jacobian.
//
// For tail observations the raw quadratic product z*z can overflow to
// Infinity, so flow.score(x).logDensity becomes -Infinity for every model
// even when the difference between two models is still a finite, representable
// number.  This module evaluates the paired quadratic difference in factored
// form
//
//   -0.5 * (qA^2 - qB^2) = -0.5 * (qA - qB) * (qA + qB)
//
// with exponent-safe multiplication, and never subtracts two already
// overflowed absolute log densities.  The same report drives the mixture
// recovery and the pairwise comparison so per-row queries reconcile with
// the aggregated results.

function exponentParts(value) {
  if (value === 0) return [0, 0];
  const exponent = Math.floor(Math.log2(Math.abs(value))) + 1;
  return [value / 2 ** exponent, exponent];
}

// Multiply factors while splitting each float into mantissa and binary
// exponent, returning the normalized pair (m, e) with value = m * 2^e and
// m in [0.5, 1).  Sign is carried by the mantissa.
export function productParts(factors) {
  let mantissa = 1;
  let exponent = 0;
  let overflowSign = 0;
  for (const factor of factors) {
    if (Number.isNaN(factor)) return { nan: true };
    if (factor === 0) return { mantissa: 0, exponent: 0 };
    if (!Number.isFinite(factor)) {
      overflowSign = factor > 0 ? 1 : -1;
      continue;
    }
    const [mant, exp] = exponentParts(factor);
    mantissa *= mant;
    exponent += exp;
    while (Math.abs(mantissa) >= 1) {
      mantissa /= 2;
      exponent += 1;
    }
    while (mantissa !== 0 && Math.abs(mantissa) < 0.5) {
      mantissa *= 2;
      exponent -= 1;
    }
  }
  if (overflowSign !== 0) return { infinite: overflowSign };
  return { mantissa, exponent };
}

// Multiply factors and materialize a float.  A product whose mathematical
// value stays inside the float range is returned as a finite number even if a
// naive left-to-right multiplication would have overflowed an intermediate
// factor product.
export function stableProduct(factors) {
  const parts = productParts(factors);
  if (parts.nan) return NaN;
  if (parts.infinite) return parts.infinite > 0 ? Infinity : -Infinity;
  return parts.mantissa * 2 ** parts.exponent;
}

// Sum terms that may live at wildly different binary exponents (per-coordinate
// quadratic differences in a tail batch) without letting an intermediate
// overflow or an Inf + (-Inf) swallow a representable aggregate.  Terms are
// folded onto the largest exponent seen; same-scale cancellation still happens
// in the scaled mantissa sum, preserving the distinguishable residual.
function createScaledSum() {
  const terms = [];
  let maxExponent = -Infinity;
  let infiniteSign = 0;
  let nan = false;
  return {
    addParts(mantissa, exponent) {
      terms.push({ mantissa, exponent });
      if (exponent > maxExponent) maxExponent = exponent;
    },
    addValue(value) {
      if (Number.isNaN(value)) { nan = true; return; }
      if (value === 0) return;
      if (!Number.isFinite(value)) {
        const sign = value > 0 ? 1 : -1;
        if (infiniteSign === 0) infiniteSign = sign;
        else if (infiniteSign !== sign) nan = true;
        return;
      }
      const [mantissa, exponent] = exponentParts(value);
      this.addParts(mantissa, exponent);
    },
    result() {
      if (nan) return NaN;
      if (infiniteSign !== 0) return infiniteSign > 0 ? Infinity : -Infinity;
      if (terms.length === 0 || maxExponent === -Infinity) return 0;
      let scaled = 0;
      for (const { mantissa, exponent } of terms) {
        scaled += mantissa * 2 ** (exponent - maxExponent);
      }
      if (scaled === 0) return 0;
      const [mantissa, exponent] = exponentParts(scaled);
      return mantissa * 2 ** (exponent + maxExponent);
    },
  };
}

// A flow created by createFlow carries its resolved base parameters and the
// full inverse chain (plus score results that expose latent coordinates and
// the inverse log determinant).  Duck-typing keeps arbitrary custom scorers on
// the reported-log-density path.
export function isLibraryFlow(source) {
  return source !== null && typeof source === 'object' &&
    typeof source.score === 'function' && typeof source.inverse === 'function' &&
    source.base !== null && typeof source.base === 'object' &&
    Array.isArray(source.base.mean) && Array.isArray(source.base.std) &&
    source.base.mean.length === source.base.std.length;
}

function describeSide(source, scored, library) {
  const side = {
    kind: library ? 'flow' : 'scorer',
    dimension: source === null || source === undefined ? null : source.dimension,
    logDensity: scored !== null && typeof scored?.logDensity === 'number' ? scored.logDensity : null,
  };
  if (library) {
    side.latent = Array.isArray(scored?.latent) ? [...scored.latent] : null;
    side.inverseLogDet = Number.isFinite(scored?.inverseLogDet) ? scored.inverseLogDet : null;
    side.baseMean = [...source.base.mean];
    side.baseStd = [...source.base.std];
  }
  return side;
}

// delta = log p(left)(x) - log p(right)(x), rebuilt from inverse coordinates
// and log Jacobians.  Returns { delta, ...breakdown } or { delta: NaN, reason }.
function libraryRelativeDelta(leftFlow, leftScored, rightFlow, rightScored) {
  const za = leftScored?.latent;
  const zb = rightScored?.latent;
  const meanA = leftFlow.base.mean;
  const stdA = leftFlow.base.std;
  const meanB = rightFlow.base.mean;
  const stdB = rightFlow.base.std;
  if (!Array.isArray(za) || !Array.isArray(zb) || za.length === 0 || za.length !== zb.length) {
    return { delta: NaN, reason: 'Inverse transform did not return aligned coordinates' };
  }
  if (!Number.isFinite(leftScored?.inverseLogDet) || !Number.isFinite(rightScored?.inverseLogDet)) {
    return { delta: NaN, reason: 'Inverse log Jacobian is not available' };
  }

  const sum = createScaledSum();
  for (let i = 0; i < za.length; i++) {
    const qa = (za[i] - meanA[i]) / stdA[i];
    const qb = (zb[i] - meanB[i]) / stdB[i];
    if (!Number.isFinite(qa) || !Number.isFinite(qb)) {
      return { delta: NaN, reason: `Standardized coordinate ${i} is non-finite` };
    }
    // Factored difference preserves the coordinate-level gap (the subtraction
    // qa - qb is exact for adjacent floats) instead of squaring two huge values.
    const parts = productParts([qa - qb, qa + qb, -0.5]);
    if (parts.nan) {
      return { delta: NaN, reason: `Quadratic density difference at coordinate ${i} is not resolvable` };
    }
    if (parts.infinite) {
      sum.addValue(parts.infinite > 0 ? Infinity : -Infinity);
    } else {
      sum.addParts(parts.mantissa, parts.exponent);
    }
  }

  // -sum log sigma terms; the constant -0.5*d*log(2*pi) cancels because the
  // two sources score the same dimensional observation.
  const normalization =
    stdA.reduce((total, sigma) => total - Math.log(sigma), 0) -
    stdB.reduce((total, sigma) => total - Math.log(sigma), 0);
  const jacobian = leftScored.inverseLogDet - rightScored.inverseLogDet;
  sum.addValue(normalization);
  sum.addValue(jacobian);
  const delta = sum.result();
  if (Number.isNaN(delta)) {
    return { delta: NaN, reason: 'Coordinate density differences conflict beyond the representable range' };
  }
  return { delta, normalization, jacobian };
}

function attachCoercion(report, delta) {
  // Let report holders use the value in arithmetic / loose comparisons while
  // keeping the hook non-enumerable so report shape comparisons stay clean.
  Object.defineProperty(report, 'valueOf', { value: () => delta, configurable: true });
  return report;
}

function withVerdict(report, delta) {
  if (Number.isNaN(delta)) {
    const verdict = {
      conclusion: 'relative-score',
      reason: report.reason ?? 'The available log scores are insufficient to distinguish the two sources',
      leftLogDensity: report.left?.logDensity ?? null,
      rightLogDensity: report.right?.logDensity ?? null,
    };
    return attachCoercion({
      ...report,
      status: 'undetermined',
      ok: false,
      determinable: false,
      resolved: false,
      indeterminate: true,
      basis: report.basis ?? 'unavailable',
      difference: NaN,
      delta: NaN,
      score: NaN,
      relativeScore: NaN,
      advantage: NaN,
      sign: 0,
      winner: 'undetermined',
      reason: verdict.reason,
      undetermined: verdict,
      unresolved: verdict,
    }, NaN);
  }
  const sign = delta > 0 ? 1 : delta < 0 ? -1 : 0;
  const winner = sign > 0 ? 'left' : sign < 0 ? 'right' : 'tie';
  return attachCoercion({
    ...report,
    status: 'resolved',
    ok: true,
    determinable: true,
    resolved: true,
    indeterminate: false,
    difference: delta,
    delta,
    score: delta,
    relativeScore: delta,
    advantage: delta,
    sign,
    winner,
    reason: null,
    undetermined: null,
    unresolved: null,
  }, delta);
}

// Compare two score-capable sources on ONE observation.  The returned report
// carries the numeric `difference` (left minus right) together with the
// evidence used and an explicit `undetermined` verdict when the inputs only
// provide -Infinity and cannot distinguish the pair.
export function evaluateRelative(left, right, observation) {
  if (left === null || left === undefined || typeof left.score !== 'function' ||
      right === null || right === undefined || typeof right.score !== 'function') {
    throw new RangeError('Relative score requires two score-capable density sources');
  }
  if (left.dimension !== right.dimension) throw new RangeError('Dimension mismatch');

  const leftScored = left.score(observation);
  const rightScored = right.score(observation);
  const leftLibrary = isLibraryFlow(left);
  const rightLibrary = isLibraryFlow(right);

  const report = {
    observation,
    basis: 'unavailable',
    left: describeSide(left, leftScored, leftLibrary),
    right: describeSide(right, rightScored, rightLibrary),
  };

  if (leftLibrary && rightLibrary) {
    const resolved = libraryRelativeDelta(left, leftScored, right, rightScored);
    if (!Number.isNaN(resolved.delta)) {
      return withVerdict({
        ...report,
        basis: 'inverse-coordinates',
        inverse: {
          left: { latent: report.left.latent, logDet: report.left.inverseLogDet },
          right: { latent: report.right.latent, logDet: report.right.inverseLogDet },
          normalization: resolved.normalization,
          jacobian: resolved.jacobian,
        },
      }, resolved.delta);
    }
    // Coordinate path unusable; fall through to whatever reported scores say.
    report.reason = resolved.reason;
  }

  const rawLeft = leftScored?.logDensity;
  const rawRight = rightScored?.logDensity;
  const leftFinite = typeof rawLeft === 'number' && Number.isFinite(rawLeft);
  const rightFinite = typeof rawRight === 'number' && Number.isFinite(rawRight);

  if (leftFinite && rightFinite) {
    return withVerdict({ ...report, basis: 'finite-log-scores' }, rawLeft - rawRight);
  }
  if (leftFinite && rawRight === -Infinity) {
    return withVerdict({ ...report, basis: 'reported-log-density' }, Infinity);
  }
  if (rightFinite && rawLeft === -Infinity) {
    return withVerdict({ ...report, basis: 'reported-log-density' }, -Infinity);
  }

  const missing = [];
  if (!leftFinite) missing.push(`left reports ${String(rawLeft)}`);
  if (!rightFinite) missing.push(`right reports ${String(rawRight)}`);
  return withVerdict({
    ...report,
    basis: 'unavailable',
    reason: `Only non-finite log scores are available (${missing.join('; ')}); no usable inverse-coordinate evidence to compare them`,
  }, NaN);
}

// Numeric query: log p(left)(x) - log p(right)(x).  Returns NaN when the pair
// is genuinely not distinguishable from the available evidence; callers that
// need the verdict and audit trail should use compareObservation.
export function relativeScore(left, right, observation) {
  return evaluateRelative(left, right, observation).difference;
}

// Report-style entry points (parallel to compareDensity): each returns the
// full verdict object whose `difference`/`delta`/`advantage` fields carry the
// same numeric value as relativeScore.
export const compareObservation = evaluateRelative;
export const compareDensityRow = evaluateRelative;
export const compareScores = evaluateRelative;
export const comparePair = evaluateRelative;
export const compareRow = evaluateRelative;
export const pairwiseCompare = evaluateRelative;
export const relativeComparison = evaluateRelative;
export const relativeScoreReport = evaluateRelative;

// Additional numeric aliases for callers that name the difference directly.
export function scoreDifference(left, right, observation) {
  return evaluateRelative(left, right, observation).difference;
}
export const relativeLogDensity = relativeScore;
export const relativeLogLikelihood = relativeScore;
export const logLikelihoodDifference = relativeScore;
export const relativeAdvantage = relativeScore;
export const pairScore = relativeScore;
export const relativePairScore = relativeScore;
export const pairwiseScore = relativeScore;
export const pairwiseDifference = relativeScore;
export const comparePairDifference = relativeScore;

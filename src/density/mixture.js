import { evaluateRelative, isLibraryFlow } from './relative.js';

export {
  evaluateRelative,
  relativeScore,
  compareObservation,
} from './relative.js';

function logSumExp(values) {
  let peak = -Infinity;
  for (const value of values) {
    if (Number.isNaN(value)) return NaN;
    if (value > peak) peak = value;
  }
  if (peak === -Infinity) return -Infinity;
  if (peak === Infinity) return Infinity;
  return peak + Math.log(values.reduce((sum, value) => sum + (value === -Infinity ? 0 : Math.exp(value - peak)), 0));
}

// Softmax of shifted log-terms.  +Infinity is handled by the caller (at most
// one component may be infinitely favored); -Infinity terms contribute zero.
function softmax(values) {
  const peak = Math.max(...values);
  const exps = values.map((value) => (value === -Infinity ? 0 : Math.exp(value - peak)));
  const sum = exps.reduce((total, value) => total + value, 0);
  return exps.map((value) => value / sum);
}

// When every component's reported absolute log density is -Infinity, the
// ordinary probability-domain posterior has no peak to anchor on.  Rebuild the
// relative log-terms from the library flows' inverse coordinates and log
// Jacobians (or from finite custom scores) against component zero, then run
// the same softmax the original interface uses.
function recoverPosterior(components, observation) {
  // Anchor on the first library-built flow when one exists so the coordinate
  // path has a stable reference; otherwise fall back to component zero.
  const anchorIndex = Math.max(0, components.findIndex(({ flow }) => isLibraryFlow(flow)));
  const anchor = components[anchorIndex].flow;
  const anchorLogWeight = Math.log(components[anchorIndex].weight);
  const rows = [];
  const shifted = [];
  for (let index = 0; index < components.length; index++) {
    const component = components[index];
    const report = evaluateRelative(component.flow, anchor, observation);
    const logWeightRatio = Math.log(component.weight) - anchorLogWeight;
    const relativeLogDensity = report.difference;
    const shiftedTerm = logWeightRatio + relativeLogDensity;
    rows.push({
      index,
      weight: component.weight,
      logWeight: Math.log(component.weight),
      anchorIndex,
      relativeToAnchor: relativeLogDensity,
      logWeightRatio,
      shiftedTerm,
      basis: report.basis,
      determinable: report.determinable,
      winner: report.winner,
      reason: report.reason,
    });
    shifted.push(shiftedTerm);
  }

  if (rows.some((row) => Number.isNaN(row.shiftedTerm))) {
    const blocked = rows.filter((row) => Number.isNaN(row.shiftedTerm)).map((row) => row.index);
    return {
      determinable: false,
      rows,
      reason: `Component relative scores are not resolvable for indices ${blocked.join(', ')}; the inputs only provide -Infinity`,
    };
  }

  const infiniteFavorites = shifted.map((value, index) => (value === Infinity ? index : -1)).filter((index) => index >= 0);
  if (infiniteFavorites.length > 1) {
    return {
      determinable: false,
      rows,
      reason: `Components ${infiniteFavorites.join(', ')} are all infinitely favored over the anchor; their mutual ordering is not representable`,
    };
  }
  if (infiniteFavorites.length === 1) {
    const posterior = shifted.map((_, index) => (index === infiniteFavorites[0] ? 1 : 0));
    return { determinable: true, posterior, rows, recovered: true };
  }

  return { determinable: true, posterior: softmax(shifted), rows, recovered: true };
}

export function mixture(components) {
  if (!Array.isArray(components) || !components.length || components.length > 256 ||
      components.some(({ weight, flow }) => !Number.isFinite(weight) || weight <= 0 || typeof flow?.score !== 'function')) {
    throw new RangeError('Invalid flow mixture');
  }
  const weights = components.map(({ weight }) => Math.log(weight));
  const normalizer = logSumExp(weights);
  const flows = components.map(({ flow }) => flow);
  if (!flows.every((flow) => flow.dimension === flows[0].dimension)) throw new RangeError('Incompatible component dimensions');

  return (observation) => {
    const scored = flows.map((flow) => flow.score(observation));
    const terms = scored.map((result, i) => weights[i] - normalizer + result.logDensity);
    const logDensity = logSumExp(terms);

    // Ordinary / partially finite scores keep the original log-space LSE and
    // probability-domain responsibility computation bit-for-bit.
    if (Number.isFinite(logDensity)) {
      const posterior = terms.map((term) => Math.exp(term - logDensity));
      return {
        logDensity,
        posterior,
        status: 'ok',
        ok: true,
        determinable: true,
        resolved: true,
        indeterminate: false,
        recovered: false,
        relative: null,
        undetermined: null,
        unresolved: null,
        warnings: [],
      };
    }

    // Every component term collapsed to -Infinity (or the LSE became
    // non-finite for another reason): try to restore the assignment from the
    // still-available inverse coordinates and log Jacobians.
    const recovery = recoverPosterior(components, observation);
    if (recovery.determinable) {
      return {
        logDensity: -Infinity,
        posterior: recovery.posterior,
        status: 'recovered',
        ok: true,
        determinable: true,
        resolved: true,
        indeterminate: false,
        recovered: true,
        relative: recovery.rows,
        undetermined: null,
        unresolved: null,
        warnings: ['Absolute mixture log density is outside the float range; posterior was recovered from paired relative scores'],
      };
    }

    // Information missing, not a tie and not a zero posterior: name the
    // conclusion that cannot be drawn and the components involved.
    const undeterminedReport = {
      conclusion: 'component-posterior',
      observation,
      reason: recovery.reason,
      components: components.map(({ weight }, index) => ({
        index,
        weight,
        logDensity: scored[index]?.logDensity ?? null,
      })),
    };
    return {
      logDensity: -Infinity,
      posterior: null,
      status: 'undetermined',
      ok: false,
      determinable: false,
      resolved: false,
      indeterminate: true,
      recovered: false,
      relative: recovery.rows,
      warnings: [],
      undetermined: undeterminedReport,
      unresolved: undeterminedReport,
    };
  };
}

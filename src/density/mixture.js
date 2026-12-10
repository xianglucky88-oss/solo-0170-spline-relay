function logSumExp(values) {
  const peak = Math.max(...values);
  return peak === -Infinity ? peak : peak + Math.log(values.reduce((sum, value) => sum + Math.exp(value - peak), 0));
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
    const terms = flows.map((flow, i) => flow.score(observation).logDensity + weights[i] - normalizer);
    const logDensity = logSumExp(terms);
    return { logDensity, posterior: logDensity === -Infinity ? null : terms.map((term) => Math.exp(term - logDensity)) };
  };
}

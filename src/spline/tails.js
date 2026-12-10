export function tail(config = {}) {
  const { left = 1, right = 1 } = config;
  if (![left, right].every((n) => Number.isFinite(n) && n > 0)) throw new RangeError('Invalid tail slope');
  return Object.freeze({ left, right });
}

export function extrapolate(value, from, to, slope, inverse) {
  if (inverse) return { value: from + (value - to) / slope, logDet: -Math.log(slope) };
  return { value: to + (value - from) * slope, logDet: Math.log(slope) };
}

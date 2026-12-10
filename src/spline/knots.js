export function knots(values, axis) {
  if (!Array.isArray(values) || values.length < 2 || values.some((x) => !Number.isFinite(x))) {
    throw new RangeError(`${axis} requires at least two finite knots`);
  }
  for (let i = 1; i < values.length; i++) {
    const width = values[i] - values[i - 1];
    if (!(width > 0 && Number.isFinite(width))) throw new RangeError(`${axis} is not increasing`);
  }
  return Object.freeze([...values]);
}

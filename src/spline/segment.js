export function segment(x, y, slope, i) {
  const width = x[i + 1] - x[i];
  const height = y[i + 1] - y[i];
  const secant = height / width;
  if (!(secant > 0 && Number.isFinite(secant))) throw new RangeError('Unrepresentable local secant');
  const left = slope[i] / secant;
  const right = slope[i + 1] / secant;
  if (![left, right].every((v) => v > 0 && Number.isFinite(v)) || !Number.isFinite(left + right)) {
    throw new RangeError('Unrepresentable local slope ratio');
  }
  return Object.freeze({ x: x[i], y: y[i], width, height, secant, left, right });
}

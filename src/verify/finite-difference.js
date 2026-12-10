export function differenceMatrix(flow, input, step) {
  if (!(step > 0 && Number.isFinite(step))) throw new RangeError('Invalid finite difference step');
  const columns = input.map((x, i) => {
    const h = step * Math.max(1, Math.abs(x));
    const plus = [...input]; const minus = [...input];
    plus[i] += h; minus[i] -= h;
    const upper = flow.forward(plus).output;
    const lower = flow.forward(minus).output;
    return upper.map((y, j) => (y - lower[j]) / (plus[i] - minus[i]));
  });
  return input.map((_, row) => columns.map((col) => col[row]));
}

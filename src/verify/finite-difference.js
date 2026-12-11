import { finiteStepAt } from './resolution.js';

export function differenceMatrix(flow, input, step = 1e-5) {
  const columns = input.map((x, i) => {
    const h = finiteStepAt(x, step);
    const plus = [...input];
    const minus = [...input];
    plus[i] += h;
    minus[i] -= h;
    const upper = flow.forward(plus).output;
    const lower = flow.forward(minus).output;
    return upper.map((y, j) => (y - lower[j]) / (plus[i] - minus[i]));
  });
  return input.map((_, row) => columns.map((col) => col[row]));
}

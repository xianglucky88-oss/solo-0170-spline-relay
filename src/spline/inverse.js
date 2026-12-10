import { fraction } from './rational.js';

export function invertFraction(target, bin) {
  if (target === 0 || target === 1) return target;
  const curvature = bin.left + bin.right - 2;
  const a = 1 - bin.left + target * curvature;
  const b = bin.left - target * curvature;
  const scale = Math.max(Math.abs(a), Math.abs(b), target);
  const discriminant = (b / scale) ** 2 + 4 * (a / scale) * (target / scale);
  const root = Math.sqrt(Math.max(0, discriminant));
  const candidate = b >= 0 ? 2 * (target / scale) / (b / scale + root) : (root - b / scale) / (2 * (a / scale));
  if (candidate >= 0 && candidate <= 1 && Math.abs(fraction(candidate, bin).ratio - target) < 8e-15) return candidate;

  let low = 0;
  let high = 1;
  for (let step = 0; step < 80; step++) {
    const mid = (low + high) / 2;
    if (fraction(mid, bin).ratio < target) low = mid;
    else high = mid;
  }
  return (low + high) / 2;
}

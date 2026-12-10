export function fraction(t, bin) {
  const u = 1 - t;
  const cross = t * u;
  const denominator = t * t + u * u + (bin.left + bin.right) * cross;
  return { ratio: (t * t + bin.left * cross) / denominator, denominator };
}

export function logSlope(t, bin, denominator) {
  const u = 1 - t;
  const derivative = bin.right * t * t + 2 * t * u + bin.left * u * u;
  return Math.log(bin.secant) + Math.log(derivative) - 2 * Math.log(denominator);
}

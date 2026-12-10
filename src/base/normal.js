export function normalPair(uniform) {
  const radius = Math.sqrt(-2 * Math.log(uniform()));
  const phase = 2 * Math.PI * uniform();
  return [radius * Math.cos(phase), radius * Math.sin(phase)];
}

export function normalLogDensity(x) {
  return -0.5 * (x * x + Math.log(2 * Math.PI));
}

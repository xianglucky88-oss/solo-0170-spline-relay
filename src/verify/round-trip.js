export function roundTrip(flow, points) {
  let coordinateError = 0;
  let determinantError = 0;
  for (const point of points) {
    const first = flow.forward(point);
    const second = flow.inverse(first.output);
    for (let i = 0; i < point.length; i++) coordinateError = Math.max(coordinateError, Math.abs(point[i] - second.output[i]));
    determinantError = Math.max(determinantError, Math.abs(first.logDet + second.logDet));
  }
  return { coordinateError, determinantError, points: points.length };
}

export function roundTrip(flow, points) {
  let coordinateError = 0;
  let relativeCoordinateError = 0;
  let determinantError = 0;
  let worstPoint = null;
  for (const point of points) {
    const first = flow.forward(point);
    const second = flow.inverse(first.output);
    for (let i = 0; i < point.length; i++) {
      const error = Math.abs(point[i] - second.output[i]);
      if (error > coordinateError) {
        coordinateError = error;
        worstPoint = { coordinate: i, input: point[i], recovered: second.output[i] };
      }
      // Scale-aware companion metric for splines whose knot spans sit far from
      // the origin; the absolute metric keeps its original contract.
      const scale = Math.max(1, Math.abs(point[i]), Math.abs(second.output[i]));
      relativeCoordinateError = Math.max(relativeCoordinateError, error / scale);
    }
    determinantError = Math.max(determinantError, Math.abs(first.logDet + second.logDet));
  }
  return {
    coordinateError,
    relativeCoordinateError,
    determinantError,
    points: points.length,
    worstPoint,
  };
}

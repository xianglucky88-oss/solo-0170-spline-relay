import { differenceMatrix } from './finite-difference.js';
import { pivotLogDet } from './log-determinant.js';
import { jacobianResolution } from './resolution.js';

export function compareJacobian(flow, point, step = 1e-5) {
  const resolution = jacobianResolution(flow, point, step);
  const estimated = pivotLogDet(differenceMatrix(flow, point, step));
  const analytic = flow.forward(point).logDet;
  const error = Math.abs(analytic - estimated);
  return {
    estimated,
    analytic,
    error,
    step,
    // Independent resolution verdict for every perturbed coordinate.  When
    // some columns are rounding-dominated the numeric error is not a reliable
    // quality signal; `resolution.insufficientCoordinates` names the checks
    // that lack a trustworthy local comparison.  Coordinate round-trips are
    // verified separately and stay readable regardless of this verdict.
    resolution,
    resolutionSufficient: resolution.sufficient,
    resolved: resolution.sufficient && Number.isFinite(error),
    reliable: resolution.sufficient && Number.isFinite(error),
  };
}

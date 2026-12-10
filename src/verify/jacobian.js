import { differenceMatrix } from './finite-difference.js';
import { pivotLogDet } from './log-determinant.js';

export function compareJacobian(flow, point, step = 1e-5) {
  const estimated = pivotLogDet(differenceMatrix(flow, point, step));
  const analytic = flow.forward(point).logDet;
  return { estimated, analytic, error: Math.abs(analytic - estimated) };
}

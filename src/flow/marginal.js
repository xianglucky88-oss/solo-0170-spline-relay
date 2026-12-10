import { compileSpline } from '../spline/spline.js';

export function marginal(specs, dimension) {
  if (specs.length !== dimension) throw new RangeError('Spline count does not match dimension');
  const splines = specs.map(compileSpline);
  return (values, direction) => {
    const transforms = values.map((x, i) => splines[i][direction](x));
    return { output: transforms.map((item) => item.value), logDet: transforms.reduce((sum, item) => sum + item.logDet, 0) };
  };
}

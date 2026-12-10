export function slopes(values, size, left, right) {
  if (!Array.isArray(values) || values.length !== size || values.some((v) => !Number.isFinite(v) || v <= 0)) {
    throw new RangeError('A positive finite slope is required at each knot');
  }
  if (values[0] !== left || values.at(-1) !== right) {
    throw new RangeError('Tail derivatives must agree with end knots');
  }
  return Object.freeze([...values]);
}

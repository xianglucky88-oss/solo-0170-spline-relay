export function permutation(order, dimension) {
  if (!Array.isArray(order) || order.length !== dimension || new Set(order).size !== dimension ||
      order.some((i) => !Number.isInteger(i) || i < 0 || i >= dimension)) throw new RangeError('Invalid permutation');
  const forward = [...order];
  const inverse = Array(dimension);
  forward.forEach((value, i) => { inverse[value] = i; });
  return (input, direction) => ({ output: (direction === 'forward' ? forward : inverse).map((i) => input[i]), logDet: 0 });
}

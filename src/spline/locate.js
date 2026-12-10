export function containingBin(axis, value) {
  let low = 0;
  let high = axis.length - 1;
  while (high - low > 1) {
    const mid = (low + high) >>> 1;
    if (value < axis[mid]) high = mid;
    else low = mid;
  }
  return low;
}

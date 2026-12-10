export function point(values, dimension) {
  if (!Array.isArray(values) || values.length !== dimension || values.some((v) => !Number.isFinite(v))) {
    throw new RangeError(`Expected ${dimension} finite coordinates`);
  }
  return values;
}

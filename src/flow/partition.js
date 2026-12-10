export function partition(mask, dimension) {
  if (!Array.isArray(mask) || mask.length === 0 || mask.length >= dimension || new Set(mask).size !== mask.length ||
      mask.some((i) => !Number.isInteger(i) || i < 0 || i >= dimension)) throw new RangeError('Invalid coupling mask');
  const context = [...mask];
  const transformed = Array.from({ length: dimension }, (_, i) => i).filter((i) => !context.includes(i));
  return { context, transformed };
}

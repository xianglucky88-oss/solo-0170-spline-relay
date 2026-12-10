export function pivotLogDet(matrix) {
  const rows = matrix.map((row) => [...row]);
  let logDet = 0;
  for (let i = 0; i < rows.length; i++) {
    let pivot = i;
    for (let j = i + 1; j < rows.length; j++) {
      if (Math.abs(rows[j][i]) > Math.abs(rows[pivot][i])) pivot = j;
    }
    [rows[i], rows[pivot]] = [rows[pivot], rows[i]];
    const diagonal = rows[i][i];
    if (diagonal === 0) return -Infinity;
    logDet += Math.log(Math.abs(diagonal));
    for (let row = i + 1; row < rows.length; row++) {
      const factor = rows[row][i] / diagonal;
      for (let col = i + 1; col < rows.length; col++) rows[row][col] -= factor * rows[i][col];
    }
  }
  return logDet;
}

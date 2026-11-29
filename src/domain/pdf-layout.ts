export type Matrix = [number, number, number, number, number, number];

export type ImagePlacement = {
  x: number;
  y: number;
  width: number;
  height: number;
};

function multiplyMatrix(left: Matrix, right: Matrix): Matrix {
  return [
    left[0] * right[0] + left[2] * right[1],
    left[1] * right[0] + left[3] * right[1],
    left[0] * right[2] + left[2] * right[3],
    left[1] * right[2] + left[3] * right[3],
    left[0] * right[4] + left[2] * right[5] + left[4],
    left[1] * right[4] + left[3] * right[5] + left[5],
  ];
}

function transformedBox(matrix: Matrix): ImagePlacement {
  const corners = [
    [0, 0],
    [1, 0],
    [0, 1],
    [1, 1],
  ].map(([x, y]) => ({
    x: matrix[0] * x + matrix[2] * y + matrix[4],
    y: matrix[1] * x + matrix[3] * y + matrix[5],
  }));
  const minX = Math.min(...corners.map((point) => point.x));
  const maxX = Math.max(...corners.map((point) => point.x));
  const minY = Math.min(...corners.map((point) => point.y));
  const maxY = Math.max(...corners.map((point) => point.y));
  return {
    x: minX,
    y: minY,
    width: maxX - minX,
    height: maxY - minY,
  };
}

export function extractImagePlacements(
  operations: Array<{ name: string; args: unknown[] }>,
  minimumSize = 100,
): ImagePlacement[] {
  let current: Matrix = [1, 0, 0, 1, 0, 0];
  const stack: Matrix[] = [];
  const images: ImagePlacement[] = [];

  for (const operation of operations) {
    if (operation.name === "save") {
      stack.push([...current]);
    } else if (operation.name === "restore") {
      current = stack.pop() ?? [1, 0, 0, 1, 0, 0];
    } else if (operation.name === "transform") {
      const next = operation.args.slice(0, 6).map(Number) as Matrix;
      if (next.length === 6 && next.every(Number.isFinite)) {
        current = multiplyMatrix(current, next);
      }
    } else if (operation.name?.startsWith("paintImage")) {
      const box = transformedBox(current);
      if (box.width >= minimumSize && box.height >= minimumSize) images.push(box);
    }
  }

  return images;
}

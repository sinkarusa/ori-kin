// Counterclockwise triangles in the XY plane. Only physical creases and
// boundaries appear in edges; triangulation diagonals are panel interiors.
export interface FoldMesh {
  positions: Float64Array;
  triangles: number[];
  edges: [number, number, 'M' | 'V' | 'B'][];
}

// The solver updates the mesh's packed xyz positions in place.
export interface FoldSolver {
  setProgress(t: number): void;
  step(): void;
}

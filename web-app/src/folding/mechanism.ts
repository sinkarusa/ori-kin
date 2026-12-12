import type { Panel } from './panels';

export interface Hinge {
  a: number;
  b: number;
  left: number;
  right: number;
  kind: 'M' | 'V';
  edge: number;
}

export interface Mechanism {
  flat: Float64Array;
  panels: Panel[];
  hinges: Hinge[];
  // Signed, one-based hinge ids. Positive traverses left to right.
  loops: number[][];
  degrees: Map<number, number>;
}

export { buildMechanism } from './topology';

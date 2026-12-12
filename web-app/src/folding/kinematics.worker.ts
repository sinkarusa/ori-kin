import type { Mechanism } from './mechanism';
import { mobility, mobilityFromAxes } from './mobility';
import { solveClosure } from './closure';
import { poseModel } from './pose';

export interface StudyRequest {
  model: Mechanism;
  positions: Float64Array;
  thickness: number;
  driver: number;
  solve: boolean;
}

function analyze({model, positions, thickness, driver, solve}: StudyRequest) {
  const ideal = mobility(model,positions,0);
  const flat = mobility(model,model.flat,thickness);
  const pose = poseModel(model);
  const angles = pose.readAngles(positions);
  const result = solve ? solveClosure(model,angles,thickness,driver) : null;
  let shifted = null;
  if (result?.converged && pose.place(positions,result.angles,thickness) < 1e-7) {
    shifted = mobilityFromAxes(model,pose.axes);
  }
  return { ideal, flat, result, shifted };
}
export type StudyResult = ReturnType<typeof analyze>;
self.onmessage = ({data}: MessageEvent<StudyRequest>) => {
  try { self.postMessage(analyze(data)); }
  catch (error) { self.postMessage({error: String(error)}); }
};

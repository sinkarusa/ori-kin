import * as THREE from 'three';
import type { FoldMesh } from './model';
import type { Geometry } from './preview';
import { buildMechanism } from './mechanism';
import { poseModel } from './pose';
import { createSolids } from './solids';
import { thesisMobility } from './thesisMobility';
import type { StudyRequest, StudyResult } from './kinematics.worker';

// Each panel has its own copy of every corner. The two sides of an open
// hinge must be visible even when they came from one crease in the sheet.
export function mountKinematics({host,geometry}: {host: HTMLElement; geometry: Geometry}, mesh: FoldMesh,
  group: THREE.Group, invalidate: () => void, pause: () => void) {
  const model = buildMechanism(mesh);
  const {hinges, panels, loops, degrees} = model;
  const thesis = thesisMobility(model,geometry);
  const pose = poseModel(model);
  const solids = createSolids({...mesh, positions: pose.split}, pose.separate);
  group.add(solids.object);
  const root = document.createElement('section');
  root.className = 'analysis mechanism';
  const counts = [...degrees.values()];
  const count = (n: number) => counts.filter(d => d === n).length;
  root.innerHTML = `<h2>Mechanism</h2>
    <div class="metrics"><div>Rigid panels<output>${panels.length}</output></div><div>Hinges<output>${hinges.length}</output></div>
    <div>Independent loops<output>${loops.length}</output></div><div>Degree 4 / 6<output>${count(4)} / ${count(6)}</output></div></div>
    <strong>Thesis count: ${thesis.value ?? '—'}</strong><small class="note"></small>
    <label>Hinge model <select class="joint"><option value="shift">Axis shift</option><option value="ideal">Zero thickness</option></select></label>
    <label>Panel thickness <output class="mm"></output><input type="range" min="1" max="100" step="1" value="10" aria-label="Panel thickness in millimeters"></label>
    <label>Drive hinge <select class="driver"></select></label>
    <label>Highlight loop <select class="loop"><option value="-1">None</option></select></label>
    <label><input type="checkbox" class="axes" checked> Hinge axes · orange driver</label>
    <label><input type="checkbox" class="vertices"> Ideal vertices · 4 purple, 6 teal</label>
    <div class="kin-result"><strong class="gap"></strong><small>Largest endpoint mismatch in this panel tree. Pink marks separated axes, not predicted tears.</small></div>
    <button class="primary solve">Solve at this pose</button>
    <button class="compare" hidden>Show solver attempt</button>
    <div class="outcome" role="status"></div><div class="rank"></div>
    <details><summary>How to read this study</summary>
    <p>The slider requests ideal fold angles. Axis shift puts valleys on the top face and mountains on the bottom. The tree places rigid panels without forcing the remaining joints together.</p>
    <p>Solve holds the orange hinge at its requested angle and adjusts the others. It checks a single configuration, not a continuous motion. Moving the slider returns to the ideal request.</p>
    <p>The solver minimizes combined loop displacement, not the largest tree mismatch. One can fall while the other grows. Hinge travel and fold directions are not enforced.</p>
    <p>DOF is the number of independent instantaneous hinge velocities, before fixing a driver. Flat states can be singular. Counts do not guarantee finite motion. No contact, tearing or hardware is modeled.</p></details>`;
  const get = <T extends HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
  get('.note').textContent = thesis.note;
  const mode = get<HTMLSelectElement>('.joint');
  const slider = get<HTMLInputElement>('input[type=range]');
  const driver = get<HTMLSelectElement>('.driver');
  const loop = get<HTMLSelectElement>('.loop');
  const axes = get<HTMLInputElement>('.axes');
  const vertices = get<HTMLInputElement>('.vertices');
  const solve = get<HTMLButtonElement>('.solve');
  const compare = get<HTMLButtonElement>('.compare');
  const rank = get('.rank'), outcome = get('.outcome');
  hinges.forEach(({kind},i) => driver.add(new Option(`${i+1} · ${kind === 'M' ? 'Mountain' : 'Valley'}`,String(i))));
  loops.forEach((l,i) => loop.add(new Option(`${i+1} · ${l.length} hinges`,String(i))));
  host.prepend(root);

  const lineGeometry = new THREE.BufferGeometry();
  const points = new THREE.BufferAttribute(new Float32Array(hinges.length*12),3);
  const colors = new THREE.BufferAttribute(new Float32Array(hinges.length*12),3);
  lineGeometry.setAttribute('position',points);
  lineGeometry.setAttribute('color',colors);
  const lines = new THREE.LineSegments(lineGeometry,new THREE.LineBasicMaterial({vertexColors:true,depthTest:false,depthWrite:false}));
  lines.frustumCulled = false;
  lines.renderOrder = 3;
  const dotsGeometry = new THREE.BufferGeometry();
  const dotsPos = new THREE.BufferAttribute(new Float32Array(degrees.size*3),3);
  dotsGeometry.setAttribute('position',dotsPos);
  const dotColors = new Float32Array(degrees.size*3);
  counts.forEach((d,i) => new THREE.Color(d===4 ? 0x7e35ba : d===6 ? 0x008670 : 0x606060).toArray(dotColors,3*i));
  dotsGeometry.setAttribute('color',new THREE.BufferAttribute(dotColors,3));
  const dots = new THREE.Points(dotsGeometry,new THREE.PointsMaterial({vertexColors:true,size:8,sizeAttenuation:false,depthTest:false,depthWrite:false}));
  dots.frustumCulled = false;
  dots.renderOrder = 4;
  group.add(lines,dots);
  const color = new THREE.Color();
  let thickness = 0, label = '', peak = 0;
  let worker: Worker | undefined;
  let timer: number | undefined;
  const draw = () => {
    const selected = new Set((loops[+loop.value] ?? []).map(k => Math.abs(k)-1));
    lines.visible = axes.checked;
    dots.visible = vertices.checked;
    hinges.forEach((_,i) => {
      points.array.set(pose.axes.subarray(i*6,i*6+6),12*i);
      points.array.set(pose.opposite.subarray(i*6,i*6+6),12*i+6);
      color.setHex(i === +driver.value ? 0xe57000 : selected.has(i) ? 0x006fee : pose.gaps[i] > 1e-7 ? 0xdb0051 : 0x466065);
      for (let j=0;j<4;j++) color.toArray(colors.array,i*12+j*3);
    });
    let j=0;
    for (const v of degrees.keys()) dotsPos.array.set(mesh.positions.subarray(3*v,3*v+3),3*j++);
    points.needsUpdate = colors.needsUpdate = dotsPos.needsUpdate = true;
    invalidate();
  };
  function place(angles: Float64Array) {
    peak = pose.place(mesh.positions,angles,thickness);
    solids.update();
    get('.gap').textContent = `Joint mismatch · ${(peak*1000).toFixed(4)} mm`;
    draw();
  }
  function cancel() {
    window.clearTimeout(timer);
    worker?.terminate(); worker = undefined;
    solve.disabled = false;
  }
  function run(trySolve: boolean) {
    cancel();
    solve.disabled = trySolve;
    if (trySolve) outcome.textContent = 'Solving loop constraints…';
    const w = new Worker(new URL('./kinematics.worker.ts', import.meta.url));
    worker = w;
    const fail = () => {
      if (worker !== w) return;
      cancel();
      rank.textContent = 'Calculation unavailable. Try fewer segments or tiles.';
      outcome.textContent = '';
    };
    w.onerror = fail;
    w.onmessage = ({data}: MessageEvent<StudyResult | {error:string}>) => {
      if (worker !== w) return;
      if ('error' in data) return fail();
      cancel();
      const { ideal,flat,shifted,result } = data;
      const fmt = (r: typeof ideal) => r ? `${r.dof} DOF · rank ${r.rank}` : 'Size limit';
      rank.textContent = `Ideal pose: ${fmt(ideal)}\n${thickness ? 'Shifted' : 'Ideal'} flat: ${fmt(flat)}`;
      if (!trySolve) return;
      if (!result) {
        outcome.textContent = 'Solver size limit. Reduce segments or tiles.';
        return;
      }
      const requested = pose.readAngles(mesh.positions);
      let change = 0;
      result.angles.forEach((v,i) => { change = Math.max(change,Math.abs(v-requested[i])); });
      const trialGap = pose.place(mesh.positions,result.angles,thickness);
      const closed = result.converged && trialGap < 1e-7;
      const reversed = result.angles.filter((a,i) => Math.abs(a)>Math.PI+1e-7 || a*requested[i] < -1e-9).length;
      let showAttempt = closed;
      const comparePoses = () => {
        label = showAttempt ? (closed ? 'Closed candidate · no contact checks' : 'Open candidate · not a valid assembly')
          : 'Requested angles · not solver output';
        place(showAttempt ? result.angles : requested);
        compare.textContent = showAttempt ? 'Show requested angles' : 'Show solver attempt';
      };
      compare.hidden = change < 1e-9;
      compare.onclick = () => { showAttempt = !showAttempt; comparePoses(); };
      comparePoses();
      outcome.textContent = `${closed ? 'Closed within tolerance.' : 'No closure found in this attempt.'} Loop error: ${(result.initialResidual*1000).toFixed(4)} → ${(result.residual*1000).toFixed(4)} mm. Largest angle adjustment: ${(change*180/Math.PI).toFixed(2)}°. Driver ${+driver.value+1} held at ${(requested[+driver.value]*180/Math.PI).toFixed(2)}°.${reversed ? ` ${reversed} hinge(s) reversed or past 180°.` : ''}`;
      if (closed && thickness) rank.textContent += `\nShifted pose: ${fmt(shifted)}`;
    };
    const request: StudyRequest = {model,positions:mesh.positions,thickness,driver:+driver.value,solve:trySolve};
    w.postMessage(request);
  }
  function update() {
    cancel();
    compare.hidden = true;
    compare.onclick = null;
    label = thickness ? 'Axis shift · ideal angles requested' : 'Zero-thickness reference';
    outcome.textContent = '';
    rank.textContent = 'Pause to calculate instantaneous DOF.';
    place(pose.readAngles(mesh.positions));
    timer = window.setTimeout(() => run(false),260);
  }
  function configure() {
    slider.disabled = mode.value === 'ideal';
    thickness = slider.disabled ? 0 : slider.valueAsNumber/1000;
    get('.mm').textContent = `${Math.round(thickness*1000)} mm`;
    solids.configure(thickness,0,0);
    update();
  }
  solve.onclick = () => { pause(); run(true); };
  axes.onchange = vertices.onchange = loop.onchange = draw;
  driver.onchange = update;
  mode.onchange = slider.oninput = configure;
  configure();
  return { update, status: () => label, dispose() {
    cancel(); root.remove(); solids.dispose();
    lines.material.dispose(); dots.material.dispose(); lineGeometry.dispose(); dotsGeometry.dispose();
    group.remove(lines,dots);
  } };
}

import * as THREE from 'three';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import type { FoldMesh } from './model';
import { buildPanels } from './panels';
import { createSolids } from './solids';
import { hingeCheck } from './clearance';

export interface LabSettings {
  thickness: number;
  gap: number;
  bevel: number;
  highlight: boolean;
  reference: boolean;
}

export function mountLab(host: HTMLElement, mesh: FoldMesh, model: THREE.Group, settings: LabSettings, invalidate: () => void) {
  const panels = buildPanels(mesh);
  const solids = createSolids(mesh, panels);
  const check = hingeCheck(mesh);
  const lines = new LineSegmentsGeometry();
  lines.setPositions(new Float32Array(mesh.edges.length * 6));
  const material = new LineMaterial({ color: 0xd90062, linewidth: 1.5, transparent: true, opacity: 0.75, depthTest: false, depthWrite: false });
  const warnings = new LineSegments2(lines, material);
  warnings.frustumCulled = false;
  warnings.renderOrder = 10;
  model.add(solids.object, warnings);

  const root = document.createElement('section');
  root.className = 'thickness-lab';
  root.innerHTML = `
    <style>
      .thickness-lab { background: white; border-radius: 10px; margin-bottom: 14px; padding: 16px; font-size: 14px; box-shadow: 0 2px 5px #0001; }
      .thickness-lab h3 { font-size: 17px; color: #233b4c; margin: 0 0 5px; }
      .thickness-lab p { font-size: 12px; line-height: 1.45; color: #526475; }
      .thickness-lab label { display: block; margin: 11px 0 0; }
      .thickness-lab input { accent-color: #146b78; vertical-align: middle; }
      .thickness-lab input[type=range] { width: 100%; margin: 6px 0 0; padding: 0; }
      .thickness-lab output { float: right; font-weight: 600; font-variant-numeric: tabular-nums; }
      .thickness-lab button { background: #eef5f6; color: #135969; font-size: 12px; border: 1px solid #acd0d4; border-radius: 5px; padding: 6px 8px; cursor: pointer; }
      .thickness-lab button:disabled { opacity: .45; cursor: default; }
      .thickness-lab .actions { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 10px; }
      .thickness-lab .report { background: #f0f5f6; margin: 14px 0 10px; border-radius: 7px; padding: 10px; font-size: 12px; line-height: 1.65; }
      .thickness-lab .report strong { display: block; color: #126451; font-size: 13px; }
      .thickness-lab .report[data-alert] strong { color: #ad0049; }
      .thickness-lab svg { width: 100%; height: 85px; display: block; }
    </style>
    <h3>Geometric clearance study</h3><p>Centered hinges · prescribed motion. For shifted axes use Analyze → Kinematics.</p>
    <div class="sliders"></div>
    <div class="actions"><button type="button">Square edges</button><button type="button">45° bevel</button><button type="button">Fit gap</button></div>
    <label><input type="checkbox" class="highlight"> Highlight interference</label>
    <label><input type="checkbox" class="reference"> Compare zero thickness</label>
    <div class="report">
      <strong></strong><div class="missing"></div>
      <svg viewBox="-110 -72 220 100" role="img" aria-label="Cross-section at the most rotated hinge">
        <path fill="#167b88" fill-opacity=".68" stroke="#135969"/><path fill="#f6b357" fill-opacity=".76" stroke="#966122"/>
        <circle r="2.5" fill="#122839"/>
      </svg>
      Peak rotation <output class="angle"></output><br>Minimum gap <output class="minimum"></output>
    </div>
    <p>Pink lines mark hinges with too little clearance, including hidden ones. Fit gap uses this pose only. No checks for corners, distant panels or hardware. SVG stays flat.</p>`;
  host.prepend(root);
  const query = <T extends Element>(selector: string) => root.querySelector<T>(selector)!;
  const report = query<HTMLElement>('.report');
  const status = query<HTMLElement>('strong');
  const missing = query<HTMLElement>('.missing');
  const angle = query<HTMLElement>('.angle');
  const minimum = query<HTMLElement>('.minimum');
  const paths = root.querySelectorAll('path');
  const [square, bevel45, fit] = Array.from(root.querySelectorAll('button'));
  const ranges = [ ['thickness', 'Thickness', 100], ['gap', 'Total hinge gap', 200], ['bevel', 'Bevel per edge', 100] ] as const;
  const sliders = ranges.map(([key, name, max]) => {
    const label = document.createElement('label');
    label.innerHTML = `${name}<output></output><input type="range" min="0" max="${max}" step="${key === 'bevel' ? 0.25 : 0.5}" aria-label="${name}">`;
    const input = label.querySelector('input')!;
    input.oninput = () => { settings[key] = input.valueAsNumber; configure(); };
    query('.sliders').append(label);
    return { key, input, output: label.querySelector('output')! };
  });
  let consumed = 0;
  function configure() {
    for (const { key, input, output } of sliders) {
      input.value = String(settings[key]);
      output.value = `${settings[key]} mm`;
    }
    const { thickness, gap, bevel } = settings;
    consumed = thickness ? solids.configure(thickness / 1000, gap / 1000, bevel / 1000) : 0;
    invalidate();
  }
  for (const key of ['highlight', 'reference'] as const) {
    const box = query<HTMLInputElement>(`.${key}`);
    box.checked = settings[key];
    box.onchange = () => { settings[key] = box.checked; invalidate(); };
  }
  let target = 0;
  square.onclick = () => { settings.bevel = 0; configure(); };
  bevel45.onclick = () => { settings.bevel = settings.thickness / 2; configure(); };
  fit.onclick = () => { settings.gap = target; configure(); };
  configure();

  function update() {
    const { thickness, gap, bevel, highlight, reference } = settings;
    const active = !reference && thickness > 0;
    solids.object.visible = active;
    if (active) solids.update();
    const { peak, count, total, blocked, minimum: need } = check(thickness, gap, bevel);
    warnings.visible = active && highlight && count > 0;
    if (warnings.visible) {
      const attr = lines.getAttribute('instanceStart') as THREE.InterleavedBufferAttribute;
      const coords = attr.data.array;
      let ptr = 0;
      mesh.edges.forEach(([a, b], i) => {
        if (!blocked[i]) return;
        for (const v of [a, b]) for (let k = 0; k < 3; k++) coords[ptr++] = mesh.positions[3 * v + k];
      });
      attr.data.needsUpdate = true;
      lines.instanceCount = count;
    }
    report.toggleAttribute('data-alert', count > 0 || consumed > 0);
    status.textContent = `${count} / ${total} hinges short of clearance`;
    missing.textContent = consumed ? `${consumed} of ${panels.length} panels omitted: trim too large.` : '';
    angle.textContent = `${(peak * 180 / Math.PI).toFixed(1)}°`;
    minimum.textContent = Number.isFinite(need) ? `${need.toFixed(2)} mm` : 'No finite gap';
    target = Math.max(0, Math.ceil(need * 2 - 1e-8) / 2);
    fit.disabled = target > 200 || thickness === 0;
    fit.title = target > 200 ? 'Required gap exceeds 200 mm' : 'Set the gap for the current pose, rounded up to 0.5 mm';
    // Cross-section in mm. The point at the origin is the ideal hinge axis.
    const scale = 60 / Math.max(1, thickness * 1.6, gap / 2 + bevel + thickness / 2);
    const x = scale * gap / 2, b = scale * bevel, y = scale * thickness / 2;
    paths.forEach((path, i) => {
      path.setAttribute('d', `M ${x} 0 L ${x+b} ${-y} H 70 V ${y} H ${x+b} Z`);
      path.setAttribute('transform', `scale(${i ? -1 : 1} 1) rotate(${-peak * 90 / Math.PI})`);
    });
    return active;
  }
  return { update, dispose() {
    solids.dispose(); lines.dispose(); material.dispose(); root.remove();
  } };
}

import type { Geometry } from './preview';
import type { FoldMesh } from './model';
import { maximumVolume, measure } from './analysis';
import { toObj } from './obj';

const units: Record<string, string> = { span: 'm', height: 'm', depth: 'm', area: 'm²', coverage: 'm²', volume: 'm³' };

export function mountAnalysis(host: HTMLElement, geometry: Geometry, mesh: FoldMesh, seek: (t: number) => void) {
  const samples = Array.from({ length: 91 }, (_, degree) => measure(geometry, degree / 90));
  const optimum = maximumVolume(geometry);
  const peakVolume = measure(geometry, optimum).volume;
  const metrics = Object.keys(units).filter(key => key in samples[0]);
  const panel = document.createElement('section');
  panel.className = 'analysis';
  panel.innerHTML = `<h2>Deployment</h2>
    <label class="angle-row">Inclination σ (°)<input type="number" min="0" max="90" step="0.001" aria-label="Inclination in degrees"></label>
    <div class="metrics">${metrics.map(key => `<div>${key}<output data-metric="${key}"></output></div>`).join('')}</div>
    <small>${geometry.kind === 'dome' ? 'Span is radial, not diameter. Volume is a swept sector estimate.' : 'Arch profile · cross-section area and volume use circular arcs.'} Not mesh bounds or usable floor space.</small>
    <label class="chart-heading">Plot<select aria-label="Measurement">${metrics.map(k => `<option value="${k}">${k} (${units[k]})</option>`).join('')}</select></label>
    <div class="scale"></div>
    <svg viewBox="0 0 270 104" role="img" aria-label="Measurement by inclination, from 0 to 90 degrees">
      <path d="M0 4H270M0 52H270M0 100H270" stroke="#c5d7d6" fill="none"/>
      <path class="area" fill="#dceee8"/><polyline fill="none" stroke="#137668" stroke-width="2"/>
      <line y1="3" y2="100" stroke="#af532c" stroke-dasharray="3 2"/><circle r="4" fill="#c45524"/>
    </svg>
    <div class="axis"><span>0°</span><span>45°</span><span>90°</span></div>
    <small>Click the curve to set the inclination.</small>
    <button class="peak">Find maximum volume</button>
    <button class="primary obj">Export pose · OBJ</button><small>Zero-thickness surface · meters · Z up</small>`;
  const q = <T extends Element>(selector: string) => panel.querySelector<T>(selector)!;
  const angle = q<HTMLInputElement>('input');
  const select = q<HTMLSelectElement>('select');
  const chart = q<SVGSVGElement>('svg');
  const values = metrics.map(key => q<HTMLOutputElement>(`[data-metric="${key}"]`));
  let progress = 0, scale = 1;
  const y = (v: number) => 100 - 96 * v / scale;
  function update(t: number) {
    progress = t;
    const data = measure(geometry,t);
    if (document.activeElement !== angle) angle.value = String(+(90 * t).toFixed(3));
    metrics.forEach((key,i) => { values[i].value = `${data[key].toFixed(3)} ${units[key]}`; });
    const x = String(270 * t);
    q('line').setAttribute('x1', x);
    q('line').setAttribute('x2', x);
    q('circle').setAttribute('cx', x);
    q('circle').setAttribute('cy', String(y(data[select.value])));
  }
  function draw() {
    const key = select.value;
    scale = Math.max(1e-12, key === 'volume' ? peakVolume : 0, ...samples.map(s => s[key]));
    q('.scale').textContent = `${scale.toFixed(3)} ${units[key]}`;
    const points = samples.map((s,i) => `${3*i},${y(s[key])}`).join(' ');
    q('polyline').setAttribute('points', points);
    q('.area').setAttribute('d', `M0 100 L${points} L270 100 Z`);
    update(progress);
  }
  select.value = 'volume';
  select.onchange = draw;
  draw();
  chart.onclick = e => {
    const p = new DOMPoint(e.clientX,e.clientY).matrixTransform(chart.getScreenCTM()!.inverse());
    seek(Math.min(1,Math.max(0,p.x / 270)));
  };
  angle.oninput = () => { if (angle.valueAsNumber >= 0 && angle.valueAsNumber <= 90) seek(angle.valueAsNumber / 90); };
  angle.onblur = () => { angle.value = String(+(90 * progress).toFixed(3)); };
  q<HTMLButtonElement>('.peak').onclick = () => seek(optimum);
  q<HTMLButtonElement>('.obj').onclick = () => {
    seek(progress);
    const name = `ori-kin-${geometry.kind}-${(progress*90).toFixed(3)}deg`;
    const obj = toObj(mesh, { name });
    const link = document.createElement('a');
    link.download = `${name}.obj`;
    link.href = URL.createObjectURL(new Blob([obj], { type: 'text/plain' }));
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };
  host.prepend(panel);
  return { update, dispose: () => panel.remove() };
}

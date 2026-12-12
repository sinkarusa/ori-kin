// @ts-ignore Plotly's bundled browser distribution has no declarations.
import * as Plotly from 'plotly.js-dist-min';
import {
  generatePattern, generateBarrelVaultPattern, generateDoubleBarrelVaultPattern,
  createSvg, createBarrelVaultSvg, createDoubleBarrelVaultSvg, saveSvgToFile,
  calculateParameters, calculateSegmentAngle, calculateFoldingAngle, calculateSegmentLength,
  calculateHeight, ScatterTrace,
} from './index';
import { doubleBarrelVaultGeometry } from './utils/double_barrel_vault';
import { setupPreview, Geometry } from './folding/preview';

const patterns = {
  'barrel-vault': ['Single-center vault', 'Explore a semicircle or horseshoe with a repeating fold.'],
  'double-barrel-vault': ['Double-center vault', 'Move two arc centers apart to shape a pointed arch.'],
  'pseudo-dome': ['Pseudo-dome', 'Fold a radial sheet into a curved enclosure.'],
};
type Pattern = keyof typeof patterns;
const brand = `<a class="brand back-link" href="#/" aria-label="ORI-KIN · all patterns"><svg width="34" height="29" viewBox="0 0 34 29" aria-hidden="true"><path fill="#43b6a2" d="M0 26 9 3l8 23z"/><path fill="#193f46" d="M9 3h16l-8 23z"/><path fill="#e87c54" d="M17 26 25 3l9 23z"/></svg>ORI-KIN</a>`;
const repo = 'https://github.com/sinkarusa/ori-kin';
const app = document.getElementById('ori-kin-app')!;
let dispose: (() => void) | undefined;

function home() {
  document.title = 'ORI-KIN · Architectural origami';
  app.innerHTML = `<main class="home">
    <header>${brand}<a href="${repo}">GitHub ↗</a></header>
    <section class="intro"><div class="eyebrow">Architectural origami</div>
      <h1>Explore folding structures.</h1>
      <p>Design a crease pattern, measure its deployed shape and check panel clearance in 3D.</p>
    </section>
    <div class="pattern-cards">${Object.entries(patterns).map(([route, [name, desc]], i) => `
      <a class="pattern-card" data-route="/${route}" href="#/${route}">
        <div class="drawing"><span>0${i+1}</span><img src="assets/${route}.svg" alt=""></div>
        <section><h2>${name} <span>↗</span></h2><p>${desc}</p></section>
      </a>`).join('')}</div>
    <footer><span>© 2024–2026 <a href="https://askk-arch.com.tr">Andrée Sonad Karaveli Kartal</a> &amp; <a href="https://github.com/sinkarusa">Sinan Karaveli</a></span><a href="${repo}/blob/main/docs/T001638.pdf">Read the thesis ↗</a></footer>
  </main>`;
}

function field(id: string, label: string, initial: number | string, step: string, min: number, max?: number) {
  return `<label class="field">${label}<input type="number" id="${id}-input" value="${initial}" step="${step}" min="${min}" ${max ? `max="${max}"` : ''}></label>`;
}

function studio(route: Pattern) {
  const dome = route === 'pseudo-dome', double = route === 'double-barrel-vault';
  const name = patterns[route][0];
  document.title = `${name} · ORI-KIN`;
  app.innerHTML = `<main class="studio">
    <header>${brand}<a class="all" href="#/">All patterns</a><h1>${name}</h1>
      <nav aria-label="Workspace">${['Design','Analyze','Fabricate'].map(task => `<button data-task="${task}">${task}</button>`).join('')}</nav>
    </header>
    <div class="three-column-layout">
      <aside class="left-panel"><h2>Geometry</h2><div class="fields">
        ${field('radius', 'Radius · m', dome ? 5 : 2, '0.1', 0.1)}
        ${field('segments', double ? 'Segments per arc' : 'Segments', dome ? 5 : 6, '1', double ? 2 : 3, 20)}
        ${dome ? '' : `${field('tiles','Tiles',1,'1',1,20)}
          ${double ? field('distance','Center distance · m',1,'0.01',0) : field('omega','Central angle · °',180,'1',1,360)}
          ${field('height','Half-row height · m','','any',0)}
          <small id="height-note"></small><button id="max-height" class="quiet">Use maximum height</button>`}
        </div>
        <div class="error" role="alert"></div>
        <details class="help"><summary>Pattern guide</summary><p>${dome ? 'Green lines are cuts. The center slits and radial cut let the sheet open as it folds.' : 'Leave height empty for triangular folds. A lower value creates trapezoids. Tiles repeat the pattern on both sides of the center.'}</p>
        <button id="diagram">View diagram</button></details>
        <button class="primary" id="export-svg">Export flat SVG</button>
        <dialog><form method="dialog"><button>Close</button></form><img alt="${name} geometry" src="assets/${dome ? 'dome_information_panel' : double ? 'double_center_barrel_vault' : 'single_barrel_vault_information_panel'}.png"></dialog>
      </aside>
      <section class="center-panel">
        <div class="view-row"><select id="fold-mode" aria-label="Pattern view">
          <option value="flat">2D crease pattern</option><option value="analytical">3D folding</option>
          <option value="kinematics">3D kinematics</option>
          <option value="thickness">Geometric clearance study</option>
          ${route === 'barrel-vault' ? '<option value="xpbd">XPBD · experimental</option>' : ''}
        </select><span class="view-note"></span></div>
        <div class="analysis-tabs" hidden><button data-study="analytical">Workspace</button><button data-study="kinematics">Kinematics</button></div>
        <div id="plot-container"></div><div id="fold-container" hidden></div>
      </section>
      <aside class="right-panel"><div id="parameter-display"></div></aside>
    </div>
  </main>`;
  const get = (id: string) => document.getElementById(id) as HTMLInputElement;
  const svgButton = get('export-svg');
  const error = app.querySelector<HTMLElement>('.error')!;
  const preview = setupPreview(app);
  const plot = get('plot-container');
  let revision = 0;
  dispose = () => { revision++; preview.dispose(); Plotly.purge(plot); };
  get('diagram').onclick = () => app.querySelector('dialog')!.showModal();
  if (!dome) get('max-height').onclick = () => { get('height-input').value = ''; void update(); };

  async function update() {
    const id = ++revision;
    svgButton.disabled = true;
    error.textContent = '';
    try {
      const r = get('radius-input').valueAsNumber;
      const n = get('segments-input').valueAsNumber;
      const m = dome ? 1 : get('tiles-input').valueAsNumber;
      const omega = double || dome ? 180 : get('omega-input').valueAsNumber;
      const a = double ? get('distance-input').valueAsNumber : 0;
      if (!(r > 0 && Number.isFinite(r))) throw Error('Enter a positive radius.');
      if (!Number.isInteger(n) || n < (double ? 2 : 3) || n > 20) throw Error(`Choose ${double ? 2 : 3}–20 whole segments.`);
      if (!Number.isInteger(m) || m < 1 || m > 20) throw Error('Choose 1–20 whole tiles.');
      if (!(omega > 0 && omega <= 360)) throw Error('Choose a central angle above 0° and at most 360°.');
      let geometry: Geometry, traces: ScatterTrace[], svg: () => Promise<string>;
      if (dome) {
        geometry = { kind:'dome', r, n };
        traces = await generatePattern(r,n);
        svg = () => createSvg(r,n);
        if (id !== revision) return;
        updatePseudoDomeParameters(r,n,app);
      } else {
        const theta = calculateSegmentAngle(omega,n);
        const s = calculateSegmentLength(r,theta), alpha = calculateFoldingAngle(theta);
        const maxH = double ? doubleBarrelVaultGeometry(r,n,a).maxH : calculateHeight(s,alpha);
        const input = get('height-input');
        input.placeholder = `Auto · ${maxH.toPrecision(5)}`;
        get('height-note').textContent = `Maximum ${maxH.toPrecision(5)} m`;
        const h = input.value === '' && !input.validity.badInput ? maxH : input.valueAsNumber;
        if (!(h > 0 && h <= maxH)) throw Error('Enter a positive height up to the maximum, or choose automatic height.');
        if (double) {
          geometry = { kind:'double',r,n,m,omega,a,h };
          traces = await generateDoubleBarrelVaultPattern(r,n,m,omega,a,{h});
          svg = () => createDoubleBarrelVaultSvg(r,n,m,omega,a,undefined,h);
          if (id !== revision) return;
          updateDoubleBarrelVaultParameters(r,n,m,a,h,app);
        } else {
          geometry = { kind:'single',n,s,h,alpha,m };
          traces = await generateBarrelVaultPattern(r,n,m,omega,h);
          svg = () => createBarrelVaultSvg(r,n,m,omega,h);
          if (id !== revision) return;
          updateBarrelVaultParameters(r,n,m,omega,h,app);
        }
      }
      preview.update(traces,geometry,() => plotTraces(traces,name));
      svgButton.onclick = async () => saveSvgToFile(await svg(),`${route}_r${r}_n${n}.svg`);
      svgButton.disabled = false;
    } catch (e) {
      if (id !== revision) return;
      error.textContent = e instanceof Error ? e.message : String(e);
      preview.clear();
      get('parameter-display').replaceChildren();
    }
  }
  app.querySelector('.fields')!.addEventListener('input',update);
  void update();
}

function render() {
  dispose?.(); dispose = undefined;
  const key = location.hash.slice(2);
  if (Object.prototype.hasOwnProperty.call(patterns,key)) studio(key as Pattern);
  else home();
}
window.addEventListener('hashchange',render);
render();

function plotTraces(traces: ScatterTrace[], title: string): void {
  const plotContainer = document.getElementById('plot-container');
  if (!plotContainer) return;

  const plotlyTraces = traces.map(trace => ({
    x: trace.x,
    y: trace.y,
    mode: 'lines',
    line: {
      color: trace.line?.color || 'black',
      width: trace.line?.width || 1,
      dash: trace.line?.dash || 'solid'
    },
    type: 'scatter'
  }));

  const layout = {
    title,
    showlegend: false,
    hovermode: false,
    xaxis: { scaleanchor: 'y', scaleratio: 1 },
    margin: { l: 50, r: 50, t: 50, b: 50 }
  };

  // @ts-ignore
  Plotly.newPlot(plotContainer, plotlyTraces, layout, { responsive: true, scrollZoom: true });
}

/**
 * Update pseudo-dome parameter display
 */
function updatePseudoDomeParameters(r: number, n: number, container: HTMLElement): void {
  const [thetas, s, A, beta, a, alpha, h, theta1, theta_l, CD, alpha11, numRadialSegments] = calculateParameters(r, n);
  const display = container.querySelector('#parameter-display') as HTMLElement;

  const formatArr = (arr: number[], decimals = 2) => arr.map(v => v.toFixed(decimals)).join(', ');
  const formatArrDeg = (arr: number[], decimals = 2) => arr.map(v => (v * 180 / Math.PI).toFixed(decimals) + '°').join(', ');
  const formatTupleArr = (arr: [number, number][], decimals = 2) =>
    arr.map(v => `(${v.map(x => (x * 180 / Math.PI).toFixed(decimals)).join(', ')})`).join(', ');

  display.innerHTML = `
    <h3>Calculated Parameters</h3>
    <div class="parameter-section">
      <h4>Input Parameters</h4>
      <div class="parameter-row"><span class="parameter-label">Radius (r):</span><span class="parameter-value">${r.toFixed(2)}</span></div>
      <div class="parameter-row"><span class="parameter-label">Segments (n):</span><span class="parameter-value">${n}</span></div>
    </div>
    <div class="parameter-section">
      <h4>Segment Angles (θ)</h4>
      <div class="parameter-value">${formatArrDeg(thetas)}</div>
    </div>
    <div class="parameter-section">
      <h4>Segment Lengths (s)</h4>
      <div class="parameter-value">${formatArr(s)}</div>
    </div>
    <div class="parameter-section">
      <h4>Folding Angles (α)</h4>
      <div class="parameter-value">${formatTupleArr(alpha)}</div>
    </div>
    <div class="parameter-section">
      <h4>Heights (h)</h4>
      <div class="parameter-value">${formatArr(h)}</div>
    </div>
    <div class="parameter-section">
      <h4>Properties</h4>
      <div class="parameter-row"><span class="parameter-label">Radial segments:</span><span class="parameter-value">${numRadialSegments}</span></div>
    </div>
  `;
}

/**
 * Update barrel vault parameter display
 */
function updateBarrelVaultParameters(r: number, n: number, m: number, omega: number, h: number, container: HTMLElement): void {
  const theta = calculateSegmentAngle(omega, n);
  const s = calculateSegmentLength(r, theta);
  const alpha = calculateFoldingAngle(theta);
  const hMax = calculateHeight(s, alpha);
  const totalWidth = n * s;
  const totalHeight = 4 * h * (2 * m - 1);

  const display = container.querySelector('#parameter-display') as HTMLElement;
  display.innerHTML = `
    <h3>Calculated Parameters</h3>
    <div class="parameter-section">
      <h4>Input Parameters</h4>
      <div class="parameter-row"><span class="parameter-label">Radius (r):</span><span class="parameter-value">${r.toFixed(2)}</span></div>
      <div class="parameter-row"><span class="parameter-label">Segments (n):</span><span class="parameter-value">${n}</span></div>
      <div class="parameter-row"><span class="parameter-label">Tiles (m):</span><span class="parameter-value">${m}</span></div>
      <div class="parameter-row"><span class="parameter-label">Omega (Ω):</span><span class="parameter-value">${omega.toFixed(2)}°</span></div>
    </div>
    <div class="parameter-section">
      <h4>Calculated</h4>
      <div class="parameter-row"><span class="parameter-label">θ:</span><span class="parameter-value">${theta.toFixed(2)}°</span></div>
      <div class="parameter-row"><span class="parameter-label">s:</span><span class="parameter-value">${s.toFixed(2)}</span></div>
      <div class="parameter-row"><span class="parameter-label">α:</span><span class="parameter-value">${alpha.toFixed(2)}°</span></div>
      <div class="parameter-row"><span class="parameter-label">h:</span><span class="parameter-value">${h.toFixed(2)} (max: ${hMax.toFixed(2)})</span></div>
    </div>
    <div class="parameter-section">
      <h4>Pattern Properties</h4>
      <div class="parameter-row"><span class="parameter-label">Total Width:</span><span class="parameter-value">${totalWidth.toFixed(2)}</span></div>
      <div class="parameter-row"><span class="parameter-label">Total Height:</span><span class="parameter-value">${totalHeight.toFixed(2)}</span></div>
    </div>
  `;
}

/**
 * Update double barrel vault parameter display
 */
function updateDoubleBarrelVaultParameters(r: number, n: number, m: number, a: number, h: number, container: HTMLElement): void {
  const theta = Math.acos(a / (2 * r)) * 180 / Math.PI / n;
  const s = calculateSegmentLength(r, theta);
  const { alpha1, alpha2, beta } = doubleBarrelVaultGeometry(r,n,a);
  const totalWidth = 2 * n * s;
  const totalHeight = 4 * h * (2 * m - 1);

  const display = container.querySelector('#parameter-display') as HTMLElement;
  display.innerHTML = `
    <h3>Calculated Parameters</h3>
    <div class="parameter-section">
      <h4>Input Parameters</h4>
      <div class="parameter-row"><span class="parameter-label">Radius (r):</span><span class="parameter-value">${r.toFixed(2)}</span></div>
      <div class="parameter-row"><span class="parameter-label">Segments per arc (n):</span><span class="parameter-value">${n} (${2 * n} total)</span></div>
      <div class="parameter-row"><span class="parameter-label">Tiles (m):</span><span class="parameter-value">${m}</span></div>
      <div class="parameter-row"><span class="parameter-label">Distance (a):</span><span class="parameter-value">${a.toFixed(2)}</span></div>
    </div>
    <div class="parameter-section">
      <h4>Calculated</h4>
      <div class="parameter-row"><span class="parameter-label">θ:</span><span class="parameter-value">${theta.toFixed(2)}°</span></div>
      <div class="parameter-row"><span class="parameter-label">s:</span><span class="parameter-value">${s.toFixed(2)}</span></div>
      <div class="parameter-row"><span class="parameter-label">α1:</span><span class="parameter-value">${alpha1.toFixed(2)}°</span></div>
      <div class="parameter-row"><span class="parameter-label">α2:</span><span class="parameter-value">${alpha2.toFixed(2)}°</span></div>
      <div class="parameter-row"><span class="parameter-label">β:</span><span class="parameter-value">${beta.toFixed(2)}°</span></div>
      <div class="parameter-row"><span class="parameter-label">h:</span><span class="parameter-value">${h.toFixed(2)}</span></div>
    </div>
    <div class="parameter-section">
      <h4>Pattern Properties</h4>
      <div class="parameter-row"><span class="parameter-label">Total Width:</span><span class="parameter-value">${totalWidth.toFixed(2)}</span></div>
      <div class="parameter-row"><span class="parameter-label">Total Height:</span><span class="parameter-value">${totalHeight.toFixed(2)}</span></div>
    </div>
  `;
}

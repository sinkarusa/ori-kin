import type { ScatterTrace } from '../utils/pattern_generator';
import { getBarrelVaultConfig, getDoubleBarrelVaultConfig, getPseudoDomeConfig } from '../utils/configLoader';
import { createAnalyticalSolver, VaultGeometry } from './analytical';
import { buildMesh } from './mesh';
import { createSolver } from './solver';
import { createDome } from './dome';
import { createDoubleVault } from './doubleVault';

export type Geometry =
  | ({ kind: 'single'; m: number } & VaultGeometry)
  | { kind: 'double'; r: number; n: number; m: number; omega: number; a: number; h?: number }
  | { kind: 'dome'; r: number; n: number };

async function prepare(traces: ScatterTrace[], geometry: Geometry, xpbd: boolean) {
  if (geometry.kind === 'dome') {
    const { colors } = await getPseudoDomeConfig();
    return createDome(traces, { ...geometry, colors });
  }
  const config = await (geometry.kind === 'single' ? getBarrelVaultConfig() : getDoubleBarrelVaultConfig());
  const colors = {
    mountain: config.colors.fold_color_1, valley: config.colors.fold_color_2, boundary: config.colors.connecting_color,
  };
  if (geometry.kind === 'double') return createDoubleVault(traces, { ...geometry, colors });
  if (!(geometry.h > 0)) throw new Error('Choose a positive height to fold the sheet.');
  const mesh = buildMesh(traces, { colors });
  return { mesh, solver: xpbd ? createSolver(mesh) : createAnalyticalSolver(mesh, geometry) };
}

export function setupPreview(container: HTMLElement) {
  const mode = container.querySelector<HTMLSelectElement>('#fold-mode')!;
  const settings = { thickness: 20, gap: 15, bevel: 0, highlight: true, reference: false };
  if (new URLSearchParams(location.search).has('thickness')) mode.value = 'thickness';
  if (new URLSearchParams(location.search).has('kinematics')) mode.value = 'kinematics';
  const tasks = container.querySelectorAll<HTMLButtonElement>('[data-task]');
  let task = mode.value === 'kinematics' ? 'Analyze' : mode.value === 'thickness' ? 'Fabricate' : 'Design';
  let study = task === 'Analyze' ? 'kinematics' : 'analytical';
  const tabs = container.querySelector<HTMLElement>('.analysis-tabs')!;
  const studies = tabs.querySelectorAll<HTMLButtonElement>('[data-study]');
  studies.forEach(button => button.onclick = () => {
    study = mode.value = button.dataset.study!;
    void render();
  });
  let designMode = 'flat';
  tasks.forEach(button => button.onclick = () => {
    task = button.dataset.task!;
    mode.value = task === 'Design' ? designMode : task === 'Analyze' ? study : 'thickness';
    void render();
  });
  const stage = container.querySelector<HTMLElement>('#fold-container')!;
  const plot = container.querySelector<HTMLElement>('#plot-container')!;
  let progress = 0.35;
  let unmount: (() => void) | undefined;
  let generation = 0;
  let pattern: { traces: ScatterTrace[]; geometry: Geometry; drawFlat: () => void } | undefined;

  function dispose() {
    generation++;
    unmount?.();
    unmount = undefined;
  }

  async function render() {
    tasks.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.task === task)));
    tabs.hidden = task !== 'Analyze';
    studies.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.study === study)));
    container.querySelector('#parameter-display')!.toggleAttribute('hidden', task !== 'Design');
    container.querySelector('.view-note')!.textContent = mode.value === 'flat' ? 'Scroll to zoom' : 'Drag to orbit · Scroll to zoom';
    dispose();
    plot.hidden = !pattern || mode.value !== 'flat';
    stage.hidden = !pattern || mode.value === 'flat';
    if (!pattern) return;
    const { traces, geometry, drawFlat } = pattern;
    const id = generation;
    if (stage.hidden) return drawFlat();
    stage.textContent = 'Loading 3D preview…';
    try {
      const [{ mountView }, { mesh, solver }] = await Promise.all([
        import('./view'), prepare(traces, geometry, mode.value === 'xpbd'),
      ]);
      if (id !== generation) return;
      if (mode.value === 'kinematics' && mesh.edges.length > 3500) {
        throw new Error('For interactive kinematics choose fewer segments or tiles (up to 3,500 edges).');
      }
      stage.replaceChildren();
      unmount = mountView(stage, mesh, solver, {
        initialProgress: progress,
        onProgress: value => { progress = value; },
        analysis: task === 'Analyze' && study === 'analytical' ? { geometry, host: container.querySelector<HTMLElement>('.right-panel')! } : undefined,
        mechanism: mode.value === 'kinematics' ? { geometry, host: container.querySelector<HTMLElement>('.right-panel')! } : undefined,
        relaxWhilePaused: mode.value === 'xpbd',
        lab: mode.value === 'thickness' ? { host: container.querySelector<HTMLElement>('.right-panel')!, settings } : undefined,
      });
    } catch (error) {
      if (id === generation) stage.textContent = `Preview unavailable: ${error instanceof Error ? error.message : error}`;
    }
  }

  mode.addEventListener('change', () => {
    task = mode.value === 'thickness' ? 'Fabricate' : mode.value === 'kinematics' ? 'Analyze' : 'Design';
    if (task === 'Analyze') study = 'kinematics';
    if (task === 'Design') designMode = mode.value;
    void render();
  });
  return {
    dispose,
    clear() {
      pattern = undefined;
      void render();
    },
    update(traces: ScatterTrace[], geometry: Geometry, drawFlat: () => void) {
      pattern = { traces, geometry, drawFlat };
      void render();
    },
  };
}

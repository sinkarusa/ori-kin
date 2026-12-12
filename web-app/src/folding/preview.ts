import type { ScatterTrace } from '../utils/pattern_generator';
import { getBarrelVaultConfig, getDoubleBarrelVaultConfig, getPseudoDomeConfig } from '../utils/configLoader';
import { createAnalyticalSolver, VaultGeometry } from './analytical';
import { buildMesh } from './mesh';
import { createSolver } from './solver';
import { createDome } from './dome';
import { createDoubleVault } from './doubleVault';

type Geometry =
  | ({ kind: 'single' } & VaultGeometry)
  | { kind: 'double'; r: number; n: number; m: number; omega: number; a: number }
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
  const stage = container.querySelector<HTMLElement>('#fold-container')!;
  const plot = container.querySelector<HTMLElement>('#plot-container')!;
  let progress = 0.35;
  let unmount: (() => void) | undefined;
  let generation = 0;
  let pattern: { traces: ScatterTrace[]; geometry: Geometry; drawFlat: () => void } | undefined;

  function dispose() {
    const slider = stage.querySelector<HTMLInputElement>('[aria-label="Fold progress"]');
    if (slider) progress = slider.valueAsNumber;
    generation++;
    unmount?.();
    unmount = undefined;
  }

  async function render() {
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
      stage.replaceChildren();
      unmount = mountView(stage, mesh, solver, {
        initialProgress: progress,
        relaxWhilePaused: mode.value === 'xpbd',
        lab: mode.value === 'thickness' ? { host: container.querySelector<HTMLElement>('.right-panel')!, settings } : undefined,
      });
    } catch (error) {
      if (id === generation) stage.textContent = `Preview unavailable: ${error instanceof Error ? error.message : error}`;
    }
  }

  mode.addEventListener('change', render);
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

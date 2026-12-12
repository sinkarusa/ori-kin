/**
 * Interactive Three.js viewer for the Barrel Vault folding prototype.
 *
 * Renders a FoldMesh driven by a FoldSolver, with orbit controls and
 * play/pause, fold/unfold direction, a progress slider and reset.
 * The geometry is an idealised preview; the UI says so.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { FoldMesh, FoldSolver } from './model';
import { mountLab, LabSettings } from './thickness';
import { mountAnalysis } from './inspector';
import type { Geometry } from './preview';
import { mountKinematics } from './kinematics';

/** Seconds for a full fold (progress 0 → 1) at normal playback speed. */
const FOLD_DURATION_S = 6;
/** Maximum frame delta fed into playback, so tab switches don't jump. */
const MAX_DT_S = 0.1;

const EDGE_COLORS: Record<'M' | 'V' | 'B', THREE.Color> = {
  M: new THREE.Color(0xd62828), // mountain: red
  V: new THREE.Color(0x1d4ed8), // valley: blue
  B: new THREE.Color(0x222222), // boundary: near-black
};

const STYLE_ID = 'ok-fold-view-style';
let styleRefs = 0;

const CSS = `
.ok-fold-view { position: relative; display: flex; flex-direction: column; width: 100%; height: 100%; min-height: 320px; font-family: inherit; }
.ok-fold-view__stage { position: relative; flex: 1 1 auto; min-height: 240px; overflow: hidden; background: #f4f5f7; border-radius: 6px; }
.ok-fold-view__stage canvas { display: block; width: 100%; height: 100%; touch-action: none; }
.ok-fold-view__badge { position: absolute; top: 8px; left: 8px; padding: 4px 8px; font-size: 12px; line-height: 1.3; color: #7a4b00; background: rgba(255, 243, 205, 0.92); border: 1px solid #f0c36d; border-radius: 4px; pointer-events: none; max-width: calc(100% - 16px); }
.ok-fold-view__legend { position: absolute; bottom: 8px; right: 8px; display: flex; gap: 10px; padding: 3px 8px; font-size: 11px; color: #333; background: rgba(255,255,255,0.85); border-radius: 4px; pointer-events: none; }
.ok-fold-view__legend span::before { content: ''; display: inline-block; width: 14px; height: 3px; margin-right: 4px; vertical-align: middle; background: currentColor; }
.ok-fold-view__controls { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 8px 0 0; }
.ok-fold-view__controls button { padding: 4px 10px; font: inherit; font-size: 13px; cursor: pointer; border: 1px solid #bbb; border-radius: 4px; background: #fff; }
.ok-fold-view__controls button:hover { background: #f0f0f0; }
.ok-fold-view__controls input[type=range] { flex: 1 1 140px; min-width: 100px; }
.ok-fold-view__readout { min-width: 9em; font-size: 13px; font-variant-numeric: tabular-nums; color: #333; }
.ok-fold-view__error { padding: 16px; color: #8a1c1c; background: #fdecec; border: 1px solid #f5b5b5; border-radius: 6px; }
`;

function acquireStyle(): void {
  styleRefs++;
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = CSS;
  document.head.appendChild(style);
}

function releaseStyle(): void {
  styleRefs = Math.max(0, styleRefs - 1);
  if (styleRefs === 0) document.getElementById(STYLE_ID)?.remove();
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K, className?: string, text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function allFinite(a: Float64Array): boolean {
  for (let i = 0; i < a.length; i++) if (!Number.isFinite(a[i])) return false;
  return true;
}

export interface ViewOptions {
  /** Progress shown on mount and after Reset (0 = flat sheet, 1 = flat-folded). Default 0.35. */
  initialProgress?: number;
  onProgress?: (value: number) => void;
  analysis?: { host: HTMLElement; geometry: Geometry };
  mechanism?: { host: HTMLElement; geometry: Geometry };
  /** Iterative solvers keep changing positions after the target stops moving. */
  relaxWhilePaused?: boolean;
  lab?: { host: HTMLElement; settings: LabSettings };
}

/**
 * Mount the viewer into `container`. Returns a cleanup function that stops
 * the animation loop, releases GPU resources and removes the DOM it added.
 */
export function mountView(
  container: HTMLElement, mesh: FoldMesh, solver: FoldSolver, options: ViewOptions = {},
): () => void {
  const initialProgress = Math.min(1, Math.max(0, options.initialProgress ?? 0.35));
  acquireStyle();
  const root = el('div', 'ok-fold-view');
  container.appendChild(root);

  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true });
  } catch (err) {
    root.appendChild(el('div', 'ok-fold-view__error',
      '3D folding requires WebGL 2. You can still view and export the 2D pattern.'));
    console.error('[fold-view] WebGLRenderer failed:', err);
    return () => { root.remove(); releaseStyle(); };
  }

  // ---- DOM ----
  const stage = el('div', 'ok-fold-view__stage');
  const badge = el('div', 'ok-fold-view__badge',
    'Zero-thickness preview · no collision checks');
  const legend = el('div', 'ok-fold-view__legend');
  for (const [label, c] of [['Mountain', EDGE_COLORS.M], ['Valley', EDGE_COLORS.V]] as const) {
    const s = el('span', undefined, label);
    s.style.color = `#${c.getHexString()}`;
    legend.appendChild(s);
  }
  const controls = el('div', 'ok-fold-view__controls');
  const playBtn = el('button', undefined, 'Play');
  const dirBtn = el('button', undefined, 'Reverse');
  const resetBtn = el('button', undefined, 'Reset');
  const slider = el('input');
  const readout = el('span', 'ok-fold-view__readout');
  playBtn.type = dirBtn.type = resetBtn.type = 'button';
  slider.type = 'range';
  slider.min = '0';
  slider.max = '1';
  slider.step = '0.001';
  slider.value = '0';
  slider.setAttribute('aria-label', 'Fold progress');
  controls.append(playBtn, dirBtn, slider, readout, resetBtn);

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearColor(0xf4f5f7, 1);
  stage.append(renderer.domElement, badge, legend);
  root.append(stage, controls);

  // ---- Scene ----
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, 1, 0.01, 1000);
  scene.add(camera);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8899aa, 0.9));
  const keyLight = new THREE.DirectionalLight(0xffffff, 1.4);
  keyLight.position.set(1, 2, 3);
  camera.add(keyLight); // follows the view so the paper never goes dark

  const initialPositions = Float64Array.from(mesh.positions);
  const vertexCount = mesh.positions.length / 3;

  const surfaceGeom = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(new Float32Array(mesh.positions.length), 3);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  surfaceGeom.setAttribute('position', posAttr);
  surfaceGeom.setIndex(vertexCount > 65535 ? new THREE.Uint32BufferAttribute(mesh.triangles, 1)
    : new THREE.Uint16BufferAttribute(mesh.triangles, 1));

  // Two-tone paper: front and back faces get different colours.
  const matCommon = { flatShading: true, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 };
  const frontMat = new THREE.MeshStandardMaterial({ ...matCommon, color: 0xfaf3e0, roughness: 0.85, side: THREE.FrontSide });
  const backMat = new THREE.MeshStandardMaterial({ ...matCommon, color: 0xc9d8e8, roughness: 0.85, side: THREE.BackSide });
  const frontMesh = new THREE.Mesh(surfaceGeom, frontMat);
  const backMesh = new THREE.Mesh(surfaceGeom, backMat);

  const edgeGeom = new THREE.BufferGeometry();
  const edgePos = new THREE.BufferAttribute(new Float32Array(mesh.edges.length * 6), 3);
  edgePos.setUsage(THREE.DynamicDrawUsage);
  const edgeCol = new Float32Array(mesh.edges.length * 6);
  mesh.edges.forEach(([, , kind], i) => {
    const c = EDGE_COLORS[kind] ?? EDGE_COLORS.B;
    edgeCol.set([c.r, c.g, c.b, c.r, c.g, c.b], i * 6);
  });
  edgeGeom.setAttribute('position', edgePos);
  edgeGeom.setAttribute('color', new THREE.BufferAttribute(edgeCol, 3));
  const edgeMat = new THREE.LineBasicMaterial({ vertexColors: true });
  const edgeLines = new THREE.LineSegments(edgeGeom, edgeMat);

  const model = new THREE.Group();
  model.add(frontMesh, backMesh, edgeLines);
  scene.add(model);
  let dirty = true;
  const lab = options.lab && mountLab(options.lab.host, mesh, model, options.lab.settings, () => { dirty = true; });
  const mechanism = options.mechanism && mountKinematics(options.mechanism, mesh, model, () => { dirty = true; }, () => {
    playing = false;
    updateUi();
  });

  function syncGeometry(): void {
    const src = mesh.positions;
    if (!allFinite(src)) return; // keep last good frame if the solver diverges
    const dst = posAttr.array as Float32Array;
    for (let i = 0; i < src.length; i++) dst[i] = src[i];
    posAttr.needsUpdate = true;
    surfaceGeom.computeVertexNormals();
    surfaceGeom.computeBoundingSphere();

    const e = edgePos.array as Float32Array;
    for (let k = 0; k < mesh.edges.length; k++) {
      const a = mesh.edges[k][0] * 3, b = mesh.edges[k][1] * 3, o = k * 6;
      e[o] = src[a]; e[o + 1] = src[a + 1]; e[o + 2] = src[a + 2];
      e[o + 3] = src[b]; e[o + 4] = src[b + 1]; e[o + 5] = src[b + 2];
    }
    edgePos.needsUpdate = true;
    edgeGeom.computeBoundingSphere();
    if (lab) {
      const active = lab.update();
      edgeLines.visible = frontMesh.visible = backMesh.visible = !active;
      legend.style.display = active ? 'none' : 'flex';
      badge.textContent = active ? 'Geometric clearance · centered hinges only' : 'Zero-thickness reference · checks use panel settings';
    }
    if (mechanism) {
      badge.textContent = mechanism.status();
      edgeLines.visible = frontMesh.visible = backMesh.visible = false;
      legend.style.display = 'none';
    }
  }

  // Frame the flat sheet; centre it at the origin via the group.
  syncGeometry();
  const bounds = new THREE.Box3().setFromBufferAttribute(posAttr);
  const centre = bounds.getCenter(new THREE.Vector3());
  const radius = Math.max(bounds.getSize(new THREE.Vector3()).length() / 2, 1e-6);
  model.position.copy(centre).negate();

  camera.up.set(0, 0, 1);
  const orbit = new OrbitControls(camera, renderer.domElement);
  orbit.enableDamping = true;
  orbit.dampingFactor = 0.1;
  orbit.minDistance = radius * 0.2;
  orbit.maxDistance = radius * 20;
  camera.near = radius / 100;
  camera.far = radius * 100;

  function resetCamera(): void {
    const halfFov = THREE.MathUtils.degToRad(camera.fov / 2);
    const limitingAngle = Math.atan(Math.tan(halfFov) * Math.min(1, camera.aspect));
    const dist = radius / Math.sin(limitingAngle) * 1.1;
    camera.position.set(0.6, -0.9, 0.9).normalize().multiplyScalar(dist);
    camera.lookAt(0, 0, 0);
    camera.updateProjectionMatrix();
    orbit.target.set(0, 0, 0);
    orbit.update();
  }
  orbit.addEventListener('change', () => { dirty = true; });
  if (lab || mechanism) {
    const fit = el('button', undefined, 'Fit view');
    fit.type = 'button';
    fit.title = 'Center and zoom to the current pose';
    fit.onclick = () => {
      const sphere = surfaceGeom.boundingSphere!;
      const direction = camera.position.clone().sub(orbit.target).normalize();
      const halfAngle = Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * Math.min(1, camera.aspect));
      orbit.target.copy(sphere.center).add(model.position);
      camera.position.copy(orbit.target).addScaledVector(direction, sphere.radius * 1.05 / Math.sin(halfAngle));
      orbit.update();
    };
    controls.append(fit);
  }

  // ---- Playback state ----
  let progress = 0;
  let direction: 1 | -1 = 1;
  let playing = false;

  const inspector = options.analysis && mountAnalysis(options.analysis.host, options.analysis.geometry, mesh, t => {
    playing = false;
    setProgress(t);
    updateUi();
  });
  function updateUi(): void {
    playBtn.textContent = playing ? 'Pause' : 'Play';
    dirBtn.textContent = direction > 0 ? 'Unfold' : 'Fold';
    dirBtn.title = direction > 0 ? 'Play in reverse (unfold)' : 'Play forward (fold)';
    slider.value = progress.toFixed(3);
    const verb = playing ? (direction > 0 ? 'Folding' : 'Unfolding') : 'Paused';
    readout.textContent = `${verb} · ${(progress * 100).toFixed(0)}%`;
  }

  function setProgress(t: number): void {
    progress = Math.min(1, Math.max(0, t));
    solver.setProgress(progress);
    options.onProgress?.(progress);
    inspector?.update(progress);
    mechanism?.update();
    dirty = true;
  }

  const onPlay = (): void => {
    if (!playing) {
      // At the end of travel, playing again turns around instead of doing nothing.
      if (direction > 0 && progress >= 1) direction = -1;
      else if (direction < 0 && progress <= 0) direction = 1;
    }
    playing = !playing;
    updateUi();
  };
  const onDirection = (): void => {
    direction = direction > 0 ? -1 : 1;
    playing = true;
    updateUi();
  };
  const onSlider = (): void => {
    playing = false;
    setProgress(parseFloat(slider.value));
    updateUi();
  };
  const onReset = (): void => {
    playing = false;
    direction = 1;
    mesh.positions.set(initialPositions);
    solver.setProgress(0);
    setProgress(initialProgress);
    syncGeometry();
    resetCamera();
    updateUi();
  };
  playBtn.addEventListener('click', onPlay);
  dirBtn.addEventListener('click', onDirection);
  slider.addEventListener('input', onSlider);
  resetBtn.addEventListener('click', onReset);

  setProgress(initialProgress);
  updateUi();

  // ---- Resize ----
  function resize(): void {
    const w = Math.max(1, stage.clientWidth);
    const h = Math.max(1, stage.clientHeight);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    dirty = true;
  }
  resize();
  resetCamera();
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
  ro?.observe(stage);
  if (!ro) window.addEventListener('resize', resize);

  // ---- Context loss ----
  let contextLost = false;
  const onLost = (e: Event): void => { e.preventDefault(); contextLost = true; };
  const onRestored = (): void => { contextLost = false; dirty = true; };
  renderer.domElement.addEventListener('webglcontextlost', onLost);
  renderer.domElement.addEventListener('webglcontextrestored', onRestored);

  // ---- Loop ----
  let rafId = 0;
  let last = performance.now();
  let disposed = false;
  function frame(now: number): void {
    if (disposed) return;
    rafId = requestAnimationFrame(frame);
    const dt = Math.min(MAX_DT_S, (now - last) / 1000);
    last = now;

    if (playing) {
      setProgress(progress + direction * dt / FOLD_DURATION_S);
      if ((direction > 0 && progress >= 1) || (direction < 0 && progress <= 0)) playing = false;
      updateUi();
    }
    orbit.update();
    if (contextLost || (!dirty && !options.relaxWhilePaused)) return;
    dirty = false;
    try {
      solver.step(); // keep relaxing toward the target even while paused
    } catch (err) {
      playing = false;
      updateUi();
      console.error('[fold-view] solver.step failed:', err);
    }
    syncGeometry();
    renderer.render(scene, camera);
  }
  rafId = requestAnimationFrame(frame);

  // ---- Cleanup ----
  return () => {
    if (disposed) return;
    disposed = true;
    cancelAnimationFrame(rafId);
    ro?.disconnect();
    if (!ro) window.removeEventListener('resize', resize);
    playBtn.removeEventListener('click', onPlay);
    dirBtn.removeEventListener('click', onDirection);
    slider.removeEventListener('input', onSlider);
    resetBtn.removeEventListener('click', onReset);
    renderer.domElement.removeEventListener('webglcontextlost', onLost);
    renderer.domElement.removeEventListener('webglcontextrestored', onRestored);
    lab?.dispose();
    inspector?.dispose();
    mechanism?.dispose();
    orbit.dispose();
    surfaceGeom.dispose();
    edgeGeom.dispose();
    frontMat.dispose();
    backMat.dispose();
    edgeMat.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
    root.remove();
    releaseStyle();
  };
}

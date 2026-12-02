import * as THREE from 'three';
import { createRng } from './workload.js';
import { createLegacyAdapter, createRefactoredAdapter } from './adapters.js';
import { BASE_PLANETS } from '../scenes/solarSystem.js';

/**
 * Benchmark "antes x depois". Indicadores medidos:
 *  1. Tempo de quadro (CPU) e FPS por quantidade de entidades
 *  2. Quantidade de entidades suportadas a 60 FPS (orçamento de 16,7 ms)
 *  3. Vazamento de memória de GPU após ciclos de criar/remover
 *  4. Erros não tratados durante a execução (incluindo cliques)
 */
const SCALE_STEPS = [100, 250, 500, 1000, 2000, 3000, 4000, 6000, 8000];
const WARMUP_FRAMES = 15;
const MEASURE_FRAMES = 60;
const FRAME_BUDGET_MS = 1000 / 60;
const ABORT_MS = 150; // para de escalar se um quadro passar disso
const SEED = 2026;

const nextFrame = () => new Promise((r) => requestAnimationFrame(r));
const statusEl = document.getElementById('status');
const outEl = document.getElementById('results');
const log = (msg) => { statusEl.textContent = msg; console.log('[bench]', msg); };

let errorsInPhase = 0;
const errorMessages = [];
window.addEventListener('error', (e) => {
  errorsInPhase++;
  if (errorMessages.length < 5) errorMessages.push(e.message);
  e.preventDefault(); // não para o benchmark
});

function makeContainer() {
  const div = document.createElement('div');
  div.style.cssText = 'width:960px;height:540px;position:relative;';
  document.getElementById('stage').appendChild(div);
  return div;
}

async function measureFrames(adapter, frames) {
  const tickTimes = [];
  let first = null;
  let last = null;
  for (let i = 0; i < frames; i++) {
    const ts = await nextFrame();
    if (first === null) first = ts;
    last = ts;
    const t0 = performance.now();
    adapter.tick();
    tickTimes.push(performance.now() - t0);
  }
  tickTimes.sort((a, b) => a - b);
  const avg = tickTimes.reduce((s, v) => s + v, 0) / tickTimes.length;
  const p95 = tickTimes[Math.floor(tickTimes.length * 0.95)];
  const fps = (frames - 1) / ((last - first) / 1000);
  return { avgMs: +avg.toFixed(2), p95Ms: +p95.toFixed(2), fps: +fps.toFixed(1) };
}

async function leakTest(adapter) {
  adapter.tick();
  const before = adapter.renderer.info.memory.geometries;
  for (let cycle = 0; cycle < 5; cycle++) {
    adapter.spawn(200);
    adapter.tick();
    adapter.tick();
    adapter.removeSpawned(200);
    adapter.tick();
  }
  const after = adapter.renderer.info.memory.geometries;
  return { geometriesBefore: before, geometriesAfter: after, leaked: after - before };
}

function clickAt(adapter, x, y) {
  const rect = adapter.canvas.getBoundingClientRect();
  adapter.canvas.dispatchEvent(new PointerEvent('pointerdown', {
    clientX: rect.left + x, clientY: rect.top + y, bubbles: true, pointerId: 1, button: 0
  }));
}

async function clickTest(adapter, rng) {
  adapter.tick();
  errorsInPhase = 0;
  const rect = adapter.canvas.getBoundingClientRect();
  let clicks = 0;
  // 16 cliques sobre as trajetórias orbitais (8 ângulos x 2 planetas)
  for (const { distance } of BASE_PLANETS) {
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2 + 0.2;
      const p = new THREE.Vector3(Math.cos(a) * distance, 0, Math.sin(a) * distance).project(adapter.camera);
      clickAt(adapter, ((p.x + 1) / 2) * rect.width, ((1 - p.y) / 2) * rect.height);
      clicks++;
    }
  }
  // 14 cliques em posições aleatórias (mesma semente nas duas versões)
  for (let i = 0; i < 14; i++) {
    clickAt(adapter, rng() * rect.width, rng() * rect.height);
    clicks++;
  }
  await nextFrame();
  return { clicks, errors: errorsInPhase };
}

async function scaleTest(adapter) {
  const rows = [];
  for (const target of SCALE_STEPS) {
    const extra = target - adapter.spawnedCount();
    if (extra > 0) adapter.spawn(extra);
    errorsInPhase = 0;
    for (let i = 0; i < WARMUP_FRAMES; i++) { await nextFrame(); adapter.tick(); }
    const m = await measureFrames(adapter, MEASURE_FRAMES);
    rows.push({ entities: target, ...m, drawCalls: adapter.renderer.info.render.calls,
      gpuGeometries: adapter.renderer.info.memory.geometries, errors: errorsInPhase });
    log(`${adapter.label}: ${target} entidades -> ${m.avgMs} ms/quadro`);
    if (m.avgMs > ABORT_MS) break;
  }
  const ok = rows.filter((r) => r.avgMs <= FRAME_BUDGET_MS);
  return { rows, maxEntitiesAt60fps: ok.length ? ok[ok.length - 1].entities : 0 };
}

async function runVersion(factory) {
  const container = makeContainer();
  const adapter = factory(container, createRng(SEED));
  log(`${adapter.label}: teste de vazamento...`);
  const leak = await leakTest(adapter);
  log(`${adapter.label}: teste de cliques...`);
  const clicks = await clickTest(adapter, createRng(SEED + 1));
  log(`${adapter.label}: teste de escala...`);
  const scale = await scaleTest(adapter);
  const label = adapter.label;
  adapter.destroy();
  container.remove();
  return { label, leak, clicks, scale };
}

function render(results) {
  const [a, d] = results.versions;
  const allSteps = SCALE_STEPS.filter((s) => a.scale.rows.some((r) => r.entities === s) || d.scale.rows.some((r) => r.entities === s));
  const cell = (v, s, key) => {
    const r = v.scale.rows.find((x) => x.entities === s);
    return r ? r[key] : '—';
  };
  outEl.innerHTML = `
    <h2>Resumo</h2>
    <table>
      <tr><th>Indicador</th><th>${a.label}</th><th>${d.label}</th></tr>
      <tr><td>Entidades suportadas a 60 FPS (≤ 16,7 ms de CPU/quadro)</td><td>${a.scale.maxEntitiesAt60fps}</td><td>${d.scale.maxEntitiesAt60fps}</td></tr>
      <tr><td>Geometrias presas na GPU após 5 ciclos de criar/remover 200</td><td>${a.leak.leaked}</td><td>${d.leak.leaked}</td></tr>
      <tr><td>Erros em ${a.clicks.clicks} cliques</td><td>${a.clicks.errors}</td><td>${d.clicks.errors}</td></tr>
    </table>
    <h2>Tempo médio de quadro (ms) — menor é melhor</h2>
    <table>
      <tr><th>Entidades</th><th>Antes: média</th><th>Antes: p95</th><th>Antes: FPS</th><th>Depois: média</th><th>Depois: p95</th><th>Depois: FPS</th></tr>
      ${allSteps.map((s) => `<tr><td>${s}</td><td>${cell(a, s, 'avgMs')}</td><td>${cell(a, s, 'p95Ms')}</td><td>${cell(a, s, 'fps')}</td><td>${cell(d, s, 'avgMs')}</td><td>${cell(d, s, 'p95Ms')}</td><td>${cell(d, s, 'fps')}</td></tr>`).join('')}
    </table>
    <p class="note">"—" = etapa não executada porque a versão já passou de ${ABORT_MS} ms por quadro. Erros vistos: ${errorMessages.join(' | ') || 'nenhum'}</p>`;
}

async function run() {
  document.getElementById('run').disabled = true;
  errorMessages.length = 0;
  const results = {
    date: new Date().toISOString(),
    userAgent: navigator.userAgent,
    devicePixelRatio: window.devicePixelRatio,
    canvas: '960x540',
    versions: []
  };
  results.versions.push(await runVersion(createLegacyAdapter));
  results.versions.push(await runVersion(createRefactoredAdapter));
  results.errorMessages = [...errorMessages];
  window.__benchResults = results;
  render(results);
  log('Concluído.');
  const blob = new Blob([JSON.stringify(results, null, 2)], { type: 'application/json' });
  const link = document.getElementById('download');
  link.href = URL.createObjectURL(blob);
  link.style.display = 'inline';
  document.getElementById('run').disabled = false;
}

document.getElementById('run').addEventListener('click', run);
if (new URLSearchParams(location.search).has('auto')) run();

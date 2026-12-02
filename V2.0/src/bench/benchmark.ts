import * as THREE from 'three';
import { classifyHardware, probeHardware } from '../engine';
import { BASE_PLANETS, createRng } from '../app/scene';
import { createV1Adapter, createV2Adapter, type BenchAdapter } from './adapters';

/**
 * Benchmark V1 × V2 com a mesma carga (semente fixa) e o mesmo canvas 960×540, DPR 1.
 * Diferença em relação ao benchmark da V1: o critério de "60 FPS" usa o INTERVALO
 * REAL entre quadros (inclui espera pela GPU), não só o tempo de CPU.
 */
const STEPS = [1000, 2000, 4000, 8000, 16000, 32000, 64000];
const WARMUP = 15;
const FRAMES = 60;
const TARGET_MS = 1000 / 58; // ≥ 58 FPS conta como 60 FPS
const ABORT_MS = 120;
const SEED = 2026;

interface Row { entities: number; frameMs: number; fps: number; cpuMs: number; cpuP95: number; drawCalls: number; errors: number }
interface VersionResult {
  label: string;
  leak: { before: number; after: number; leaked: number };
  clicks: { clicks: number; errors: number };
  rows: Row[];
  maxEntitiesAt60fps: number;
}

const nextFrame = () => new Promise<number>((r) => requestAnimationFrame(r));
const $ = (id: string) => document.getElementById(id)!;
const log = (m: string) => { $('status').textContent = m; console.log('[bench]', m); };

let errors = 0;
const errorMessages: string[] = [];
window.addEventListener('error', (e) => {
  errors++;
  if (errorMessages.length < 5) errorMessages.push(e.message);
  e.preventDefault();
});

async function measure(a: BenchAdapter): Promise<Omit<Row, 'entities' | 'drawCalls' | 'errors'>> {
  const cpu: number[] = [];
  let first = 0;
  let last = 0;
  for (let i = 0; i < FRAMES; i++) {
    const ts = await nextFrame();
    if (i === 0) first = ts;
    last = ts;
    const t0 = performance.now();
    a.tick();
    cpu.push(performance.now() - t0);
  }
  cpu.sort((x, y) => x - y);
  const frameMs = (last - first) / (FRAMES - 1);
  return {
    frameMs: +frameMs.toFixed(2),
    fps: +(1000 / frameMs).toFixed(1),
    cpuMs: +(cpu.reduce((s, v) => s + v, 0) / cpu.length).toFixed(2),
    cpuP95: +cpu[Math.floor(cpu.length * 0.95)].toFixed(2)
  };
}

async function leakTest(a: BenchAdapter) {
  a.tick();
  const before = a.renderer.info.memory.geometries;
  for (let c = 0; c < 5; c++) {
    a.spawn(1000);
    a.tick();
    a.tick();
    a.removeSpawned(1000);
    a.tick();
  }
  const after = a.renderer.info.memory.geometries;
  return { before, after, leaked: after - before };
}

function click(a: BenchAdapter, x: number, y: number) {
  const r = a.canvas.getBoundingClientRect();
  const init = { clientX: r.left + x, clientY: r.top + y, bubbles: true, pointerId: 1, button: 0 };
  a.canvas.dispatchEvent(new PointerEvent('pointerdown', init));
  a.canvas.dispatchEvent(new PointerEvent('pointerup', init));
}

async function clickTest(a: BenchAdapter, rng: () => number) {
  a.tick();
  errors = 0;
  const r = a.canvas.getBoundingClientRect();
  let clicks = 0;
  for (const { distance } of BASE_PLANETS) {
    for (let k = 0; k < 8; k++) {
      const ang = (k / 8) * Math.PI * 2 + 0.2;
      const p = new THREE.Vector3(Math.cos(ang) * distance, 0, Math.sin(ang) * distance).project(a.camera);
      click(a, ((p.x + 1) / 2) * r.width, ((1 - p.y) / 2) * r.height);
      clicks++;
    }
  }
  for (let i = 0; i < 14; i++, clicks++) click(a, rng() * r.width, rng() * r.height);
  await nextFrame();
  return { clicks, errors };
}

async function scaleTest(a: BenchAdapter, label: string) {
  const rows: Row[] = [];
  for (const target of STEPS) {
    const extra = target - a.spawnedCount();
    if (extra > 0) a.spawn(extra);
    errors = 0;
    for (let i = 0; i < WARMUP; i++) { await nextFrame(); a.tick(); }
    const m = await measure(a);
    rows.push({ entities: target, ...m, drawCalls: a.renderer.info.render.calls, errors });
    log(`${label}: ${target.toLocaleString('pt-BR')} entidades → ${m.frameMs} ms/quadro (${m.fps} FPS)`);
    if (m.frameMs > ABORT_MS) break;
  }
  const ok = rows.filter((r) => r.frameMs <= TARGET_MS);
  return { rows, maxEntitiesAt60fps: ok.length ? ok[ok.length - 1].entities : 0 };
}

async function runVersion(factory: (c: HTMLElement, rng: () => number) => BenchAdapter): Promise<VersionResult> {
  const container = document.createElement('div');
  container.style.cssText = 'width:960px;height:540px;position:relative';
  $('stage').appendChild(container);
  const a = factory(container, createRng(SEED));
  log(`${a.label}: vazamento…`);
  const leak = await leakTest(a);
  log(`${a.label}: cliques…`);
  const clicks = await clickTest(a, createRng(SEED + 1));
  const scale = await scaleTest(a, a.label);
  const label = a.label;
  a.destroy();
  container.remove();
  return { label, leak, clicks, ...scale };
}

function render(results: { versions: VersionResult[] }) {
  const [v1, v2] = results.versions;
  const cell = (v: VersionResult, s: number, k: keyof Row) => v.rows.find((r) => r.entities === s)?.[k] ?? '—';
  const steps = STEPS.filter((s) => v1.rows.some((r) => r.entities === s) || v2.rows.some((r) => r.entities === s));
  $('results').innerHTML = `
    <h2>Resumo</h2>
    <table>
      <tr><th>Indicador</th><th>${v1.label}</th><th>${v2.label}</th></tr>
      <tr><td>Entidades a 60 FPS (intervalo real ≤ ${TARGET_MS.toFixed(1)} ms)</td><td>${v1.maxEntitiesAt60fps.toLocaleString('pt-BR')}</td><td>${v2.maxEntitiesAt60fps.toLocaleString('pt-BR')}</td></tr>
      <tr><td>Geometrias presas na GPU após 5× criar/remover 1 000</td><td>${v1.leak.leaked}</td><td>${v2.leak.leaked}</td></tr>
      <tr><td>Erros em ${v1.clicks.clicks} cliques</td><td>${v1.clicks.errors}</td><td>${v2.clicks.errors}</td></tr>
    </table>
    <h2>Por quantidade de entidades</h2>
    <table>
      <tr><th>Entidades</th><th>V1 ms/quadro</th><th>V1 FPS</th><th>V1 draw calls</th><th>V2 ms/quadro</th><th>V2 FPS</th><th>V2 draw calls</th></tr>
      ${steps.map((s) => `<tr><td>${s.toLocaleString('pt-BR')}</td><td>${cell(v1, s, 'frameMs')}</td><td>${cell(v1, s, 'fps')}</td><td>${cell(v1, s, 'drawCalls')}</td><td>${cell(v2, s, 'frameMs')}</td><td>${cell(v2, s, 'fps')}</td><td>${cell(v2, s, 'drawCalls')}</td></tr>`).join('')}
    </table>
    <p class="note">"—" = etapa não executada (a versão passou de ${ABORT_MS} ms por quadro). Erros: ${errorMessages.join(' | ') || 'nenhum'}</p>`;
}

async function run() {
  ($('run') as HTMLButtonElement).disabled = true;
  const hardware = probeHardware();
  const results = {
    date: new Date().toISOString(),
    userAgent: navigator.userAgent,
    hardware,
    tier: classifyHardware(hardware),
    canvas: '960x540 @ DPR 1',
    versions: [] as VersionResult[]
  };
  results.versions.push(await runVersion(createV1Adapter));
  results.versions.push(await runVersion(createV2Adapter));
  Object.assign(window, { __benchResults: results });
  render(results);
  log('Concluído.');
  const link = $('download') as HTMLAnchorElement;
  link.href = URL.createObjectURL(new Blob([JSON.stringify(results, null, 2)], { type: 'application/json' }));
  link.style.display = 'inline';
  ($('run') as HTMLButtonElement).disabled = false;
}

$('run').addEventListener('click', run);
if (new URLSearchParams(location.search).has('auto')) run();

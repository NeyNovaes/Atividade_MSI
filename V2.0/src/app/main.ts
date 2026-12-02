import { Engine, PROFILES, classifyHardware, probeHardware, type EntityId, type TierName } from '../engine';
import { OrbitPlugin } from '../plugins/orbits/OrbitPlugin';
import { WavePlugin } from '../plugins/wave/WavePlugin';
import { StarfieldPlugin } from '../plugins/starfield/StarfieldPlugin';
import { asteroidParams, buildSolarSystem, createRng } from './scene';
import './hud.css';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

// ---------- 1. Detecta o hardware e escolhe o perfil ----------
const hardware = probeHardware();
const detected = classifyHardware(hardware);
const forced = new URLSearchParams(location.search).get('perfil') as TierName | null;
const tier: TierName = forced && forced in PROFILES ? forced : detected.tier;

$('tier').textContent = `Perfil: ${tier}${forced ? ' (forçado pela URL)' : ' (detectado)'}`;
$('tier-reasons').textContent = detected.reasons.join(' ');

if (!detected.supported) {
  $('unsupported').hidden = false;
  $('unsupported-reason').textContent = detected.reasons.join(' ');
  throw new Error('WebGL 2 indisponível.');
}

// ---------- 2. Motor + plugins ----------
const inspector = $('inspector');
const engine = new Engine($('canvas-container'), {
  profile: PROFILES[tier],
  onInteract: (message) => (inspector.textContent = message),
  onError: (message) => (inspector.textContent = message),
  onStats: (s) => {
    $('metrics').textContent =
      `FPS: ${s.fps} | Quadro: ${s.frameMs} ms (CPU ${s.cpuMs} ms) | Entidades: ${s.entities} | Draw calls: ${s.drawCalls} | Resolução: ${s.pixelRatio.toFixed(2)}×`;
  }
});
engine.use(StarfieldPlugin());
const orbits = engine.use(OrbitPlugin());
const wave = engine.use(WavePlugin());

const created: EntityId[] = buildSolarSystem(orbits);
engine.start();

// ---------- 3. Interface ----------
const rng = createRng(Date.now() % 100000);
let counter = 1;

function addAsteroids(n: number) {
  for (let i = 0; i < n; i++) created.push(orbits.spawnBody(asteroidParams(rng, counter++)));
  inspector.textContent = `+${n.toLocaleString('pt-BR')} asteroides — continuam em ${orbits.batches.length} draw calls de corpos celestes.`;
}

function removeLast(n: number) {
  let removed = 0;
  while (removed < n && created.length > 1) {
    engine.sim.destroy(created.pop()!);
    removed++;
  }
  inspector.textContent = `${removed} entidade(s) removida(s); vagas do lote reaproveitadas, nenhum recurso de GPU preso.`;
}

$('btn-add-planet').addEventListener('click', () => {
  const n = counter++;
  created.push(orbits.spawnBody({
    name: `Exoplaneta #${n}`, radius: 0.35 + rng() * 0.4, distance: 3 + rng() * 11,
    speed: 0.4 + rng() * 1.4, color: [0xa855f7, 0x34d399, 0xfbbf24, 0x60a5fa, 0xf472b6][n % 5], yOffset: (rng() - 0.5) * 2
  }));
});
$('btn-add-1k').addEventListener('click', () => addAsteroids(1000));
$('btn-add-10k').addEventListener('click', () => addAsteroids(10000));

let waveId: EntityId | null = null;
$('btn-add-wave').addEventListener('click', () => {
  if (waveId !== null && engine.sim.world.isAlive(waveId)) return;
  waveId = wave.spawn();
  created.push(waveId);
  inspector.textContent = 'WavePlugin: tipo novo adicionado sem alterar src/engine. Animação no vertex shader (GPU).';
});
$('btn-remove-last').addEventListener('click', () => removeLast(1));
$('btn-remove-1k').addEventListener('click', () => removeLast(1000));

// Exposto para testes automatizados no navegador
Object.assign(window, { __edu3d: { engine, orbits, wave, created } });

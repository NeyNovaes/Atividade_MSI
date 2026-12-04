import { Engine, PROFILES, classifyHardware, probeHardware, type EntityId, type TierName } from '../engine';
import { OrbitPlugin } from '../plugins/orbits/OrbitPlugin';
import { WavePlugin } from '../plugins/wave/WavePlugin';
import { StarfieldPlugin } from '../plugins/starfield/StarfieldPlugin';
import { asteroidParams, buildShowcase, buildSolarSystem, createRng, exoplanetParams } from './scene';
import './hud.css';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

// ---------- 1. Detecta o hardware e escolhe o perfil ----------
const hardware = probeHardware();
const detected = classifyHardware(hardware);
const forced = new URLSearchParams(location.search).get('perfil') as TierName | null;
const tier: TierName = forced && forced in PROFILES ? forced : detected.tier;

$('tier').textContent = `Perfil: ${tier}${forced ? ' (forçado pela URL)' : ' (detectado)'}`;
$('tier-reasons').textContent = detected.reasons.join(' ');
{
  const p = PROFILES[tier];
  const features = [
    'HDR + ACES',
    p.bloom !== 'off' ? `bloom ${p.bloom === 'full' ? 'cheio' : 'meia res.'}` : 'sem bloom',
    p.msaaSamples ? `MSAA ${p.msaaSamples}×` : p.antialias ? 'MSAA' : 'sem AA',
    `ruído ${p.noiseOctaves} oitavas`,
    p.atmospheres ? 'atmosferas' : '',
    p.eclipses ? 'eclipses' : '',
    p.milkyWay ? 'Via Láctea' : ''
  ].filter(Boolean);
  $('visual').textContent = `Visual: ${features.join(' · ')}`;
}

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

const created: EntityId[] = [...buildSolarSystem(orbits), ...buildShowcase(orbits)];

// Vista inicial opcional, útil para apresentação: ?camera=x,y,z&alvo=x,y,z
const vec = (v: string | null) => v?.split(',').map(Number).filter((n) => Number.isFinite(n));
const cam = vec(new URLSearchParams(location.search).get('camera'));
const target = vec(new URLSearchParams(location.search).get('alvo'));
if (cam?.length === 3) engine.camera.position.set(cam[0], cam[1], cam[2]);
if (target?.length === 3) engine.controls.target.set(target[0], target[1], target[2]);
// Compila os shaders antes do primeiro quadro (a página continua respondendo)
inspector.textContent = 'Preparando shaders da GPU…';
const t0 = performance.now();
engine.warmUp().then(() => {
  engine.start();
  inspector.textContent = `Shaders prontos em ${((performance.now() - t0) / 1000).toFixed(1)} s. Clique numa estrela, planeta, asteroide, trajetória ou na malha. Arraste para girar a câmera.`;
});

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
  const params = exoplanetParams(rng, n);
  created.push(orbits.spawnBody(params));
  inspector.textContent = `${params.name}: superfície "${params.surface}"${params.rings ? ' com anéis' : ''}, gerada por ruído procedural na GPU.`;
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

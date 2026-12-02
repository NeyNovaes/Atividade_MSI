import { Engine } from './core/Engine.js';
import { OrbitingBodyEntity } from './entities/OrbitingBodyEntity.js';
import { WaveSurfaceEntity } from './entities/WaveSurfaceEntity.js'; // @novo-tipo (import)
import { buildSolarSystem } from './scenes/solarSystem.js';

/**
 * Camada de interface: liga botões do HTML à API pública do Engine.
 * Não contém lógica de simulação nem acessa objetos internos do motor.
 */
const container = document.getElementById('canvas-container');
const metricsEl = document.getElementById('metrics');
const inspectorEl = document.getElementById('inspector');

const engine = new Engine(container, {
  onInteractCallback: (message) => {
    inspectorEl.textContent = message;
  },
  onStatsCallback: ({ fps, entities, drawCalls, geometries }) => {
    metricsEl.textContent = `FPS: ${fps} | Entidades: ${entities} | Draw calls: ${drawCalls} | Geometrias na GPU: ${geometries}`;
  },
  onErrorCallback: (entity, error) => {
    inspectorEl.textContent = `Entidade "${entity.id}" desativada: ${error.message}`;
  }
});

buildSolarSystem(engine);
engine.start();

// ---------- Controles da interface ----------
let counter = 1;
const palette = [0xa855f7, 0x34d399, 0xfbbf24, 0x60a5fa, 0xf472b6];

function addRandomBody(prefix, label, { minRadius, radiusRange, minDistance, distanceRange, ySpread }) {
  const n = counter++;
  engine.registerEntity(
    new OrbitingBodyEntity(`${prefix}-${n}`, {
      name: `${label} #${n}`,
      radius: minRadius + Math.random() * radiusRange,
      distance: minDistance + Math.random() * distanceRange,
      speed: 0.2 + Math.random() * 1.5,
      color: palette[n % palette.length],
      yOffset: (Math.random() - 0.5) * ySpread
    })
  );
}

document.getElementById('btn-add-planet').addEventListener('click', () => {
  addRandomBody('planet-dyn', 'Exoplaneta', {
    minRadius: 0.35, radiusRange: 0.4, minDistance: 3, distanceRange: 11, ySpread: 2
  });
});

document.getElementById('btn-add-batch').addEventListener('click', () => {
  for (let i = 0; i < 200; i++) {
    addRandomBody('asteroid', 'Asteroide', {
      minRadius: 0.15, radiusRange: 0.2, minDistance: 4, distanceRange: 14, ySpread: 4
    });
  }
});

// @novo-tipo (botão da onda)
document.getElementById('btn-add-wave').addEventListener('click', () => {
  const waveId = 'wave-surface-demo';
  if (!engine.hasEntity(waveId)) {
    engine.registerEntity(new WaveSurfaceEntity(waveId));
    inspectorEl.textContent = 'WaveSurfaceEntity acoplada ao motor sem alterar o núcleo.';
  }
});

document.getElementById('btn-remove-last').addEventListener('click', () => {
  const ids = engine.getEntityIds();
  if (ids.length > 1) {
    const lastId = ids[ids.length - 1];
    engine.removeEntity(lastId);
    inspectorEl.textContent = `Entidade "${lastId}" removida e recursos liberados.`;
  }
});

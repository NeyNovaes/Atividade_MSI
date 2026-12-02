/**
 * ============================================================================
 *  VERSÃO LEGADA ("ANTES") — RECONSTRUÇÃO DIDÁTICA
 * ============================================================================
 * Este arquivo reproduz, de propósito, problemas comuns em aplicações Three.js
 * que crescem sem arquitetura. Ele existe só para servir de linha de base nos
 * testes "antes x depois". NÃO use como modelo.
 *
 * Problemas presentes (numerados como no relatório, seção 2):
 *  [P1] Estado global mutável compartilhado por todas as funções (alto acoplamento)
 *  [P2] Funções de criação copiadas e coladas (código duplicado)
 *  [P3] Cada objeto cria a SUA geometria e o SEU material (memória de GPU)
 *  [P4] Busca de cada malha por nome em toda a cena, a cada quadro (O(n²))
 *  [P5] Cadeias de if/else por tipo espalhadas pelo código (difícil estender)
 *  [P6] Remoção sem dispose() (vazamento de memória de GPU)
 *  [P7] Clique assume que todo objeto atingido está cadastrado (TypeError)
 *  [P8] Interface, lógica e renderização misturadas no mesmo arquivo
 * ============================================================================
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

// [P1] estado global
let cena, camera, renderer, controles, relogio;
let objetos = [];
let contador = 1;
let elMetricas = null;
let elInspetor = null;
let loopAtivo = false;

export function iniciarAppLegado(container, { loopAutomatico = true, hud = null } = {}) {
  objetos = [];
  contador = 1;
  elMetricas = hud ? hud.metricas : null;
  elInspetor = hud ? hud.inspetor : null;

  cena = new THREE.Scene();
  cena.background = new THREE.Color(0x0f172a);
  camera = new THREE.PerspectiveCamera(60, container.clientWidth / container.clientHeight, 0.1, 1000);
  camera.position.set(0, 12, 22);
  renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setSize(container.clientWidth, container.clientHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  container.appendChild(renderer.domElement);
  controles = new OrbitControls(camera, renderer.domElement);
  controles.enableDamping = true;
  relogio = new THREE.Clock();

  const luz1 = new THREE.AmbientLight(0xffffff, 0.6);
  const luz2 = new THREE.DirectionalLight(0xffffff, 1.4);
  luz2.position.set(10, 20, 15);
  cena.add(luz1, luz2);

  criarEstrela('Estrela Central', 1.8, 0xfacc15);
  criarPlaneta('Planeta Azul', 0.7, 5.5, 0.9, 0x38bdf8, 0.8);
  criarPlaneta('Planeta Vermelho', 0.55, 8.5, 0.6, 0xf87171, 2.4);

  renderer.domElement.addEventListener('pointerdown', aoClicar);
  window.addEventListener('resize', () => {
    camera.aspect = container.clientWidth / container.clientHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(container.clientWidth, container.clientHeight);
  });

  if (loopAutomatico) {
    loopAtivo = true;
    animar();
  }

  return {
    cena, camera, renderer,
    quadro, criarAsteroide, criarPlaneta, criarOnda, removerUltimo,
    contarObjetos: () => objetos.length,
    parar: () => { loopAtivo = false; }
  };
}

// [P2][P3] três funções quase idênticas; cada uma cria geometria e material novos
export function criarEstrela(nome, raio, cor) {
  const geo = new THREE.SphereGeometry(raio, 24, 24);
  const mat = new THREE.MeshStandardMaterial({ color: cor, roughness: 0.4, metalness: 0.2 });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = nome;
  cena.add(mesh);
  objetos.push({ nome, tipo: 'estrela', angulo: 0, distancia: 0, velocidade: 0.2, y: 0, pausado: false });
}

export function criarPlaneta(nome, raio, distancia, velocidade, cor, angulo = Math.random() * Math.PI * 2) {
  const geo = new THREE.SphereGeometry(raio, 24, 24);
  const mat = new THREE.MeshStandardMaterial({ color: cor, roughness: 0.4, metalness: 0.2 });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = nome;
  mesh.position.set(Math.cos(angulo) * distancia, 0, Math.sin(angulo) * distancia);
  cena.add(mesh);
  // trajetória desenhada, mas NÃO cadastrada em "objetos" -> origem do bug [P7]
  const pontos = [];
  for (let i = 0; i < 128; i++) {
    const t = (i / 128) * Math.PI * 2;
    pontos.push(new THREE.Vector3(Math.cos(t) * distancia, 0, Math.sin(t) * distancia));
  }
  const anel = new THREE.LineLoop(
    new THREE.BufferGeometry().setFromPoints(pontos),
    new THREE.LineBasicMaterial({ color: 0x475569, transparent: true, opacity: 0.6 })
  );
  cena.add(anel);
  objetos.push({ nome, tipo: 'planeta', angulo, distancia, velocidade, y: 0, pausado: false });
}

export function criarAsteroide(nome, raio, distancia, velocidade, cor, y, angulo = Math.random() * Math.PI * 2) {
  const geo = new THREE.SphereGeometry(raio, 24, 24);
  const mat = new THREE.MeshStandardMaterial({ color: cor, roughness: 0.4, metalness: 0.2 });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = nome;
  mesh.position.set(Math.cos(angulo) * distancia, y, Math.sin(angulo) * distancia);
  cena.add(mesh);
  objetos.push({ nome, tipo: 'asteroide', angulo, distancia, velocidade, y, pausado: false });
}

// @novo-tipo [legado 1/5] função de criação nova
export function criarOnda() {
  const geo = new THREE.PlaneGeometry(14, 14, 32, 32);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshStandardMaterial({ color: 0x10b981, wireframe: true });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'onda';
  mesh.position.y = -3.5;
  cena.add(mesh);
  objetos.push({ nome: 'onda', tipo: 'onda', frequencia: 1.5, amplitude: 1.2 });
}

function animar() {
  if (!loopAtivo) return;
  requestAnimationFrame(animar);
  quadro();
}

export function quadro() {
  const delta = relogio.getDelta(); // sem limite: após trocar de aba os planetas "saltam"
  const tempo = relogio.elapsedTime;

  objetos.forEach((o) => {
    const mesh = cena.getObjectByName(o.nome); // [P4] busca linear na cena inteira, por objeto, por quadro

    // [P5] if/else por tipo — cada tipo novo exige mexer aqui
    if (o.tipo === 'estrela') {
      if (o.pausado) return;
      mesh.rotation.y += 1.5 * delta;
    } else if (o.tipo === 'planeta') {
      if (o.pausado) return;
      o.angulo += o.velocidade * delta;
      mesh.rotation.y += 1.5 * delta;
      mesh.position.set(Math.cos(o.angulo) * o.distancia, o.y, Math.sin(o.angulo) * o.distancia);
    } else if (o.tipo === 'asteroide') {
      if (o.pausado) return;
      o.angulo += o.velocidade * delta;
      mesh.rotation.y += 1.5 * delta;
      mesh.position.set(Math.cos(o.angulo) * o.distancia, o.y, Math.sin(o.angulo) * o.distancia);
    } else if (o.tipo === 'onda') { // @novo-tipo [legado 2/5] ramo novo dentro do loop principal
      const pos = mesh.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const z = pos.getZ(i);
        pos.setY(i, Math.sin(Math.sqrt(x * x + z * z) * o.frequencia - tempo * 3) * o.amplitude);
      }
      pos.needsUpdate = true;
    }
  });

  controles.update();
  renderer.render(cena, camera);

  // [P8] interface atualizada de dentro do loop de renderização, a cada quadro
  if (elMetricas) {
    elMetricas.innerHTML = 'FPS: ' + Math.round(1 / Math.max(delta, 0.0001)) +
      ' | Entidades: ' + objetos.length +
      ' | Draw calls: ' + renderer.info.render.calls +
      ' | Geometrias na GPU: ' + renderer.info.memory.geometries;
  }
}

// [P6] remove da cena mas nunca chama dispose(): geometria e material ficam na GPU
export function removerUltimo() {
  if (objetos.length <= 1) return null;
  const o = objetos.pop();
  const mesh = cena.getObjectByName(o.nome);
  cena.remove(mesh);
  return o.nome;
}

function aoClicar(evento) {
  const rect = renderer.domElement.getBoundingClientRect();
  const ponteiro = new THREE.Vector2(
    ((evento.clientX - rect.left) / rect.width) * 2 - 1,
    -((evento.clientY - rect.top) / rect.height) * 2 + 1
  );
  const raio = new THREE.Raycaster();
  raio.setFromCamera(ponteiro, camera);
  const atingidos = raio.intersectObjects(cena.children, true);
  if (atingidos.length === 0) return;

  // [P7] supõe que todo objeto atingido está em "objetos"; a trajetória não está
  const alvo = objetos.find((o) => o.nome === atingidos[0].object.name);
  let mensagem;
  if (alvo.tipo === 'onda') { // @novo-tipo [legado 3/5] ramo novo no tratamento de clique
    alvo.frequencia = alvo.frequencia === 1.5 ? 3.0 : 1.5;
    mensagem = '[Onda] Frequência alternada para ' + alvo.frequencia.toFixed(1) + ' Hz';
  } else {
    alvo.pausado = !alvo.pausado;
    mensagem = '[' + alvo.nome + '] Órbita ' + (alvo.pausado ? 'PAUSADA' : 'EM ÓRBITA') +
      ' | Raio orbital: ' + alvo.distancia.toFixed(1) + ' UA | Velocidade: ' + alvo.velocidade.toFixed(2) + ' rad/s';
  }
  if (elInspetor) elInspetor.textContent = mensagem;
}

// ---------- Botões (também no mesmo arquivo: [P8]) ----------
const paleta = [0xa855f7, 0x34d399, 0xfbbf24, 0x60a5fa, 0xf472b6];

export function ligarBotoesLegado() {
  document.getElementById('btn-add-planet').addEventListener('click', () => {
    const n = contador++;
    criarPlaneta('Exoplaneta #' + n, 0.35 + Math.random() * 0.4, 3 + Math.random() * 11,
      0.4 + Math.random() * 1.4, paleta[n % paleta.length]);
  });

  document.getElementById('btn-add-batch').addEventListener('click', () => {
    for (let i = 0; i < 200; i++) {
      const n = contador++;
      criarAsteroide('Asteroide #' + n, 0.15 + Math.random() * 0.2, 4 + Math.random() * 14,
        0.2 + Math.random() * 1.5, paleta[n % paleta.length], (Math.random() - 0.5) * 4);
    }
  });

  // @novo-tipo [legado 4/5] botão ligado à função nova
  document.getElementById('btn-add-wave').addEventListener('click', () => {
    if (!objetos.some((o) => o.tipo === 'onda')) criarOnda();
  });

  document.getElementById('btn-remove-last').addEventListener('click', () => {
    const nome = removerUltimo();
    if (nome && elInspetor) elInspetor.textContent = 'Removido: ' + nome + ' (sem liberar memória)';
  });
}

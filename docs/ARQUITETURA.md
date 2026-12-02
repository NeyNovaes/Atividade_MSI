# Arquitetura do Edu3D Engine

## 1. Visão geral

O sistema é dividido em quatro camadas. Cada camada só depende das camadas abaixo dela:

```mermaid
flowchart TD
    UI["Interface<br/>main.js · index.html"] -->|API pública| ENG
    SCN["Cena<br/>scenes/solarSystem.js"] -->|registerEntity| ENG
    ENT["Entidades do domínio<br/>OrbitingBody · OrbitPath · WaveSurface"] -->|extends| BASE
    SCN --> ENT
    UI --> ENT
    subgraph CORE["src/core — núcleo"]
      ENG["Engine<br/>loop, renderer, câmera, clique"] --> EM["EntityManager<br/>registro, update, remoção"]
      ENG --> RM["ResourceManager<br/>cache de geometria/material"]
      EM --> BASE["Entity<br/>contrato base"]
      EM --> RM
    end
    ENG --> THREE[(Three.js / WebGL 2)]
```

Regra principal: **as setas nunca apontam de `core` para fora.** O núcleo não importa nenhuma entidade, cena ou arquivo de interface. Essa regra é verificada automaticamente por `tests/architecture.test.js`. Se alguém a quebrar, o teste falha.

## 2. Responsabilidades: gerenciamento, lógica e renderização

| Responsabilidade | Onde fica | O que NÃO faz |
|---|---|---|
| **Gerenciamento** | `EntityManager` | Não desenha nada e não sabe o que é um planeta |
| **Lógica** | `update()`, `onInteract()` de cada entidade | Não chama `renderer.render`, não mexe no DOM |
| **Renderização** | `Engine.tick()` → `renderer.render()` | Não contém regra de nenhuma entidade |
| **Recursos de GPU** | `ResourceManager` | Não decide quando uma entidade é removida |
| **Interface** | `main.js` | Não acessa `entityManager` nem `resources` diretamente |

## 3. Ciclo de vida de uma entidade

```mermaid
sequenceDiagram
    participant UI as main.js
    participant E as Engine
    participant M as EntityManager
    participant X as Entidade
    UI->>E: registerEntity(x)
    E->>M: add(x)
    M->>X: onAttach(resources)
    X-->>M: object3D pronto
    M->>M: scene.add + mapa objeto→entidade
    loop a cada quadro (requestAnimationFrame)
      E->>M: update(dt, t)
      M->>X: update(dt, t)  [try/catch: falha desativa só esta entidade]
      E->>E: renderer.render(scene, camera)
    end
    UI->>E: removeEntity(id)
    E->>M: remove(id)
    M->>X: onDetach()
    M->>M: scene.remove + dispose se ownsExclusiveResources
```

## 4. Padrões utilizados e por quê

| Padrão | Onde | Problema que resolve | Fonte |
|---|---|---|---|
| **Game Loop** | `Engine._loop` / `tick()` | Separa a passagem do tempo da entrada do usuário; usa `deltaTime` para a simulação não depender do FPS | Nystrom, *Game Programming Patterns*, cap. "Game Loop" |
| **Update Method** | `Entity.update()` chamado por `EntityManager.update()` | Cada objeto cuida do próprio comportamento, sem `if/else` por tipo no loop | Nystrom, cap. "Update Method" |
| **Template Method** | ganchos de `Entity` | O motor fixa a ordem do ciclo de vida; subclasses só preenchem os passos | Gamma et al., *Design Patterns* |
| **Flyweight** | `ResourceManager` | Milhares de objetos iguais compartilham uma só geometria/material | Gamma et al.; Nystrom, cap. "Flyweight" |
| **Observer (callbacks)** | `onInteractCallback`, `onStatsCallback`, `onErrorCallback` | O motor avisa a interface sem conhecer o HTML | Gamma et al. |
| **Princípio Aberto/Fechado** | `src/core` vs `src/entities` | Novo comportamento = arquivo novo; o núcleo fica fechado para modificação | Meyer (1988); Martin, *Clean Architecture* |

### Por que classes, e não um ECS completo?

Um ECS (Entity-Component-System) separa ainda mais os dados dos comportamentos e é o padrão de motores grandes. Para este tamanho de projeto, porém, ele traria indireção sem benefício que dê para medir. Herança de **um único nível** (`Entity` → tipo concreto) é fácil de explicar, fácil de testar e já resolve o problema do `if/else` por tipo. Se a aplicação precisar combinar comportamentos ("um planeta que também pulsa"), o próximo passo seria trocar herança por componentes (Nystrom, cap. "Component").

## 5. Como adicionar um tipo novo de entidade (sem tocar no núcleo)

1. Crie `src/entities/MinhaEntidade.js`:

```js
import * as THREE from 'three';
import { Entity } from '../core/Entity.js';

export class MinhaEntidade extends Entity {
  onAttach(resources) {
    // Recurso compartilhado? use resources.getGeometry/getMaterial.
    // Recurso exclusivo (ex.: geometria deformável)? crie direto e marque:
    //   this.ownsExclusiveResources = true;
    this.object3D = new THREE.Mesh(
      resources.getGeometry('cubo', () => new THREE.BoxGeometry()),
      resources.getMaterial('cubo-verde', () => new THREE.MeshStandardMaterial({ color: 0x22c55e }))
    );
  }
  update(dt, t) { this.object3D.rotation.y += dt; }
  onInteract() { return `${this.name} clicada!`; }
}
```

2. Registre em `main.js` (ou numa cena): `engine.registerEntity(new MinhaEntidade('id-unico', 'Nome'))`.
3. Rode `npm test`. O teste de arquitetura confirma que o núcleo continua sem referências a tipos concretos.

Foi exatamente assim que `WaveSurfaceEntity` (o desafio adicional) foi criada. `npm run pontos` lista cada linha alterada.

## 6. Limitações conhecidas (trabalho futuro)

- **Draw calls:** o cache de recursos reduz memória, não draw calls. Cada entidade ainda gera uma chamada de desenho, e é isso que limita o desempenho acima de ~3000 entidades nesta máquina. O próximo passo seria agrupar entidades iguais com `THREE.InstancedMesh` ([Three.js Manual: *Optimize lots of objects*](https://threejs.org/manual/#en/optimize-lots-of-objects)).
- **Raycasting:** o clique testa toda a cena. Com dezenas de milhares de objetos, valeria usar uma estrutura espacial (BVH).
- **`Engine` não tem teste unitário,** porque precisa de WebGL. Ele é coberto indiretamente pelo benchmark, que roda num navegador real. Uma melhoria seria um teste E2E com Playwright.
- **`ResourceManager` não conta referências:** os recursos compartilhados só são liberados em `destroy()`. Para cenas que trocam de conteúdo com frequência, seria preciso contagem de referências.

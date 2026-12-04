# Arquitetura da Edu3D Engine 2.0

## Visão geral

```
┌──────────────────────────────── app/ (interface) ─────────────────────────────────┐
│ main.ts: detecta o hardware, escolhe o perfil, instala plugins e liga os botões    │
└───────────────┬────────────────────────────────────────────────────────────────────┘
                │ engine.use(plugin) → API do plugin
┌───────────────▼──────────── plugins/ (tipos de entidade) ──────────────────────────┐
│ OrbitPlugin            WavePlugin              StarfieldPlugin                      │
│ cada plugin registra: stores de dados, sistemas, tipo clicável, detector de clique │
└───────────────┬────────────────────────────────────────────────────────────────────┘
                │ só usa a API pública de src/engine
┌───────────────▼──────────────────────── engine/ ───────────────────────────────────┐
│ Engine.ts (navegador)   renderer, câmera, loop rAF, clique, telemetria, resolução   │
│ ───────────────────────────────────────────────────────────────────────────────────│
│ Simulation.ts (puro, roda no Node)                                                  │
│   World       ids + tipo de cada entidade; destroy() limpa todos os stores          │
│   SoAStore    colunas Float32Array (transform, orbit, ...)                         │
│   MapStore    dados não numéricos (nomes, malhas)                                   │
│   Systems     fase "fixed" (1/60 s) e fase "frame"; falha de um não derruba outros  │
│   Kinds       o que acontece no clique de cada tipo                                 │
│   Picking     raio × forma, sem percorrer a cena do Three.js                        │
│   EventBus    entity:created, entity:destroyed, system:error, interact              │
│ InstancedBatch          N entidades = 1 draw call                                   │
│ quality/                HardwareTier (perfis) e AdaptiveResolution                  │
└────────────────────────────────────────────────────────────────────────────────────┘
```

**Regra de dependência:** as setas só apontam para baixo. O motor não importa plugins, interface nem benchmark e não cita nenhum tipo concreto ("planet", "wave", "asteroid"...). Três testes em [tests/plugins.test.ts](../tests/plugins.test.ts) fazem essa verificação a cada `npm test` e funcionam como *fitness functions*.

## O que acontece em um quadro

1. O `requestAnimationFrame` chama `Engine.frame(now)`.
2. `Simulation.advance(intervalo)` limita o intervalo a 0,25 s e soma ao acumulador.
3. Enquanto houver 1/60 s acumulado, roda os sistemas da fase **fixed**, como `orbit-motion`, que atualiza ângulo e posição nas colunas. Há um teto de 12 passos: se for atingido, o acumulador é zerado em vez de tentar "alcançar" o tempo perdido.
4. Roda os sistemas da fase **frame**:
   - `orbit-render-sync` copia as colunas para a matriz de cada instância e envia à GPU só a faixa usada;
   - `wave-time` atualiza o uniforme de tempo do shader.
5. `renderer.render()` desenha, com um draw call por lote.
6. `AdaptiveResolution.sample()` recebe o intervalo real e o tempo de CPU e, se necessário, ajusta a densidade de pixels.

## Por que dados em colunas (SoA)

Na V1, cada entidade era um objeto com um `THREE.Mesh` próprio. Com 8 000 entidades, isso significava:

- 8 000 objetos espalhados na memória;
- 8 000 matrizes recalculadas pelo Three.js;
- 7 779 draw calls por quadro;
- cerca de 50 ms de CPU por quadro.

Na V2:

- `transform` tem as colunas `x`, `y`, `z`, `rotY` e `scale`, cada uma um `Float32Array` contínuo;
- o sistema de órbita percorre as colunas em sequência, sem criar objetos;
- o lote instanciado copia tudo para **um** buffer, e são 4 draw calls no total;
- o resultado é 4,7 ms de CPU por quadro com 8 000 entidades.

Dois detalhes de implementação:

- **Sparse set:** a busca id → posição usa um `Int32Array` indexado pelo próprio id, em vez de um `Map`. Medido no Node com 10 000 corpos, o quadro caiu de 4,4 ms para 1,6 ms só com essa troca.
- **Swap-remove:** ao remover, o último elemento ocupa a vaga. A remoção custa O(1) e as colunas ficam sem buracos. Os IDs nunca são reaproveitados, para que uma referência antiga não aponte para outra entidade.

## Como criar um tipo novo de entidade

Nenhum arquivo de `src/engine/` é alterado. Exemplo pronto: [src/plugins/wave/WavePlugin.ts](../src/plugins/wave/WavePlugin.ts).

```ts
import { MapStore, type Plugin, type Simulation, type EntityId } from '../../engine';

export function MeuPlugin(): Plugin<{ spawn(): EntityId }> {
  return {
    name: 'meu-tipo',
    install(sim: Simulation) {
      // 1. Dados: SoAStore para números (rápido) ou MapStore para objetos.
      //    O callback de remoção libera a GPU.
      const store = new MapStore<{ mesh: THREE.Mesh }>('meu-tipo', ({ mesh }) => {
        sim.scene.remove(mesh); mesh.geometry.dispose(); (mesh.material as THREE.Material).dispose();
      });
      sim.world.registerStore(store);          // destroy(id) passa a limpar este store

      // 2. Lógica: um ou mais sistemas ('fixed' para simulação, 'frame' para visual)
      sim.systems.add({ name: 'meu-tipo-update', phase: 'frame', update(dt, time) { /* ... */ } });

      // 3. Interação: o que o clique faz
      sim.kinds.register({ name: 'meu-tipo', onInteract: (id) => `Cliquei em ${id}` });

      // 4. Detecção de clique: qual entidade o raio atinge
      sim.picking.register({ name: 'meu-tipo', pick: (ray) => null /* { id, distance } */ });

      // 5. API pública do plugin
      return { spawn: () => { const id = sim.world.create('meu-tipo'); /* ... */ return id; } };
    }
  };
}
```

Na interface: `const meu = engine.use(MeuPlugin()); meu.spawn();`.

Se o tipo tiver muitas instâncias da mesma forma, use `InstancedBatch` e grave a posição em `sim.transforms`, como faz o [OrbitPlugin](../src/plugins/orbits/OrbitPlugin.ts).

## Robustez

| Situação | Comportamento |
|---|---|
| Um sistema lança exceção | É desligado, o evento `system:error` aparece no painel e os outros sistemas continuam. Teste: *"um sistema com erro é desligado e os demais continuam"*. |
| Um ouvinte do EventBus lança exceção | É isolado e não impede os outros ouvintes. |
| A aba fica em segundo plano e volta | O intervalo é limitado a 0,25 s e há no máximo 12 passos: sem "espiral da morte" nem teletransporte. |
| `destroy(id)` duas vezes, ou de id inexistente | Retorna `false` e não faz nada. |
| Arrastar para girar a câmera | Só conta como clique se o ponteiro andou menos de 6 px. |
| Navegador sem WebGL 2 | Mensagem explicativa em vez de tela preta. |

## Testes (39 na V2.1)

| Arquivo | O que garante |
|---|---|
| `core.test.ts` | SoAStore com 100 000 entradas e remoções intercaladas; destroy em todos os stores; IDs não reaproveitados; passo fixo; determinismo com quadros de tamanhos diferentes; isolamento de falhas; plugin instalado uma vez; lote instanciado após swap-remove e crescimento; matriz de instância correta; **V2.1:** atributos por instância e overlays compartilhando buffers após swap-remove e crescimento; picking raio × esfera e raio × plano |
| `plugins.test.ts` | 10 000 asteroides em 1 lote; movimento proporcional ao tempo; pausa no clique; destroy liberando o lote; clique acertando estrela, planeta e trajetória; WavePlugin (o desafio) liberando a GPU ao destruir; quantidade de estrelas por perfil; **V2.1:** superfície, semente e inclinação no lote certo; estrela como fonte de luz e corpos como sombras de eclipse; anéis acompanhando o corpo e liberados ao destruir; overlays só nos perfis que pedem; Via Láctea por perfil e liberada no dispose; **3 regras de arquitetura** |
| `quality.test.ts` | Classificação da máquina de referência como *recomendado*; sem WebGL 2; GPU por software; abaixo do mínimo; GPU dedicada; navegador sem `deviceMemory`; resolução adaptativa descendo, subindo e sem oscilar; **V2.1:** máquina de desenvolvimento (RTX 5060) como *alto*; qualidade visual crescente do mínimo ao alto |

Como a `Simulation` não depende do navegador, os testes criam a simulação real com os plugins reais, sem dublês, e rodam no Node em menos de 2 segundos.

## O motor próprio simplifica ou só transfere complexidade?

As duas coisas, e a V2 deixa isso mais visível que a V1.

- **Transfere:**
  - a V2 tem mais código (cerca de 1 700 linhas contra cerca de 1 150);
  - conceitos menos comuns entraram no motor: sparse set, swap-remove, matrizes de instância escritas à mão, picking analítico, passo fixo;
  - quem mantém o motor precisa entender isso;
  - também perdemos conveniências do Three.js, como o raycaster genérico e um objeto por entidade, fácil de inspecionar.
- **Simplifica:**
  - a parte que muda com frequência ficou pequena e isolada. Criar um tipo novo é escrever um plugin, sem tocar no motor, e os testes de arquitetura impedem que isso se degrade;
  - desempenho deixou de ser responsabilidade de cada tipo de entidade e virou propriedade do motor: o lote instanciado garante 1 draw call para quem o usar;
  - adaptar ao hardware também deixou de ser tarefa de cada tela.

**Conclusão:** vale a pena quando a complexidade transferida fica concentrada num lugar pequeno, estável e bem testado, e a parte que muda (os tipos de entidade e a interface) fica mais simples. Os testes automatizados são o que torna essa troca segura: sem eles, cada otimização do motor seria uma aposta.

## Manutenção aplicada (V1 → V2)

| Tipo | O que foi feito na V2 |
|---|---|
| **Corretiva** | Na V1 a interação disparava no `pointerdown`, ou seja, ao começar a arrastar a câmera; na V2 só conta como clique se o ponteiro andou menos de 6 px. Remoção não deixa geometria presa na GPU (medido: 0). Navegador sem WebGL 2 recebe mensagem em vez de tela preta. |
| **Adaptativa** | Perfis mínimo, recomendado e alto, a partir do REQUISITOS.md. Resolução adaptativa ao desempenho real. Migração para TypeScript. |
| **Perfectiva** | Instancing (draw calls de O(N) para O(1)), dados em colunas, sparse set, onda calculada na GPU. Resultado: 4× mais entidades a 60 FPS e 10× menos CPU por quadro. |
| **Preventiva** | Simulação separada do navegador e testável no Node. Regras de arquitetura como testes. Tipos estáticos. Isolamento de falhas por sistema. |

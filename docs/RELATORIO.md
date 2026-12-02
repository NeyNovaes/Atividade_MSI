# Relatório técnico: diagnóstico e evolução de uma aplicação educacional 3D

**Disciplina:** Manutenção de Sistemas, Desenvolvimento de Sistemas
**Protótipo:** Edu3D Engine v1.1 (JavaScript, Three.js r170, Vite 6, Vitest 2)
**Data dos testes:** 02/12/2026

---

## 1. Contexto e objetivo

Uma equipe mantém uma aplicação educacional 3D em JavaScript e Three.js. A aplicação funciona, mas apresenta quatro sintomas:

1. código duplicado;
2. alto acoplamento entre módulos;
3. queda de desempenho;
4. dificuldade para implementar novas funcionalidades.

Como responsável técnico, a tarefa foi diagnosticar as causas, classificar as ações pelos tipos de manutenção, construir um protótipo de núcleo de gerenciamento de entidades 3D e medir o antes e o depois.

Como o código original da equipe não estava disponível, a versão "antes" foi **reconstruída** em `src/legacy/legacy-app.js`. Ela usa os anti-padrões mais comuns em projetos Three.js que crescem sem arquitetura, cada um documentado nas fontes da seção 10. Os problemas estão marcados no código como `[P1]` a `[P8]`. Essa limitação é discutida na seção 7.5.

---

## 2. Diagnóstico: causas prováveis dos problemas

| Sintoma do enunciado | Causa provável | Onde aparece no legado |
|---|---|---|
| **Código duplicado** | Cada tipo de objeto ganhou uma função de criação copiada da anterior. Cada objeto cria sua própria geometria e seu próprio material | `criarEstrela`, `criarPlaneta`, `criarAsteroide` são quase idênticas **[P2][P3]** |
| **Alto acoplamento** | Estado global compartilhado (`cena`, `objetos`, `camera`...) lido e alterado por todas as funções. Interface, lógica e renderização no mesmo arquivo | Variáveis de módulo **[P1]**; o loop escreve no HUD **[P8]** |
| **Queda de desempenho** | (a) Busca de cada malha por nome em toda a cena, a cada quadro: custo O(n²). (b) Geometrias e materiais duplicados ocupam memória de vídeo. (c) Objetos removidos nunca liberam memória da GPU, que só cresce com o uso | `cena.getObjectByName()` dentro do `forEach` **[P4]**; `removerUltimo` sem `dispose()` **[P6]** |
| **Dificuldade de evoluir** | Comportamento decidido por cadeias `if/else` por tipo, espalhadas pelo código. Cada tipo novo exige mexer no loop principal e no tratamento de clique | `quadro()` e `aoClicar()` **[P5]** |
| **Erros em execução** (efeito colateral) | O clique supõe que todo objeto atingido está cadastrado, mas as linhas de trajetória não estão | `alvo.tipo` com `alvo === undefined` → `TypeError` **[P7]** |

As causas vêm das fontes:

- A documentação oficial do Three.js afirma que geometrias, materiais e texturas **não são liberados automaticamente** quando um objeto sai da cena. É preciso chamar `dispose()` ([*How to dispose of objects*](https://threejs.org/manual/#en/how-to-dispose-of-objects)).
- O mesmo manual recomenda reaproveitar geometrias e materiais e agrupar objetos iguais para cenas com muitos objetos ([*Optimize lots of objects*](https://threejs.org/manual/#en/optimize-lots-of-objects)).
- Lehman (1980) descreve a "lei da complexidade crescente": um sistema em uso, que muda sem trabalho ativo para reduzir a complexidade, se deteriora. É o quadro do enunciado.
- Fowler (2020) cataloga "código duplicado", "cirurgia com espingarda" (uma mudança exige editar vários lugares) e "instruções switch/condicionais repetidas" como os principais sinais (*code smells*) que pedem refatoração. Os três aparecem no legado.

---

## 3. Ações classificadas pelos quatro tipos de manutenção

A classificação segue Lientz e Swanson (1980) e a norma ISO/IEC/IEEE 14764:2022, também adotadas por Sommerville (2018, cap. 9) e Pressman e Maxim (2021):

- **corretiva** corrige defeitos;
- **adaptativa** ajusta o sistema a mudanças de ambiente;
- **perfectiva** melhora desempenho, manutenibilidade ou funcionalidades;
- **preventiva** reduz a chance de problemas futuros.

| Tipo | Ação realizada | Arquivo(s) | Problema tratado |
|---|---|---|---|
| **Corretiva** | Liberar geometria e material na remoção de entidades com recursos exclusivos | `EntityManager.remove` | Vazamento de memória de GPU [P6] |
| **Corretiva** | Trajetórias orbitais viraram entidades. Objetos sem entidade são ignorados no clique | `OrbitPathEntity`, `Engine._onPointerDown` | `TypeError` no clique [P7] |
| **Corretiva** | Limitar o `deltaTime` a 0,1 s | `Engine.tick` | Planetas "saltam" ao voltar para a aba |
| **Corretiva** | Corrigir a numeração dos asteroides no stress test (bug da v1.0, `counter++` antes do nome) | `main.js` | Nome diferente do ID |
| **Corretiva** | Corrigir a documentação: o cache **não** reduz draw calls (a v1.0 afirmava que sim) | `ResourceManager` | Informação técnica incorreta |
| **Adaptativa** | Importar `OrbitControls` pelo caminho oficial `three/addons/...` | `Engine.js`, `legacy-app.js` | Alinhamento à documentação atual do Three.js |
| **Adaptativa** | Exigir WebGL 2 e Node.js 22+ e documentar os requisitos | `docs/REQUISITOS.md` | O Three.js removeu o suporte a WebGL 1 na r163; o Node 18 e o 20 já saíram de suporte |
| **Adaptativa** | `devicePixelRatio` limitado a 2 e tratamento de redimensionamento | `Engine` | Telas de alta densidade e janelas de tamanhos diferentes |
| **Perfectiva** | `ResourceManager` (Flyweight): 1 geometria compartilhada por N entidades | `ResourceManager` | Duplicação [P2][P3] e memória |
| **Perfectiva** | Entidades em `Map` com acesso direto; o loop chama `entity.update()` sem busca por nome | `EntityManager` | O(n²) → O(n) [P4] |
| **Perfectiva** | Polimorfismo no lugar de `if/else` por tipo (Update Method) | `Entity` + `entities/` | Dificuldade de evoluir [P5] |
| **Perfectiva** | Telemetria de FPS, draw calls e geometrias na GPU no HUD | `Engine._updateTelemetry` | Visibilidade do desempenho |
| **Perfectiva** | Código migrado de strings Python (`projeto.py`) para arquivos `.js` reais | estrutura do projeto | Realce de sintaxe, linter, testes por arquivo, diffs legíveis |
| **Preventiva** | 20 testes automatizados (ciclo de vida, recursos, robustez, arquitetura) | `tests/` | Regressões futuras |
| **Preventiva** | Testes de arquitetura: o núcleo não pode importar entidades nem acessar o DOM | `tests/architecture.test.js` | Volta do acoplamento ao longo do tempo |
| **Preventiva** | Isolamento de falhas: uma entidade com erro é desativada, o resto continua | `EntityManager.update` | Um bug derrubar a aplicação inteira |
| **Preventiva** | `destroy()` completo (entidades, controles, cache, renderer, canvas) | `Engine.destroy` | Vazamentos ao trocar de cena/página |
| **Preventiva** | Contrato explícito `ownsExclusiveResources` na classe base, mais a documentação | `Entity`, `docs/ARQUITETURA.md` | Dúvida sobre "quem libera o quê" |
| **Preventiva** | Benchmark reprodutível com semente fixa | `benchmark.html`, `src/bench/` | Perceber regressões de desempenho |

---

## 4. Arquitetura proposta (resumo)

Os detalhes e diagramas estão em [ARQUITETURA.md](ARQUITETURA.md).

```
Interface (main.js) ──API pública──► Engine ──► EntityManager ──► Entity (contrato)
                                        │              │                ▲
                                        └──► ResourceManager ◄──────────┤
                                                                         │ extends
                                       entities/: OrbitingBody, OrbitPath, WaveSurface
```

Os requisitos do enunciado estão atendidos assim:

| Requisito | Como foi atendido |
|---|---|
| Criar e registrar entidades | `engine.registerEntity(new X(id, ...))` → `EntityManager.add` chama `onAttach` e põe na cena |
| Ciclo de execução | `Engine._loop` (`requestAnimationFrame`) → `tick()` → `update(dt, t)` → `render` |
| Separar gerenciamento, lógica e renderização | `EntityManager` / `Entity.update` / `Engine.tick` (tabela na ARQUITETURA, seção 2) |
| Adicionar e remover de forma independente | IDs únicos em `Map`; remover uma entidade não afeta as outras (testado) |
| Funcionalidade interativa | Clique (raycasting): pausar órbitas, inspecionar trajetórias, mudar a frequência da onda; botões de adicionar e remover |
| Classes e módulos | ES Modules; uma classe por arquivo; núcleo separado do domínio |

**Por que essa arquitetura:**

1. Ela ataca diretamente as quatro causas da seção 2.
2. Usa padrões consolidados no desenvolvimento de jogos (Game Loop e Update Method; Nystrom, 2014).
3. É pequena: o núcleo tem cerca de 380 linhas e cabe na cabeça de uma pessoa.
4. Tudo menos o `Engine` roda no Node sem navegador, então dá para testar automaticamente.

---

## 5. Redução de acoplamento e duplicação; o que foi modificado e o que foi preservado

### 5.1 Duplicação: antes e depois

**Antes:** três funções de 7 a 17 linhas, praticamente iguais, cada uma criando geometria e material novos:

```js
function criarPlaneta(nome, raio, distancia, velocidade, cor, angulo) {
  const geo = new THREE.SphereGeometry(raio, 24, 24);               // nova a cada chamada
  const mat = new THREE.MeshStandardMaterial({ color: cor, ... });  // novo a cada chamada
  ...
}
function criarAsteroide(...) { /* mesmo código */ }
function criarEstrela(...)   { /* mesmo código */ }
```

**Depois:** um tipo parametrizado e recursos compartilhados:

```js
const geometry = resources.getGeometry('sphere-unit', () => new THREE.SphereGeometry(1, 24, 24));
this.object3D = new THREE.Mesh(geometry, material);
this.object3D.scale.setScalar(this.radius);   // tamanho pela escala, não por geometria nova
```

Resultado medido: com 8000 entidades, a GPU guarda **2 geometrias** (esfera e anel) em vez de uma por objeto. No legado, 3000 asteroides já significam 3970 geometrias.

### 5.2 Acoplamento: antes e depois

**Antes:** o loop principal conhece todos os tipos e o HTML:

```js
objetos.forEach((o) => {
  const mesh = cena.getObjectByName(o.nome);
  if (o.tipo === 'estrela') {...} else if (o.tipo === 'planeta') {...} else if (o.tipo === 'asteroide') {...}
});
elMetricas.innerHTML = 'FPS: ' + ...;   // renderização escrevendo na interface
```

**Depois:** o loop não conhece nenhum tipo, e a interface recebe dados por callback:

```js
for (const entity of this.entities.values()) entity.update(deltaTime, elapsedTime);
...
this.onStatsCallback({ fps, entities, drawCalls, geometries });
```

A interface usa só a API pública (`registerEntity`, `removeEntity`, `hasEntity`, `getEntityIds`). Na v1.0 (`projeto.py`), `main.js` ainda lia `engine.entityManager.entities` diretamente; isso foi corrigido. O desacoplamento é **verificado por teste**: se alguém importar uma entidade dentro de `src/core`, o `npm test` falha.

### 5.3 O que foi modificado e o que foi preservado

**Preservado** (comportamento visível ao usuário e contratos):

- O conteúdo educacional: sistema solar com estrela, dois planetas, órbitas, exoplanetas aleatórios, stress test e malha ondulatória.
- As interações: clique pausa a órbita e clique na onda alterna a frequência.
- A aparência: mesmas cores, câmera, luzes e HUD.
- A API da v1.0: os ganchos de `Entity`, `registerEntity`/`removeEntity`, `getGeometry`/`getMaterial`/`disposeAll` e a assinatura do construtor do `Engine` são os mesmos. Os 2 testes originais continuam no arquivo, sem alteração, e passando.
- As tecnologias: Three.js, Vite e Vitest, nas mesmas faixas de versão.

**Modificado:**

| De → para | Mudança |
|---|---|
| Legado → v1.1 | Toda a estrutura: monolito com estado global → núcleo em camadas + entidades + interface |
| v1.0 → v1.1 `Engine` | `tick()` público (permite medir), `stop()`, `hasEntity`/`getEntityIds`/`entityCount`, `onErrorCallback`, `destroy()` completo, import `three/addons`, geometrias na telemetria |
| v1.0 → v1.1 `EntityManager` | Isolamento de falhas, `clear()`, `has()`, função de descarte separada |
| v1.0 → v1.1 `ResourceManager` | Import inútil removido, validação da fábrica, `stats`, documentação corrigida sobre draw calls |
| v1.0 → v1.1 `Entity` | `ownsExclusiveResources` declarado na base (antes era uma propriedade "mágica") |
| v1.0 → v1.1 domínio | Nova `OrbitPathEntity`; cena inicial em `scenes/solarSystem.js`; `main.js` sem duplicação (`addRandomBody`) e sem acesso a objetos internos |
| v1.0 → v1.1 projeto | Arquivos reais no lugar de strings em Python; CSS separado; páginas `legado.html` e `benchmark.html`; documentação |

---

## 6. Um motor próprio simplifica o sistema ou só transfere a complexidade?

**Resposta curta: transfere, mas para um lugar melhor, e só compensa sob certas condições.**

Brooks (1987) separa a complexidade **essencial** (inerente ao problema: simular órbitas, ondas, interações pedagógicas) da **acidental** (criada pela forma de construir). Nenhuma arquitetura elimina a essencial. O que o motor faz é:

1. **Eliminar parte da complexidade acidental.** Não existem mais buscas por nome, `if/else` por tipo, cópias de funções nem "quem libera esta geometria?". Isso foi medido: 7 vezes mais rápido com 1000 entidades, 0 vazamentos e 0 erros.
2. **Concentrar o que sobra.** A complexidade de ciclo de vida, recursos e loop, que antes estava espalhada em todas as funções, agora vive em cerca de 380 linhas do núcleo. Concentrar é diferente de eliminar, mas é muito mais fácil de testar, revisar e documentar.
3. **Criar complexidade nova.** O núcleo é mais um produto para manter. Ele exige que todos conheçam o contrato `Entity`. Ele tem regras sutis (`ownsExclusiveResources`, IDs únicos, não usar `scene.add` por fora). E ele pode virar um gargalo de conhecimento: se só uma pessoa entende o motor, o risco passa a ser dela.

**Quando compensa:**

- quando a equipe vai criar muitos tipos de conteúdo ao longo do tempo (o custo do núcleo é pago uma vez e o ganho se repete a cada tipo novo; aqui, criar a onda exigiu 0 alterações no núcleo);
- quando o núcleo continua **pequeno e específico** para o domínio;
- quando é protegido por testes, como os 20 deste projeto.

**Quando não compensa:**

- quando o motor começa a reimplementar o que bibliotecas maduras já oferecem (física, cenas, editores, ECS completo). Aí a equipe passa a manter um motor genérico em vez de conteúdo educacional. Nesse ponto vale avaliar uma alternativa pronta, como Babylon.js, A-Frame ou uma biblioteca de ECS, e aceitar a dependência externa no lugar da manutenção interna.

**Decisão:** manter um **micro-motor** (gerenciamento de entidades e recursos sobre o Three.js), sem ambição de motor genérico. Ele resolve os quatro sintomas com pouco código novo. A regra para o futuro: uma funcionalidade só entra no núcleo se pelo menos dois tipos de entidade precisarem dela; caso contrário, fica na entidade.

---

## 7. Comparativo dos testes

### 7.1 Metodologia

- **Ferramenta:** `benchmark.html` roda as duas versões, uma depois da outra, na mesma página, com canvas de 960×540, `devicePixelRatio` 1 e a **mesma carga**: asteroides gerados por um gerador pseudoaleatório com semente fixa (`src/bench/workload.js`). As duas versões são acionadas por adaptadores com a mesma interface (`src/bench/adapters.js`).
- **Máquina:** notebook ASUS Vivobook Go, Ryzen 5 7520U, Radeon 610M integrada, 8 GB de RAM, Windows 10, Chrome 158 em modo headless, com aceleração de GPU ativa (ANGLE/Direct3D 11). Detalhes em [REQUISITOS.md](REQUISITOS.md).
- **Repetições:** 3 execuções completas. As tabelas mostram a **mediana**. Os dados brutos estão em `docs/resultados/benchmark-execucao-{1,2,3}.json`.
- **Indicadores** (o enunciado pede no mínimo dois; foram medidos cinco):
  1. **Tempo de quadro**: tempo de CPU de `tick()` (lógica + `render`), média de 60 quadros após 15 de aquecimento.
  2. **Entidades suportadas**: maior quantidade testada com tempo médio de quadro ≤ 16,7 ms (orçamento de 60 FPS).
  3. **Erros em execução**: erros não tratados em 30 cliques simulados (16 sobre trajetórias e 14 aleatórios) e durante todo o teste de escala.
  4. **Vazamento de memória de GPU**: `renderer.info.memory.geometries` antes e depois de 5 ciclos de criar e remover 200 objetos.
  5. **Pontos de código modificados** para adicionar um tipo novo de entidade, contados por `npm run pontos`.

### 7.2 Tempo de quadro × quantidade de entidades (mediana de 3 execuções)

| Entidades | Antes (ms) | Depois (ms) | Ganho |
|---:|---:|---:|---:|
| 100 | 1,54 | 0,96 | 1,6× |
| 250 | 3,54 | 1,54 | 2,3× |
| 500 | 7,63 | 2,29 | 3,3× |
| 1000 | 31,50 | 4,52 | **7,0×** |
| 2000 | 93,96 | 9,27 | **10,1×** |
| 3000 | 254,82 | 13,57 | **18,8×** |
| 4000 | (interrompido) | 18,16 | — |
| 6000 | (interrompido) | 25,27 | — |
| 8000 | (interrompido) | 36,51 | — |

O legado foi interrompido após 3000 entidades porque passou do limite de 150 ms por quadro (menos de 7 FPS).

**Leitura:** o ganho **cresce com o número de entidades**, que é a assinatura do problema O(n²) [P4]. Dobrar de 500 para 1000 entidades multiplicou o tempo do legado por cerca de 4 e o da versão nova por cerca de 2 (crescimento linear). Na versão nova, o limite que sobra é o número de draw calls (uma por entidade), conforme previsto na seção 6 da ARQUITETURA.

### 7.3 Resumo dos indicadores

| Indicador | Antes | Depois | Variação entre execuções |
|---|---:|---:|---|
| Entidades suportadas a 60 FPS | **500** | **3000** | Igual nas 3 execuções |
| Geometrias presas na GPU após criar e remover 1000 objetos | **964–965** | **0** | — |
| Erros não tratados em 30 cliques | **17–18** (`TypeError: Cannot read properties of undefined (reading 'tipo')`) | **0** | Varia porque os planetas se movem |
| Erros durante o teste de escala | 0 | 0 | — |
| Geometrias únicas na GPU com 3000 entidades | 3970 | 2 | — |
| Pontos alterados para criar um tipo novo | **5 pontos em 2 arquivos existentes**, 2 deles dentro do loop principal e do clique | **1 arquivo novo + 3 linhas de composição** (import, botão em `main.js`, botão no HTML); **0 no núcleo** | Determinístico |

O vazamento de "964–965" e não de exatamente 1000 tem uma explicação: o Three.js só envia para a GPU geometrias que chegaram a ser desenhadas, e alguns asteroides ficaram fora do campo de visão nos dois quadros de cada ciclo.

### 7.4 Facilidade de implementar novas funcionalidades

A malha ondulatória foi implementada nas duas versões, e cada alteração foi marcada com `@novo-tipo`.

- **No legado,** criar o tipo exigiu: uma nova função de criação, **um novo ramo dentro do loop principal**, **um novo ramo dentro do tratamento de clique**, a ligação do botão e o botão no HTML. Duas dessas alterações mexem em código que todos os outros tipos usam, ou seja, há risco de quebrar o que já funcionava. Foi exatamente o que aconteceu: o novo `if (alvo.tipo === 'onda')` passou a ser o primeiro ponto a falhar no clique sobre trajetórias.
- **Na versão nova,** o trabalho foi um arquivo novo (`WaveSurfaceEntity.js`), mais o import e o botão. Nenhuma linha de código existente com lógica foi alterada, e o teste `architecture.test.js` comprova que `src/core` não foi tocado.

### 7.5 Limites da validade dos resultados

- O "antes" é uma **reconstrução**, não o código real da equipe. Os números mostram o efeito das causas da seção 2, não de um sistema específico.
- Os testes rodaram em **uma única máquina**, sem outras abas abertas. Em outras máquinas os números absolutos mudam; a proporção entre as versões tende a se manter, porque a principal diferença é de complexidade (O(n²) contra O(n)).
- O tempo medido é de **CPU**. O WebGL trabalha de forma assíncrona, então o tempo de GPU não entra por inteiro. A versão headless não limita o FPS ao monitor, por isso os FPS dos JSONs passam de 60. Numa aba normal, o teto é a taxa de atualização da tela (60 Hz nesta máquina).
- Foram 3 repetições. As medianas são estáveis no limite de 60 FPS (500 e 3000 nas 3 execuções), mas os valores do legado acima de 1000 entidades variam bastante (23 a 47 ms com 1000).

### 7.6 Medição em janela visível (uso real)

Durante a demonstração guiada, o benchmark rodou também num Chrome **visível**, maximizado na tela de 1920×1080 a 60 Hz. Foi 1 execução, com o servidor de desenvolvimento aberto. Dados brutos: `docs/resultados/benchmark-janela-visivel.json`.

| Indicador | Antes | Depois | Ganho |
|---|---:|---:|---:|
| Entidades suportadas a 60 FPS | 250 | 1000 | 4× |
| Tempo de quadro com 1000 entidades | 53,4 ms | 12,0 ms | 4,4× |
| Geometrias presas na GPU (vazamento) | 964 | 0 | — |
| Erros em 30 cliques | 18 | 0 | — |

Os valores absolutos são **piores que no modo headless** (seção 7.3). Com a janela visível, o navegador sincroniza com a tela, e a GPU integrada (Radeon 610M) também precisa compor e exibir cada quadro. Quando a fila da GPU enche, `renderer.render()` espera, e essa espera entra no tempo medido. Isso confirma o limite da seção 7.5: no modo headless, parte do custo de GPU fica de fora. **Para planejar o uso real nesta máquina, vale a medição visível: até ~1000 entidades a 60 FPS.** As conclusões não mudam: a versão nova suporta 4 vezes mais entidades, não vaza memória e não gera erros.

---

## 8. Como testes automatizados contribuem para a manutenção contínua

O projeto tem três níveis de verificação automática, na forma da "pirâmide de testes" (Fowler, *TestPyramid*):

1. **Testes unitários** (`tests/engine.test.js`, 13 testes, cerca de 1 s): registrar, atualizar e remover; ID duplicado; remoção inexistente; resolução de objeto filho; recursos compartilhados que **não** podem ser liberados; recursos exclusivos que **devem** ser liberados; isolamento de falhas; remoção durante o próprio `update`. Cada teste protege uma correção feita neste trabalho. Se alguém reintroduzir o vazamento [P6], o teste "libera recursos exclusivos" falha antes do código chegar ao usuário.
2. **Testes de arquitetura** (`tests/architecture.test.js`, 7 testes): verificam que o núcleo não importa entidades, não cita tipos concretos e não acessa o DOM. Na literatura de arquitetura evolutiva isso se chama **fitness function** (Ford, Parsons e Kua, 2017): uma verificação automática de que uma característica da arquitetura continua valendo. Sem esses testes, o acoplamento tende a voltar aos poucos, pela lei da complexidade crescente de Lehman. Também há testes que provam a extensibilidade: um tipo novo criado só dentro do teste funciona sem alterar o núcleo.
3. **Teste de desempenho** (`benchmark.html`): com semente fixa, ele é reprodutível. Se uma alteração futura fizer a quantidade de entidades a 60 FPS cair de 3000 para 1500, isso aparece na hora.

**Na manutenção contínua:**

- **Integração contínua:** rodar `npm test` automaticamente a cada *push* ou *pull request* (por exemplo, com GitHub Actions) e bloquear o merge se algum teste falhar. Toda manutenção corretiva passa a incluir um teste que reproduz o bug, para ele não voltar.
- **Refatoração com segurança:** Fowler (2020) coloca testes automatizados como pré-requisito para refatorar. Sem eles, cada melhoria perfectiva é uma aposta.
- **Documentação viva:** os testes mostram, em código que roda, como o motor deve ser usado. Isso ajuda a resolver o risco de "só uma pessoa entende o motor" da seção 6.
- **Próximos passos:** um teste E2E com Playwright para o `Engine`, que hoje não tem teste unitário porque depende de WebGL; benchmark rodando na CI com limite mínimo de entidades; relatório de cobertura (`vitest --coverage`).

---

## 9. Conclusão

Os quatro sintomas do enunciado tinham causas concretas e mensuráveis:

- estado global e funções copiadas (acoplamento e duplicação);
- busca O(n²) por quadro e recursos de GPU nunca liberados (desempenho);
- comportamento decidido por `if/else` por tipo (dificuldade de evoluir).

O micro-motor proposto separa gerenciamento, lógica e renderização. Com isso, a quantidade de entidades a 60 FPS passou de 500 para 3000 nesta máquina no teste headless, e de 250 para 1000 numa janela visível (uso real), zerou o vazamento de memória de GPU e os erros de clique, e permitiu criar um tipo novo de entidade sem nenhuma alteração no núcleo. O custo é manter o próprio núcleo. Esse custo foi mantido baixo com um motor pequeno, específico e protegido por 20 testes automatizados, incluindo testes que impedem o acoplamento de voltar.

---

## 10. Referências

- BROOKS, F. P. No Silver Bullet: Essence and Accidents of Software Engineering. *Computer*, IEEE, v. 20, n. 4, p. 10–19, 1987.
- FORD, N.; PARSONS, R.; KUA, P. *Building Evolutionary Architectures*. Sebastopol: O'Reilly, 2017.
- FOWLER, M. *Refatoração: aperfeiçoando o design de códigos existentes*. 2. ed. São Paulo: Novatec, 2020.
- FOWLER, M. *TestPyramid*. 2012. Disponível em: https://martinfowler.com/bliki/TestPyramid.html.
- GAMMA, E.; HELM, R.; JOHNSON, R.; VLISSIDES, J. *Padrões de Projeto: soluções reutilizáveis de software orientado a objetos*. Porto Alegre: Bookman, 2000.
- INTERNATIONAL ORGANIZATION FOR STANDARDIZATION. *ISO/IEC/IEEE 14764:2022 — Software engineering — Software life cycle processes — Maintenance*. Genebra: ISO, 2022.
- LEHMAN, M. M. Programs, life cycles, and laws of software evolution. *Proceedings of the IEEE*, v. 68, n. 9, p. 1060–1076, 1980.
- LIENTZ, B. P.; SWANSON, E. B. *Software Maintenance Management*. Reading: Addison-Wesley, 1980.
- MARTIN, R. C. *Arquitetura Limpa: o guia do artesão para estrutura e design de software*. Rio de Janeiro: Alta Books, 2019.
- MEYER, B. *Object-Oriented Software Construction*. Englewood Cliffs: Prentice Hall, 1988.
- MDN WEB DOCS. *Window: requestAnimationFrame() method*. Disponível em: https://developer.mozilla.org/en-US/docs/Web/API/Window/requestAnimationFrame.
- NYSTROM, R. *Game Programming Patterns*. Genever Benning, 2014. Capítulos "Game Loop", "Update Method", "Flyweight" e "Component". Disponível em: https://gameprogrammingpatterns.com.
- PRESSMAN, R. S.; MAXIM, B. R. *Engenharia de Software: uma abordagem profissional*. 9. ed. Porto Alegre: AMGH, 2021.
- SOMMERVILLE, I. *Engenharia de Software*. 10. ed. São Paulo: Pearson, 2018. Cap. 9: Evolução de software.
- THREE.JS. *How to dispose of objects*. Disponível em: https://threejs.org/manual/#en/how-to-dispose-of-objects.
- THREE.JS. *Optimize lots of objects*. Disponível em: https://threejs.org/manual/#en/optimize-lots-of-objects.
- THREE.JS. *Release r163* (remoção do suporte a WebGL 1). Disponível em: https://github.com/mrdoob/three.js/releases/tag/r163.
- VITEST. *Getting Started*. Disponível em: https://vitest.dev/guide/.
- VITE. *Getting Started* (versões do Node.js suportadas). Disponível em: https://vite.dev/guide/.

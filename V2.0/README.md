# Edu3D Engine 2.0 (versão 2.1: qualidade gráfica)

Versão 2.0 do protótipo da atividade de **Manutenção de Sistemas**: o mesmo conteúdo educacional da V1 (sistema solar, trajetórias clicáveis, asteroides e malha ondulatória), reescrito sobre um motor **orientado a dados** e pensado a partir dos requisitos mínimos e recomendados levantados em [../docs/REQUISITOS.md](../docs/REQUISITOS.md).

![Cena inicial da V2](docs/captura-inicial.png)

## Resultado em uma tabela

Mesma carga (asteroides com semente fixa), mesmo canvas 960×540 com densidade de pixels 1, mesma máquina de referência (Ryzen 5 7520U, Radeon 610M, 8 GB). Medido em uma janela do Chrome visível, duas execuções. O critério de 60 FPS usa o **intervalo real entre quadros**, que já inclui a espera pela GPU.

| Indicador | V1 (motor modular) | **V2** |
|---|---|---|
| Entidades a 60 FPS | 2 000 | **8 000** (4×) |
| Quadro com 16 000 entidades | 93 a 103 ms (≈10 FPS) | **25 ms (≈40 FPS)** |
| Tempo de CPU por quadro com 8 000 entidades | 47 a 50 ms | **4,7 ms** (10×) |
| Draw calls com 8 000 entidades | 7 779 | **4** |
| Maior carga medida | 32 000 (6 FPS) | 64 000 (13,6 FPS) |
| Geometrias presas na GPU após 5× criar/remover 1 000 | 0 | 0 |
| Erros em 30 cliques | 0 | 0 |
| Testes automatizados | 20 | 31 (39 na V2.1) |

Os arquivos brutos estão em [docs/resultados/](docs/resultados/). A seção [Leitura honesta dos números](#leitura-honesta-dos-números) explica o que eles mostram e o que não mostram.

## Como rodar

Pré-requisitos: **Node.js 22 LTS ou mais recente** e um navegador com **WebGL 2**, os mesmos da V1.

```bash
cd V2.0
npm install        # three, typescript, vite, vitest
npm run dev        # http://localhost:5173
npm test           # 39 testes (Vitest, rodam no Node, sem navegador)
npm run typecheck  # verificação de tipos do TypeScript (modo strict)
npm run build      # typecheck + versão de produção em dist/
```

Páginas:

- `http://localhost:5173/`: aplicação. O perfil é detectado sozinho; para forçar um, use `?perfil=minimo`, `?perfil=recomendado` ou `?perfil=alto`. Para uma vista inicial fixa (apresentação): `?camera=x,y,z&alvo=x,y,z`.
- `http://localhost:5173/benchmark.html`: comparação V1 × V2 (V2 no perfil recomendado; `?perfil=alto` mede o visual completo). Importa o código da V1 da pasta acima, então rode a partir deste repositório completo. Leva de 1 a 3 minutos, com a aba visível.

## Decisões: o que escolhi e por quê

| Decisão | Escolha | Por quê |
|---|---|---|
| Linguagem | **TypeScript** (strict) | Mesma base JavaScript da V1, então a equipe não precisa reaprender nada. Os tipos tornam a API dos plugins explícita, e o compilador encontra, antes de rodar, erros que na V1 só apareciam em teste ou em produção. |
| Renderização | **Three.js r170 sobre WebGL 2** | O requisito mínimo é WebGL 2, que roda em todo navegador listado no REQUISITOS.md. **WebGPU foi descartado**: ainda não existe em boa parte do parque mínimo (navegadores e drivers mais antigos), e a V2 precisa rodar no mínimo, não só no recomendado. |
| Modelo de entidades | **ECS-lite orientado a dados** | Entidade = número. Dados = colunas `Float32Array` (Structure of Arrays). Lógica = sistemas que percorrem as colunas. Na V1, cada entidade era um objeto com Mesh próprio: com 8 000 entidades a CPU gastava 47 a 50 ms só para preparar o quadro. |
| Desenho | **InstancedMesh** (1 draw call por lote) | O gargalo medido na V1 era 1 draw call por entidade. Na V2, 64 000 asteroides são 1 draw call. |
| Extensão | **Plugins** (`engine.use(plugin)`) | Cada tipo de entidade é um plugin que registra seus dados, sistemas, tipo clicável e detecção de clique. O motor não conhece nenhum tipo concreto, e um teste garante isso. |
| Tempo | **Passo fixo** (1/60 s, acumulador) | A simulação dá o mesmo resultado em qualquer taxa de quadros, o que permite testá-la no Node. Travamentos longos são limitados a 0,25 s, então a cena não "teleporta". |
| Clique | **Picking analítico** (raio × esfera, raio × plano) | Não percorre a árvore de objetos do Three.js. O custo é proporcional ao número de entidades clicáveis, sem alocar nada. |
| Adaptação ao hardware | **Perfis** mínimo / recomendado / alto e **resolução adaptativa** | Ver a próxima seção. |
| Build e testes | **Vite 6 + Vitest 2** | As mesmas ferramentas da V1. |

## Como a V2 usa os requisitos mínimos e recomendados

O REQUISITOS.md virou código em [src/engine/quality/HardwareTier.ts](src/engine/quality/HardwareTier.ts). Ao abrir a página, a V2 lê o que o navegador informa (WebGL 2, núcleos lógicos, memória e nome da GPU) e escolhe um perfil:

| Situação detectada | Perfil | O que muda |
|---|---|---|
| Sem WebGL 2 | não suportado | Mostra uma mensagem explicando como ligar a aceleração de hardware, em vez de uma tela preta |
| GPU por software (SwiftShader, llvmpipe, Microsoft Basic Render) | **mínimo** | |
| Até 4 threads ou menos de 8 GB | **mínimo** | Densidade de pixels até 1, sem antialiasing, esferas com 12 segmentos, 600 estrelas de fundo, malha da onda com 32 segmentos |
| Abaixo do mínimo (menos de 4 threads ou de 4 GB) | **mínimo**, com aviso | O aviso "abaixo do mínimo" aparece no painel |
| Faixa da máquina de referência | **recomendado** | Densidade até 1,5, antialiasing, esferas com 20 segmentos, 2 000 estrelas |
| GPU dedicada e 8 threads ou mais | **alto** | Densidade até 2, esferas com 32 segmentos, 5 000 estrelas |

A detecção é só o ponto de partida. A **resolução adaptativa** ([AdaptiveResolution.ts](src/engine/quality/AdaptiveResolution.ts)) mede o intervalo real entre quadros:

- após 1 s de quadros acima de 20 ms, ela reduz a densidade de pixels em 0,25, até o piso do perfil;
- após 4 s de folga (quadro na taxa da tela e CPU abaixo de 6 ms), ela sobe 0,25.

Assim, uma máquina do perfil mínimo continua fluida ao receber 10 000 asteroides: troca nitidez por fluidez, em vez de travar. A captura abaixo mostra isso: com 10 006 entidades, a resolução caiu sozinha para 0,75×.

![10 000 asteroides em 5 draw calls](docs/captura-10k.png)

## Qualidade gráfica (V2.1)

A V2.1 mantém o motor orientado a dados e o instancing e troca a aparência de protótipo por uma cena próxima do fotorrealismo. O perfil **alto** foi calibrado na máquina de desenvolvimento: Intel i5-11400, **NVIDIA RTX 5060**, 16 GB de RAM e monitor 2560×1440 a 180 Hz. Ver [../docs/REQUISITOS.md](../docs/REQUISITOS.md).

![Visão geral da V2.1](docs/v21-visao-geral.png)

| | |
|---|---|
| ![Planeta terrestre](docs/v21-planeta-terrestre.png) | ![Gigante gasoso com anéis](docs/v21-gigante-gasoso.png) |
| ![Asteroides irregulares](docs/v21-asteroides.png) | ![Malha ondulatória](docs/v21-malha-ondulatoria.png) |

### O que mudou

| Área | V2.0 | V2.1 |
|---|---|---|
| Cor e exposição | Sem tone mapping | **HDR**: alvo em ponto flutuante, tone mapping **ACES**, saída sRGB |
| Iluminação | Luz ambiente forte + luz direcional vinda de cima | A **estrela é a única fonte de luz**: dia, noite e terminador corretos |
| Sombras | Nenhuma | **Eclipses analíticos** com penumbra (raio × esfera no shader) e sombra dos anéis |
| Planetas | Esfera de cor sólida | **Superfícies procedurais** na GPU: terrestre (oceanos, continentes, gelo, nuvens animadas, luzes das cidades à noite, reflexo do Sol no mar), rochoso, gasoso (faixas com rotação diferencial e tempestade), gelo (rachaduras) e lava (emissão HDR) |
| Atmosfera | Nenhuma | Borda iluminada no disco + halo aditivo, com tom avermelhado no terminador |
| Estrela | Disco amarelo chapado | Granulação animada, manchas, escurecimento de limbo, coroa com raios e bloom |
| Asteroides | Esferas perfeitas em cores neon | **Forma irregular única por instância** (ruído no vertex shader), tons reais de asteroides C/S/M |
| Céu | 600–5 000 pontos quadrados iguais | Até 15 000 estrelas com magnitude e cor por temperatura, cintilação, **Via Láctea procedural** com faixas de poeira |
| Trajetórias | Linhas de 1 px serrilhadas | Linhas com espessura e antialiasing (`Line2`) |
| Malha ondulatória | Wireframe sem luz | Superfície iluminada com normal analítica, Fresnel, grade antisserrilhada e cristas brilhantes |
| Anéis | Nenhum | Faixas e divisões procedurais, sombra do planeta no anel e do anel no planeta |

**Nenhuma textura é baixada.** Tudo sai de ruído calculado na GPU, então não há arquivos de imagem no repositório nem licenças de imagens a respeitar, o detalhe aguenta aproximar a câmera e cada corpo tem aparência própria (semente).

### Como isso cabe no motor sem perder o instancing

- `InstancedBatch` ganhou **atributos por instância**: tipo de superfície, semente, atmosfera, inclinação do eixo e anéis. Cada planeta é diferente, mas todos continuam em **1 draw call**.
- `InstancedBatch.addOverlay()` desenha um passe extra (atmosfera, coroa) reaproveitando os **mesmos buffers da GPU**: +1 draw call, para qualquer quantidade de entidades.
- O motor ganhou `render/glsl.ts`, com ruído simplex, fBm, relevo e sombra analítica, e `render/PostProcessing.ts`, com HDR, bloom e MSAA. Os dois são genéricos: os testes de arquitetura continuam garantindo que o motor não conhece nenhum tipo concreto.
- O que é específico de corpos celestes (os shaders de planeta, estrela, anel e rocha) fica no plugin `orbits/shaders.ts`.

### O que cada perfil liga

| | Mínimo | Recomendado | **Alto (RTX 5060)** |
|---|---|---|---|
| Pós-processamento HDR + bloom | não (tone mapping no shader) | bloom em meia resolução | bloom em resolução cheia |
| MSAA | não | 2× | 4× |
| Oitavas de ruído | 3 | 4 | 6 |
| Segmentos da esfera | 24 | 48 | 128 |
| Triângulos por asteroide | 80 | 80 | 1 280 |
| Atmosferas, coroa, eclipses | não | sim | sim |
| Via Láctea | não | sim | sim |
| Estrelas de fundo | 1 500 | 4 000 | 15 000 |

### Problemas encontrados e como foram resolvidos

- **Relevo "quebrado" em blocos de 2×2 pixels.** O relevo calculado com derivadas de tela (`dFdx`/`dFdy`) sobre ruído de alta frequência gera blocos, visíveis no gelo, em Marte e nos asteroides. Nos planetas, o relevo passou a ser calculado por diferenças finitas **no espaço do objeto**, sobre uma altura suave. Nos asteroides, que são pequenos na tela, o relevo por pixel foi retirado; a forma vem do vertex shader.
- **Primeira visita com a aba travada.** Sem cache de shaders, o primeiro quadro levava cerca de 10 s, porque o ANGLE traduz GLSL para HLSL e o compilador da Microsoft desenrolava os laços do fBm. Duas correções: (1) o número de oitavas virou *uniform*, então o laço não é desenrolado; (2) `Engine.warmUp()` compila em paralelo (`KHR_parallel_shader_compile`) antes do primeiro quadro, com a página respondendo e a mensagem "Preparando shaders…". Resultado medido: de 21 s com a aba travada para cerca de 5 s com a aba respondendo. O `compileAsync` do Three.js r170 não resolvia sem um `gl.flush()` a cada consulta, e por isso a espera foi escrita no motor.

### Ray tracing e DLSS

Não são acessíveis pelo navegador: DLSS exige o SDK da NVIDIA num programa nativo (Direct3D 12/Vulkan), e nem o WebGL 2 nem o WebGPU expõem os núcleos RT. O que a V2.1 faz é **ray tracing analítico no shader**: eclipses, sombra dos anéis, atmosfera e coroa traçam raios contra esferas e planos. Numa cena feita de esferas, o resultado é exato e muito mais barato que o ray tracing genérico.

## API em 1 minuto

```ts
import { Engine, PROFILES } from './engine';
import { OrbitPlugin } from './plugins/orbits/OrbitPlugin';

const engine = new Engine(container, {
  profile: PROFILES.recomendado,
  onInteract: (msg) => console.log(msg)
});
const orbits = engine.use(OrbitPlugin());      // instala o plugin e devolve a API dele
const id = orbits.spawnBody({ name: 'Terra', radius: 0.5, distance: 6, speed: 1, color: 0x3b82f6 });
engine.start();

engine.sim.destroy(id);                        // remove de todos os stores e libera a vaga no lote
```

Para criar um **tipo novo de entidade sem mexer no motor**, escreva um plugin. O roteiro completo está em [docs/ARQUITETURA.md](docs/ARQUITETURA.md#como-criar-um-tipo-novo-de-entidade); a [WavePlugin.ts](src/plugins/wave/WavePlugin.ts) é o exemplo pronto, que é o desafio do enunciado.

## Estrutura

```
V2.0/
├── index.html / benchmark.html
├── src/
│   ├── engine/                 ← MOTOR: não conhece nenhum tipo concreto de entidade
│   │   ├── World.ts            ids, tipos e destruição em todos os stores
│   │   ├── SoAStore.ts         colunas Float32Array + sparse set + swap-remove
│   │   ├── MapStore.ts         componentes não numéricos (nomes, malhas)
│   │   ├── InstancedBatch.ts   N entidades = 1 draw call
│   │   ├── Systems.ts          fases fixed/frame e isolamento de falhas
│   │   ├── Simulation.ts       núcleo SEM navegador (roda no Node e nos testes)
│   │   ├── Engine.ts           camada de navegador: renderer, câmera, loop, clique
│   │   ├── Picking.ts / Kinds.ts / EventBus.ts / types.ts
│   │   ├── quality/            HardwareTier (perfis) e AdaptiveResolution
│   │   └── render/             GLSL genérico (ruído, relevo, sombra analítica) e pós-processamento HDR
│   ├── plugins/                ← TIPOS DE ENTIDADE (um plugin por pasta)
│   │   ├── orbits/             estrela, planetas, asteroides, anéis e trajetórias (+ shaders.ts)
│   │   ├── wave/               DESAFIO: malha ondulatória animada na GPU
│   │   └── starfield/          céu: estrelas com magnitude/cor e Via Láctea procedural
│   ├── app/                    ← INTERFACE: cena inicial, HUD e botões
│   └── bench/                  ← benchmark V1 × V2
├── tests/                      core, plugins + regras de arquitetura, quality
└── docs/                       ARQUITETURA.md, capturas e resultados/
```

## Leitura honesta dos números

- **A V2 deixou de ser limitada pela CPU.** Com 4 000 entidades, a V1 gasta cerca de 24 ms de CPU por quadro, e a V2, 2,4 ms. O que limita a V2 agora é a GPU integrada desenhando milhões de triângulos: 64 000 esferas de 20 segmentos.
- **A curva da V2 não é monotônica.** Ela faz 60 FPS com 8 000 entidades e 44 FPS com 4 000, nas duas execuções. A CPU, nos mesmos pontos, gastou 4,7 ms e 2,4 ms. A explicação mais provável é o gerenciamento de energia da GPU integrada AMD, que só sobe o clock sob carga alta. Um teste separado (2 000 → 12 000) mostrou o mesmo padrão. Por isso, o número "8 000 a 60 FPS" vale para esta máquina; em outra, rode `benchmark.html`.
- **Headless e janela visível deram o mesmo resultado** (2 000 × 8 000). Na V1, o modo headless subestimava o custo de GPU. Aqui isso importa menos, porque a V2 manda poucos comandos de desenho.
- **O critério de 60 FPS mudou em relação ao benchmark da V1**, que contava só o tempo de CPU. Por isso os números da V1 nesta tabela (2 000) são menores que os publicados no relatório da V1 (3 000 headless). Os dois motores foram medidos aqui com o mesmo critério.
- **A V2 tem mais código:** cerca de 1 700 linhas de TypeScript, contra cerca de 1 150 de JavaScript na V1, contando legado e benchmark. Parte da complexidade foi **transferida** para o motor: sparse set, lotes instanciados e picking próprio. Em troca, a parte que muda com frequência, os tipos de entidade, ficou menor e isolada em plugins. Ver a discussão em [docs/ARQUITETURA.md](docs/ARQUITETURA.md#o-motor-próprio-simplifica-ou-só-transfere-complexidade).

## Limitações conhecidas

- O picking analítico trata corpos como esferas e trajetórias como anéis horizontais. Um tipo de forma nova precisa fornecer o próprio `PickProvider`.
- Cada entidade de um lote instanciado usa a mesma geometria de base. A V2.1 varia a forma no vertex shader (asteroides) e a aparência no fragment shader (planetas), mas uma topologia realmente diferente ainda exige outro lote.
- Os shaders procedurais custam GPU: no perfil mínimo, com GPU integrada fraca, use `?perfil=minimo` se a resolução adaptativa cair demais.
- Na primeira visita os shaders levam alguns segundos para compilar (a página continua respondendo). Nas visitas seguintes o navegador usa o cache.
- A detecção de hardware depende do que o navegador revela. Firefox e Safari não informam a memória, e alguns navegadores escondem o nome da GPU. Nesses casos, a resolução adaptativa corrige o perfil durante o uso.

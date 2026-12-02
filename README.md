# Atividade_MSI
Manutenção Inteligente: Transformando Código Legado em um Sistema Modular

**Edu3D Engine**: protótipo de evolução de uma aplicação educacional 3D. Atividade de **Manutenção de Sistemas** (Desenvolvimento de Sistemas).

O projeto parte de um cenário fictício: uma aplicação educacional 3D em JavaScript + Three.js que funciona, mas tem código duplicado, alto acoplamento, queda de desempenho e é difícil de estender. Este repositório contém:

| Página | O que é |
|---|---|
| `legado.html` | **Antes:** reconstrução didática da aplicação monolítica, com os problemas do enunciado |
| `index.html` | **Depois:** o mesmo conteúdo rodando sobre um pequeno motor de entidades modular |
| `benchmark.html` | Teste automatizado que mede as duas versões com a mesma carga e mostra o comparativo |

## Versão 2.0

A pasta [V2.0/](V2.0/) contém uma reescrita do motor: TypeScript, dados em colunas e instancing (1 draw call por lote), com perfis mínimo, recomendado e alto tirados do [docs/REQUISITOS.md](docs/REQUISITOS.md). Na mesma máquina e com o mesmo critério, ela sustenta 60 FPS com 8 000 entidades, contra 2 000 da V1. Ver [V2.0/README.md](V2.0/README.md).

## Como rodar

Pré-requisitos: Node.js 22 LTS ou mais recente e um navegador com WebGL 2 (veja [docs/REQUISITOS.md](docs/REQUISITOS.md)).

```bash
npm install        # instala three, vite e vitest (~85 MB)
npm run dev        # abre o servidor de desenvolvimento (http://localhost:5173)
npm test           # 20 testes automatizados (Vitest)
npm run pontos     # conta os pontos de código alterados para criar um tipo novo de entidade
npm run build      # gera a versão de produção em dist/
npm run preview    # serve a pasta dist/
```

Com o `npm run dev` rodando, abra:

- http://localhost:5173/: versão modular (depois)
- http://localhost:5173/legado.html: versão legada (antes)
- http://localhost:5173/benchmark.html: comparativo (clique em **Executar benchmark** e deixe a aba visível por 1 a 2 minutos)

## Estrutura

```
edu3d-engine-prototype/
├── index.html / legado.html / benchmark.html
├── src/
│   ├── core/                  ← NÚCLEO DO MOTOR (não conhece nenhuma entidade concreta)
│   │   ├── Entity.js          contrato base (ganchos onAttach/update/onInteract/onDetach)
│   │   ├── EntityManager.js   registro, remoção, atualização e isolamento de falhas
│   │   ├── ResourceManager.js cache de geometrias/materiais compartilhados (Flyweight)
│   │   └── Engine.js          renderer, câmera, loop, clique (raycasting), telemetria
│   ├── entities/              ← LÓGICA DO DOMÍNIO (um arquivo por tipo)
│   │   ├── OrbitingBodyEntity.js  estrela, planetas e asteroides
│   │   ├── OrbitPathEntity.js     trajetórias orbitais clicáveis
│   │   └── WaveSurfaceEntity.js   DESAFIO: tipo novo sem tocar no núcleo
│   ├── scenes/solarSystem.js  ← montagem da cena inicial (reutilizada pelo benchmark)
│   ├── main.js                ← INTERFACE: liga botões à API pública do Engine
│   ├── ui/hud.css
│   ├── legacy/legacy-app.js   ← versão "antes" (monolito com problemas marcados [P1]..[P8])
│   └── bench/                 ← benchmark: carga com semente fixa + adaptadores das 2 versões
├── tests/
│   ├── engine.test.js         ciclo de vida, recursos, robustez
│   └── architecture.test.js   regras de arquitetura e extensibilidade
├── scripts/contar-pontos.mjs  indicador "pontos de código modificados"
├── original/projeto.py        versão 1.0 (gerador Python), mantida sem alterações
└── docs/
    ├── RELATORIO.md           síntese da pesquisa, manutenção, comparativo, discussão
    ├── ARQUITETURA.md         decisões de arquitetura e guia para novas entidades
    ├── REQUISITOS.md          levantamento da máquina de testes + requisitos mín./recomendados
    ├── ROTEIRO-APRESENTACAO.md roteiro da demonstração e perguntas prováveis
    ├── Apresentacao-Edu3D.pptx slides (PowerPoint) com o roteiro nas anotações
    └── resultados/            JSON bruto das execuções do benchmark
```

## Resultado em uma tabela

Medido nesta máquina (Ryzen 5 7520U, Radeon 610M integrada, 8 GB) com o `benchmark.html`, mediana de 3 execuções. Detalhes no [relatório](docs/RELATORIO.md#7-comparativo-dos-testes).

| Indicador | Antes | Depois |
|---|---|---|
| Entidades suportadas a 60 FPS | 500 | 3000 |
| Tempo de quadro com 1000 entidades (mediana) | 31,5 ms | 4,5 ms |
| Geometrias presas na GPU após criar/remover 1000 objetos | 964–965 | 0 |
| Erros em 30 cliques | 17–18 (TypeError) | 0 |
| Pontos alterados para criar um tipo novo | 5 em 2 arquivos existentes (2 dentro do loop/clique) | 1 arquivo novo + 3 linhas de composição; **0 no núcleo** |

Os números acima vêm do Chrome em modo headless (sem janela). **Numa janela visível, que é o uso real**, a GPU integrada também precisa exibir os quadros e os valores absolutos caem: **250 → 1000 entidades a 60 FPS** e **53 → 12 ms** por quadro com 1000 entidades (1 execução). A vantagem da versão nova se mantém, cerca de 4×. Ver [relatório, seção 7.6](docs/RELATORIO.md).

## Sobre o `projeto.py`

O arquivo [`original/projeto.py`](original/projeto.py) é a versão 1.0 do protótipo, um script que gerava estes arquivos a partir de strings Python. Ele foi mantido sem alterações como registro do ponto de partida. A versão 1.1 passou a viver como arquivos normais, porque código JavaScript dentro de strings Python não tem realce de sintaxe, não passa por linter e não pode ser testado nem versionado arquivo por arquivo. Isso também é uma decisão de manutenção (veja o relatório, seção 5).

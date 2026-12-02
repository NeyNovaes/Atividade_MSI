# Roteiro da apresentação (~12 minutos)

Slides: [Apresentacao-Edu3D.pptx](Apresentacao-Edu3D.pptx). O roteiro de cada etapa está nas anotações do apresentador.

Antes de começar: `npm install`, `npm run build`, `npm run preview`. Deixe abertas três abas (`/legado.html`, `/` e `/benchmark.html`) e um terminal na pasta do projeto. Notebook na tomada, outras abas fechadas (ver [REQUISITOS.md](REQUISITOS.md), seção 4).

## 1. O problema (2 min): aba `legado.html`

- Mostrar que a aplicação "funciona": planetas girando, clique pausa a órbita.
- **Clicar numa linha de trajetória orbital** → o contador vermelho de erros sobe (`TypeError`). Abrir `src/legacy/legacy-app.js` e mostrar o `[P7]`.
- Clicar 3 vezes em "Stress test (+200)" → FPS caindo, "Geometrias na GPU" subindo.
- Clicar em "Remover último" algumas vezes → **as geometrias na GPU não diminuem** (vazamento [P6]).
- No código: mostrar `criarPlaneta`/`criarAsteroide` lado a lado (duplicação) e o `getObjectByName` dentro do `forEach` (O(n²)).

## 2. Diagnóstico e manutenção (2 min): slides ou `RELATORIO.md`

- Tabela da seção 2 (sintoma → causa → onde está).
- Tabela da seção 3: uma ação de cada tipo (corretiva, adaptativa, perfectiva, preventiva).

## 3. A solução (3 min): aba `/` e o código

- Mesmo conteúdo, mesma aparência. Clicar numa trajetória: mensagem normal, nenhum erro.
- Stress test 3 vezes → FPS estável; **"Geometrias na GPU: 2"** fixo.
- Mostrar o diagrama da [ARQUITETURA.md](ARQUITETURA.md) e as quatro peças do núcleo.
- Mostrar o loop: `for (const entity of ...) entity.update(dt, t)`, sem nenhum `if` por tipo.

## 4. Desafio adicional ao vivo (2 min)

- Terminal: `npm run pontos` → legado: 5 pontos em 2 arquivos (2 dentro do loop/clique); modular: 1 arquivo novo + 3 linhas, **0 no núcleo**.
- Na aba `/`, clicar em "[Desafio] Adicionar malha ondulatória" e depois clicar na malha para mudar a frequência.
- Mostrar `WaveSurfaceEntity.js`: só os ganchos `onAttach`, `update` e `onInteract`.
- *(Opcional, se houver tempo)* criar ao vivo um tipo novo seguindo a ARQUITETURA, seção 5 (cubo girando), e registrá-lo no `main.js`.

## 5. Resultados (2 min): aba `benchmark.html`

- Clicar em **Executar benchmark** no começo desta etapa (leva de 1 a 2 minutos) e, enquanto roda, explicar a metodologia (mesma carga, semente fixa, 5 indicadores).
- Mostrar a tabela final. Em janela visível, nesta máquina, espere cerca de 250 → 1000 entidades a 60 FPS, vazamento ~965 → 0 e erros ~18 → 0.
- Se o benchmark ao vivo der números diferentes: é esperado, porque depende da máquina e do que está aberto. A **proporção** entre as versões é o que importa.

## 6. Testes e fechamento (1 min)

- Terminal: `npm test` → 20 testes passando em cerca de 1 s.
- Mostrar `architecture.test.js`: "o núcleo não importa entidades". Esse teste impede o acoplamento de voltar.
- Conclusão: o motor **concentra** a complexidade; não a elimina (relatório, seção 6).

---

## Perguntas prováveis e respostas curtas

**"Por que não usar um motor pronto, como Babylon.js ou Unity?"**
O problema era de organização do código, não de falta de recursos do Three.js. Trocar de motor reescreveria tudo (risco alto) e traria uma dependência maior. O micro-motor tem cerca de 380 linhas sobre o próprio Three.js. Se ele começar a reimplementar física, editor ou ECS, aí vale migrar (relatório, seção 6).

**"O ResourceManager reduz draw calls?"**
Não. Ele reduz memória e duplicação. Cada entidade continua sendo um draw call, e é isso que limita em ~3000. O próximo passo seria `InstancedMesh` (ARQUITETURA, seção 6). A v1.0 dizia o contrário e isso foi corrigido.

**"O legado não foi feito de propósito para perder?"**
Ele é uma reconstrução, e isso está declarado (relatório, seção 7.5). Cada problema dele corresponde a uma causa documentada: o manual do Three.js sobre `dispose`, Fowler sobre duplicação e condicionais repetidas. Os números servem para mostrar o **efeito de cada causa**, não para avaliar um sistema real.

**"Por que herança e não ECS?"**
Um nível só de herança é suficiente para eliminar o `if/else` por tipo e é mais simples de explicar e testar. ECS compensa quando é preciso combinar muitos comportamentos (ARQUITETURA, seção 4).

**"E se uma entidade tiver bug?"**
O `EntityManager` captura o erro, desativa só aquela entidade e avisa a interface. O resto continua rodando. Existe um teste para isso.

**"Como o Engine é testado, se não tem teste unitário?"**
Ele depende de WebGL, que não existe no Node. É coberto pelo benchmark, que roda num navegador real e executa clique, criação, remoção e renderização. O próximo passo seria um teste E2E com Playwright.

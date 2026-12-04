# Requisitos de sistema

Este documento tem duas partes:

1. o levantamento da máquina onde o protótipo foi desenvolvido e medido;
2. os requisitos mínimos e recomendados para rodá-lo bem em outras máquinas.

## 1. Levantamento da máquina de referência

Coletado em 02/12/2026 com `Get-CimInstance` (PowerShell) e confirmado dentro do navegador pela extensão `WEBGL_debug_renderer_info`.

| Item | Máquina de referência |
|---|---|
| Modelo | ASUS Vivobook Go E1504FA (notebook de entrada) |
| Sistema operacional | Windows 10 Enterprise LTSC 21H2, 64 bits (build 19044) |
| Processador | AMD Ryzen 5 7520U: 4 núcleos / 8 threads, 2,8 GHz base, arquitetura Zen 2 |
| Placa de vídeo | AMD Radeon 610M **integrada** (driver 32.0.21045.29003); usa a RAM do sistema como memória de vídeo (512 MB reservados) |
| WebGL no navegador | ANGLE (AMD Radeon Graphics, Direct3D 11): **aceleração por GPU ativa** |
| Memória RAM | 8 GB LPDDR5 5500 MHz (2 × 4 GB, soldada), 7,3 GB utilizáveis. **No momento da coleta havia só 0,9 GB livre** |
| Armazenamento | SSD NVMe 512 GB, 249 GB livres |
| Tela | 1920×1080, 60 Hz, escala de 125% (área útil de 1536×864) |
| Navegadores | Google Chrome 158, Microsoft Edge 158 |
| Ferramentas | Node.js 26.13.1, npm 11.20.0, Python 3.15.2 |
| Plano de energia | Equilibrado |

**Classificação:** máquina de **entrada** para gráficos 3D. A Radeon 610M tem só 2 unidades de computação e é uma das GPUs integradas mais modestas da geração atual. Por isso ela serve bem de linha de base: o que roda bem aqui deve rodar bem na maioria dos computadores de laboratório e notebooks de estudantes.

### Desempenho medido nesta máquina

Da seção 7.3 do relatório: modo headless, mediana de 3 execuções, canvas de 960×540. **Em janela visível (seção 7.6), o limite para 60 FPS cai para ~1000 entidades**, porque a GPU integrada também precisa exibir os quadros. Use esse valor para planejar o uso real.

| Entidades na cena | Versão modular (ms por quadro) | Situação |
|---:|---:|---|
| 5 (cena inicial) | < 1 | Folga total |
| 1000 | 4,5 | 60 FPS com folga |
| 3000 | 13,6 | **Limite para 60 FPS** |
| 4000 | 18,2 | Cerca de 50 FPS |
| 8000 | 36,5 | Cerca de 27 FPS, ainda utilizável |

### Máquina de desenvolvimento da V2.1 (perfil alto)

Coletado em 03/12/2026, também com `Get-CimInstance`. É nela que o perfil **alto** e a qualidade gráfica da V2.1 foram calibrados. Ela **não substitui** a máquina de referência acima: os perfis mínimo e recomendado continuam medidos na Radeon 610M.

| Item | Máquina de desenvolvimento |
|---|---|
| Tipo | Desktop (placa-mãe Colorful CH510M-K) |
| Sistema operacional | Windows 11 Pro, build 26300 |
| Processador | Intel Core i5-11400: 6 núcleos / 12 threads, 2,6 GHz base |
| Placa de vídeo | NVIDIA GeForce RTX 5060 **dedicada**, 8 GB (o Windows informa 4 095 MB porque esse campo do WMI tem teto de 4 GB) |
| WebGL no navegador | ANGLE (NVIDIA GeForce RTX 5060, Direct3D 11) |
| Memória RAM | 16 GB DDR4 2 667 MHz (2 × 8 GB), 6 GB livres na coleta |
| Tela | 2560×1440 a 180 Hz |
| Plano de energia | Alto desempenho |
| Ferramentas | Node.js 26.13.0, npm 11.20.0 |

**Classificação automática:** perfil **alto** (GPU dedicada e 12 threads). Com o monitor de 180 Hz, o painel mostra até 180 FPS. O critério de "60 FPS" do benchmark usa o intervalo real entre quadros e não muda.

## 2. Requisitos para **usar** o protótipo (assistir, apresentar, interagir)

O requisito técnico obrigatório é um navegador com **WebGL 2**. O Three.js deixou de suportar WebGL 1 na versão r163, e o projeto usa a r170.

| | **Mínimo** | **Recomendado** |
|---|---|---|
| Navegador | Chrome/Edge 90+, Firefox 90+ ou Safari 15+, com aceleração de hardware **ligada** | Chrome ou Edge na versão mais recente |
| Processador | 2 núcleos / 4 threads, ~2015 ou mais novo (ex.: Intel Core i3 de 6ª geração, AMD Ryzen 3 2200U) | 4 núcleos / 8 threads, 2020 ou mais novo (ex.: AMD Ryzen 5 7520U, Intel Core i5 de 11ª geração, Apple M1) |
| Placa de vídeo | Integrada com DirectX 11 / OpenGL ES 3.0 (ex.: Intel HD Graphics 520, AMD Vega 3) | Integrada moderna (AMD Radeon 610M ou superior, Intel Iris Xe) ou dedicada |
| Memória RAM | 4 GB | 8 GB, com pelo menos 2 GB livres na hora de usar |
| Tela | 1280×720 | 1920×1080 |
| Sistema | Windows 10, macOS 11, Linux com driver de vídeo atualizado | Windows 10/11 ou macOS 12+ com drivers atualizados |
| O que esperar | Cena inicial e algumas centenas de entidades a 60 FPS | Até ~1000 entidades a 60 FPS em janela visível (medido) |

O **recomendado** é a própria máquina de referência, então os valores foram medidos. O **mínimo** é uma **estimativa**, não uma medição: corresponde a hardware cerca de 2 a 3 vezes mais lento que o de referência, onde a cena inicial e o uso normal da aula (dezenas a centenas de objetos) cabem com folga. Para confirmar numa máquina específica, abra `benchmark.html` nela. Em 1 a 2 minutos ele mostra quantas entidades aquela máquina suporta.

### Como verificar se o navegador atende

1. Acesse `chrome://gpu` (ou `edge://gpu`) e confirme **"WebGL2: Hardware accelerated"**.
2. Se aparecer "Software only" ou "Disabled", ative *Configurações → Sistema → Usar aceleração de hardware* e reinicie o navegador.
3. Se ainda assim não funcionar, atualize o driver de vídeo.

## 3. Requisitos para **desenvolver** (instalar, rodar testes, alterar o código)

Somam-se aos requisitos de uso acima.

| | **Mínimo** | **Recomendado** |
|---|---|---|
| Node.js | **22 LTS** | **24 LTS** (testado também com Node 26) |
| npm | 10 | 11 |
| Memória RAM | 4 GB (servidor Vite + navegador) | 8 GB |
| Espaço em disco | 200 MB (dependências ocupam ~85 MB; o build, ~0,5 MB) | 1 GB |
| Internet | Só no primeiro `npm install` | — |
| Editor | Qualquer editor de texto | VS Code |
| Python | Só para rodar o `projeto.py` antigo (3.8+) | — |

**Por que Node 22 como mínimo:** o Vite 6 aceita Node 18, 20 ou 22+ e o Vitest 2 aceita Node 18+. Porém o Node 18 saiu de suporte em abril de 2025 e o Node 20 em abril de 2026, e versões fora de suporte não recebem correções de segurança. Ver o calendário oficial em https://nodejs.org/en/about/previous-releases.

## 4. Recomendações para a apresentação

Medidas práticas, considerando que a máquina de referência tem só 8 GB e estava com 0,9 GB livre na coleta:

- **Notebook na tomada** e plano de energia em **"Melhor desempenho"**. Na bateria, CPU e GPU integradas reduzem a frequência.
- **Feche outras abas e programas** antes de rodar o benchmark ou o stress test. Com pouca RAM livre, o sistema começa a usar o disco e os tempos de quadro oscilam.
- Use `npm run build` + `npm run preview` em vez do `npm run dev`. A versão de produção é minificada e carrega mais rápido.
- Deixe a aba do benchmark **visível** durante a execução. Navegadores pausam o `requestAnimationFrame` em abas ocultas.
- Projetor com resolução maior que a tela aumenta o trabalho da GPU. Se o FPS cair, reduza o zoom do navegador ou a resolução do projetor.

## 5. Problemas comuns

| Sintoma | Causa provável | Solução |
|---|---|---|
| Tela preta, erro "WebGL2 not supported" | Aceleração de hardware desligada ou driver antigo | Ver seção 2, "Como verificar" |
| `npm install` avisa `install-scripts ... esbuild` | O npm 11 pede aprovação para scripts de instalação | Se `npm run dev` falhar por causa do esbuild, rode `npm install-scripts approve esbuild` e depois `npm install` de novo, como o próprio aviso indica |
| `npm` não reconhecido | Node.js não instalado ou fora do PATH | Instale o Node.js LTS em https://nodejs.org e reabra o terminal |
| Porta 5173 ocupada | Outro servidor Vite aberto | O Vite escolhe a próxima porta livre; use o endereço mostrado no terminal |
| FPS bem abaixo do esperado | Bateria, aba em segundo plano, outras abas pesadas | Ver seção 4 |

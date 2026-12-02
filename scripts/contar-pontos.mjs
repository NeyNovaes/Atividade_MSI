/**
 * Indicador "número de pontos do código modificados" para adicionar um tipo
 * novo de entidade (a malha ondulatória do desafio).
 *
 * Cada ponto de alteração foi marcado no código com o comentário "@novo-tipo".
 * O script conta os marcadores nas duas versões e diz se algum caiu no núcleo.
 *   Uso: npm run pontos
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const MARK = '@novo-tipo';

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

const files = [...walk(join(root, 'src')), join(root, 'index.html'), join(root, 'legado.html')]
  .filter((f) => /\.(js|html)$/.test(f));

const hits = [];
for (const file of files) {
  readFileSync(file, 'utf-8').split(/\r?\n/).forEach((line, i) => {
    if (line.includes(MARK)) hits.push({ file: relative(root, file).replaceAll('\\', '/'), line: i + 1, text: line.trim() });
  });
}

const isLegacy = (h) => h.file.includes('legacy/') || h.file === 'legado.html';
const legacy = hits.filter(isLegacy);
const modular = hits.filter((h) => !isLegacy(h));
const inCore = modular.filter((h) => h.file.startsWith('src/core/'));
const newFiles = modular.filter((h) => h.text.includes('arquivo NOVO'));
const editsInExisting = modular.filter((h) => !h.text.includes('arquivo NOVO'));
const legacyFiles = new Set(legacy.map((h) => h.file));
const modularFiles = new Set(editsInExisting.map((h) => h.file));

const show = (list) => list.forEach((h) => console.log(`   ${h.file}:${h.line}`));

console.log('\nPontos alterados para adicionar a malha ondulatória\n');
console.log(`ANTES (legado): ${legacy.length} pontos em ${legacyFiles.size} arquivos já existentes`);
show(legacy);
console.log(`\nDEPOIS (modular): ${newFiles.length} arquivo novo + ${editsInExisting.length} pontos em ${modularFiles.size} arquivos de composição (main.js / index.html)`);
show(newFiles);
show(editsInExisting);
console.log(`\nAlterações dentro de src/core/: ${inCore.length}`);
console.log(`Alterações dentro da lógica já existente (loop, clique): legado = ${legacy.filter((h) => /loop|clique/.test(h.text)).length}, modular = 0\n`);

process.exitCode = inCore.length === 0 ? 0 : 1;

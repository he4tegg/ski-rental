// Każdy tekst w t('…') musi mieć tłumaczenie w en.json (uruchamiane w CI).
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
const en = JSON.parse(readFileSync('src/en.json', 'utf8'));
const pliki = (d) => readdirSync(d, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? pliki(join(d, f.name)) : /\.tsx?$/.test(f.name) ? [join(d, f.name)] : []));
const brak = new Set();
for (const p of pliki('src')) for (const m of readFileSync(p, 'utf8').matchAll(/(?<![\w.])t\('((?:[^'\\]|\\.)*)'/g)) if (!(m[1].replace(/\\'/g, "'") in en)) brak.add(`${p}: ${m[1]}`);
if (brak.size) {
  console.error(`Brak tłumaczeń (${brak.size}):\n${[...brak].join('\n')}`);
  process.exit(1);
}
console.log('Tłumaczenia kompletne.');

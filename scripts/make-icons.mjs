// Render the Tufan Cleaner SVG brand mark into Linux theme sizes and the
// existing 1024px source used by other packaging targets.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';
import { Resvg } from '@resvg/resvg-js';

const svgPath = fileURLToPath(new URL('../build/icon.svg', import.meta.url));
const pngPath = fileURLToPath(new URL('../build/icon.png', import.meta.url));
const iconsDir = fileURLToPath(new URL('../build/icons/', import.meta.url));

const svg = await readFile(svgPath, 'utf8');
await mkdir(dirname(pngPath), { recursive: true });
await mkdir(iconsDir, { recursive: true });

for (const size of [16, 22, 24, 32, 48, 64, 128, 256, 512, 1024]) {
  const png = new Resvg(svg, {
    fitTo: { mode: 'width', value: size },
    background: 'rgba(0, 0, 0, 0)',
  }).render().asPng();

  await writeFile(new URL(`${size}x${size}.png`, `file://${iconsDir}/`), png);
  if (size === 1024) await writeFile(pngPath, png);
}

console.log(`Linux icon set generated: ${iconsDir}`);
console.log(`Primary icon generated: ${pngPath}`);

// Renders build/icon.svg to all required icon formats for electron-builder.
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { Resvg } from '@resvg/resvg-js';
import toIco from 'to-ico';

const svgPath = fileURLToPath(new URL('../build/icon.svg', import.meta.url));
const buildDir = fileURLToPath(new URL('../build/', import.meta.url));

const svg = await readFile(svgPath, 'utf8');

// Render all required PNG sizes
const sizes = [16, 22, 24, 32, 48, 64, 128, 256, 512, 1024];
const pngBuffers = new Map();

for (const size of sizes) {
  const png = new Resvg(svg, {
    fitTo: { mode: 'width', value: size },
    background: 'rgba(0, 0, 0, 0)',
  }).render().asPng();
  const pngBuffer = Buffer.from(png);
  pngBuffers.set(size, pngBuffer);
  await writeFile(`${buildDir}/tufan-cleaner-${size}.png`, pngBuffer);
  console.log(`icon: tufan-cleaner-${size}.png (${pngBuffer.length} bytes)`);
}

// Write the main 1024px icon.png (used by electron-builder for .icns on macOS)
await writeFile(`${buildDir}/icon.png`, pngBuffers.get(1024));

// Write the 512px tufan-cleaner.png (referenced by electron-builder.yml for Linux)
await writeFile(`${buildDir}/tufan-cleaner.png`, pngBuffers.get(512));

// Encode ICO with all standard sizes (Windows expects 16, 24, 32, 48, 64, 128, 256)
const icoSizes = [16, 24, 32, 48, 64, 128, 256];
const icoPngs = icoSizes.map((size) => pngBuffers.get(size));
const icoBuffer = await toIco(icoPngs);
await writeFile(`${buildDir}/tufan-cleaner.ico`, icoBuffer);
console.log(`icon: tufan-cleaner.ico (${icoBuffer.length} bytes, ${icoSizes.join(', ')}px)`);

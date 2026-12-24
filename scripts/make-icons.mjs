// Generate Linux launcher icons from the approved Tufan Cleaner brand icon pack.
// Keep build/icon.png in sync for packaging targets that use the primary PNG.
import { mkdir, copyFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';

const sourceDir = fileURLToPath(
  new URL('../tufan-icons/tufan-cleaner-icon-pack/app-icons/', import.meta.url),
);
const primaryIcon = fileURLToPath(new URL('../build/icon.png', import.meta.url));
const iconsDir = fileURLToPath(new URL('../build/icons/', import.meta.url));

const sizes = [16, 22, 24, 32, 48, 64, 128, 256, 512, 1024];

await mkdir(dirname(primaryIcon), { recursive: true });
await mkdir(iconsDir, { recursive: true });

for (const size of sizes) {
  const source = fileURLToPath(new URL(`tufan-cleaner-${size}.png`, `file://${sourceDir}/`));
  const target = fileURLToPath(new URL(`${size}x${size}.png`, `file://${iconsDir}/`));

  await copyFile(source, target);
  if (size === 1024) await copyFile(source, primaryIcon);
}

console.log(`Approved Tufan Cleaner Linux icon set copied to: ${iconsDir}`);
console.log(`Primary brand icon copied to: ${primaryIcon}`);

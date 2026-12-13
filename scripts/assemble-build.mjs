import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(repoRoot, '.build');

// The deploy ships exactly this tree: the Vite SPA, the files the server reads
// at run time relative to its own directory, and the bundled server entry.
fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

const distDir = path.join(repoRoot, 'dist');
if (!fs.existsSync(path.join(distDir, 'index.html'))) {
  throw new Error('dist/index.html is missing — run `vite build` before assembling.');
}
fs.cpSync(distDir, path.join(outDir, 'dist'), { recursive: true });

fs.cpSync(path.join(repoRoot, 'public'), path.join(outDir, 'public'), { recursive: true });

const platformStore = path.join(repoRoot, 'data', 'platform_store.json');
if (fs.existsSync(platformStore)) {
  fs.mkdirSync(path.join(outDir, 'data'), { recursive: true });
  fs.cpSync(platformStore, path.join(outDir, 'data', 'platform_store.json'));
}

await build({
  entryPoints: [path.join(repoRoot, 'server.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  packages: 'external',
  sourcemap: false,
  outfile: path.join(outDir, 'server.mjs'),
});

// The service declaration and the emitted contract it reads, importable from
// the build output.
fs.cpSync(path.join(repoRoot, 'service.mjs'), path.join(outDir, 'service.mjs'));
fs.mkdirSync(path.join(outDir, 'src', 'prisma'), { recursive: true });
fs.cpSync(
  path.join(repoRoot, 'src', 'prisma', 'contract.json'),
  path.join(outDir, 'src', 'prisma', 'contract.json'),
);

console.log(`[assemble-build] wrote ${outDir}`);

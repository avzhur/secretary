import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['server/index.ts'],
  format: ['esm'],
  platform: 'node',
  target: 'node22',
  outDir: 'dist-server',
  clean: true,
  sourcemap: false,
  // tsup по умолчанию отрезает префикс node: у встроенных модулей, но sqlite без него Node не находит
  removeNodeProtocol: false,
  external: ['node:sqlite'],
});

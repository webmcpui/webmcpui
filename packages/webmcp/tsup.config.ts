import { defineConfig } from 'tsup';

export default defineConfig({
  entry: { index: 'src/index.ts', forms: 'src/forms.ts' },
  format: ['esm'],
  dts: true,
  clean: true,
  target: 'es2022',
});

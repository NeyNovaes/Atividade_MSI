import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  server: {
    // O benchmark compara com a V1, que fica na pasta acima (../src)
    fs: { allow: [here('..')] }
  },
  resolve: {
    // V1 e V2 usam a mesma cópia do Three.js (a desta pasta)
    dedupe: ['three']
  },
  build: {
    chunkSizeWarningLimit: 800,
    rollupOptions: {
      input: {
        main: here('./index.html'),
        benchmark: here('./benchmark.html')
      }
    }
  },
  test: {
    environment: 'node'
  }
});

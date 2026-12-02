import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

const root = (file) => fileURLToPath(new URL(file, import.meta.url));

export default defineConfig({
  build: {
    rollupOptions: {
      // Três páginas: protótipo novo, versão legada e benchmark comparativo
      input: {
        main: root('./index.html'),
        legado: root('./legado.html'),
        benchmark: root('./benchmark.html')
      }
    }
  },
  test: {
    environment: 'node'
  }
});

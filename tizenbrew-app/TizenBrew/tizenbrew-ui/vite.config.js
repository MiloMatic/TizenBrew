import { defineConfig } from 'vite'
import preact from '@preact/preset-vite'
import legacy from '@vitejs/plugin-legacy';
import createExternal from 'vite-plugin-external';

// https://vite.dev/config/
export default defineConfig({
  base: '/tizenbrew-ui/dist/',
  plugins: [
    preact(),
    legacy({
      targets: ['chrome 47'],
      renderLegacyChunks: true,
      // Tizen widgets run over file:// where <script type="module"> either fails CORS
      // or runs alongside the legacy fallback and emits intentional SyntaxError probes.
      // Emitting only the classic Chrome 47+ bundle eliminates double-execution & startup errors.
      renderModernChunks: false,
      polyfills: true
    }),
    createExternal({
      externals: {
        'react-native': 'react-native'
      }
    })
  ],
  build: {
    terserOptions: {
      ecma: 5
    },
    target: 'es2015',
    rollupOptions: {
      external: ['react-native', 'preact-render-to-string'],
    }
  }
})

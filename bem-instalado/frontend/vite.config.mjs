import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import legacy from '@vitejs/plugin-legacy';
import { assertAppBuildEnv } from './scripts/appBuildEnv.mjs';

export default defineConfig(({ mode, command }) => {
  const loadedEnv = loadEnv(mode, process.cwd(), '');
  const browserEnv = Object.fromEntries(
    Object.entries(loadedEnv).filter(([key]) => key.startsWith('REACT_APP_'))
  );
  // android/ios: o build que vai para o aparelho falha com mensagem clara se faltar
  // variável obrigatória do app. O `vite dev` local continua subindo sem ela.
  if (command === 'build') assertAppBuildEnv(mode, browserEnv);

  return {
    plugins: [
      react(),
      legacy({
        // The supported browsers already run modules. Keep polyfills for
        // them without the CSP-blocked data: probe and second SystemJS app.
        renderLegacyChunks: false,
        modernPolyfills: true,
        modernTargets: ['Chrome >= 111', 'ChromeAndroid >= 111', 'Safari >= 16.4', 'iOS >= 16.4', 'Firefox >= 128'],
      }),
    ],
    define: {
      'process.env': JSON.stringify({
        ...browserEnv,
        NODE_ENV: mode === 'production' ? 'production' : 'development',
      }),
    },
    build: {
      outDir: 'build',
      emptyOutDir: true,
      manifest: true,
      sourcemap: false,
      chunkSizeWarningLimit: 750,
    },
  };
});

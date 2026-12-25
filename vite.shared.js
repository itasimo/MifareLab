import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

/** What the apps have in common. A phone reaches the dev server through the address in TAURI_DEV_HOST. */
export const appConfig = (port) => defineConfig({
    plugins: [react(), tailwindcss()],
    server: { port, strictPort: true, host: process.env.TAURI_DEV_HOST || false, watch: { ignored: ['**/src-tauri/**', '**/target/**'] } },
    clearScreen: false,
});

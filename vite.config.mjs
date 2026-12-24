import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
    plugins: [react(), tailwindcss()],
    // Tauri expects this exact port (see src-tauri/tauri.conf.json).
    server: { port: 3000, strictPort: true, watch: { ignored: ['**/src-tauri/**'] } },
    clearScreen: false,
});

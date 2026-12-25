import { appConfig } from '../../vite.shared.js';

// Tauri expects this exact port (see src-tauri/tauri.conf.json).
export default appConfig(3001);

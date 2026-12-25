import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './css/index.css';
import { setPlatform } from './platform';
import AppProvider from './state/AppProvider';

/** Starts the interface. Each app says what it can do with its own platform; see `platform/index.js`. */
export function start(platform) {
    setPlatform(platform);
    createRoot(document.getElementById('root')).render(
        <StrictMode>
            <AppProvider>
                <App />
            </AppProvider>
        </StrictMode>,
    );
}

import { createContext, useContext } from 'react';

export const AppContext = createContext(null);

/** App-wide state: settings, translations, open dumps and actions. See AppProvider. */
export const useApp = () => useContext(AppContext);

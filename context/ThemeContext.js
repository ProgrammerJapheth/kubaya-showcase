import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useColorScheme } from 'react-native';

// ThemeContext manages the app theme mode and persists explicit user choice.
// If no preference is saved yet, it follows the phone system scheme.
const ThemeContext = createContext({
  mode: 'light',
  setMode: (m) => {},
  toggleTheme: () => {},
});

export function ThemeProvider({ children }) {
  const systemScheme = useColorScheme();
  const [storedMode, setStoredMode] = useState(null);
  const STORAGE_KEY = 'themeMode';

  const mode = storedMode || (systemScheme === 'dark' ? 'dark' : 'light');

  // Load stored preference once
  useEffect(() => {
    (async () => {
      try {
        const saved = await AsyncStorage.getItem(STORAGE_KEY);
        if (saved === 'light' || saved === 'dark') {
          setStoredMode(saved);
        }
      } catch (e) {
        // ignore
      }
    })();
  }, []);

  // Persist whenever it changes
  useEffect(() => {
    if (storedMode !== 'light' && storedMode !== 'dark') return;
    (async () => {
      try {
        await AsyncStorage.setItem(STORAGE_KEY, storedMode);
      } catch (e) {
        // ignore persistence errors
      }
    })();
  }, [storedMode]);

  const setMode = (nextMode) => {
    if (nextMode === 'dark' || nextMode === 'light') {
      setStoredMode(nextMode);
    }
  };

  const toggleTheme = () => {
    setStoredMode((prev) => {
      const base = prev || (systemScheme === 'dark' ? 'dark' : 'light');
      return base === 'dark' ? 'light' : 'dark';
    });
  };

  const value = useMemo(() => ({ mode, setMode, toggleTheme }), [mode]);

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useThemeMode() {
  return useContext(ThemeContext);
}

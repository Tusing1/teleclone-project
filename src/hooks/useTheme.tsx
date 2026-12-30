import { Capacitor, SystemBars, SystemBarsStyle } from '@capacitor/core';
import { useState, useEffect, createContext, useContext, ReactNode } from 'react';

type Theme = 'light' | 'dark';

interface ThemeContextType {
  theme: Theme;
  toggleTheme: () => void;
  setTheme: (theme: Theme) => void;
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

const THEME_KEY = 'studygram-theme';
const scheme = '(prefers-color-scheme: dark)';

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [choice, setTheme] = useState<Theme | null>(() => {
    try {
      const saved = localStorage.getItem(THEME_KEY);
      if (saved === 'light' || saved === 'dark') return saved;
    } catch { /* Follow system appearance if storage is blocked. */ }
    return null;
  });
  const [system, setSystem] = useState<Theme>(() =>
    typeof window !== 'undefined' && window.matchMedia(scheme).matches ? 'dark' : 'light');
  const theme = choice ?? system;

  useEffect(() => {
    // First launch isn't a preference. Let iOS change appearance until the user picks one.
    if (choice === null && Capacitor.getPlatform() === 'ios') {
      const media = window.matchMedia(scheme);
      const sync = () => setSystem(media.matches ? 'dark' : 'light');
      media.addEventListener('change', sync);
      sync();
      return () => media.removeEventListener('change', sync);
    }
    try { localStorage.setItem(THEME_KEY, theme); } catch { /* Keep this session's theme. */ }
  }, [choice, theme]);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('light', theme === 'light');
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    if (Capacitor.isNativePlatform()) {
      void SystemBars.setStyle({ style: theme === 'dark' ? SystemBarsStyle.Dark : SystemBarsStyle.Light }).catch(() => {});
    }
  }, [theme]);

  const toggleTheme = () => {
    setTheme(prev => (prev ?? system) === 'light' ? 'dark' : 'light');
  };

  return (
    <ThemeContext.Provider value={{ theme, toggleTheme, setTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return context;
}

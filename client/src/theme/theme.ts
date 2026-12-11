import { useEffect, useState } from 'react';

export type ThemeMode = 'dark' | 'light';

export const THEME_STORAGE_KEY = 'plasom_theme';

/** อ่านธีมที่ผู้ใช้เลือกไว้ ค่าเริ่มต้นคือธีมมืด (หน้าตาเดิมของเว็บ) */
export function readStoredTheme(): ThemeMode {
  try {
    return localStorage.getItem(THEME_STORAGE_KEY) === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

export function applyTheme(mode: ThemeMode): void {
  const root = document.documentElement;
  root.dataset.theme = mode;
  root.style.colorScheme = mode;
}

/** ธีมปัจจุบัน + ฟังก์ชันสลับ จำค่าไว้ในเครื่อง และซิงก์ทุกแท็บที่เปิดอยู่ */
export function useTheme(): { theme: ThemeMode; toggleTheme: () => void; setTheme: (mode: ThemeMode) => void } {
  const [theme, setThemeState] = useState<ThemeMode>(() => readStoredTheme());

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === THEME_STORAGE_KEY) setThemeState(readStoredTheme());
    };
    const onLocal = () => setThemeState(readStoredTheme());
    window.addEventListener('storage', onStorage);
    window.addEventListener('plasom-theme-change', onLocal);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('plasom-theme-change', onLocal);
    };
  }, []);

  const setTheme = (mode: ThemeMode) => {
    try {
      localStorage.setItem(THEME_STORAGE_KEY, mode);
    } catch {
      /* เบราว์เซอร์ไม่ให้เก็บค่า ใช้ได้เฉพาะหน้านี้ */
    }
    setThemeState(mode);
    window.dispatchEvent(new Event('plasom-theme-change'));
  };

  return { theme, setTheme, toggleTheme: () => setTheme(theme === 'dark' ? 'light' : 'dark') };
}

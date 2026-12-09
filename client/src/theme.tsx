import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

export type ThemeChoice = 'system' | 'light' | 'dark';

const KEY = 'theme';

export function readTheme(): ThemeChoice {
  try {
    const v = localStorage.getItem(KEY);
    if (v === 'light' || v === 'dark' || v === 'system') return v;
  } catch { /* private mode or blocked storage */ }
  return 'system';
}

/** `light-dark()` follows this. System leaves the stylesheet (`light dark`) in charge. */
export function applyTheme(choice: ThemeChoice) {
  document.documentElement.style.colorScheme = choice === 'system' ? '' : choice;
}

applyTheme(readTheme());

const Ctx = createContext<{ theme: ThemeChoice; setTheme: (t: ThemeChoice) => void } | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<ThemeChoice>(readTheme);

  useEffect(() => { applyTheme(theme); }, [theme]);

  const setTheme = (next: ThemeChoice) => {
    setThemeState(next);
    applyTheme(next);
    try { localStorage.setItem(KEY, next); } catch { /* ignore */ }
  };

  return <Ctx.Provider value={{ theme, setTheme }}>{children}</Ctx.Provider>;
}

export function useTheme() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useTheme outside provider');
  return v;
}

const OPTIONS: { id: ThemeChoice; label: string }[] = [
  { id: 'system', label: 'System' },
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' },
];

export function ThemeSelect({ inverse = false }: { inverse?: boolean }) {
  const { theme, setTheme } = useTheme();
  return (
    <div className={inverse ? 'theme inverse' : 'theme'} role="group" aria-label="Theme">
      {OPTIONS.map((o) => (
        <button key={o.id} type="button" aria-pressed={theme === o.id} className={theme === o.id ? 'on' : ''} onClick={() => setTheme(o.id)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

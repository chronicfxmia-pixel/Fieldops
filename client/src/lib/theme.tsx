import { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";

export type Theme = "original" | "night";
const KEY = "fieldops-theme";

export function applyTheme(t: Theme) {
  const el = document.documentElement;
  el.classList.toggle("theme-night", t === "night");
  el.classList.toggle("dark", t === "night");
}
export function initialTheme(): Theme {
  try { return (localStorage.getItem(KEY) as Theme) === "night" ? "night" : "original"; } catch { return "original"; }
}

export function useTheme() {
  const [theme, setTheme] = useState<Theme>(initialTheme);
  useEffect(() => {
    applyTheme(theme);
    try { localStorage.setItem(KEY, theme); } catch {}
  }, [theme]);
  return { theme, setTheme, toggle: () => setTheme((t) => (t === "night" ? "original" : "night")) };
}

export function ThemeToggle({ className = "" }: { className?: string }) {
  const { theme, toggle } = useTheme();
  const Icon = theme === "night" ? Sun : Moon;
  return (
    <button onClick={toggle} className={`inline-flex items-center gap-2 text-xs text-muted-foreground hover:text-foreground ${className}`} data-testid="button-theme-toggle"
      aria-label={theme === "night" ? "Switch to original theme" : "Switch to night theme"}>
      <Icon className="h-4 w-4" />{theme === "night" ? "Original theme" : "Night theme"}
    </button>
  );
}

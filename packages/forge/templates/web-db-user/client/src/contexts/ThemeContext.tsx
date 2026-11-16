import React, { createContext, useContext, useEffect, useState } from "react";

type Theme = "light" | "dark";

interface ThemeContextType {
  theme: Theme;
  toggleTheme?: () => void;
  switchable: boolean;
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

interface ThemeProviderProps {
  children: React.ReactNode;
  defaultTheme?: Theme;
  switchable?: boolean;
}

// `switchable` defaults to true: `useTheme()` always returns a `toggleTheme`, and an
// author who wires a sun/moon button to it gets a working switch without knowing this
// flag exists at all -- nothing in the brief ever mentions it. Defaulting it false
// left `toggleTheme` silently `undefined` in every scaffolded app (the shell itself
// never passes `switchable`), so a button built against it did nothing to the page
// while any of its own local state (which icon to show) still visibly changed on
// click -- reported as "clicking only changes part of it, the rest doesn't." A
// product that deliberately commits to one look and never renders a toggle button is
// unaffected either way: nothing calls `toggleTheme` for it to matter. Pass
// `switchable={false}` explicitly only when the design forbids offering a switch at
// all, not merely when this app happens not to render one yet.
export function ThemeProvider({
  children,
  defaultTheme = "light",
  switchable = true,
}: ThemeProviderProps) {
  const [theme, setTheme] = useState<Theme>(() => {
    if (switchable) {
      const stored = localStorage.getItem("theme");
      return (stored as Theme) || defaultTheme;
    }
    return defaultTheme;
  });

  useEffect(() => {
    const root = document.documentElement;
    if (theme === "dark") {
      root.classList.add("dark");
    } else {
      root.classList.remove("dark");
    }

    if (switchable) {
      localStorage.setItem("theme", theme);
    }
  }, [theme, switchable]);

  const toggleTheme = switchable
    ? () => {
        setTheme(prev => (prev === "light" ? "dark" : "light"));
      }
    : undefined;

  return (
    <ThemeContext.Provider value={{ theme, toggleTheme, switchable }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error("useTheme must be used within ThemeProvider");
  }
  return context;
}

import { useState, type ReactNode } from "react";
import { NavLink } from "react-router-dom";
import { useAuth } from "../auth/AuthProvider.tsx";
import { Button } from "./ui.tsx";

const NAV_ITEMS = [
  { to: "/", label: "Jadwal", end: true },
  { to: "/customers", label: "Customer", end: false },
  { to: "/reminders", label: "Reminder", end: false },
  { to: "/dashboard", label: "Dashboard", end: false },
];

export function AppShell({ children }: { children: ReactNode }) {
  const { logout } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <div className="min-h-screen bg-surface text-text">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-white"
      >
        Langsung ke konten
      </a>

      <header className="border-b border-border bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <span className="text-lg font-bold text-primary">Gymnasyum</span>
          </div>

          <button
            type="button"
            aria-expanded={menuOpen}
            aria-controls="primary-navigation"
            onClick={() => setMenuOpen((prev) => !prev)}
            className="rounded-lg border border-border px-3 py-1.5 text-sm font-medium text-text md:hidden"
          >
            Menu
          </button>

          <nav
            id="primary-navigation"
            aria-label="Navigasi utama"
            className={`${menuOpen ? "flex" : "hidden"} w-full flex-col gap-2 pt-2 md:flex md:w-auto md:flex-row md:items-center md:gap-1 md:pt-0`}
          >
            {NAV_ITEMS.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                onClick={() => setMenuOpen(false)}
                className={({ isActive }) =>
                  `rounded-lg px-3 py-2 text-sm font-medium transition ${
                    isActive
                      ? "bg-primary/10 text-primary"
                      : "text-muted hover:bg-surface hover:text-text"
                  }`
                }
              >
                {item.label}
              </NavLink>
            ))}
            <div className="pt-1 md:ml-2 md:pt-0">
              <Button variant="secondary" onClick={() => void logout()} className="w-full md:w-auto">
                Keluar
              </Button>
            </div>
          </nav>
        </div>
      </header>

      <main id="main-content" tabIndex={-1} className="mx-auto max-w-6xl p-4 md:p-6">
        {children}
      </main>
    </div>
  );
}

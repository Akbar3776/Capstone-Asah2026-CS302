import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import { BrowserRouter, Navigate, Outlet, Route, Routes } from "react-router-dom";
import { AuthProvider, useAuth } from "./auth/AuthProvider.tsx";
import { LoginPage } from "./pages/LoginPage.tsx";

function RequireAuth() {
  const { admin, isLoading } = useAuth();

  if (isLoading) {
    return (
      <main className="min-h-screen bg-surface p-6 text-text">
        <div className="mx-auto max-w-5xl">
          <h1 className="text-2xl font-bold text-primary">
            Gymnasyum Smart Reminder &amp; Follow-up
          </h1>
          <p className="mt-2 text-sm text-muted">Memuat sesi admin...</p>
        </div>
      </main>
    );
  }

  if (!admin) {
    return <Navigate to="/login" replace />;
  }

  return <Outlet />;
}

function SchedulesPlaceholder() {
  return (
    <main className="min-h-screen bg-surface p-6 text-text">
      <div className="mx-auto max-w-5xl">
        <h1 className="text-2xl font-bold text-primary">
          Gymnasyum Smart Reminder &amp; Follow-up
        </h1>
        <p className="mt-2 text-sm text-muted">Jadwal Mendatang</p>
      </div>
    </main>
  );
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route element={<RequireAuth />}>
        <Route path="/" element={<SchedulesPlaceholder />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default function App() {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30_000,
            retry: 1,
          },
        },
      }),
  );

  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AuthProvider>
          <AppRoutes />
        </AuthProvider>
      </BrowserRouter>
    </QueryClientProvider>
  );
}

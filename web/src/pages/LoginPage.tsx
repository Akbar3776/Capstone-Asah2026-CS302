import { useState, type FormEvent } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthProvider.tsx";
import { ApiError } from "../lib/api.ts";

export function LoginPage() {
  const { admin, isLoading, login } = useAuth();
  const navigate = useNavigate();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});

  if (!isLoading && admin) {
    return <Navigate to="/" replace />;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setFormError(null);
    setFieldErrors({});

    try {
      await login(email, password);
      navigate("/", { replace: true });
    } catch (err) {
      if (err instanceof ApiError) {
        setFieldErrors(err.fieldErrors);
        if (err.status !== 422 || Object.keys(err.fieldErrors).length === 0) {
          setFormError(err.message);
        }
      } else {
        setFormError("Gagal terhubung ke server. Coba lagi.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  const emailError = fieldErrors.email?.[0];
  const passwordError = fieldErrors.password?.[0];

  return (
    <main className="flex min-h-screen items-center justify-center bg-surface p-4 text-text">
      <div className="w-full max-w-[420px] rounded-xl border border-border bg-white p-6 shadow-sm">
        <h1 className="text-xl font-bold text-primary">Gymnasyum Smart Reminder &amp; Follow-up</h1>
        <p className="mt-1 text-sm text-muted">Masuk ke panel admin untuk mengelola reminder.</p>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <label htmlFor="login-email" className="block text-sm font-medium text-text">
              Email
            </label>
            <input
              id="login-email"
              name="email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              aria-invalid={Boolean(emailError)}
              aria-describedby={emailError ? "login-email-error" : undefined}
              className="mt-1 block w-full rounded-lg border border-border px-3 py-2 text-sm text-text focus:border-primary focus:outline-none"
            />
            {emailError ? (
              <p id="login-email-error" className="mt-1 text-xs text-danger">
                {emailError}
              </p>
            ) : null}
          </div>

          <div>
            <label htmlFor="login-password" className="block text-sm font-medium text-text">
              Kata Sandi
            </label>
            <input
              id="login-password"
              name="password"
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              aria-invalid={Boolean(passwordError)}
              aria-describedby={passwordError ? "login-password-error" : undefined}
              className="mt-1 block w-full rounded-lg border border-border px-3 py-2 text-sm text-text focus:border-primary focus:outline-none"
            />
            {passwordError ? (
              <p id="login-password-error" className="mt-1 text-xs text-danger">
                {passwordError}
              </p>
            ) : null}
          </div>

          {formError ? (
            <div
              role="alert"
              className="rounded-lg border border-danger/30 bg-red-50 px-3 py-2 text-sm text-danger"
            >
              {formError}
            </div>
          ) : null}

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {submitting ? "Memproses..." : "Masuk"}
          </button>
        </form>
      </div>
    </main>
  );
}

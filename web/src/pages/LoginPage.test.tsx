import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AppRoutes } from "../App.tsx";
import { AuthProvider } from "../auth/AuthProvider.tsx";

function renderAppAt(initialPath: string) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialPath]}>
        <AuthProvider>
          <AppRoutes />
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("LoginPage & protected routing", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("redirects protected route / to /login when unauthenticated", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce(
        jsonResponse({ error: { code: "UNAUTHENTICATED", message: "Belum login." } }, 401),
      ),
    );

    renderAppAt("/");

    expect(await screen.findByRole("button", { name: /Masuk/i })).toBeInTheDocument();
    expect(screen.getByLabelText(/Email/i)).toBeRequired();
    expect(screen.getByLabelText(/Kata Sandi/i)).toBeRequired();
  });

  it("logs in successfully and navigates to /", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({ error: { code: "UNAUTHENTICATED", message: "Belum login." } }, 401),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          admin: { id: "a1", email: "admin@gymnasyum.local", name: "Admin Gymnasyum" },
        }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const user = userEvent.setup();
    renderAppAt("/login");

    await user.type(await screen.findByLabelText(/Email/i), "admin@gymnasyum.local");
    await user.type(screen.getByLabelText(/Kata Sandi/i), "secret-password-123");
    await user.click(screen.getByRole("button", { name: /Masuk/i }));

    await waitFor(() => {
      expect(screen.queryByRole("button", { name: /Masuk/i })).not.toBeInTheDocument();
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/auth/login",
      expect.objectContaining({ method: "POST", credentials: "same-origin" }),
    );
  });

  it("shows alert message on 401 invalid credentials", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({ error: { code: "UNAUTHENTICATED", message: "Belum login." } }, 401),
      )
      .mockResolvedValueOnce(
        jsonResponse(
          { error: { code: "INVALID_CREDENTIALS", message: "Email atau kata sandi salah." } },
          401,
        ),
      );
    vi.stubGlobal("fetch", fetchMock);

    const user = userEvent.setup();
    renderAppAt("/login");

    await user.type(await screen.findByLabelText(/Email/i), "admin@gymnasyum.local");
    await user.type(screen.getByLabelText(/Kata Sandi/i), "wrong-password");
    await user.click(screen.getByRole("button", { name: /Masuk/i }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/Email atau kata sandi salah/i);
  });

  it("enforces required inputs on empty submit and displays 422 fieldErrors", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({ error: { code: "UNAUTHENTICATED", message: "Belum login." } }, 401),
      )
      .mockResolvedValueOnce(
        jsonResponse(
          {
            error: {
              code: "VALIDATION_ERROR",
              message: "Input tidak valid.",
              details: {
                fieldErrors: {
                  email: ["Format email tidak valid."],
                  password: ["Kata sandi wajib diisi."],
                },
              },
            },
          },
          422,
        ),
      );
    vi.stubGlobal("fetch", fetchMock);

    const user = userEvent.setup();
    renderAppAt("/login");

    const submit = await screen.findByRole("button", { name: /Masuk/i });
    await user.click(submit);
    // HTML5 required prevents POST when empty
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await user.type(screen.getByLabelText(/Email/i), "invalid@example.com");
    await user.type(screen.getByLabelText(/Kata Sandi/i), "x");
    await user.click(submit);

    expect(await screen.findByText("Format email tidak valid.")).toBeInTheDocument();
    expect(screen.getByText("Kata sandi wajib diisi.")).toBeInTheDocument();
  });
});

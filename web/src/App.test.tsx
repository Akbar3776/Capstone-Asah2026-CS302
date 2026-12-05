import { render, screen } from "@testing-library/react";
import App from "./App.tsx";

describe("App", () => {
  it("renders main landmark and application heading", () => {
    render(<App />);
    expect(screen.getByRole("main")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: /Gymnasyum Smart Reminder/i }),
    ).toBeInTheDocument();
  });
});

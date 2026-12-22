import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "../test/renderWithTour";
import userEvent from "@testing-library/user-event";
import { I18nextProvider } from "react-i18next";
import { ThemeProvider } from "@design-system";
import i18n from "../i18n";
import { SearchableSelect } from "./SearchableSelect";

describe("SearchableSelect", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("en");
  });

  it("highlights the sole filtered option and selects it on Enter", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();

    render(
      <I18nextProvider i18n={i18n}>
        <ThemeProvider>
          <SearchableSelect<number>
            id="test-sel"
            label="Pick one"
            value=""
            onChange={onChange}
            emptyOption={{ value: "", label: "Choose…" }}
            options={[
              { value: 1, label: "Alpha" },
              { value: 2, label: "Beta" },
            ]}
            filterPlaceholder="Filter…"
            noResultsText="None"
          />
        </ThemeProvider>
      </I18nextProvider>,
    );

    const input = screen.getByRole("combobox", { name: /pick one/i });
    await user.click(input);
    await user.keyboard("alp");

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /^alpha$/i })).toBeTruthy();
    });

    const alphaBtn = screen.getByRole("button", { name: /^alpha$/i });
    expect(alphaBtn.className).toMatch(/bg-page/);

    const combo = screen.getByRole("combobox", { name: /pick one/i });
    expect(combo.getAttribute("aria-activedescendant")).toBe("test-sel-option-0");

    await user.keyboard("{Enter}");

    expect(onChange).toHaveBeenCalledWith(1);
  });

  it("ends the list with a create row that reads «+ New» or names what was typed (HU-125)", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();

    render(
      <I18nextProvider i18n={i18n}>
        <ThemeProvider>
          <SearchableSelect<number>
            id="create-sel"
            label="Client"
            value=""
            onChange={vi.fn()}
            options={[{ value: 1, label: "Alpha" }]}
            filterPlaceholder="Filter…"
            noResultsText="None"
            createOption={{
              label: "+ New client",
              labelForQuery: (q) => `Create “${q}”`,
              onSelect,
              testId: "create-row",
            }}
          />
        </ThemeProvider>
      </I18nextProvider>,
    );

    const input = screen.getByRole("combobox", { name: /client/i });
    await user.click(input);
    expect(screen.getByTestId("create-row").textContent).toBe("+ New client");

    // Typing something that matches nothing: the row stays and names the typed text.
    await user.keyboard("Zed");
    await waitFor(() => expect(screen.getByTestId("create-row").textContent).toBe("Create “Zed”"));

    await user.click(screen.getByTestId("create-row"));
    expect(onSelect).toHaveBeenCalledWith("Zed");
  });

  it("opens the list on click when the field already has focus", async () => {
    const user = userEvent.setup();
    render(
      <I18nextProvider i18n={i18n}>
        <ThemeProvider>
          <SearchableSelect<number>
            id="click-sel"
            label="Pick one"
            value=""
            onChange={vi.fn()}
            options={[{ value: 1, label: "Alpha" }]}
            filterPlaceholder="Filter…"
            noResultsText="None"
          />
        </ThemeProvider>
      </I18nextProvider>,
    );
    const input = screen.getByRole("combobox", { name: /pick one/i });
    await user.click(input);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("listbox")).toBeNull();
    // Still focused: no focus event, so only the click can reopen it.
    await user.click(input);
    expect(screen.getByRole("listbox")).toBeTruthy();
  });
});

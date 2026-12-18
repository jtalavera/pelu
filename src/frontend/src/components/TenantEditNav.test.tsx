import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import i18n from "../i18n";
import { TenantEditNav, TenantEditPanel, type TenantEditSectionId } from "./TenantEditNav";

function Harness({ hidden }: { hidden?: TenantEditSectionId[] }) {
  const [active, setActive] = useState<TenantEditSectionId>("general");
  return (
    <>
      <TenantEditNav active={active} onChange={setActive} counts={{ users: 3 }} hidden={hidden} />
      <TenantEditPanel id="general" active={active}>
        <p>general content</p>
      </TenantEditPanel>
      <TenantEditPanel id="users" active={active}>
        <p>users content</p>
      </TenantEditPanel>
    </>
  );
}

describe("TenantEditNav (HU-85)", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("en");
  });
  afterEach(() => cleanup());

  it("lists the sections as tabs, General selected, and shows the users count", () => {
    render(<Harness />);
    const names = screen.getAllByRole("tab").map((tab) => tab.textContent);
    expect(names).toEqual(["General", "Users3", "Billing", "Online booking", "Stock"]);
    expect(screen.getByRole("tab", { name: "General" }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByTestId("tenant-edit-tab-users-count").textContent).toBe("3");
  });

  it("leaves out the hidden sections", () => {
    render(<Harness hidden={["stock"]} />);
    expect(screen.queryByTestId("tenant-edit-tab-stock")).toBeNull();
    expect(screen.getAllByRole("tab")).toHaveLength(4);
  });

  it("shows only the selected panel but keeps the others mounted", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    expect(screen.getByText("general content").closest("[role=tabpanel]")?.hasAttribute("hidden")).toBe(false);
    expect(screen.getByText("users content").closest("[role=tabpanel]")?.hasAttribute("hidden")).toBe(true);

    await user.click(screen.getByRole("tab", { name: /Users/ }));
    expect(screen.getByText("users content").closest("[role=tabpanel]")?.hasAttribute("hidden")).toBe(false);
    expect(screen.getByText("general content").closest("[role=tabpanel]")?.hasAttribute("hidden")).toBe(true);
  });

  it("moves between sections with the arrow keys, Home and End, wrapping around", async () => {
    const user = userEvent.setup();
    render(<Harness hidden={["stock"]} />);
    screen.getByRole("tab", { name: "General" }).focus();

    await user.keyboard("{ArrowDown}");
    expect(screen.getByRole("tab", { name: /Users/ }).getAttribute("aria-selected")).toBe("true");
    await user.keyboard("{End}");
    expect(screen.getByRole("tab", { name: "Online booking" }).getAttribute("aria-selected")).toBe("true");
    await user.keyboard("{ArrowDown}");
    expect(screen.getByRole("tab", { name: "General" }).getAttribute("aria-selected")).toBe("true");
    await user.keyboard("{ArrowUp}");
    expect(screen.getByRole("tab", { name: "Online booking" }).getAttribute("aria-selected")).toBe("true");
    await user.keyboard("{Home}");
    expect(screen.getByRole("tab", { name: "General" }).getAttribute("aria-selected")).toBe("true");
  });

  it("names its sections in Spanish", async () => {
    await i18n.changeLanguage("es");
    render(<Harness />);
    expect(screen.getByRole("tablist", { name: "Secciones del tenant" })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Facturación" })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Reservas online" })).toBeTruthy();
  });
});

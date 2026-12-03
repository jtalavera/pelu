import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "../test/renderWithTour";
import userEvent from "@testing-library/user-event";
import { I18nextProvider } from "react-i18next";
import { useState } from "react";
import * as services from "../api/services";
import i18n from "../i18n";
import { newBlock, type BlockDraft } from "../lib/colorFormula";
import { ColorFormulaEditor } from "./ColorFormulaEditor";

vi.mock("../api/services", () => ({ listServicesPaged: vi.fn() }));

function Harness({ initial = [newBlock("ROOT")], errors = {} }: { initial?: BlockDraft[]; errors?: Record<string, string> }) {
  const [blocks, setBlocks] = useState(initial);
  return (
    <I18nextProvider i18n={i18n}>
      <ColorFormulaEditor blocks={blocks} onChange={setBlocks} errors={errors} />
    </I18nextProvider>
  );
}

describe("ColorFormulaEditor (HU-FTE-02)", () => {
  afterEach(cleanup);
  beforeEach(() => {
    void i18n.changeLanguage("es");
    vi.mocked(services.listServicesPaged).mockReset().mockResolvedValue({
      content: [{ id: 7, name: "Majirel 7.1" }],
      page: 0,
      size: 8,
      totalElements: 1,
      totalPages: 1,
    });
  });

  it("adds blocks up to 4 and components up to 6, then says so", async () => {
    render(<Harness />);
    for (let i = 0; i < 3; i++) await userEvent.click(screen.getByTestId("formula-add-block"));
    expect(screen.getAllByTestId("formula-block")).toHaveLength(4);
    expect((screen.getByTestId("formula-add-block") as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("Máximo 4 bloques por registro.")).toBeTruthy();

    const first = screen.getAllByTestId("formula-block")[0];
    for (let i = 0; i < 5; i++) await userEvent.click(within(first).getByTestId("formula-add-component"));
    expect(within(first).getAllByTestId("formula-component")).toHaveLength(6);
    expect((within(first).getByTestId("formula-add-component") as HTMLButtonElement).disabled).toBe(true);
  });

  it("the zone «Otra» asks for a name", async () => {
    render(<Harness />);
    expect(screen.queryByTestId("formula-block-zone-name")).toBeNull();
    await userEvent.selectOptions(screen.getByTestId("formula-block-zone"), "OTHER");
    expect(screen.getByTestId("formula-block-zone-name")).toBeTruthy();
  });

  it("searches the catalog as the person types and keeps the product picked", async () => {
    render(<Harness />);
    await userEvent.type(screen.getByTestId("formula-component-product-search"), "maji");
    const option = await screen.findByTestId("formula-component-product-option");
    expect(vi.mocked(services.listServicesPaged)).toHaveBeenLastCalledWith({ q: "maji", kind: "PRODUCT", active: true, size: 8 });
    await userEvent.click(option);
    expect(screen.getByTestId("formula-component-product").textContent).toBe("Majirel 7.1");
    expect(screen.queryByTestId("formula-component-product-search")).toBeNull();
    await userEvent.click(screen.getByTestId("formula-component-change"));
    expect(screen.getByTestId("formula-component-product-search")).toBeTruthy();
  });

  it("«Otro» lets the product be typed as free text", async () => {
    render(<Harness />);
    await userEvent.click(screen.getByTestId("formula-component-other"));
    await userEvent.type(screen.getByTestId("formula-component-name"), "Tóner casero");
    expect((screen.getByTestId("formula-component-name") as HTMLInputElement).value).toBe("Tóner casero");
    await userEvent.click(screen.getByTestId("formula-component-catalog"));
    expect(screen.getByTestId("formula-component-product-search")).toBeTruthy();
  });

  it("quantities use the numeric keyboard", () => {
    render(<Harness />);
    expect(screen.getByTestId("formula-component-quantity").getAttribute("inputmode")).toBe("decimal");
    expect(screen.getByTestId("formula-pose-minutes").getAttribute("inputmode")).toBe("numeric");
  });

  it("the oxidizer proportion is calculated from the amounts and can be overwritten", async () => {
    render(<Harness />);
    await userEvent.click(screen.getByTestId("formula-component-other"));
    await userEvent.type(screen.getByTestId("formula-component-name"), "Tinte");
    await userEvent.type(screen.getByTestId("formula-component-quantity"), "30");
    await userEvent.click(screen.getByTestId("formula-oxidizer-add"));
    await userEvent.type(screen.getByTestId("formula-oxidizer-quantity"), "45");
    expect((screen.getByTestId("formula-oxidizer-ratio") as HTMLInputElement).value).toBe("1 : 1,5");
    expect(screen.getByText("Calculada con las cantidades; podés escribir otra.")).toBeTruthy();

    await userEvent.clear(screen.getByTestId("formula-oxidizer-ratio"));
    await userEvent.type(screen.getByTestId("formula-oxidizer-ratio"), "1 : 2");
    expect((screen.getByTestId("formula-oxidizer-ratio") as HTMLInputElement).value).toBe("1 : 2");
    expect(screen.getByText("Escrita a mano.")).toBeTruthy();
  });

  it("«otro» volume asks for its own value", async () => {
    render(<Harness />);
    await userEvent.click(screen.getByTestId("formula-oxidizer-add"));
    expect(screen.queryByTestId("formula-oxidizer-volume-other")).toBeNull();
    await userEvent.selectOptions(screen.getByTestId("formula-oxidizer-volume"), "OTHER");
    expect(screen.getByTestId("formula-oxidizer-volume-other")).toBeTruthy();
  });

  it("adds each product up across the blocks under «Total por producto»", async () => {
    render(<Harness />);
    expect(screen.queryByTestId("formula-totals")).toBeNull();
    await userEvent.click(screen.getByTestId("formula-component-other"));
    await userEvent.type(screen.getByTestId("formula-component-name"), "Tinte");
    await userEvent.type(screen.getByTestId("formula-component-quantity"), "30");
    await userEvent.click(screen.getByTestId("formula-add-block"));
    const second = screen.getAllByTestId("formula-block")[1];
    await userEvent.click(within(second).getByTestId("formula-component-other"));
    await userEvent.type(within(second).getByTestId("formula-component-name"), "Tinte");
    await userEvent.type(within(second).getByTestId("formula-component-quantity"), "12,5");
    await waitFor(() => expect(screen.getByTestId("formula-total").textContent).toBe("Tinte: 42,5 g"));
    expect(screen.getByText("Solo es una suma: no descuenta del stock.")).toBeTruthy();
  });

  it("shows the errors in red under their field", () => {
    const b = newBlock("ROOT");
    render(<Harness initial={[b]} errors={{ "blocks[0].components[0].quantity": "Ingresá una cantidad mayor que 0 y hasta 1000. Ejemplo: 30 o 12,5" }} />);
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("Ejemplo: 30");
    expect(screen.getByTestId("formula-component-quantity").getAttribute("aria-invalid")).toBe("true");
  });

  it("removes a block and a component", async () => {
    render(<Harness initial={[newBlock("ROOT"), newBlock("ENDS")]} />);
    await userEvent.click(screen.getAllByTestId("formula-block-remove")[0]);
    expect(screen.getAllByTestId("formula-block")).toHaveLength(1);
    await userEvent.click(screen.getByTestId("formula-component-remove"));
    expect(screen.queryByTestId("formula-component")).toBeNull();
  });
});

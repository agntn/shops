import { fileURLToPath } from "node:url";
import type { ExtensionRows } from "@oh-my-pi/pi-coding-agent";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import shopsExtension from "../extensions/omp/shops.ts";
import { ompTestTheme, ompToolContext, registerOmpExtension } from "./fixtures/omp-host.ts";
import { loadPiExtension } from "./fixtures/pi-host.ts";

const extensionPath = fileURLToPath(new URL("../extensions/pi/shops.ts", import.meta.url));
const shop = { provider: "woocommerce", url: "https://shop.example/" };
const view = { expanded: false, isPartial: false };

function rendered(rows: unknown): string {
  return (rows as ExtensionRows).render(240).join("\n");
}

function categories() {
  const data = [
    { id: 8, name: "Tea", slug: "tea", parent: 0, count: 2, permalink: `${shop.url}tea/` },
  ];
  vi.stubGlobal("fetch", () =>
    Promise.resolve(
      Response.json(data, { headers: { "X-WP-TotalPages": "2", "X-WP-Total": "2" } }),
    ),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("shop extensions", () => {
  it("reads categories with a continuation in Pi and requires a provider", async () => {
    const host = await loadPiExtension(extensionPath);
    categories();
    const tool = host.tool("shops_categories");
    const result = await tool.execute(
      "call-1",
      { ...shop, limit: 1 },
      undefined,
      undefined,
      host.context,
    );
    expect(result).toHaveProperty("content.0.text", expect.stringContaining("8: Tea"));
    expect(result).toMatchObject({
      details: { provider: "woocommerce", items: [{ id: "8", count: 2 }], nextCursor: "2" },
    });
    await expect(
      tool.execute("call-1", { url: shop.url }, undefined, undefined, host.context),
    ).rejects.toThrow(/provider/u);
  });

  it("reports available providers and another category page in OMP", async () => {
    const host = await registerOmpExtension(shopsExtension);
    categories();
    const discovery = await host
      .tool("shops_providers")
      .execute("list", {}, undefined, undefined, ompToolContext);
    expect(discovery).toHaveProperty("content.0.text", expect.stringContaining("shopify:"));
    const tool = host.tool("shops_categories");
    const result = await tool.execute(
      "list",
      { ...shop, limit: 1 },
      undefined,
      undefined,
      ompToolContext,
    );
    expect(result).toMatchObject({ details: { items: [{ id: "8" }], nextCursor: "2" } });
    expect(rendered(tool.renderResult?.(result, view, ompTestTheme))).toContain("more available");
    await expect(
      tool.execute("list", { ...shop, limit: -1 }, undefined, undefined, ompToolContext),
    ).rejects.toThrow(/limit/u);
  });

  it("shows the requested product and filters without leaking URL credentials or query values", async () => {
    const host = await registerOmpExtension(shopsExtension);
    const input = { ...shop, url: "https://user:hidden@shop.example/store/?token=secret#fragment" };
    const list = host
      .tool("shops_products")
      .renderCall?.({ ...input, category: "8", limit: 2, cursor: "3" }, view, ompTestTheme);
    expect(rendered(list)).toContain(
      "shop.example/store/, provider woocommerce, category 8, limit 2, cursor 3",
    );
    expect(rendered(list)).not.toMatch(/hidden|secret|fragment/u);
    const product = host
      .tool("shops_product")
      .renderCall?.({ ...shop, id: "21" }, view, ompTestTheme);
    expect(rendered(product)).toContain("id 21");
  });
});

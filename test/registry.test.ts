import { readdirSync } from "node:fs";
import { afterEach, expect, it, vi } from "vite-plus/test";
import {
  create,
  describeProviders,
  has,
  providers,
  register,
  ShopInputError,
  UnknownProviderError,
} from "../src/index.ts";
import { WooCommerceProvider } from "../src/providers/woocommerce.ts";

const url = "https://shop.example/";

afterEach(() => {
  vi.unstubAllGlobals();
});

it("offers a usable platform for every shipped adapter without making requests", () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  const files = readdirSync(new URL("../src/providers/", import.meta.url)).filter(
    (file) => file.endsWith(".ts") && file !== "index.ts",
  );
  expect(providers().sort()).toEqual(files.map((file) => file.slice(0, -3)).sort());
  for (const { name, capabilities } of describeProviders()) {
    const shop = create(name, { url });
    expect(shop.capabilities()).toEqual(capabilities);
    for (const op of ["product", "products", "categories"] as const) {
      expect(typeof shop[op]).toBe("function");
      expect(capabilities[op]).toBe(true);
    }
  }
  expect(fetch).not.toHaveBeenCalled();
});

it("keeps two shops on the same platform independent", async () => {
  const hosts: string[] = [];
  vi.stubGlobal("fetch", async (request: URL) => {
    hosts.push(request.host);
    return Response.json([]);
  });
  const left = create("woocommerce", { url });
  const right = create("woocommerce", { url: "https://second.example" });
  await Promise.all([left.products(), right.categories()]);
  expect(hosts.sort()).toEqual(["second.example", "shop.example"]);
});

it("does not resolve prototype names or let a registration replace a platform", () => {
  expect(has("toString")).toBe(false);
  expect(() => create("toString", { url })).toThrow(UnknownProviderError);
  expect(() => register(WooCommerceProvider)).toThrow(ShopInputError);
});

it.each([0, -1, 0.1, 2_147_483_648])("rejects invalid timeouts: %i", (timeout) => {
  expect(() => create("woocommerce", { url, timeout })).toThrow(ShopInputError);
});

it("rejects invalid page options for both APIs before fetch", async () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  for (const provider of providers()) {
    const shop = create(provider, { url });
    for (const limit of [0, 51, 2.5, Number.NaN]) {
      await expect(shop.products({ limit })).rejects.toThrow(ShopInputError);
    }
    await expect(shop.categories({ cursor: "" })).rejects.toThrow(ShopInputError);
    await expect(shop.categories({ cursor: "x".repeat(2049) })).rejects.toThrow(ShopInputError);
  }
  expect(fetch).not.toHaveBeenCalled();
});

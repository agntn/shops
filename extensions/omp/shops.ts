import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { registerOmpTools, type OmpResultView } from "@agntn/tools/omp";
import type { ExtensionAPI } from "@oh-my-pi/pi-coding-agent";
import type * as ShopTools from "../../dist/tools.d.mts";

const source = fileURLToPath(new URL("../../src/tools.ts", import.meta.url));

/**
 * Compiled OMP resolves imports from literal specifiers.
 * @returns {Promise<typeof ShopTools>} Source in a checkout, otherwise the shipped build.
 */
function loadTools(): Promise<typeof ShopTools> {
  return (
    existsSync(source) ? import("../../src/tools.ts") : import("../../dist/tools.mjs")
  ) as Promise<typeof ShopTools>;
}

/**
 * @param args - Partial or complete call.
 * @returns {string} Shop and selection without URL credentials, query strings or fragments.
 */
function describeCall(args: Readonly<Record<string, unknown>>): string {
  const url = args["url"];
  const site = typeof url === "string" && url.length <= 2048 ? URL.parse(url) : null;
  const parts = [
    site?.protocol === "https:" ? `${site.host}${site.pathname}`.slice(0, 100) : "shop",
  ];
  for (const key of ["provider", "id", "category", "limit", "cursor"]) {
    const value = args[key];
    if (typeof value === "string" || typeof value === "number")
      parts.push(`${key} ${String(value).slice(0, 64)}`);
  }
  return parts.join(", ");
}

/**
 * @param result - Host result, possibly partial.
 * @returns {string[]} Counts and whether another page is available.
 */
function describeResult(result: OmpResultView): string[] {
  const { details } = result;
  if (!details || typeof details !== "object") return [];
  if ("providers" in details && Array.isArray(details.providers))
    return [`${details.providers.length} providers`];
  if ("items" in details && Array.isArray(details.items)) {
    return [
      `${details.items.length} items`,
      "nextCursor" in details && details.nextCursor ? "more available" : "end of list",
    ];
  }
  return [];
}

/**
 * Register the catalog tools with the host's own text renderer.
 * @param pi - OMP extension API.
 */
export default async function shopsExtension(pi: ExtensionAPI): Promise<void> {
  pi.setLabel("Shops");
  const { shopTools } = await loadTools();
  const list = { describeCall, describeResult };
  registerOmpTools(pi, shopTools, {
    renderers: {
      shops_providers: { describeResult },
      shops_products: list,
      shops_product: { describeCall },
      shops_categories: list,
    },
  });
}

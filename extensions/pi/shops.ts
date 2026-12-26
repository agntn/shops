import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { registerPiTools } from "@agntn/tools/pi";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type * as ShopTools from "../../dist/tools.d.mts";

const source = new URL("../../src/tools.ts", import.meta.url);
const distribution = new URL("../../dist/tools.mjs", import.meta.url);

/**
 * @returns {Promise<typeof ShopTools>} Source in a checkout, otherwise the shipped build.
 */
function loadTools(): Promise<typeof ShopTools> {
  return import(existsSync(fileURLToPath(source)) ? source.href : distribution.href) as Promise<
    typeof ShopTools
  >;
}

/**
 * Register the catalog tools without loading providers until the first call.
 * @param pi - Pi extension API.
 */
export default async function shopsExtension(pi: ExtensionAPI): Promise<void> {
  const { shopTools } = await loadTools();
  registerPiTools(pi, shopTools);
}

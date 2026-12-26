import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { describe, expect, it } from "vite-plus/test";
import { createMcpServer } from "../src/mcp.ts";

const clientInfo = { name: "shop-client", version: "1.0.0" };
const list = { name: "shops_providers", arguments: {} };

it("reports read-only tools and fails invalid MCP calls without making a request", async () => {
  const [incoming, outgoing] = InMemoryTransport.createLinkedPair();
  const server = createMcpServer();
  const client = new Client(clientInfo, { versionNegotiation: { mode: "legacy" } });
  try {
    await Promise.all([server.connect(incoming), client.connect(outgoing)]);
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name).sort()).toEqual([
      "shops_categories",
      "shops_product",
      "shops_products",
      "shops_providers",
    ]);
    for (const tool of tools) {
      expect(tool.annotations).toMatchObject({
        readOnlyHint: true,
        destructiveHint: false,
        openWorldHint: tool.name !== list.name,
      });
    }
    const url = "https://shop.example";
    for (const call of [
      { name: "toString", arguments: {} },
      { name: "shops_products", arguments: { url } },
      { name: "shops_product", arguments: { url, provider: "woocommerce", id: "1/2" } },
      { name: "shops_categories", arguments: { url, provider: "shopify", limit: 51 } },
    ]) {
      await expect(client.callTool(call)).resolves.toMatchObject({ isError: true });
    }
  } finally {
    await Promise.all([server.close(), client.close()]);
  }
});

const sessions = [
  { mode: "legacy", version: /^2025-/u, dist: "0", flags: [] },
  { mode: { pin: "2026-07-28" }, version: /^2026-07-28$/u, dist: "1", flags: [] },
  { mode: "legacy", version: /^2025-/u, dist: "0", flags: ["--no-strip-types"] },
] as const;

describe.skipIf(!existsSync("dist/cli.mjs"))("built CLI over stdio", () => {
  it.each(sessions)(
    "serves the provider catalog with SHOPS_DIST=$dist and flags $flags",
    async ({ mode, version, dist, flags }) => {
      const client = new Client(clientInfo, { versionNegotiation: { mode } });
      try {
        await client.connect(
          new StdioClientTransport({
            command: process.execPath,
            args: [...flags, "dist/cli.mjs", "mcp"],
            env: { SHOPS_DIST: dist },
          }),
        );
        expect(client.getNegotiatedProtocolVersion()).toMatch(version);
        const response = await client.callTool(list);
        expect(response.content).toHaveProperty(
          "0.text",
          expect.stringMatching(/shopify:[\s\S]*woocommerce:/u),
        );
      } finally {
        await client.close();
      }
    },
  );
});

function run(...args: readonly string[]) {
  return spawnSync(process.execPath, ["src/cli.ts", ...args], {
    encoding: "utf8",
    timeout: 10_000,
  });
}

it("reports an oversized shop page without a stack trace or partial JSON", () => {
  const oversized = `data:text/javascript,${encodeURIComponent(
    'globalThis.fetch = async () => Response.json([{ id: 8, slug: "tea", name: "x".repeat(130_000) }]);',
  )}`;
  const result = spawnSync(
    process.execPath,
    [
      "--import",
      oversized,
      "src/cli.ts",
      "categories",
      "https://shop.example/",
      "--provider",
      "woocommerce",
      "--json",
    ],
    { encoding: "utf8", timeout: 10_000 },
  );
  expect(result).toMatchObject({
    status: 1,
    stdout: "",
    stderr: "Shop data exceeds the tool's output limit. Request fewer items per page.\n",
  });
});

it("prints machine-readable discovery and keeps usage errors off stdout", () => {
  const catalog = run("providers", "--json");
  expect(catalog.status).toBe(0);
  expect(JSON.parse(catalog.stdout)).toHaveProperty(
    "providers",
    expect.arrayContaining([expect.objectContaining({ name: "shopify" })]),
  );
  const missing = run("products", "https://shop.example/");
  expect(missing).toMatchObject({ status: 1, stdout: "" });
  expect(missing.stderr).toMatch(/provider/iu);
  const refused = run("product", "https://127.0.0.1", "123", "--provider", "woocommerce");
  expect(refused).toMatchObject({ status: 1, stdout: "" });
  expect(refused.stderr.trim()).toMatch(/^[^\n]*public address$/u);
  const unknown = run("categories", "https://shop.example/", "--provider", "unknown", "--json");
  expect(unknown).toMatchObject({ status: 1, stdout: "" });
  expect(unknown.stderr.trim()).toBe("Unknown shop provider: unknown");
});

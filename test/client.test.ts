import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import {
  AuthError,
  create,
  HTTPError,
  InvalidResponseError,
  PaymentError,
  RateLimitError,
  ShopInputError,
  TransportError,
} from "../src/index.ts";

const site = { url: "https://store.example/shop/" };
const shop = create("woocommerce", site);

// A public answer alongside a private one must not let the socket pick the private address.
vi.mock("node:dns/promises", () => ({
  lookup: async () => [
    { address: "93.184.216.34", family: 4 },
    { address: "127.0.0.1", family: 4 },
  ],
}));

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("public storefronts", () => {
  it.each([
    "http://shop.example/",
    "https://user:pass@shop.example/",
    "https://shop.example/?token=x",
    "https://shop.example/#secret",
    "https://shop.example:9000/",
    "https://localhost./",
    "https://127.1/",
    "https://0x7f000001/",
    "https://[::1]/",
    "https://[::ffff:7f00:1]/",
    "https://[fd00::1]/",
    "https://169.254.169.254/",
    "https://192.168.1.1/",
  ])("refuses %s before making a request", (url) => {
    expect(() => create("shopify", { url })).toThrow(ShopInputError);
  });

  it("checks DNS answers in the connector used by fetch", async () => {
    await expect(shop.products()).rejects.toThrow(ShopInputError);
  });

  it("does not follow a redirect or expose its target", async () => {
    const fetch = vi.fn(async () => Response.redirect("https://other.example/?token=hidden"));
    vi.stubGlobal("fetch", fetch);
    const request = shop.categories();
    await expect(request).rejects.toThrow(/canonical shop URL/u);
    await expect(request).rejects.not.toThrow(/hidden/u);
    expect(fetch).toHaveBeenCalledExactlyOnceWith(
      expect.any(URL),
      expect.objectContaining({ redirect: "manual" }),
    );
  });

  it("stops cancelled requests before making a connection", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const reason = new Error("stop");
    const signal = AbortSignal.abort(reason);
    await expect(shop.product("1", { signal })).rejects.toBe(reason);
    await expect(create("shopify", site).products({ signal })).rejects.toBe(reason);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("applies the deadline while the response body is streaming", async () => {
    vi.stubGlobal("fetch", (_url: URL, { signal }: { readonly signal: AbortSignal }) => {
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          signal.addEventListener("abort", () => controller.error(signal.reason), { once: true });
        },
      });
      return Promise.resolve(
        new Response(body, { headers: { "content-type": "application/json" } }),
      );
    });
    await expect(create("woocommerce", { ...site, timeout: 30 }).products()).rejects.toMatchObject({
      name: "TimeoutError",
    });
  });
});

describe("response handling", () => {
  it.each([
    [401, AuthError],
    [402, PaymentError],
    [403, PaymentError],
    [429, RateLimitError],
    [503, HTTPError],
  ] as const)("maps HTTP %i before trying to decode JSON", async (status, error) => {
    vi.stubGlobal(
      "fetch",
      async () => new Response("private response", { status, headers: { "retry-after": "60" } }),
    );
    const request = shop.products();
    await expect(request).rejects.toThrow(error);
    await expect(request).rejects.toMatchObject({ statusCode: status, provider: "woocommerce" });
    if (status === 429) await expect(request).rejects.toMatchObject({ retryAfter: "60" });
    await expect(request).rejects.not.toThrow(/private response/u);
  });

  it("distinguishes no response from a server status without echoing transport diagnostics", async () => {
    vi.stubGlobal("fetch", async () => {
      throw new TypeError("secret token");
    });
    const request = shop.products();
    await expect(request).rejects.toThrow(TransportError);
    await expect(request).rejects.not.toThrow(/secret|HTTP 0/u);
  });

  it("bounds decoded bytes even if content-length is missing", async () => {
    const chunk = new Uint8Array(1024 * 1024);
    let remaining = 10;
    const cancelled = vi.fn();
    vi.stubGlobal(
      "fetch",
      async () =>
        new Response(
          new ReadableStream<Uint8Array>({
            pull(controller) {
              if (remaining === 0) {
                controller.close();
                return;
              }
              remaining -= 1;
              controller.enqueue(chunk);
            },
            cancel: cancelled,
          }),
          { headers: { "content-type": "application/json" } },
        ),
    );
    await expect(shop.products()).rejects.toThrow(/8 MiB/u);
    expect(cancelled).toHaveBeenCalledOnce();
  });

  it.each(["text/html", "application/json"])("rejects HTML sent as %s", async (type) => {
    vi.stubGlobal(
      "fetch",
      async () => new Response("<html>", { headers: { "content-type": type } }),
    );
    await expect(shop.products()).rejects.toThrow(InvalidResponseError);
  });

  it("refuses more rows than requested before parsing any of them", async () => {
    vi.stubGlobal("fetch", async () => Response.json([{}, {}]));
    await expect(shop.products({ limit: 1 })).rejects.toThrow(/page size/u);
  });
});

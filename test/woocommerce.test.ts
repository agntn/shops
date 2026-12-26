import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { create, InvalidResponseError, NotFoundError, ShopInputError } from "../src/index.ts";

const site = { url: "https://shop.example/" };
const prices = {
  price: "5900",
  regular_price: "5900",
  sale_price: "5900",
  price_range: null,
  currency_code: "USD",
  currency_minor_unit: 2,
};
const product = {
  id: 18734007113050,
  name: "Sundress &amp; hat &#35;2",
  slug: "sundress",
  permalink: "https://shop.example/products/sundress/",
  images: [{ src: "https://cdn.example/sundress.png" }],
  is_in_stock: true,
  is_purchasable: true,
  prices,
};
const category = {
  id: 3773,
  name: "Fashion &amp; apparel",
  slug: "fashion-and-apparel",
  parent: 1033,
  count: 30,
  permalink: "https://shop.example/product-category/themes/fashion-and-apparel/",
};

function respond(
  data: unknown,
  init?: { readonly headers?: Readonly<Record<string, string>>; readonly status?: number },
): URL[] {
  const requests: URL[] = [];
  vi.stubGlobal("fetch", (url: URL) => {
    requests.push(new URL(url));
    return Promise.resolve(Response.json(data, init));
  });
  return requests;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("WooCommerce Store API", () => {
  it("keeps filtered product pages under the shop path and ignores Link targets", async () => {
    const requests = respond([product], {
      headers: {
        "x-wp-total": "192",
        "x-wp-totalpages": "192",
        Link: '<https://other.example/?page=99>; rel="next"',
      },
    });
    const shop = create("woocommerce", { url: "https://shop.example/store" });
    const page = await shop.products({ category: "1033", limit: 1, cursor: "2" });
    expect(requests.map((url) => url.origin + url.pathname)).toEqual([
      "https://shop.example/store/wp-json/wc/store/v1/products",
    ]);
    expect(Object.fromEntries(requests[0]?.searchParams ?? [])).toEqual({
      category: "1033",
      page: "2",
      per_page: "1",
    });
    expect(page).toEqual({
      items: [
        {
          id: "18734007113050",
          name: "Sundress & hat #2",
          slug: "sundress",
          url: "https://shop.example/products/sundress/",
          image: "https://cdn.example/sundress.png",
          available: true,
          price: { currency: "USD", amount: "59.00" },
        },
      ],
      total: 192,
      nextCursor: "3",
    });
  });

  it("maps category hierarchy and stops on a full last page without a total count", async () => {
    const requests = respond([category], { headers: { "X-WP-TotalPages": "2" } });
    const page = await create("woocommerce", site).categories({ cursor: "2", limit: 1 });
    expect(requests[0]?.pathname).toBe("/wp-json/wc/store/v1/products/categories");
    expect(requests[0]?.searchParams.get("page")).toBe("2");
    expect(page).toEqual({
      items: [
        {
          id: "3773",
          name: "Fashion & apparel",
          slug: "fashion-and-apparel",
          parentId: "1033",
          count: 30,
          url: category.permalink,
        },
      ],
    });
  });

  it("uses the total count when page counts are unavailable", async () => {
    respond([{ ...category, parent: 0, count: 0 }], { headers: { "X-WP-Total": "2" } });
    const page = await create("woocommerce", site).categories({ cursor: "2", limit: 1 });
    expect(page.total).toBe(2);
    expect(page.nextCursor).toBeUndefined();
    expect(page.items[0]?.count).toBe(0);
    expect(page.items[0]?.parentId).toBeUndefined();
  });

  it("offers another page only for a full result when both headers are absent", async () => {
    const shop = create("woocommerce", site);
    respond([product]);
    const page = await shop.products({ limit: 1 });
    expect(page.nextCursor).toBe("2");
    respond([]);
    expect(await shop.products({ limit: 1, cursor: page.nextCursor })).toEqual({ items: [] });
  });

  it("reads the discounted detail price without rounding large amounts", async () => {
    const requests = respond({
      ...product,
      on_sale: true,
      is_in_stock: false,
      prices: {
        ...prices,
        price: "9007199254740993",
        sale_price: "9007199254740993",
        regular_price: "10000000000000000",
      },
    });
    const result = await create("woocommerce", site).product("18734007113050");
    expect(requests[0]?.href).toBe(
      "https://shop.example/wp-json/wc/store/v1/products/18734007113050",
    );
    expect(result.available).toBe(false);
    expect(result.price).toEqual({
      amount: "90071992547409.93",
      currency: "USD",
      regularAmount: "100000000000000.00",
    });
  });

  it("uses the variant range instead of a single sale price", async () => {
    respond({
      ...product,
      prices: {
        ...prices,
        currency_code: "KWD",
        currency_minor_unit: 3,
        price_range: { min_amount: "7", max_amount: "12001" },
      },
    });
    const result = await create("woocommerce", site).product(String(product.id));
    expect(result.price).toEqual({ amount: "0.007", maxAmount: "12.001", currency: "KWD" });
  });

  it("distinguishes missing prices from free products in whole currency units", async () => {
    respond([
      { ...product, prices: { ...prices, price: "" }, is_purchasable: false, images: [] },
      { ...product, id: 12, prices: null },
      { ...product, id: 13, prices: { price: "0", currency_code: "JPY", currency_minor_unit: 0 } },
    ]);
    const { items } = await create("woocommerce", site).products();
    expect(items.map((item) => item.price)).toEqual([null, null, { amount: "0", currency: "JPY" }]);
    expect(items[0]?.available).toBe(false);
    expect(items[0]?.image).toBeUndefined();
  });

  it.each(["0", "-1", "1/2", "1.5", "01", "9007199254740992"])(
    "rejects invalid IDs and cursors before fetch: %s",
    async (value) => {
      const requests = respond([]);
      const shop = create("woocommerce", site);
      await expect(shop.product(value)).rejects.toThrow(ShopInputError);
      await expect(shop.products({ category: value })).rejects.toThrow(ShopInputError);
      await expect(shop.categories({ cursor: value })).rejects.toThrow(ShopInputError);
      expect(requests).toEqual([]);
    },
  );

  it("reports a missing product separately from a mismatched response", async () => {
    const shop = create("woocommerce", site);
    respond({ code: "woocommerce_rest_product_invalid_id" }, { status: 404 });
    await expect(shop.product("123")).rejects.toThrow(NotFoundError);
    respond(product);
    await expect(shop.product("123")).rejects.toThrow(InvalidResponseError);
  });

  it.each([
    { price: "10.05" },
    { price: 5900 },
    { regular_price: "-50" },
    { currency_minor_unit: 1000000000 },
    { currency_code: "$" },
    { price_range: { min_amount: "100" } },
    { price_range: { min_amount: "100", max_amount: "99" } },
  ])("rejects malformed prices: %j", async (invalid) => {
    respond([{ ...product, prices: { ...prices, ...invalid } }]);
    await expect(create("woocommerce", site).products()).rejects.toThrow(InvalidResponseError);
  });

  it("rejects invalid product records instead of returning a partial page", async () => {
    respond([product, { ...product, id: 12, is_in_stock: "false" }]);
    await expect(create("woocommerce", site).products()).rejects.toThrow(InvalidResponseError);
  });

  it("rejects invalid parent IDs and pagination metadata", async () => {
    const shop = create("woocommerce", site);
    respond([{ ...category, parent: -1 }]);
    await expect(shop.categories()).rejects.toThrow(InvalidResponseError);
    respond([category], { headers: { "X-WP-TotalPages": "2 more" } });
    await expect(shop.categories()).rejects.toThrow(InvalidResponseError);
  });
});

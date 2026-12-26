import { afterEach, expect, it, vi } from "vite-plus/test";
import { respond } from "./fixtures/shop.ts";
import {
  create,
  InvalidResponseError,
  NotFoundError,
  RateLimitError,
  ShopInputError,
} from "../src/index.ts";

const config = { url: "https://shop.example/" };
const productId = "gid://shopify/Product/4373801730192";
const collectionId = "gid://shopify/Collection/423410055";
const minVariantPrice = { amount: "9.99", currencyCode: "USD" };
const node = {
  id: productId,
  title: "Running shoes",
  handle: "running-shoes",
  onlineStoreUrl: "https://shop.example/products/running-shoes",
  availableForSale: true,
  featuredImage: { url: "https://cdn.shopify.com/shoe.png" },
  priceRange: { minVariantPrice, maxVariantPrice: { amount: "105.00", currencyCode: "USD" } },
};
const pageInfo = { hasNextPage: true, endCursor: "opaque+/==" };

afterEach(() => {
  vi.unstubAllGlobals();
});

it("lists public products with variant prices and an opaque cursor", async () => {
  const requests = respond({ data: { products: { nodes: [node], pageInfo } } });
  const shop = create("shopify", config);
  const result = await shop.products({ limit: 1 });
  expect(result).toStrictEqual({
    items: [
      {
        id: productId,
        name: "Running shoes",
        slug: "running-shoes",
        url: "https://shop.example/products/running-shoes",
        image: "https://cdn.shopify.com/shoe.png",
        available: true,
        price: { amount: "9.99", maxAmount: "105.00", currency: "USD" },
      },
    ],
    nextCursor: "opaque+/==",
  });
  const [request] = requests;
  expect(request?.url).toBe("https://shop.example/api/2026-10/graphql.json");
  expect(request?.method).toBe("POST");
  expect(request?.headers.get("content-type")).toContain("application/json");
  expect(request?.headers.has("X-Shopify-Storefront-Access-Token")).toBe(false);
  const payload: unknown = await request?.json();
  expect(payload).toHaveProperty(
    "query",
    expect.stringMatching(/products\s*\(\s*first:\s*\$first,?\s+after:\s*\$after\s*\)/u),
  );
  expect(payload).toHaveProperty("variables", { first: 1 });
  const next = respond({
    data: { products: { nodes: [], pageInfo: { hasNextPage: false, endCursor: null } } },
  });
  await expect(shop.products({ limit: 1, cursor: result.nextCursor })).resolves.toStrictEqual({
    items: [],
  });
  expect(await next[0]?.json()).toMatchObject({ variables: { first: 1, after: "opaque+/==" } });
});

it("uses collection IDs as filters and keeps an empty collection distinct from a missing one", async () => {
  const collection = { id: collectionId, title: "Shoes", handle: "shoes", onlineStoreUrl: null };
  const requests = respond({ data: { collections: { nodes: [collection], pageInfo } } });
  const shop = create("shopify", config);
  const result = await shop.categories({ limit: 2, cursor: "previous" });
  expect(result).toStrictEqual({
    items: [{ id: collectionId, name: "Shoes", slug: "shoes" }],
    nextCursor: "opaque+/==",
  });
  const payload: unknown = await requests[0]?.json();
  expect(payload).toHaveProperty("query", expect.stringContaining("collections("));
  expect(payload).toHaveProperty("variables", { first: 2, after: "previous" });
  const products = { nodes: [], pageInfo: { hasNextPage: false, endCursor: null } };
  const filtered = respond({ data: { collection: { products } } });
  const options = { category: collectionId, limit: 3, cursor: "other" };
  await expect(shop.products(options)).resolves.toStrictEqual({ items: [] });
  const selection: unknown = await filtered[0]?.json();
  expect(selection).toHaveProperty(
    "query",
    expect.stringMatching(/collection\s*\(\s*id:\s*\$id\s*\)/u),
  );
  expect(selection).toHaveProperty("variables", { id: collectionId, first: 3, after: "other" });
  respond({ data: { collection: null } });
  await expect(shop.products(options)).rejects.toThrow(NotFoundError);
});

it("reads an unavailable product without links or a spurious price range", async () => {
  const product = {
    ...node,
    onlineStoreUrl: null,
    featuredImage: null,
    availableForSale: false,
    priceRange: { minVariantPrice, maxVariantPrice: { amount: "9.990", currencyCode: "USD" } },
  };
  const requests = respond({ data: { product } });
  await expect(create("shopify", config).product(productId)).resolves.toStrictEqual({
    id: productId,
    name: "Running shoes",
    slug: "running-shoes",
    available: false,
    price: { amount: "9.99", currency: "USD" },
  });
  const payload: unknown = await requests[0]?.json();
  expect(payload).toHaveProperty("query", expect.stringMatching(/product\s*\(\s*id:\s*\$id\s*\)/u));
  expect(payload).toHaveProperty("variables", { id: productId });
});

it("distinguishes a missing product from a response for another ID", async () => {
  const shop = create("shopify", config);
  respond({ data: { product: null } });
  await expect(shop.product(productId)).rejects.toThrow(NotFoundError);
  respond({ data: { product: node } });
  await expect(shop.product("gid://shopify/Product/1")).rejects.toThrow(InvalidResponseError);
});

it("rejects malformed or swapped IDs before sending a request", async () => {
  const requests = respond({});
  const shop = create("shopify", config);
  await expect(shop.product(collectionId)).rejects.toThrow(ShopInputError);
  await expect(shop.product(`${productId}?x`)).rejects.toThrow(ShopInputError);
  await expect(shop.products({ category: productId })).rejects.toThrow(ShopInputError);
  expect(requests).toHaveLength(0);
});

it.each([
  { amount: "9.989999999999999999", currencyCode: "USD" },
  { amount: "105.0", currencyCode: "EUR" },
  { amount: "1e3", currencyCode: "USD" },
  { amount: 105, currencyCode: "USD" },
])("rejects an invalid upper price of $amount $currencyCode", async (maxVariantPrice) => {
  const product = { ...node, priceRange: { minVariantPrice, maxVariantPrice } };
  respond({ data: { product } });
  await expect(create("shopify", config).product(productId)).rejects.toThrow(InvalidResponseError);
});

it.each([null, "", "previous", "x".repeat(2049)])(
  "rejects a page that can't advance (%#)",
  async (endCursor) => {
    respond({ data: { products: { nodes: [node], pageInfo: { hasNextPage: true, endCursor } } } });
    await expect(create("shopify", config).products({ cursor: "previous" })).rejects.toThrow(
      InvalidResponseError,
    );
  },
);

it("rejects partial data without exposing GraphQL errors", async () => {
  respond({ data: { product: node }, errors: [{ message: "private response details" }] });
  const result = create("shopify", config).product(productId);
  await expect(result).rejects.toThrow(InvalidResponseError);
  await expect(result).rejects.not.toThrow(/private response details/u);
});

it("recognizes GraphQL throttling on HTTP 200", async () => {
  respond({ errors: [{ extensions: { code: "THROTTLED" } }] });
  await expect(create("shopify", config).products()).rejects.toThrow(RateLimitError);
});

import { defineTool, lazy, Type, type ToolDefinition } from "@agntn/tools";

const loadOperations = /* @__PURE__ */ lazy(() => import("./tool-operations.ts"));
const closed = { additionalProperties: false };
const shop = {
  url: Type.String({
    description: "Public HTTPS shop URL, including any subdirectory. Omit query and fragment.",
    minLength: 1,
    maxLength: 2048,
  }),
  provider: Type.String({
    description: "Provider name from shops_providers, such as woocommerce or shopify.",
    pattern: "^[a-z][a-z0-9-]*$",
    maxLength: 64,
  }),
};
const list = {
  ...shop,
  limit: Type.Optional(
    Type.Integer({ description: "Items per page, 1 to 50. Default 10.", minimum: 1, maximum: 50 }),
  ),
  cursor: Type.Optional(
    Type.String({
      description: "Pass nextCursor unchanged with the same shop, provider, filter and limit.",
      minLength: 1,
      maxLength: 2048,
    }),
  ),
};
const page = {
  provider: Type.String(),
  nextCursor: Type.Optional(Type.String()),
  total: Type.Optional(Type.Integer()),
};
const entry = {
  id: Type.String(),
  name: Type.String(),
  slug: Type.String(),
  url: Type.Optional(Type.String()),
};
const price = Type.Object({
  amount: Type.String({ description: "Current or minimum price in major currency units." }),
  currency: Type.String(),
  maxAmount: Type.Optional(Type.String()),
  regularAmount: Type.Optional(Type.String()),
});
const product = Type.Object({
  ...entry,
  image: Type.Optional(Type.String()),
  available: Type.Boolean(),
  price: Type.Union([price, Type.Null()]),
});
const category = Type.Object({
  ...entry,
  parentId: Type.Optional(Type.String()),
  count: Type.Optional(Type.Integer()),
});
const read = {
  effect: "read",
  openWorld: true,
  cli: { positional: ["url"], plain: ["url"] },
} as const;

const providers = defineTool({
  name: "shops_providers",
  title: "List Shop Providers",
  description:
    "List registered shop providers and their supported operations without contacting a shop.",
  effect: "read",
  input: Type.Object({}, closed),
  output: Type.Object({
    providers: Type.Array(
      Type.Object({
        name: Type.String(),
        capabilities: Type.Object({
          products: Type.Boolean(),
          product: Type.Boolean(),
          categories: Type.Boolean(),
          categoryFilter: Type.Boolean(),
        }),
      }),
    ),
  }),
  execute: async (_, { signal }) => (await loadOperations(signal)).listProviders(),
});

const products = defineTool({
  ...read,
  name: "shops_products",
  title: "List Products",
  description:
    "List a page of products with IDs, prices and availability. Pass an ID to shops_product or nextCursor as cursor for the next page.",
  input: Type.Object(
    {
      ...list,
      category: Type.Optional(
        Type.String({
          description: "Category or collection ID from shops_categories, as a string.",
          pattern: "\\S",
          maxLength: 256,
        }),
      ),
    },
    closed,
  ),
  output: Type.Object({ ...page, items: Type.Array(product) }),
  execute: async (args, { signal }) => (await loadOperations(signal)).listProducts(args, signal),
});

const detail = defineTool({
  ...read,
  name: "shops_product",
  title: "Get Product",
  description:
    "Read one product by ID, including availability and price when published. A missing price does not mean the product is free.",
  cli: { positional: ["url", "id"], plain: ["url", "id"] },
  input: Type.Object(
    {
      ...shop,
      id: Type.String({
        description:
          "Exact product ID from shops_products, including the full Shopify GID when present.",
        pattern: "\\S",
        maxLength: 256,
      }),
    },
    closed,
  ),
  output: Type.Object({ provider: Type.String(), product }),
  execute: async (args, { signal }) => (await loadOperations(signal)).readProduct(args, signal),
});

const categories = defineTool({
  ...read,
  name: "shops_categories",
  title: "List Product Categories",
  description:
    "List a page of categories or Shopify collections. Pass an ID as category to shops_products or nextCursor as cursor for the next page.",
  input: Type.Object(list, closed),
  output: Type.Object({ ...page, items: Type.Array(category) }),
  execute: async (args, { signal }) => (await loadOperations(signal)).listCategories(args, signal),
});

/** Read-only catalog tools shared by the CLI, MCP, Pi, OMP and AI SDK. */
export const shopTools = [
  providers,
  products,
  detail,
  categories,
] as const satisfies readonly ToolDefinition[];

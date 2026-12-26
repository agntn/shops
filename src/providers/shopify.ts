import { createClient } from "../core/client.ts";
import {
  array,
  boolean,
  currency,
  decimal,
  pageSize,
  record,
  string,
  webUrl,
} from "../core/data.ts";
import {
  InvalidResponseError,
  NotFoundError,
  RateLimitError,
  ShopInputError,
} from "../core/errors.ts";
import type {
  Category,
  ListOptions,
  Page,
  Price,
  Product,
  ProductsOptions,
  RequestOptions,
  ShopConfig,
  ShopProvider,
} from "../core/types.ts";

const productId = /^gid:\/\/shopify\/Product\/[1-9]\d*$/u;
const collectionId = /^gid:\/\/shopify\/Collection\/[1-9]\d*$/u;
const commonFields = "id handle title onlineStoreUrl";
const productFields = `${commonFields} availableForSale featuredImage { url }
  priceRange { minVariantPrice { amount currencyCode } maxVariantPrice { amount currencyCode } }`;
const pageFields = "pageInfo { hasNextPage endCursor }";
const productsField = `products(first: $first, after: $after) { nodes { ${productFields} } ${pageFields} }`;
const productsQuery = `query Products($first: Int!, $after: String) { ${productsField} }`;
const filteredQuery = `query CollectionProducts($id: ID!, $first: Int!, $after: String) {
  collection(id: $id) { ${productsField} }
}`;
const productQuery = `query Product($id: ID!) { product(id: $id) { ${productFields} } }`;
const collectionsQuery = `query Collections($first: Int!, $after: String) {
  collections(first: $first, after: $after) { nodes { ${commonFields} } ${pageFields} }
}`;

function compareAmounts(left: string, right: string): number {
  if (left === right) return 0;
  const [wholeA = "", fractionA = ""] = left.replace(/^0+/u, "").split(".");
  const [wholeB = "", fractionB = ""] = right.replace(/^0+/u, "").split(".");
  if (wholeA.length !== wholeB.length) return wholeA.length - wholeB.length;
  const a = wholeA + fractionA.padEnd(fractionB.length, "0");
  const b = wholeB + fractionB.padEnd(fractionA.length, "0");
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

function price(value: unknown): Price {
  const range = record(value);
  const min = record(range.minVariantPrice);
  const max = record(range.maxVariantPrice);
  const code = currency(min.currencyCode);
  const amount = decimal(min.amount);
  const maxAmount = decimal(max.amount);
  const order = compareAmounts(amount, maxAmount);
  if (code !== currency(max.currencyCode) || order > 0) {
    throw new InvalidResponseError("Invalid Shopify price range");
  }
  return { amount, currency: code, ...(order < 0 ? { maxAmount } : {}) };
}

function fields(item: Readonly<Record<string, unknown>>, pattern: Pick<RegExp, "test">): Category {
  const id = string(item.id);
  if (!pattern.test(id)) throw new InvalidResponseError("Invalid Shopify ID");
  return {
    id,
    name: string(item.title),
    slug: string(item.handle),
    ...(item.onlineStoreUrl === null ? {} : { url: webUrl(item.onlineStoreUrl) }),
  };
}

function product(value: unknown): Product {
  const item = record(value);
  return {
    ...fields(item, productId),
    available: boolean(item.availableForSale),
    price: price(item.priceRange),
    ...(item.featuredImage === null ? {} : { image: webUrl(record(item.featuredImage).url) }),
  };
}

interface Paging {
  readonly first: number;
  readonly after: string | undefined;
}

function page<T>(
  value: unknown,
  options: Paging & { readonly parse: (node: unknown) => T },
): Page<T> {
  const connection = record(value);
  const nodes = array(connection.nodes);
  const info = record(connection.pageInfo);
  const hasNext = boolean(info.hasNextPage);
  const cursor = info.endCursor === null ? null : string(info.endCursor);
  if (nodes.length > options.first)
    throw new InvalidResponseError("Shopify exceeded the page size");
  if (!hasNext) return { items: nodes.map(options.parse) };
  if (!cursor || cursor.length > 2048 || cursor === options.after || nodes.length === 0) {
    throw new InvalidResponseError("Invalid Shopify page cursor");
  }
  return { items: nodes.map(options.parse), nextCursor: cursor };
}

/** Read public products and collections without a Shopify Storefront access token. */
export class ShopifyProvider implements ShopProvider {
  static readonly key = "shopify";
  static readonly capabilities = {
    products: true,
    product: true,
    categories: true,
    categoryFilter: true,
  } as const;
  readonly name = ShopifyProvider.key;
  readonly #request;

  constructor(config: ShopConfig) {
    this.#request = createClient(config, this.name);
  }

  capabilities() {
    return ShopifyProvider.capabilities;
  }

  async #query(
    body: { readonly query: string; readonly variables: Paging | { readonly id: string } },
    signal?: AbortSignal,
  ) {
    const response = await this.#request("api/2026-10/graphql.json", { body, signal });
    const result = record(response.data);
    if (result.errors !== undefined) {
      for (const error of array(result.errors)) {
        const { extensions } = record(error);
        if (extensions !== undefined && record(extensions).code === "THROTTLED") {
          throw new RateLimitError(this.name, response.headers.get("retry-after"));
        }
      }
      throw new InvalidResponseError("Shopify rejected the Storefront query");
    }
    return record(result.data);
  }

  async products(options: ProductsOptions = {}): Promise<Page<Product>> {
    const paging = { first: pageSize(options), after: options.cursor };
    const id = options.category;
    if (id === undefined) {
      const data = await this.#query({ query: productsQuery, variables: paging }, options.signal);
      return page(data.products, { ...paging, parse: product });
    }
    if (typeof id !== "string" || !collectionId.test(id)) {
      throw new ShopInputError("Use a Shopify collection ID from categories()");
    }
    const data = await this.#query(
      { query: filteredQuery, variables: { ...paging, id } },
      options.signal,
    );
    if (data.collection === null) throw new NotFoundError(this.name);
    return page(record(data.collection).products, { ...paging, parse: product });
  }

  async product(id: string, options: RequestOptions = {}): Promise<Product> {
    if (typeof id !== "string" || !productId.test(id)) {
      throw new ShopInputError("Use a Shopify product ID from products()");
    }
    const data = await this.#query({ query: productQuery, variables: { id } }, options.signal);
    if (data.product === null) throw new NotFoundError(this.name);
    const item = product(data.product);
    if (item.id !== id) throw new InvalidResponseError("Shopify returned a different product");
    return item;
  }

  async categories(options: ListOptions = {}): Promise<Page<Category>> {
    const paging = { first: pageSize(options), after: options.cursor };
    const data = await this.#query({ query: collectionsQuery, variables: paging }, options.signal);
    return page(data.collections, {
      ...paging,
      parse: (node) => fields(record(node), collectionId),
    });
  }
}

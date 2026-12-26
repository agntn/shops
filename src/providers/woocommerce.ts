import { decodeHTML } from "entities";

import { createClient } from "../core/client.ts";
import {
  array,
  boolean,
  currency,
  integer,
  pageSize,
  record,
  string,
  webUrl,
} from "../core/data.ts";
import { InvalidResponseError, ShopInputError } from "../core/errors.ts";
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

const productsPath = "wp-json/wc/store/v1/products";

function positiveInteger(value: string, field: string): number {
  if (
    typeof value !== "string" ||
    !/^[1-9]\d*$/u.test(value) ||
    !Number.isSafeInteger(Number(value))
  ) {
    throw new ShopInputError(`WooCommerce ${field} must be a positive decimal integer`);
  }
  return Number(value);
}

function identifier(value: unknown): string {
  const id = integer(value);
  if (id === 0) throw new InvalidResponseError("Invalid WooCommerce ID");
  return String(id);
}

function headerCount(value: string | null): number | undefined {
  if (value === null) return undefined;
  if (!/^\d+$/u.test(value))
    throw new InvalidResponseError("Invalid WooCommerce pagination header");
  return integer(Number(value));
}

function pagination(headers: Pick<Headers, "get">, limit: number) {
  const total = headerCount(headers.get("X-WP-Total"));
  const pages =
    headerCount(headers.get("X-WP-TotalPages")) ??
    (total === undefined ? undefined : Math.ceil(total / limit));
  return { total, pages };
}

function amount(value: unknown, precision: number): string {
  const digits = string(value);
  if (!/^\d+$/u.test(digits)) throw new InvalidResponseError("Invalid WooCommerce price");
  const units = digits.replace(/^0+(?=\d)/u, "");
  if (precision === 0) return units;
  const padded = units.padStart(precision + 1, "0");
  return `${padded.slice(0, -precision)}.${padded.slice(-precision)}`;
}

// Both amounts have the same number of fractional digits.
function greater(left: string, right: string): boolean {
  return left.length === right.length ? left > right : left.length > right.length;
}

function missingPrice(value: unknown): value is undefined | null | "" {
  return value === undefined || value === null || value === "";
}

function priceRange(value: unknown, precision: number): Pick<Price, "amount" | "maxAmount"> {
  const bounds = record(value);
  const min = amount(bounds.min_amount, precision);
  const max = amount(bounds.max_amount, precision);
  if (greater(min, max)) throw new InvalidResponseError("Invalid WooCommerce price range");
  return { amount: min, ...(min === max ? {} : { maxAmount: max }) };
}

function price(value: unknown): Price | null {
  const prices = record(value ?? {});
  const range = prices.price_range ?? null;
  if (range === null && missingPrice(prices.price)) return null;
  const precision = integer(prices.currency_minor_unit);
  if (precision > 18) throw new InvalidResponseError("Invalid WooCommerce currency precision");
  const code = currency(prices.currency_code);
  if (range !== null) return { ...priceRange(range, precision), currency: code };
  const current = amount(prices.price, precision);
  const regular = missingPrice(prices.regular_price)
    ? current
    : amount(prices.regular_price, precision);
  return {
    amount: current,
    currency: code,
    ...(greater(regular, current) ? { regularAmount: regular } : {}),
  };
}

function product(value: unknown): Product {
  const item = record(value);
  const images = item.images === undefined ? [] : array(item.images);
  const purchasable = item.is_purchasable === undefined || boolean(item.is_purchasable);
  return {
    id: identifier(item.id),
    name: decodeHTML(string(item.name)),
    slug: string(item.slug),
    ...(item.permalink === undefined ? {} : { url: webUrl(item.permalink) }),
    ...(images.length === 0 ? {} : { image: webUrl(record(images[0]).src) }),
    available: boolean(item.is_in_stock) && purchasable,
    price: price(item.prices),
  };
}

function category(value: unknown): Category {
  const item = record(value);
  return {
    id: identifier(item.id),
    name: decodeHTML(string(item.name)),
    slug: string(item.slug),
    ...(item.permalink === undefined ? {} : { url: webUrl(item.permalink) }),
    ...(item.parent === undefined || item.parent === 0
      ? {}
      : { parentId: identifier(item.parent) }),
    ...(item.count === undefined ? {} : { count: integer(item.count) }),
  };
}

interface Collection<T> {
  readonly path: string;
  readonly parse: (value: unknown) => T;
  readonly category?: string;
}

/** Read public products and categories through the WooCommerce Store API. */
export class WooCommerceProvider implements ShopProvider {
  static readonly key = "woocommerce";
  static readonly capabilities = {
    products: true,
    product: true,
    categories: true,
    categoryFilter: true,
  } as const;
  readonly name = WooCommerceProvider.key;
  readonly #get;

  constructor(config: ShopConfig) {
    this.#get = createClient(config, this.name);
  }

  capabilities(): typeof WooCommerceProvider.capabilities {
    return WooCommerceProvider.capabilities;
  }

  products(options: ProductsOptions = {}): Promise<Page<Product>> {
    return this.#list(options, { path: productsPath, parse: product, category: options.category });
  }

  async product(id: string, options?: RequestOptions): Promise<Product> {
    const number = positiveInteger(id, "product ID");
    const { data } = await this.#get(`${productsPath}/${number}`, { signal: options?.signal });
    const result = product(data);
    if (result.id !== id) throw new InvalidResponseError("Unexpected WooCommerce product ID");
    return result;
  }

  categories(options: ListOptions = {}): Promise<Page<Category>> {
    return this.#list(options, { path: `${productsPath}/categories`, parse: category });
  }

  async #list<T>(options: ListOptions, collection: Collection<T>): Promise<Page<T>> {
    const limit = pageSize(options);
    const page = options.cursor === undefined ? 1 : positiveInteger(options.cursor, "cursor");
    const query: Record<string, number> = { page, per_page: limit };
    if (collection.category !== undefined)
      query.category = positiveInteger(collection.category, "category ID");
    const { data, headers } = await this.#get(collection.path, { query, signal: options.signal });
    const rows = array(data);
    if (rows.length > limit) throw new InvalidResponseError("WooCommerce exceeded the page size");
    const items = rows.map(collection.parse);
    const { total, pages } = pagination(headers, limit);
    const more = pages === undefined ? items.length === limit : page < pages;
    return {
      items,
      ...(total === undefined ? {} : { total }),
      ...(more && page < Number.MAX_SAFE_INTEGER ? { nextCursor: String(page + 1) } : {}),
    };
  }
}

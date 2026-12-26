import { sanitizeLine, type ToolResult } from "@agntn/tools";
import {
  create,
  describeProviders,
  InvalidResponseError,
  type Category,
  type ListOptions,
  type Page,
  type Price,
  type Product,
  type ProductsOptions,
  type ProviderInfo,
} from "./index.ts";

interface Shop {
  readonly url: string;
  readonly provider: string;
}

/** Page with the provider to use for follow-up calls. */
export type ShopPage<T> = Page<T> & { readonly provider: string };

/** A product and the provider that supplied it. */
export interface ProductResult {
  readonly provider: string;
  readonly product: Product;
}

/**
 * A shop can return very long fields even for one product.
 * @param details - Structured tool output.
 * @param hint - How to retrieve less data.
 */
function checkSize(details: unknown, hint: string): void {
  if (JSON.stringify(details).length > 128_000)
    throw new InvalidResponseError(`Shop data exceeds the tool's output limit. ${hint}`);
}

/**
 * @returns {ToolResult} Registered providers and capabilities without a network request.
 */
export function listProviders(): ToolResult<{ readonly providers: readonly ProviderInfo[] }> {
  const providers = describeProviders();
  checkSize(providers, "Use a smaller provider registry.");
  const lines = providers.map(({ name, capabilities }) => {
    const supported = Object.entries(capabilities)
      .filter(([, enabled]) => enabled)
      .map(([key]) => key);
    return `${sanitizeLine(name)}: ${supported.join(", ")}`;
  });
  return { content: [{ type: "text", text: lines.join("\n") }], details: { providers } };
}

/**
 * @param price - Amounts in major currency units as reported by the provider.
 * @returns {string} A price, price range or explicit absence of a price.
 */
function describePrice(price: Price | null): string {
  if (!price) return "price not listed";
  const max = price.maxAmount ? ` to ${price.maxAmount}` : "";
  const regular = price.regularAmount ? ` (regular ${price.regularAmount} ${price.currency})` : "";
  return sanitizeLine(`${price.amount}${max} ${price.currency}${regular}`);
}

/**
 * @param product - Product in a list or individual lookup.
 * @returns {string} ID, name, pricing, availability and public link.
 */
function describeProduct(product: Product): string {
  const status = product.available ? "available" : "unavailable";
  const link = product.url ? `\n  ${sanitizeLine(product.url)}` : "";
  return `${sanitizeLine(product.id)}: ${sanitizeLine(product.name)} | ${describePrice(product.price)} | ${status}${link}`;
}

/**
 * @param category - Category or collection.
 * @returns {string} ID and name with optional hierarchy, product count and link.
 */
function describeCategory(category: Category): string {
  const count = category.count === undefined ? "" : ` (products: ${category.count})`;
  const parent = category.parentId ? ` | parent: ${sanitizeLine(category.parentId)}` : "";
  const link = category.url ? `\n  ${sanitizeLine(category.url)}` : "";
  return `${sanitizeLine(category.id)}: ${sanitizeLine(category.name)}${count}${parent}${link}`;
}

/**
 * @template T - Product or category.
 * @param details - Page and provider.
 * @param describe - Human-readable entry.
 * @returns {ToolResult} Page with a cursor that can be copied into the next call.
 */
function pageResult<T>(
  details: ShopPage<T>,
  describe: (item: T) => string,
): ToolResult<ShopPage<T>> {
  checkSize(details, "Request fewer items per page.");
  const { provider, items, nextCursor, total } = details;
  const count =
    total === undefined
      ? `${items.length} ${items.length === 1 ? "item" : "items"}`
      : `${items.length} of ${total} items`;
  const lines = [`${sanitizeLine(provider)}: ${count} (untrusted shop data)`];
  for (const item of items) lines.push(describe(item));
  lines.push(nextCursor ? `nextCursor: ${sanitizeLine(nextCursor)}` : "End of list.");
  return { content: [{ type: "text", text: lines.join("\n") }], details };
}

/**
 * @param input - Shop, paging options and optional category ID.
 * @param signal - Call cancellation.
 * @returns {Promise<ToolResult>} A page of products with exact amounts.
 */
export async function listProducts(
  input: Shop & ProductsOptions,
  signal?: AbortSignal,
): Promise<ToolResult<ShopPage<Product>>> {
  const source = create(input.provider, { url: input.url });
  const page = await source.products({
    limit: input.limit,
    cursor: input.cursor,
    category: input.category,
    signal,
  });
  return pageResult({ ...page, provider: source.name }, describeProduct);
}

/**
 * @param input - Shop and product ID, including any provider prefix.
 * @param signal - Call cancellation.
 * @returns {Promise<ToolResult>} A single product.
 */
export async function readProduct(
  input: Shop & { readonly id: string },
  signal?: AbortSignal,
): Promise<ToolResult<ProductResult>> {
  const source = create(input.provider, { url: input.url });
  const product = await source.product(input.id, { signal });
  const details = { provider: source.name, product };
  checkSize(details, "Read the product on the shop instead.");
  const text = `${sanitizeLine(source.name)} (untrusted shop data)\n${describeProduct(product)}`;
  return { content: [{ type: "text", text }], details };
}

/**
 * @param input - Shop and paging options.
 * @param signal - Call cancellation.
 * @returns {Promise<ToolResult>} A page of categories or collections.
 */
export async function listCategories(
  input: Shop & ListOptions,
  signal?: AbortSignal,
): Promise<ToolResult<ShopPage<Category>>> {
  const source = create(input.provider, { url: input.url });
  const page = await source.categories({ limit: input.limit, cursor: input.cursor, signal });
  return pageResult({ ...page, provider: source.name }, describeCategory);
}

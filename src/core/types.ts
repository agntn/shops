/** Decimal amounts in major currency units, never floating point numbers. */
export interface Price {
  /** Current price, or the minimum when variants have different prices. */
  readonly amount: string;
  readonly currency: string;
  /** Only present for a range of prices. */
  readonly maxAmount?: string;
  /** Undiscounted price when reported for a single price. */
  readonly regularAmount?: string;
}

export interface Product {
  readonly id: string;
  readonly name: string;
  readonly slug: string;
  readonly url?: string;
  readonly image?: string;
  readonly available: boolean;
  /** A missing price is not the same as a free product. */
  readonly price: Price | null;
}

/** A WooCommerce product category or a Shopify collection. */
export interface Category {
  readonly id: string;
  readonly name: string;
  readonly slug: string;
  readonly url?: string;
  readonly parentId?: string;
  readonly count?: number;
}

export interface Page<T> {
  readonly items: readonly T[];
  /** Pass back unchanged with the same provider, shop, filter and page size. */
  readonly nextCursor?: string;
  readonly total?: number;
}

export interface RequestOptions {
  readonly signal?: AbortSignal;
}

export interface ListOptions extends RequestOptions {
  /** 1 to 50, defaults to 10. */
  readonly limit?: number;
  readonly cursor?: string;
}

export interface ProductsOptions extends ListOptions {
  /** An ID from categories() on this shop. */
  readonly category?: string;
}

export interface ShopConfig {
  /** Canonical public HTTPS base URL, including any shop subdirectory. */
  readonly url: string;
  /** Request deadline in milliseconds, including the response body. Default 15000. */
  readonly timeout?: number;
}

export interface ProviderCapabilities {
  readonly products: boolean;
  readonly product: boolean;
  readonly categories: boolean;
  readonly categoryFilter: boolean;
}

export interface ShopProvider {
  readonly name: string;
  capabilities(): ProviderCapabilities;
  products(options?: ProductsOptions): Promise<Page<Product>>;
  product(id: string, options?: RequestOptions): Promise<Product>;
  categories(options?: ListOptions): Promise<Page<Category>>;
}

export interface ProviderClass {
  readonly key: string;
  readonly capabilities: ProviderCapabilities;
  new (config: ShopConfig): ShopProvider;
}

export interface ProviderInfo {
  readonly name: string;
  readonly capabilities: ProviderCapabilities;
}

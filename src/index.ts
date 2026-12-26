export { version } from "./version.ts";
export { create, describeProviders, has, providers, register } from "./core/registry.ts";
export type {
  Category,
  ListOptions,
  Page,
  Price,
  Product,
  ProductsOptions,
  ProviderCapabilities,
  ProviderClass,
  ProviderInfo,
  RequestOptions,
  ShopConfig,
  ShopProvider,
} from "./core/types.ts";
export {
  AuthError,
  HTTPError,
  InvalidResponseError,
  NotFoundError,
  PaymentError,
  RateLimitError,
  ShopError,
  ShopInputError,
  TransportError,
  UnknownProviderError,
} from "./core/errors.ts";

import { ShopifyProvider } from "./shopify.ts";
import { WooCommerceProvider } from "./woocommerce.ts";

export const builtins = [ShopifyProvider, WooCommerceProvider] as const;

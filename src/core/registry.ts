import { builtins } from "../providers/index.ts";
import { ShopInputError, UnknownProviderError } from "./errors.ts";
import { shopUrl } from "./network.ts";
import type { ProviderClass, ProviderInfo, ShopConfig, ShopProvider } from "./types.ts";

const registry = new Map<string, ProviderClass>(
  builtins.map((provider) => [provider.key, provider]),
);

/**
 * Adds a platform without replacing an existing provider.
 * @param provider - Constructor with a unique, lowercase key and capability metadata.
 */
export function register(provider: ProviderClass): void {
  if (!/^[a-z][a-z0-9-]*$/u.test(provider.key) || registry.has(provider.key)) {
    throw new ShopInputError(`Invalid or duplicate shop provider: ${provider.key}`);
  }
  registry.set(provider.key, provider);
}

/** @returns {string[]} Registered platform names, without contacting any shop. */
export function providers(): string[] {
  return [...registry.keys()];
}

/**
 * @param name - Platform key to look up.
 * @returns {boolean} Whether the platform is registered.
 */
export function has(name: string): boolean {
  return registry.has(name);
}

/** @returns {readonly ProviderInfo[]} Operations supported by each registered platform. */
export function describeProviders(): readonly ProviderInfo[] {
  return Array.from(registry, ([name, provider]) => ({
    name,
    capabilities: { ...provider.capabilities },
  }));
}

/**
 * Binds a platform to a shop. No request is made until you read the catalog.
 * @param provider - Platform key from providers().
 * @param config - Shop URL and optional request timeout.
 * @returns {ShopProvider} A reader bound to this shop.
 */
export function create(provider: string, config: ShopConfig): ShopProvider {
  const Provider = registry.get(provider);
  if (!Provider) throw new UnknownProviderError(provider);
  const { timeout } = config;
  if (
    timeout !== undefined &&
    (!Number.isInteger(timeout) || timeout < 1 || timeout > 2_147_483_647)
  ) {
    throw new ShopInputError("timeout must be an integer from 1 to 2147483647 milliseconds");
  }
  return new Provider({ url: shopUrl(config.url).href, timeout });
}

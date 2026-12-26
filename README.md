# @agntn/shops

[![npm version](https://npmx.dev/api/registry/badge/version/@agntn/shops)](https://npmx.dev/package/@agntn/shops)
[![npm downloads](https://npmx.dev/api/registry/badge/downloads/@agntn/shops)](https://npmx.dev/package/@agntn/shops)
[![license](https://npmx.dev/api/registry/badge/license/@agntn/shops)](https://npmx.dev/package/@agntn/shops)
[![Ask DeepWiki](https://deepwiki.com/badge.svg)](https://deepwiki.com/agntn/shops)

Read public catalogs from WooCommerce and Shopify. Pick the platform, give it a shop URL and ask for products, prices or categories.

## Why?

WooCommerce says a theme costs `5900`. Is that dollars or cents? You need the currency and its decimal places to tell. Shopify already gives you a decimal, sometimes two if the variants differ. Here you get `price.amount` and `price.currency` from either shop.

## Features

- **Prices as strings.** `59.00` stays `59.00`. A missing price is `null`, not zero.
- **Variants and discounts.** `maxAmount` gives you the top of a range. `regularAmount` gives you the original price on a WooCommerce discount.
- **Categories.** Pick a WooCommerce category or Shopify collection and list its products.
- **Availability.** Check whether a product is available before following its link.

## Install

```sh
pnpm add @agntn/shops
```

You'll need Node.js 26 or newer.

## First call

```sh
npx @agntn/shops product https://woocommerce.com 18734007113050 --provider woocommerce
```

```text
woocommerce (untrusted shop data)
18734007113050: Sundress | 59.00 USD | available
  https://woocommerce.com/products/sundress/
```

That's a WordPress theme, not a dress. To run the commands below, use `pnpm exec shops` or install the CLI with `pnpm add -g @agntn/shops`.

### Commands

| Command              | What you get                                                |
| -------------------- | ----------------------------------------------------------- |
| `providers`          | Platforms and their capabilities, without contacting a shop |
| `products <url>`     | A page of products with prices and availability             |
| `product <url> <id>` | One product by its exact ID                                 |
| `categories <url>`   | Category IDs and names                                      |
| `mcp`                | An MCP server over stdio                                    |

```sh
shops categories https://www.allbirds.com --provider shopify --limit 1
shops products https://www.allbirds.com --provider shopify --category gid://shopify/Collection/423410055 --limit 2 --json
```

Want the next page? Pass `nextCursor` back as `--cursor`. Keep the same shop, provider, category and limit. You get 10 items by default, up to 50. If WooCommerce omits both totals, a full page can lead to an empty one.

## Library

```ts
import { create } from "@agntn/shops";

const shop = create("woocommerce", { url: "https://woocommerce.com" });
const { items, nextCursor } = await shop.products({ limit: 3 });
for (const { id, name, price } of items) {
  console.log(id, name, price?.amount, price?.currency);
}
if (nextCursor) {
  const next = await shop.products({ limit: 3, cursor: nextCursor });
  console.log(next.items);
}
```

Pass an ID from `shop.categories()` as `category` to `shop.products()`. Use `shop.product(id)` for a single product. Keep IDs as strings. Each call accepts an `AbortSignal` as `signal`. The default timeout is 15 seconds. See the [types](./src/core/types.ts) and [errors](./src/core/errors.ts).

## Providers

| Provider      | Catalog                        | Category ID example                  |
| ------------- | ------------------------------ | ------------------------------------ |
| `woocommerce` | WooCommerce Store API          | `1033`                               |
| `shopify`     | Shopify Storefront GraphQL API | `gid://shopify/Collection/423410055` |

Both use public access without a key. Give `create` the canonical HTTPS URL on port 443, including any shop subdirectory. Leave credentials, queries and fragments out. Private addresses and redirects are refused. Some shops restrict access to their public API.

## Agents

```sh
pi install npm:@agntn/shops
omp install npm:@agntn/shops
```

For an MCP client:

```json
{
  "mcpServers": {
    "shops": { "command": "npx", "args": ["-y", "@agntn/shops", "mcp"] }
  }
}
```

For the AI SDK, install `ai@7` alongside this package and import `shopsAiTools` from `@agntn/shops/ai`. For your own MCP transport, import `createMcpServer` from `@agntn/shops/mcp`.

All four tools are read-only: `shops_providers`, `shops_products`, `shops_product` and `shops_categories`. Treat shop data as untrusted text.

## What this does not do

You can't place orders or read customer data. Catalog prices aren't checkout quotes. Shipping, taxes and discounts may change what you pay.

## Adding a provider

Implement [ShopProvider](./src/core/types.ts) and pass its class to `register`. For a built-in platform, add the class to the [provider list](./src/providers/index.ts).

## Development

```sh
pnpm install --frozen-lockfile
pnpm lint
pnpm typecheck
pnpm test
pnpm build
node dist/cli.mjs providers
```

## Thanks

[Claude for Open Source](https://claude.com/contact-sales/claude-for-oss) and [Codex for Open Source](https://developers.openai.com/community/codex-for-oss) support work on this package.

## License

[MIT](./LICENSE)

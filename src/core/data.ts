import { InvalidResponseError, ShopInputError } from "./errors.ts";
import type { ListOptions } from "./types.ts";

export function record(value: unknown): Readonly<Record<string, unknown>> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new InvalidResponseError("Expected an object in the shop response");
  }
  return value as Readonly<Record<string, unknown>>;
}

export function array(value: unknown): readonly unknown[] {
  if (!Array.isArray(value)) throw new InvalidResponseError("Expected a list in the shop response");
  return value;
}

export function string(value: unknown): string {
  if (typeof value !== "string")
    throw new InvalidResponseError("Expected text in the shop response");
  return value;
}

export function integer(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw new InvalidResponseError("Expected a non-negative integer in the shop response");
  }
  return value;
}

export function boolean(value: unknown): boolean {
  if (typeof value !== "boolean")
    throw new InvalidResponseError("Expected a boolean in the shop response");
  return value;
}

export function webUrl(value: unknown): string {
  const url = URL.parse(string(value));
  if (!url || !["http:", "https:"].includes(url.protocol) || url.username || url.password) {
    throw new InvalidResponseError("Invalid web link in the shop response");
  }
  return url.href;
}

export function decimal(value: unknown): string {
  const amount = string(value);
  if (!/^\d+(?:\.\d+)?$/u.test(amount)) throw new InvalidResponseError("Invalid price amount");
  return amount;
}

export function currency(value: unknown): string {
  const code = string(value);
  if (!/^[A-Z]{3}$/u.test(code)) throw new InvalidResponseError("Invalid currency code");
  return code;
}

export function pageSize(options: ListOptions): number {
  const { limit = 10, cursor } = options;
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
    throw new ShopInputError("limit must be an integer from 1 to 50");
  }
  if (cursor !== undefined && (typeof cursor !== "string" || !cursor || cursor.length > 2048)) {
    throw new ShopInputError("Pass a cursor from the previous page");
  }
  return limit;
}

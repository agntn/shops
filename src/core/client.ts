import type { Agent } from "undici";
import { version } from "../version.ts";
import {
  InvalidResponseError,
  ShopError,
  ShopInputError,
  TransportError,
  responseError,
} from "./errors.ts";
import { publicLookup } from "./network.ts";
import type { ShopConfig } from "./types.ts";

const MAX_BYTES = 8 * 1024 * 1024;
let agent: Agent | undefined;

interface RequestOptions {
  readonly query?: Readonly<Record<string, string | number>>;
  readonly body?: unknown;
  readonly signal?: AbortSignal;
}

interface Reply {
  readonly data: unknown;
  readonly headers: Pick<Headers, "get">;
}

interface JsonResponse {
  readonly headers: Pick<Headers, "get">;
  readonly body: {
    readonly [Symbol.asyncIterator]: () => AsyncIterator<Uint8Array>;
    readonly cancel: () => Promise<void>;
  } | null;
}

async function readJson({ body, headers }: JsonResponse): Promise<unknown> {
  const type = headers.get("content-type") ?? "";
  if (!body || !/^application\/(?:[\w.+-]+\+)?json\s*(?:;|$)/iu.test(type)) {
    await body?.cancel();
    throw new InvalidResponseError("Expected JSON. Check the shop URL and provider.");
  }
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = "";
  for await (const chunk of body) {
    bytes += chunk.byteLength;
    if (bytes > MAX_BYTES)
      throw new InvalidResponseError("Response exceeds 8 MiB. Request a smaller page.");
    text += decoder.decode(chunk, { stream: true });
  }
  try {
    return JSON.parse(text + decoder.decode()) as unknown;
  } catch {
    throw new InvalidResponseError("The shop returned invalid JSON");
  }
}

async function request(
  url: URL,
  options: { readonly provider: string; readonly signal: AbortSignal; readonly body?: unknown },
): Promise<Reply> {
  const { provider, signal, body } = options;
  // Bun's built-in fetch and its bare 'undici' shim ignore dispatcher.lookup.
  const http = await import("undici/index.js");
  const send = process.versions.bun ? http.fetch : fetch;
  const headers: Record<string, string> = {
    accept: "application/json",
    "user-agent": `@agntn/shops/${version}`,
  };
  if (body !== undefined) headers["content-type"] = "application/json";
  const init = {
    headers,
    method: body === undefined ? "GET" : "POST",
    body: JSON.stringify(body),
    dispatcher: (agent ??= new http.Agent({ connect: { lookup: publicLookup }, connections: 4 })),
    redirect: "manual" as const,
    signal,
  };
  signal.throwIfAborted();
  const response = await send(url, init);
  if (!response.ok) {
    await response.body?.cancel();
    throw responseError(provider, response);
  }
  return { data: await readJson(response), headers: response.headers };
}

function transportError(error: unknown, provider: string): ShopError {
  if (error instanceof ShopError) return error;
  if (error instanceof Error && error.cause instanceof ShopInputError) return error.cause;
  return new TransportError(`${provider}: could not read the shop response`);
}

export function createClient(config: ShopConfig, provider: string) {
  return async (path: string, options: RequestOptions = {}): Promise<Reply> => {
    const { query, signal, body } = options;
    signal?.throwIfAborted();
    const url = new URL(path, config.url);
    if (query) {
      for (const [key, value] of Object.entries(query)) url.searchParams.set(key, String(value));
    }
    const deadline = AbortSignal.timeout(config.timeout ?? 15_000);
    const combined = signal ? AbortSignal.any([signal, deadline]) : deadline;
    try {
      return await request(url, { provider, signal: combined, body });
    } catch (error) {
      combined.throwIfAborted();
      throw transportError(error, provider);
    }
  };
}

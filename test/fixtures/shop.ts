import { vi } from "vite-plus/test";

interface RequestFields {
  readonly method: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body?: string;
}

/**
 * Capture the actual request and answer it with a shop payload.
 * @param data - JSON from the shop.
 * @param init - Response status and pagination headers.
 * @returns {Request[]} Requests in the order they were sent.
 */
export function respond(
  data: unknown,
  init?: { readonly headers?: Readonly<Record<string, string>>; readonly status?: number },
): Request[] {
  const requests: Request[] = [];
  vi.stubGlobal("fetch", (input: URL, options: RequestFields) => {
    requests.push(new Request(input, options));
    return Promise.resolve(Response.json(data, init));
  });
  return requests;
}

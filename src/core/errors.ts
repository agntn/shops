/** Shop failures do not include the request URL, response body or transport diagnostics. */
export class ShopError extends Error {
  constructor(message: string) {
    super(message);
    this.name = new.target.name;
  }
}

export class ShopInputError extends ShopError {}

export class UnknownProviderError extends ShopInputError {
  constructor(provider: string) {
    super(`Unknown shop provider: ${provider}`);
  }
}

export class InvalidResponseError extends ShopError {
  constructor(message = "Unexpected shop API response") {
    super(message);
  }
}

/** No HTTP response arrived, or the connection closed while reading it. */
export class TransportError extends ShopError {}

export class HTTPError extends ShopError {
  readonly statusCode: number;
  readonly provider: string;

  constructor(provider: string, statusCode: number) {
    const hint =
      statusCode >= 300 && statusCode < 400
        ? ". Use the canonical shop URL instead of a redirect"
        : "";
    super(`${provider}: HTTP ${statusCode}${hint}`);
    this.statusCode = statusCode;
    this.provider = provider;
  }
}

export class AuthError extends HTTPError {}
export class PaymentError extends HTTPError {}

export class NotFoundError extends HTTPError {
  constructor(provider: string) {
    super(provider, 404);
  }
}

export class RateLimitError extends HTTPError {
  readonly retryAfter: string | null;

  constructor(provider: string, retryAfter: string | null) {
    super(provider, 429);
    this.retryAfter = retryAfter;
  }
}

export function responseError(
  provider: string,
  response: { readonly status: number; readonly headers: Pick<Headers, "get"> },
): HTTPError {
  const { status } = response;
  if (status === 401) return new AuthError(provider, status);
  if (status === 402 || status === 403) return new PaymentError(provider, status);
  if (status === 404) return new NotFoundError(provider);
  if (status === 429) return new RateLimitError(provider, response.headers.get("retry-after"));
  return new HTTPError(provider, status);
}

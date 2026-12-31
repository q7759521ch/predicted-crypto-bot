// Minimal predicted.gg HTTP client. Paper trading only: the venue holds
// simulated USD, routes nothing to a real exchange, and signs every order
// receipt. The API key comes from the environment and is never logged.

export interface Account {
  equity?: string;
  cash?: string;
  buying_power?: string;
  [key: string]: unknown;
}

export interface Position {
  symbol: string;
  qty: string;
  avg_cost?: string;
  [key: string]: unknown;
}

export interface OrderRequest {
  client_order_id: string;
  symbol: string;
  asset_class: "crypto";
  side: "buy" | "sell";
  qty: string;
  type: "market" | "limit";
  limit_price?: string;
  time_in_force: "gtc" | "day";
  position_effect?: "open" | "close";
}

export class VenueError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export class Venue {
  private apiKey: string;
  private base: string;
  constructor(apiKey: string, base = process.env.PREDICTED_API_URL ?? "https://predicted.gg") {
    this.apiKey = apiKey;
    this.base = base;
  }

  private async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await fetch(`${this.base}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${this.apiKey}`,
        "content-type": "application/json",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    let parsed: unknown = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = { raw: text };
    }
    if (!res.ok) {
      const err = parsed as { code?: string; message?: string } | null;
      throw new VenueError(res.status, err?.code ?? "http_error", err?.message ?? text.slice(0, 200));
    }
    return parsed as T;
  }

  account(): Promise<Account> {
    return this.call("GET", "/v1/account");
  }

  async positions(): Promise<Position[]> {
    const data = await this.call<{ positions?: Position[] } | Position[]>("GET", "/v1/positions");
    return Array.isArray(data) ? data : (data.positions ?? []);
  }

  placeOrder(order: OrderRequest): Promise<{ order: Record<string, unknown>; receipt: Record<string, unknown> }> {
    return this.call("POST", "/v1/orders", order);
  }

  status(): Promise<Record<string, unknown>> {
    return this.call("GET", "/v1/status");
  }
}

export function requireApiKey(): string {
  const key = process.env.CT_API_KEY;
  if (!key) throw new Error("CT_API_KEY is not set (predicted.gg agent key, never commit it)");
  return key;
}

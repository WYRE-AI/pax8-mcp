import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  getClient,
  getCredentials,
  runWithCredentials,
  Pax8Client,
  PAX8_DEFAULT_AUDIENCE,
  PAX8_DEFAULT_TOKEN_URL,
} from '../utils/client.js';
import { Pax8ApiError } from '../utils/errors.js';

const ENV_KEYS = ['PAX8_CLIENT_ID', 'PAX8_CLIENT_SECRET'] as const;
const saved: Record<string, string | undefined> = {};

beforeEach(() => {
  for (const key of ENV_KEYS) {
    saved[key] = process.env[key];
    delete process.env[key];
  }
});

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
});

describe('getCredentials', () => {
  it('returns null when nothing is configured', () => {
    expect(getCredentials()).toBeNull();
  });

  it('returns null when only one credential is set', () => {
    process.env.PAX8_CLIENT_ID = 'client-1';
    expect(getCredentials()).toBeNull();
  });

  it('returns both credentials when configured via env', () => {
    process.env.PAX8_CLIENT_ID = 'client-1';
    process.env.PAX8_CLIENT_SECRET = 'secret-1';
    expect(getCredentials()).toEqual({
      clientId: 'client-1',
      clientSecret: 'secret-1',
    });
  });
});

describe('request-scoped credentials (AsyncLocalStorage)', () => {
  it('prefers ALS-scoped creds over process.env', () => {
    process.env.PAX8_CLIENT_ID = 'env-client';
    process.env.PAX8_CLIENT_SECRET = 'env-secret';

    runWithCredentials(
      { clientId: 'scoped-client', clientSecret: 'scoped-secret' },
      () => {
        expect(getCredentials()).toEqual({
          clientId: 'scoped-client',
          clientSecret: 'scoped-secret',
        });
      }
    );

    // scope must not leak out
    expect(getCredentials()).toEqual({
      clientId: 'env-client',
      clientSecret: 'env-secret',
    });
  });

  it('returns null for partial scoped creds (missing clientSecret)', () => {
    process.env.PAX8_CLIENT_ID = 'env-client';
    process.env.PAX8_CLIENT_SECRET = 'env-secret';
    const partial = { clientId: 'scoped-client' } as {
      clientId: string;
      clientSecret: string;
    };
    runWithCredentials(partial, () => {
      // The guard requires BOTH fields; partial should fall through to env
      expect(getCredentials()?.clientId).toBe('env-client');
    });
  });

  it("does not contaminate a concurrent request with another tenant's credentials", async () => {
    const results: Array<{ clientId: string; clientSecret: string } | null> =
      [];

    await Promise.all([
      runWithCredentials(
        { clientId: 'tenant-a', clientSecret: 'tenant-a-secret' },
        async () => {
          await new Promise((r) => setTimeout(r, 10));
          results.push(getCredentials());
        }
      ),
      runWithCredentials(
        { clientId: 'tenant-b', clientSecret: 'tenant-b-secret' },
        async () => {
          await new Promise((r) => setTimeout(r, 5));
          results.push(getCredentials());
        }
      ),
    ]);

    // Both reads must resolve to their own tenant's creds with no
    // cross-contamination — this is the test that would have failed under
    // the old process.env-mutation pattern and passes under ALS.
    expect(results).toHaveLength(2);
    const a = results.find((r) => r?.clientId === 'tenant-a');
    const b = results.find((r) => r?.clientId === 'tenant-b');
    expect(a).toEqual({ clientId: 'tenant-a', clientSecret: 'tenant-a-secret' });
    expect(b).toEqual({ clientId: 'tenant-b', clientSecret: 'tenant-b-secret' });
  });
});

describe('getClient', () => {
  it('throws a clear error when credentials are missing', () => {
    expect(() => getClient()).toThrow(
      /PAX8_CLIENT_ID and PAX8_CLIENT_SECRET/
    );
  });

  it('builds a client from env credentials', () => {
    process.env.PAX8_CLIENT_ID = 'client-1';
    process.env.PAX8_CLIENT_SECRET = 'secret-1';

    const client = getClient();

    expect(client).toBeInstanceOf(Pax8Client);
  });

  it('builds a fresh client per call — no shared singleton across calls', () => {
    process.env.PAX8_CLIENT_ID = 'client-1';
    process.env.PAX8_CLIENT_SECRET = 'secret-1';

    const first = getClient();
    const second = getClient();

    expect(second).not.toBe(first);
  });

  it('builds each concurrent request its own client from its own scoped credentials', () => {
    const clientA = runWithCredentials(
      { clientId: 'tenant-a', clientSecret: 'tenant-a-secret' },
      () => getClient()
    );
    const clientB = runWithCredentials(
      { clientId: 'tenant-b', clientSecret: 'tenant-b-secret' },
      () => getClient()
    );

    expect(clientA).not.toBe(clientB);
    expect(clientA).toBeInstanceOf(Pax8Client);
    expect(clientB).toBeInstanceOf(Pax8Client);
  });
});

describe('authenticate', () => {
  const savedFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = savedFetch;
    delete process.env.PAX8_TOKEN_URL;
    delete process.env.PAX8_AUDIENCE;
  });

  it('posts client credentials to the documented partner token endpoint', async () => {
    const seen: { url?: string; body?: string } = {};
    globalThis.fetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      seen.url = String(input);
      seen.body = String(init?.body ?? '');
      return new Response(
        JSON.stringify({ access_token: 'token-value-not-logged', expires_in: 3600, token_type: 'Bearer' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    const client = new Pax8Client({ clientId: 'client-1', clientSecret: 'secret-1' });
    await client.authenticate();

    expect(seen.url).toBe(PAX8_DEFAULT_TOKEN_URL);
    expect(JSON.parse(seen.body ?? '{}')).toEqual({
      client_id: 'client-1',
      client_secret: 'secret-1',
      audience: PAX8_DEFAULT_AUDIENCE,
      grant_type: 'client_credentials',
    });
  });

  it('redacts echoed secrets from an auth failure', async () => {
    globalThis.fetch = vi.fn(async () => {
      return new Response(
        JSON.stringify({ error: 'access_denied', client_secret: 'secret-1', access_token: 'leaked' }),
        { status: 401, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    const client = new Pax8Client({ clientId: 'client-1', clientSecret: 'secret-1' });
    await expect(client.authenticate()).rejects.toBeInstanceOf(Pax8ApiError);
    try {
      await client.authenticate();
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      expect(message).not.toContain('secret-1');
      expect(message).not.toContain('leaked');
      expect(message).toContain('auth');
    }
  });

  it('keeps a definitive 4xx status when reading the error body fails', async () => {
    globalThis.fetch = vi.fn(async (input: string | URL | Request) => {
      if (String(input).includes('token')) {
        return new Response(
          JSON.stringify({ access_token: 't', expires_in: 3600, token_type: 'Bearer' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      const response = new Response('', { status: 422, headers: { 'retry-after': '3' } });
      vi.spyOn(response, 'text').mockRejectedValue(new DOMException('The operation was aborted due to timeout', 'TimeoutError'));
      return response;
    }) as typeof fetch;

    const client = new Pax8Client({ clientId: 'client-1', clientSecret: 'secret-1' });
    const error = await client.put('subscriptions/x', { quantity: 2 }, 'v1', undefined, 30_000).catch((e) => e);
    expect(error).toBeInstanceOf(Pax8ApiError);
    expect((error as Pax8ApiError).status).toBe(422);
    expect((error as Pax8ApiError).retryAfter).toBe('3');
  });
});

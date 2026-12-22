import { decryptJson, encryptJson } from "./crypto";

/**
 * Storage-agnostic interface for encrypted upstream credentials.
 * Backed by Cloudflare KV today (`EncryptedKvTokenStore`); can be swapped for
 * Postgres, Redis, or D1 in container-hosted connectors without changing tools.
 */
export interface TokenStore {
  get<T>(key: string): Promise<T | null>;
  put<T>(key: string, value: T, options?: { expirationTtl?: number }): Promise<void>;
  delete(key: string): Promise<void>;
}

export class EncryptedKvTokenStore implements TokenStore {
  constructor(
    private readonly kv: KVNamespace,
    private readonly encryptionKey: string,
    private readonly keyPrefix: string
  ) {}

  private fullKey(key: string): string {
    return `${this.keyPrefix}${key}`;
  }

  async get<T>(key: string): Promise<T | null> {
    const encrypted = await this.kv.get(this.fullKey(key));
    if (!encrypted) {
      return null;
    }
    return decryptJson<T>(this.encryptionKey, encrypted);
  }

  async put<T>(key: string, value: T, options?: { expirationTtl?: number }): Promise<void> {
    const encrypted = await encryptJson(this.encryptionKey, value);
    await this.kv.put(
      this.fullKey(key),
      encrypted,
      options?.expirationTtl ? { expirationTtl: options.expirationTtl } : undefined
    );
  }

  async delete(key: string): Promise<void> {
    await this.kv.delete(this.fullKey(key));
  }
}

export class ReauthRequiredError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ReauthRequiredError";
  }
}

import { Injectable } from '@nestjs/common';

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const MAX_MEMORY_CACHE_ENTRIES = 10_000;

@Injectable()
export class InMemoryCacheService {
  private readonly store = new Map<string, CacheEntry<unknown>>();

  private pruneIfNeeded(): void {
    if (this.store.size < 5000) return;
    const now = Date.now();
    for (const [k, entry] of this.store.entries()) {
      if (now > entry.expiresAt) {
        this.store.delete(k);
      }
    }
    while (this.store.size >= MAX_MEMORY_CACHE_ENTRIES) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey === undefined) break;
      this.store.delete(oldestKey);
    }
  }

  get<T>(key: string): T | null {
    const hit = this.store.get(key);
    if (!hit) return null;
    if (Date.now() > hit.expiresAt) {
      this.store.delete(key);
      return null;
    }
    return hit.value as T;
  }

  set<T>(key: string, value: T, ttlMs = 60_000): void {
    this.pruneIfNeeded();
    this.store.set(key, { value, expiresAt: Date.now() + ttlMs });
  }

  invalidate(key: string): void {
    this.store.delete(key);
  }
}

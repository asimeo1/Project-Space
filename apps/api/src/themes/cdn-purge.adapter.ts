export interface CdnPurgeEvent {
  id: string;
  surrogateKeys: readonly string[];
  reason: string;
  actorUserId: string | null;
  providerMode: "local_noop_recorder" | "external_cdn_future";
  triggeredAt: string;
  browserCacheLimitationNote: string;
}

export interface CdnPurgeAdapter {
  purgeSurrogateKeys(params: {
    surrogateKeys: readonly string[];
    reason: string;
    actorUserId?: string | null;
  }): Promise<CdnPurgeEvent>;
  getRecentPurges(limit?: number): readonly CdnPurgeEvent[];
}

/**
 * Local/CI CDN purge abstraction recording surrogate-key invalidations.
 * Explicitly documents that CDN purging invalidates edge caches only and CANNOT
 * remotely evict assets already stored inside an end-user's browser disk cache.
 */
export class LocalCdnPurgeAdapter implements CdnPurgeAdapter {
  private readonly events: CdnPurgeEvent[] = [];

  async purgeSurrogateKeys(params: {
    surrogateKeys: readonly string[];
    reason: string;
    actorUserId?: string | null;
  }): Promise<CdnPurgeEvent> {
    const evt: CdnPurgeEvent = {
      id: `purge_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      surrogateKeys: [...new Set(params.surrogateKeys)],
      reason: params.reason,
      actorUserId: params.actorUserId ?? null,
      providerMode: "local_noop_recorder",
      triggeredAt: new Date().toISOString(),
      browserCacheLimitationNote:
        "Edge/CDN surrogate-key purge invalidates CDN caches only; end-user browser disk caches cannot be remotely purged, so revocable assets use short revalidated Cache-Control plus active manifest rotation.",
    };
    this.events.unshift(evt);
    if (this.events.length > 100) {
      this.events.length = 100;
    }
    return evt;
  }

  getRecentPurges(limit = 25): readonly CdnPurgeEvent[] {
    return this.events.slice(0, Math.max(1, Math.min(limit, 100)));
  }
}

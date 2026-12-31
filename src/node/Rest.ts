import type {
  EncodedTrackPayload,
  HealthResponse,
  LoadTrackResponse,
  LyricsOptions,
  MixLayer,
  NodeInfo,
  NodeStats,
  PlayerApiState,
  PlayerPatchBody,
  SessionPatchBody,
  SessionPatchResponse,
  SponsorBlockSegment,
  SponsorBlockState,
  WaveMuxErrorResponse,
} from "../types/protocol.js";

export type RouteLike = `/${string}`;

export interface RestOptions {
  baseUrl: string;
  password: string;
  timeoutMs?: number;
}

export class WaveMuxHttpError extends Error {
  public readonly status: number;
  public readonly path: string;
  public readonly body: WaveMuxErrorResponse | string | null;

  constructor(
    status: number,
    path: string,
    message: string,
    body: WaveMuxErrorResponse | string | null = null,
  ) {
    super(message);
    this.name = "WaveMuxHttpError";
    this.status = status;
    this.path = path;
    this.body = body;
  }
}

export class Rest {
  public readonly baseUrl: string;
  private readonly password: string;
  private readonly timeoutMs: number;
  private sessionId: string | null = null;
  private userId: string | null = null;

  constructor(options: RestOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
    this.password = options.password;
    this.timeoutMs = options.timeoutMs ?? 15_000;
  }

  public getSessionId(): string | null {
    return this.sessionId;
  }

  public setSessionId(sessionId: string | null): void {
    this.sessionId = sessionId;
  }

  public setUserId(userId: string | null): void {
    this.userId = userId;
  }

  private requireSessionId(): string {
    if (!this.sessionId) {
      throw new Error("WaveMux session is not ready yet (missing sessionId).");
    }
    return this.sessionId;
  }

  private buildHeaders(hasBody: boolean): Record<string, string> {
    const headers: Record<string, string> = {
      Authorization: this.password,
      Accept: "application/json, text/plain;q=0.9",
    };
    if (this.userId) {
      headers["User-Id"] = this.userId;
    }
    if (hasBody) {
      headers["Content-Type"] = "application/json";
    }
    return headers;
  }

  public async request<T>(
    method: "GET" | "POST" | "PATCH" | "DELETE",
    path: RouteLike,
    body?: unknown,
    authenticated = true,
  ): Promise<T> {
    const hasBody = body !== undefined;
    const headers = authenticated
      ? this.buildHeaders(hasBody)
      : hasBody
        ? { "Content-Type": "application/json" }
        : {};

    const response = await globalThis.fetch(this.baseUrl + path, {
      method,
      headers,
      body: hasBody ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(this.timeoutMs),
    });

    if (response.status === 204) {
      return undefined as T;
    }

    const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
    const isJson = contentType.includes("application/json");
    const text = await response.text();
    const parsed: unknown =
      isJson && text.length > 0 ? JSON.parse(text) : text.length > 0 ? text : undefined;

    if (!response.ok) {
      const errorObj =
        parsed && typeof parsed === "object"
          ? (parsed as WaveMuxErrorResponse)
          : null;
      const message =
        errorObj?.message ||
        (typeof parsed === "string" && parsed) ||
        `WaveMux ${method} ${path} failed with HTTP ${response.status}`;
      throw new WaveMuxHttpError(
        response.status,
        path,
        message,
        errorObj ?? (typeof parsed === "string" ? parsed : null),
      );
    }

    return parsed as T;
  }

  public get<T>(path: RouteLike, authenticated = true): Promise<T> {
    return this.request<T>("GET", path, undefined, authenticated);
  }

  public post<T>(path: RouteLike, body?: unknown): Promise<T> {
    return this.request<T>("POST", path, body);
  }

  public patch<T>(path: RouteLike, body: unknown): Promise<T> {
    return this.request<T>("PATCH", path, body);
  }

  public delete<T = void>(path: RouteLike): Promise<T> {
    return this.request<T>("DELETE", path);
  }

  public getHealth(): Promise<HealthResponse> {
    return this.get<HealthResponse>("/health", false);
  }

  public getVersion(): Promise<string> {
    return this.get<string>("/version");
  }

  public getInfo(): Promise<NodeInfo> {
    return this.get<NodeInfo>("/v4/info");
  }

  public getStats(): Promise<NodeStats> {
    return this.get<NodeStats>("/v4/stats");
  }

  public getSourceHealth(): Promise<Record<string, unknown>> {
    return this.get<Record<string, unknown>>("/v4/sources/health");
  }

  public loadTracks(identifier: string): Promise<LoadTrackResponse> {
    return this.get<LoadTrackResponse>(
      `/v4/loadtracks?identifier=${encodeURIComponent(identifier)}`,
    );
  }

  public decodeTrack(encodedTrack: string): Promise<EncodedTrackPayload> {
    return this.get<EncodedTrackPayload>(
      `/v4/decodetrack?encodedTrack=${encodeURIComponent(encodedTrack)}`,
    );
  }

  public decodeTracks(encodedTracks: string[]): Promise<EncodedTrackPayload[]> {
    return this.post<EncodedTrackPayload[]>("/v4/decodetracks", encodedTracks);
  }

  public encodeTrack(track: Record<string, unknown>): Promise<string> {
    return this.post<string>("/v4/encodetrack", track);
  }

  public encodeTracks(tracks: Record<string, unknown>[]): Promise<string[]> {
    return this.post<string[]>("/v4/encodetracks", tracks);
  }

  public loadLyrics(options: LyricsOptions): Promise<Record<string, unknown>> {
    const params = new URLSearchParams({ encodedTrack: options.encodedTrack });
    if (options.lang) params.set("lang", options.lang);
    if (options.source) params.set("source", options.source);
    if (options.type) params.set("type", options.type);
    return this.get<Record<string, unknown>>(`/v4/loadlyrics?${params}`);
  }

  public loadChapters(encodedTrack: string): Promise<Record<string, unknown>> {
    return this.get<Record<string, unknown>>(
      `/v4/loadchapters?encodedTrack=${encodeURIComponent(encodedTrack)}`,
    );
  }

  public updateSession(body: SessionPatchBody): Promise<SessionPatchResponse> {
    const sessionId = this.requireSessionId();
    const safeTimeout =
      body.timeout !== undefined
        ? Math.min(2_147_483, Math.max(0, Math.floor(body.timeout)))
        : undefined;
    return this.patch<SessionPatchResponse>(`/v4/sessions/${sessionId}`, {
      ...(body.resuming !== undefined ? { resuming: body.resuming } : {}),
      ...(safeTimeout !== undefined ? { timeout: safeTimeout } : {}),
    });
  }

  public getPlayers(): Promise<PlayerApiState[]> {
    const sessionId = this.requireSessionId();
    return this.get<PlayerApiState[]>(`/v4/sessions/${sessionId}/players`);
  }

  public getPlayer(guildId: string): Promise<PlayerApiState> {
    const sessionId = this.requireSessionId();
    return this.get<PlayerApiState>(
      `/v4/sessions/${sessionId}/players/${guildId}`,
    );
  }

  public updatePlayer(
    guildId: string,
    body: PlayerPatchBody,
    noReplace = false,
  ): Promise<PlayerApiState> {
    const sessionId = this.requireSessionId();
    const query = noReplace ? "?noReplace=true" : "";
    return this.patch<PlayerApiState>(
      `/v4/sessions/${sessionId}/players/${guildId}${query}`,
      body,
    );
  }

  public destroyPlayer(guildId: string): Promise<void> {
    const sessionId = this.requireSessionId();
    return this.delete<void>(`/v4/sessions/${sessionId}/players/${guildId}`);
  }

  public getMixes(guildId: string): Promise<MixLayer[]> {
    const sessionId = this.requireSessionId();
    return this.get<MixLayer[]>(
      `/v4/sessions/${sessionId}/players/${guildId}/mix`,
    );
  }

  public addMix(
    guildId: string,
    track: { encoded?: string; identifier?: string },
    volume?: number,
  ): Promise<MixLayer> {
    const sessionId = this.requireSessionId();
    return this.post<MixLayer>(
      `/v4/sessions/${sessionId}/players/${guildId}/mix`,
      { track, ...(volume !== undefined ? { volume } : {}) },
    );
  }

  public updateMix(
    guildId: string,
    mixId: string,
    volume: number,
  ): Promise<void> {
    const sessionId = this.requireSessionId();
    return this.patch<void>(
      `/v4/sessions/${sessionId}/players/${guildId}/mix/${encodeURIComponent(mixId)}`,
      { volume },
    );
  }

  public removeMix(guildId: string, mixId: string): Promise<void> {
    const sessionId = this.requireSessionId();
    return this.delete<void>(
      `/v4/sessions/${sessionId}/players/${guildId}/mix/${encodeURIComponent(mixId)}`,
    );
  }

  public getSponsorBlock(guildId: string): Promise<SponsorBlockState> {
    const sessionId = this.requireSessionId();
    return this.get<SponsorBlockState>(
      `/v4/sessions/${sessionId}/players/${guildId}/sponsorblock`,
    );
  }

  public updateSponsorBlock(
    guildId: string,
    body: { enabled?: boolean; categories?: string[] },
  ): Promise<SponsorBlockState> {
    const sessionId = this.requireSessionId();
    return this.patch<SponsorBlockState>(
      `/v4/sessions/${sessionId}/players/${guildId}/sponsorblock`,
      body,
    );
  }

  public setSponsorBlockSegments(
    guildId: string,
    segments: SponsorBlockSegment[],
  ): Promise<SponsorBlockState> {
    const sessionId = this.requireSessionId();
    return this.post<SponsorBlockState>(
      `/v4/sessions/${sessionId}/players/${guildId}/sponsorblock`,
      { segments },
    );
  }

  public clearSponsorBlock(guildId: string): Promise<void> {
    const sessionId = this.requireSessionId();
    return this.delete<void>(
      `/v4/sessions/${sessionId}/players/${guildId}/sponsorblock`,
    );
  }

  public subscribeLyrics(
    guildId: string,
    skipTrackSource = false,
  ): Promise<void> {
    const sessionId = this.requireSessionId();
    const query = skipTrackSource ? "?skipTrackSource=true" : "";
    return this.post<void>(
      `/v4/sessions/${sessionId}/players/${guildId}/lyrics/subscribe${query}`,
    );
  }

  public unsubscribeLyrics(guildId: string): Promise<void> {
    const sessionId = this.requireSessionId();
    return this.delete<void>(
      `/v4/sessions/${sessionId}/players/${guildId}/lyrics/subscribe`,
    );
  }
}

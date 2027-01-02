import type {
  GatewayVoiceServerData,
  GatewayVoiceStateData,
  VoiceCredentialsPayload,
} from "../types/protocol.js";
import type { Player } from "./Player.js";

export function normalizeVoiceEndpoint(endpoint: string): string {
  const trimmed = endpoint.trim();
  if (trimmed.startsWith("wss://") || trimmed.startsWith("ws://")) {
    return trimmed;
  }
  if (trimmed.startsWith("https://")) {
    return `wss://${trimmed.slice("https://".length)}`;
  }
  if (trimmed.startsWith("http://")) {
    return `ws://${trimmed.slice("http://".length)}`;
  }
  return `wss://${trimmed}`;
}

export class VoiceConnection {
  public readonly player: Player;
  public sessionId: string | null = null;
  public connectionId: string | null = null;
  public endpoint: string | null = null;
  public token: string | null = null;
  public channelId: string | null = null;
  public room: string | null = null;
  public fluxerVoice: boolean | null = null;
  public p2p: boolean | null = null;
  public selfMute = false;
  public selfDeaf = true;

  private lastSentKey: string | null = null;

  constructor(player: Player) {
    this.player = player;
  }

  public isReady(): boolean {
    return Boolean(this.endpoint && this.token && this.effectiveSessionId);
  }

  private get effectiveSessionId(): string | null {
    return (
      this.sessionId ||
      this.player.client.gatewaySessionId ||
      this.connectionId ||
      this.player.node.sessionId
    );
  }

  public toPayload(): VoiceCredentialsPayload | null {
    const sessionId = this.effectiveSessionId;
    if (!this.endpoint || !this.token || !sessionId) return null;

    return {
      endpoint: this.endpoint,
      token: this.token,
      sessionId,
      ...(this.channelId ? { channelId: this.channelId } : {}),
      ...(this.room ? { room: this.room } : {}),
      ...(this.connectionId ? { connectionId: this.connectionId } : {}),
      ...(this.fluxerVoice === true
        ? { backend: "fluxer_voice" as const, fluxer_voice: true }
        : {}),
      ...(this.p2p === true ? { p2p: true } : {}),
      selfMute: this.selfMute,
      selfDeaf: this.selfDeaf,
    };
  }

  public async setStateUpdate(data: GatewayVoiceStateData): Promise<void> {
    if (data.session_id) this.sessionId = data.session_id;
    if (data.connection_id) this.connectionId = data.connection_id;
    if (data.channel_id !== undefined) {
      this.channelId = data.channel_id ?? null;
      if (data.channel_id) {
        this.player.voiceChannelId = data.channel_id;
      }
    }
    if (typeof data.self_mute === "boolean") this.selfMute = data.self_mute;
    if (typeof data.self_deaf === "boolean") this.selfDeaf = data.self_deaf;

    await this.flushIfReady();
  }

  public async setServerUpdate(data: GatewayVoiceServerData): Promise<void> {
    if (data.endpoint) this.endpoint = normalizeVoiceEndpoint(data.endpoint);
    if (data.token) this.token = data.token;
    if (data.session_id) this.sessionId = data.session_id;
    if (data.connection_id) this.connectionId = data.connection_id;
    if (data.channel_id) {
      this.channelId = data.channel_id;
      this.player.voiceChannelId = data.channel_id;
    }
    if (data.room !== undefined) this.room = data.room ?? null;
    if (typeof data.fluxer_voice === "boolean") {
      this.fluxerVoice = data.fluxer_voice;
    }
    if (typeof data.p2p === "boolean") {
      this.p2p = data.p2p;
    }

    await this.flushIfReady();
  }

  public async setAck(data: { connection_id?: string | null }): Promise<void> {
    if (data.connection_id) {
      this.connectionId = data.connection_id;
      await this.flushIfReady();
    }
  }

  public reset(): void {
    this.lastSentKey = null;
    this.endpoint = null;
    this.token = null;
    this.sessionId = null;
    this.connectionId = null;
    this.fluxerVoice = null;
    this.p2p = null;
  }

  public async flushIfReady(): Promise<boolean> {
    const payload = this.toPayload();
    if (!payload) return false;
    if (!this.player.node.rest.getSessionId()) return false;

    // Deduplicate identical updates while still forwarding rotated LiveKit tokens.
    const key = JSON.stringify(payload);
    if (key === this.lastSentKey) return false;
    this.lastSentKey = key;

    try {
      await this.player.node.rest.updatePlayer(this.player.guildId, {
        voice: payload,
      });
      this.player.client.emit(
        "debug",
        `voice:${this.player.guildId}`,
        `Synced voice credentials (endpoint=${payload.endpoint}, channel=${payload.channelId ?? "none"})`,
      );
      return true;
    } catch (err) {
      this.lastSentKey = null;
      throw err;
    }
  }
}

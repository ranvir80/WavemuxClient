import { randomBytes } from "node:crypto";
import type { WaveMuxClient } from "../client/WaveMuxClient.js";
import type { Node } from "../node/Node.js";
import { Queue } from "../track/Queue.js";
import type { Track } from "../track/Track.js";
import type {
  PlayerEventPacket,
  TrackEndEvent,
  TrackExceptionEvent,
  TrackStartEvent,
  TrackStuckEvent,
  WebSocketClosedEvent,
} from "../types/events.js";
import type {
  CrossfadeConfig,
  FadingConfig,
  MixLayer,
  PlayerPatchBody,
  PlayerStateSnapshot,
  SponsorBlockSegment,
  SponsorBlockState,
} from "../types/protocol.js";
import { Filters } from "./Filters.js";
import { VoiceConnection } from "./VoiceConnection.js";

export type LoopMode = "NONE" | "TRACK" | "QUEUE";

export interface PlayerOptions {
  guildId: string;
  voiceChannelId: string;
  textChannelId?: string | null;
  selfMute?: boolean;
  selfDeaf?: boolean;
  volume?: number;
  autoAdvance?: boolean;
}

export interface PlayOptions {
  startTime?: number;
  endTime?: number | null;
  volume?: number;
  paused?: boolean;
  noReplace?: boolean;
  userData?: Record<string, unknown>;
}

function createMutationId(): string {
  return `wm_${Date.now().toString(36)}_${randomBytes(4).toString("hex")}`;
}

export class Player<TRequester = unknown> {
  public readonly client: WaveMuxClient;
  public readonly guildId: string;
  public readonly queue = new Queue<TRequester>();
  public readonly voice: VoiceConnection;
  public readonly filters: Filters;

  public node: Node;
  public voiceChannelId: string;
  public textChannelId: string | null;
  public selfMute: boolean;
  public selfDeaf: boolean;
  public autoAdvance: boolean;

  public currentTrack: Track<TRequester> | null = null;
  public previousTrack: Track<TRequester> | null = null;
  public nextTrack: Track<TRequester> | null = null;

  public loop: LoopMode = "NONE";
  public volume: number;
  public position = 0;
  public ping = 0;
  public timestamp: number | null = null;
  public isPlaying = false;
  public isPaused = false;
  public isConnected = false;
  public readonly data = new Map<string, unknown>();

  private destroyed = false;

  constructor(client: WaveMuxClient, node: Node, options: PlayerOptions) {
    this.client = client;
    this.node = node;
    this.guildId = options.guildId;
    this.voiceChannelId = options.voiceChannelId;
    this.textChannelId = options.textChannelId ?? null;
    this.selfMute = options.selfMute ?? false;
    this.selfDeaf = options.selfDeaf ?? true;
    this.volume = options.volume ?? 100;
    this.autoAdvance = options.autoAdvance ?? true;

    this.voice = new VoiceConnection(this);
    this.voice.channelId = options.voiceChannelId;
    this.voice.selfMute = this.selfMute;
    this.voice.selfDeaf = this.selfDeaf;
    this.filters = new Filters(this);
  }

  public get isDestroyed(): boolean {
    return this.destroyed;
  }

  public connect(channelId = this.voiceChannelId): this {
    this.voiceChannelId = channelId;
    this.voice.channelId = channelId;
    this.sendVoiceState(channelId);
    return this;
  }

  public disconnectVoice(): this {
    this.sendVoiceState(null);
    this.isConnected = false;
    return this;
  }

  public moveVoiceChannel(
    channelId: string,
    opts?: { selfMute?: boolean; selfDeaf?: boolean },
  ): this {
    if (opts?.selfMute !== undefined) {
      this.selfMute = opts.selfMute;
      this.voice.selfMute = opts.selfMute;
    }
    if (opts?.selfDeaf !== undefined) {
      this.selfDeaf = opts.selfDeaf;
      this.voice.selfDeaf = opts.selfDeaf;
    }
    return this.connect(channelId);
  }

  private sendVoiceState(channelId: string | null): void {
    this.client.sendGatewayPacket(this.guildId, {
      op: 4,
      d: {
        guild_id: this.guildId,
        channel_id: channelId,
        self_mute: channelId ? this.selfMute : false,
        self_deaf: channelId ? this.selfDeaf : false,
        ...(this.voice.connectionId
          ? { connection_id: this.voice.connectionId }
          : {}),
        mutation_id: createMutationId(),
      },
    });
  }

  public async play(
    track?: Track<TRequester>,
    options: PlayOptions = {},
  ): Promise<this> {
    const target = track ?? this.queue.shift() ?? null;
    if (!target) return this;

    const body: PlayerPatchBody = {
      track: {
        encoded: target.encoded,
        ...(options.userData ?? target.userData
          ? { userData: options.userData ?? target.userData }
          : {}),
      },
      ...(options.startTime !== undefined ? { position: options.startTime } : {}),
      ...(options.endTime !== undefined ? { endTime: options.endTime } : {}),
      ...(options.volume !== undefined ? { volume: options.volume } : {}),
      ...(options.paused !== undefined ? { paused: options.paused } : {}),
    };

    const voicePayload = this.voice.toPayload();
    if (voicePayload && !this.isConnected) {
      body.voice = voicePayload;
    }

    await this.node.rest.updatePlayer(
      this.guildId,
      body,
      options.noReplace ?? false,
    );

    if (options.volume !== undefined) this.volume = options.volume;
    if (options.paused !== undefined) this.isPaused = options.paused;
    this.currentTrack = target;
    this.position = options.startTime ?? 0;
    this.isPlaying = !this.isPaused;
    return this;
  }

  public async preload(track: Track<TRequester> | null): Promise<this> {
    await this.node.rest.updatePlayer(this.guildId, {
      nextTrack: track
        ? { encoded: track.encoded, userData: track.userData }
        : null,
    });
    this.nextTrack = track;
    return this;
  }

  public async stop(): Promise<this> {
    await this.node.rest.updatePlayer(this.guildId, {
      track: { encoded: null },
    });
    this.isPlaying = false;
    this.position = 0;
    return this;
  }

  public async skip(): Promise<Track<TRequester> | null> {
    const skipped = this.currentTrack;
    if (this.queue.length > 0) {
      await this.play();
    } else {
      await this.stop();
      this.currentTrack = null;
    }
    return skipped;
  }

  public async pause(paused = true): Promise<this> {
    await this.node.rest.updatePlayer(this.guildId, { paused });
    this.isPaused = paused;
    this.isPlaying = !paused && this.currentTrack !== null;
    return this;
  }

  public async seek(positionMs: number, endTimeMs?: number | null): Promise<this> {
    if (!Number.isFinite(positionMs) || positionMs < 0) {
      throw new RangeError("Seek position must be a non-negative number.");
    }
    const body: PlayerPatchBody = { position: Math.floor(positionMs) };
    if (endTimeMs !== undefined) body.endTime = endTimeMs;
    await this.node.rest.updatePlayer(this.guildId, body);
    this.position = Math.floor(positionMs);
    return this;
  }

  public async setVolume(volume: number): Promise<this> {
    if (!Number.isFinite(volume) || volume < 0 || volume > 1000) {
      throw new RangeError("Volume must be between 0 and 1000.");
    }
    await this.node.rest.updatePlayer(this.guildId, { volume });
    this.volume = volume;
    return this;
  }

  public setLoop(mode: LoopMode): this {
    this.loop = mode;
    return this;
  }

  public async setFading(fading: FadingConfig): Promise<this> {
    await this.node.rest.updatePlayer(this.guildId, { fading });
    return this;
  }

  public async setCrossfade(crossfade: CrossfadeConfig): Promise<this> {
    await this.node.rest.updatePlayer(this.guildId, { crossfade });
    return this;
  }

  public async setLoudnessNormalizer(enabled: boolean): Promise<this> {
    await this.node.rest.updatePlayer(this.guildId, {
      loudnessNormalizer: enabled,
    });
    return this;
  }

  public async setDucking(enabled: boolean): Promise<this> {
    await this.node.rest.updatePlayer(this.guildId, { ducking: enabled });
    return this;
  }

  public getMixes(): Promise<MixLayer[]> {
    return this.node.rest.getMixes(this.guildId);
  }

  public addMix(
    track: Track<TRequester> | { encoded?: string; identifier?: string },
    volume?: number,
  ): Promise<MixLayer> {
    const input =
      "encoded" in track && typeof track.encoded === "string"
        ? { encoded: track.encoded }
        : (track as { encoded?: string; identifier?: string });
    return this.node.rest.addMix(this.guildId, input, volume);
  }

  public updateMix(mixId: string, volume: number): Promise<void> {
    return this.node.rest.updateMix(this.guildId, mixId, volume);
  }

  public removeMix(mixId: string): Promise<void> {
    return this.node.rest.removeMix(this.guildId, mixId);
  }

  public getSponsorBlock(): Promise<SponsorBlockState> {
    return this.node.rest.getSponsorBlock(this.guildId);
  }

  public updateSponsorBlock(body: {
    enabled?: boolean;
    categories?: string[];
  }): Promise<SponsorBlockState> {
    return this.node.rest.updateSponsorBlock(this.guildId, body);
  }

  public setSponsorBlockSegments(
    segments: SponsorBlockSegment[],
  ): Promise<SponsorBlockState> {
    return this.node.rest.setSponsorBlockSegments(this.guildId, segments);
  }

  public clearSponsorBlock(): Promise<void> {
    return this.node.rest.clearSponsorBlock(this.guildId);
  }

  public subscribeLyrics(skipTrackSource = false): Promise<void> {
    return this.node.rest.subscribeLyrics(this.guildId, skipTrackSource);
  }

  public unsubscribeLyrics(): Promise<void> {
    return this.node.rest.unsubscribeLyrics(this.guildId);
  }

  public async getLyrics(lang?: string): Promise<Record<string, unknown> | null> {
    if (!this.currentTrack) return null;
    return this.node.rest.loadLyrics({
      encodedTrack: this.currentTrack.encoded,
      ...(lang ? { lang } : {}),
    });
  }

  public async getChapters(): Promise<Record<string, unknown> | null> {
    if (!this.currentTrack) return null;
    return this.node.rest.loadChapters(this.currentTrack.encoded);
  }

  public async restart(): Promise<this> {
    if (!this.currentTrack) return this.play();
    const voicePayload = this.voice.toPayload();
    await this.node.rest.updatePlayer(this.guildId, {
      track: { encoded: this.currentTrack.encoded },
      position: this.position,
      volume: this.volume,
      paused: this.isPaused,
      ...(voicePayload ? { voice: voicePayload } : {}),
    });
    return this;
  }

  public async moveNode(nodeId: string): Promise<this> {
    const target = this.client.nodes.get(nodeId);
    if (!target) throw new Error(`WaveMux node "${nodeId}" not found.`);
    if (!target.isConnected) {
      throw new Error(`WaveMux node "${nodeId}" is not connected.`);
    }
    if (target === this.node) return this;

    await this.node.rest.destroyPlayer(this.guildId).catch(() => {});
    this.node = target;
    await this.restart();
    return this;
  }

  public async destroy(): Promise<boolean> {
    if (this.destroyed) return false;
    this.destroyed = true;
    const existed = this.client.players.delete(this.guildId);
    this.disconnectVoice();
    this.voice.reset();
    await this.node.rest.destroyPlayer(this.guildId).catch(() => {});
    this.client.emit("playerDestroy", this as unknown as Player);
    return existed;
  }

  public handlePlayerUpdate(state: PlayerStateSnapshot): void {
    this.isConnected = state.connected;
    this.position = state.position;
    this.ping = state.ping;
    this.timestamp = state.time;
    this.client.emit("playerUpdate", this as unknown as Player, state);
  }

  public async handleServerEvent(event: PlayerEventPacket): Promise<void> {
    const typedPlayer = this as unknown as Player;
    this.client.emit("playerEvent", typedPlayer, event);

    switch (event.type) {
      case "TrackStartEvent": {
        this.isPlaying = true;
        this.isPaused = false;
        this.position = 0;
        this.client.emit(
          "trackStart",
          typedPlayer,
          this.currentTrack as unknown as Track | null,
          event as TrackStartEvent,
        );
        break;
      }

      case "TrackEndEvent": {
        const endEvent = event as TrackEndEvent;
        const endedTrack = this.currentTrack;

        if (endEvent.reason === "gapless" || endEvent.reason === "crossfading") {
          this.previousTrack = endedTrack;
          this.currentTrack = this.nextTrack;
          this.nextTrack = null;
          this.client.emit(
            "trackEnd",
            typedPlayer,
            endedTrack as unknown as Track | null,
            endEvent,
          );
          break;
        }

        if (
          endEvent.reason === "replaced" ||
          endEvent.reason === "stopped" ||
          endEvent.reason === "cleanup"
        ) {
          if (endEvent.reason !== "replaced") {
            this.isPlaying = false;
            this.currentTrack = null;
          }
          this.client.emit(
            "trackEnd",
            typedPlayer,
            endedTrack as unknown as Track | null,
            endEvent,
          );
          break;
        }

        this.previousTrack = endedTrack;
        this.currentTrack = null;
        this.isPlaying = false;

        this.client.emit(
          "trackEnd",
          typedPlayer,
          endedTrack as unknown as Track | null,
          endEvent,
        );

        if (!this.autoAdvance || this.destroyed) break;

        if (this.loop === "TRACK" && endedTrack) {
          await this.play(endedTrack);
          break;
        }
        if (this.loop === "QUEUE" && endedTrack) {
          this.queue.push(endedTrack);
        }

        if (this.queue.length > 0) {
          await this.play();
        } else {
          this.client.emit(
            "queueEnd",
            typedPlayer,
            endedTrack as unknown as Track | null,
          );
        }
        break;
      }

      case "TrackStuckEvent": {
        this.client.emit(
          "trackStuck",
          typedPlayer,
          this.currentTrack as unknown as Track | null,
          event as TrackStuckEvent,
        );
        break;
      }

      case "TrackExceptionEvent": {
        this.client.emit(
          "trackException",
          typedPlayer,
          this.currentTrack as unknown as Track | null,
          event as TrackExceptionEvent,
        );
        break;
      }

      case "WebSocketClosedEvent": {
        this.client.emit(
          "socketClose",
          typedPlayer,
          event as WebSocketClosedEvent,
        );
        break;
      }

      default:
        // Forwarded via "playerEvent" above; never throw on WaveMux extension events.
        break;
    }
  }
}

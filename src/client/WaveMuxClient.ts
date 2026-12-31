import { EventEmitter } from "node:events";
import { Node, type NodeOptions, type NodeReconnectConfig } from "../node/Node.js";
import { Player, type PlayerOptions } from "../player/Player.js";
import { LoadResponse } from "../track/LoadResponse.js";
import type { WaveMuxClientEvents } from "../types/events.js";
import type {
  EncodedTrackPayload,
  GatewayVoiceServerData,
  GatewayVoiceStateData,
  GatewayVoiceStateUpdatePacket,
  HealthResponse,
  IncomingGatewayPacket,
  LyricsOptions,
  NodeInfo,
  NodeStats,
} from "../types/protocol.js";

export type GatewaySendFn = (
  guildId: string,
  packet: GatewayVoiceStateUpdatePacket,
) => void | Promise<void>;

export interface WaveMuxClientOptions {
  nodes: NodeOptions[];
  send: GatewaySendFn;
  clientName?: string;
  /** Optional default search prefix (e.g. `"jssearch"`, `"youtube"`). When omitted, bare queries use WaveMux's server-side `search.defaultSource` chain. */
  defaultSource?: string | null;
  resume?: boolean;
  resumeTimeout?: number;
  reconnectTimeoutMs?: number;
  reconnectMaxAttempts?: number;
}

export interface ResolveOptions<TRequester = unknown> {
  query: string;
  source?: string;
  requester?: TRequester;
  node?: Node;
}

const URL_RE = /^(?:https?|ftts):\/\//i;
const PREFIX_RE = /^[a-z0-9]+:(?!\/\/)/i;

export declare interface WaveMuxClient {
  on<K extends keyof WaveMuxClientEvents>(
    event: K,
    listener: WaveMuxClientEvents[K],
  ): this;
  once<K extends keyof WaveMuxClientEvents>(
    event: K,
    listener: WaveMuxClientEvents[K],
  ): this;
  off<K extends keyof WaveMuxClientEvents>(
    event: K,
    listener: WaveMuxClientEvents[K],
  ): this;
  emit<K extends keyof WaveMuxClientEvents>(
    event: K,
    ...args: Parameters<WaveMuxClientEvents[K]>
  ): boolean;
}

export class WaveMuxClient extends EventEmitter {
  public readonly nodes = new Map<string, Node>();
  public readonly players = new Map<string, Player>();
  public readonly defaultSource: string | null;

  public userId: string | null = null;
  public gatewaySessionId: string | null = null;
  public isInitialized = false;

  private readonly initialNodes: NodeOptions[];
  private readonly sendFn: GatewaySendFn;
  private readonly nodeConfig: NodeReconnectConfig;

  constructor(options: WaveMuxClientOptions) {
    super();
    this.initialNodes = options.nodes;
    this.sendFn = options.send;
    this.defaultSource = options.defaultSource?.trim() || null;
    this.nodeConfig = {
      resume: options.resume ?? true,
      resumeTimeout: options.resumeTimeout ?? 60,
      reconnectTimeoutMs: options.reconnectTimeoutMs ?? 2_000,
      reconnectMaxAttempts: options.reconnectMaxAttempts ?? 5,
      clientName: options.clientName ?? "wavemux-client/1.0.0",
    };
  }

  public async init(userId: string): Promise<this> {
    if (this.isInitialized) return this;
    this.userId = userId;
    for (const nodeOpts of this.initialNodes) {
      await this.addNode(nodeOpts);
    }
    this.isInitialized = true;
    return this;
  }

  public async addNode(options: NodeOptions): Promise<Node> {
    const existing = this.nodes.get(options.id);
    if (existing) return existing;
    const node = new Node(this, options, this.nodeConfig);
    this.nodes.set(options.id, node);
    await node.connect();
    return node;
  }

  public async removeNode(id: string): Promise<boolean> {
    const node = this.nodes.get(id);
    if (!node) return false;
    await node.disconnect(1000, "RemoveNode");
    return this.nodes.delete(id);
  }

  public async destroy(): Promise<void> {
    for (const player of [...this.players.values()]) {
      await player.destroy().catch(() => {});
    }
    for (const node of [...this.nodes.values()]) {
      await node.disconnect(1000, "DestroyClient");
    }
    this.nodes.clear();
    this.isInitialized = false;
  }

  public get leastUsedNodes(): Node[] {
    return [...this.nodes.values()]
      .filter((node) => node.isConnected)
      .sort((a, b) => a.penalties - b.penalties);
  }

  public getNode(id?: string): Node {
    if (id) {
      const node = this.nodes.get(id);
      if (!node) throw new Error(`WaveMux node "${id}" not found.`);
      return node;
    }
    const best = this.leastUsedNodes[0];
    if (!best) throw new Error("No connected WaveMux nodes available.");
    return best;
  }

  public getNodesByRegion(region: string): Node[] {
    const target = region.toLowerCase();
    return this.leastUsedNodes.filter((n) => n.regions.includes(target));
  }

  public createPlayer<TRequester = unknown>(
    options: PlayerOptions & { region?: string; nodeId?: string },
  ): Player<TRequester> {
    if (!this.isInitialized) {
      throw new Error("Call client.init(botUserId) before creating players.");
    }
    const existing = this.players.get(options.guildId);
    if (existing) return existing as unknown as Player<TRequester>;

    const node = options.nodeId
      ? this.getNode(options.nodeId)
      : options.region
        ? (this.getNodesByRegion(options.region)[0] ?? this.getNode())
        : this.getNode();

    const player = new Player<TRequester>(this, node, options);
    this.players.set(options.guildId, player as unknown as Player);
    this.emit("playerCreate", player as unknown as Player);
    player.connect(options.voiceChannelId);
    return player;
  }

  public getPlayer<TRequester = unknown>(
    guildId: string,
  ): Player<TRequester> | null {
    return (this.players.get(guildId) as unknown as Player<TRequester>) ?? null;
  }

  public async destroyPlayer(guildId: string): Promise<boolean> {
    const player = this.players.get(guildId);
    if (!player) return false;
    return player.destroy();
  }

  public sendGatewayPacket(
    guildId: string,
    packet: GatewayVoiceStateUpdatePacket,
  ): void {
    void Promise.resolve(this.sendFn(guildId, packet)).catch((err: unknown) => {
      this.emit(
        "debug",
        `gateway:${guildId}`,
        `Failed to send voice packet: ${err instanceof Error ? err.message : String(err)}`,
      );
    });
  }

  public async packetUpdate(packet: IncomingGatewayPacket): Promise<void> {
    const event = packet.t;
    const data = packet.d;
    if (!event || !data || typeof data !== "object") return;

    if (event === "READY") {
      const ready = data as { session_id?: string; user?: { id?: string } };
      if (ready.session_id) this.gatewaySessionId = String(ready.session_id);
      if (ready.user?.id && !this.userId) this.userId = String(ready.user.id);
      return;
    }

    if (event === "VOICE_STATE_ACK") {
      const ack = data as { guild_id?: string; connection_id?: string | null };
      if (!ack.guild_id) return;
      const player = this.players.get(String(ack.guild_id));
      if (player) await player.voice.setAck(ack);
      return;
    }

    if (event === "VOICE_STATE_UPDATE") {
      const vs = data as GatewayVoiceStateData;
      if (!vs.guild_id || !vs.user_id) return;
      if (this.userId && String(vs.user_id) !== this.userId) return;
      const player = this.players.get(String(vs.guild_id));
      if (player) await player.voice.setStateUpdate(vs);
      return;
    }

    if (event === "VOICE_SERVER_UPDATE") {
      const server = data as GatewayVoiceServerData;
      if (!server.guild_id) return;
      const player = this.players.get(String(server.guild_id));
      if (player) await player.voice.setServerUpdate(server);
    }
  }

  public async resolve<TRequester = unknown>(
    options: ResolveOptions<TRequester>,
  ): Promise<LoadResponse<TRequester>> {
    const node = options.node ?? this.getNode();
    const raw = options.query.trim();
    const sourcePrefix = options.source?.trim() || this.defaultSource;
    const identifier =
      URL_RE.test(raw) || PREFIX_RE.test(raw) || !sourcePrefix
        ? raw
        : `${sourcePrefix}:${raw}`;
    const result = await node.rest.loadTracks(identifier);
    return new LoadResponse<TRequester>(result, options.requester);
  }

  public decodeTrack(
    encodedTrack: string,
    node?: Node,
  ): Promise<EncodedTrackPayload> {
    return (node ?? this.getNode()).rest.decodeTrack(encodedTrack);
  }

  public decodeTracks(
    encodedTracks: string[],
    node?: Node,
  ): Promise<EncodedTrackPayload[]> {
    return (node ?? this.getNode()).rest.decodeTracks(encodedTracks);
  }

  public encodeTrack(
    track: Record<string, unknown>,
    node?: Node,
  ): Promise<string> {
    return (node ?? this.getNode()).rest.encodeTrack(track);
  }

  public getInfo(nodeId?: string): Promise<NodeInfo> {
    return this.getNode(nodeId).rest.getInfo();
  }

  public getStats(nodeId?: string): Promise<NodeStats> {
    return this.getNode(nodeId).rest.getStats();
  }

  public getHealth(nodeId?: string): Promise<HealthResponse> {
    return this.getNode(nodeId).rest.getHealth();
  }

  public getSourceHealth(nodeId?: string): Promise<Record<string, unknown>> {
    return this.getNode(nodeId).rest.getSourceHealth();
  }

  public getLyrics(
    options: LyricsOptions,
    node?: Node,
  ): Promise<Record<string, unknown>> {
    return (node ?? this.getNode()).rest.loadLyrics(options);
  }

  public getChapters(
    encodedTrack: string,
    node?: Node,
  ): Promise<Record<string, unknown>> {
    return (node ?? this.getNode()).rest.loadChapters(encodedTrack);
  }
}

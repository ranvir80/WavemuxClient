import type { GatewaySendFn, WaveMuxClient } from "../client/WaveMuxClient.js";
import type {
  GatewayVoiceStateData,
  IncomingGatewayPacket,
} from "../types/protocol.js";

export interface FluxerClientLike {
  user?: { id?: string } | null;
  on(event: string, listener: (...args: unknown[]) => void): unknown;
  off?(event: string, listener: (...args: unknown[]) => void): unknown;
  removeListener?(event: string, listener: (...args: unknown[]) => void): unknown;
  send?(packet: unknown): unknown;
  ws?: {
    send?(packet: unknown): unknown;
    shards?: Map<number, { send?(packet: unknown): unknown }>;
  };
}

export class VoiceStateTracker {
  private readonly guilds = new Map<string, Map<string, string>>();

  public syncGuild(guildId: string, states: GatewayVoiceStateData[]): void {
    const map = new Map<string, string>();
    for (const vs of states) {
      if (vs.user_id && vs.channel_id) {
        map.set(String(vs.user_id), String(vs.channel_id));
      }
    }
    this.guilds.set(String(guildId), map);
  }

  public update(state: GatewayVoiceStateData): void {
    if (!state.guild_id || !state.user_id) return;
    const gid = String(state.guild_id);
    const uid = String(state.user_id);
    let map = this.guilds.get(gid);
    if (!map) {
      map = new Map<string, string>();
      this.guilds.set(gid, map);
    }
    if (state.channel_id) {
      map.set(uid, String(state.channel_id));
    } else {
      map.delete(uid);
    }
  }

  public getUserChannel(guildId: string, userId: string): string | null {
    return this.guilds.get(String(guildId))?.get(String(userId)) ?? null;
  }

  public countUsers(
    guildId: string,
    channelId: string,
    excludeUserId?: string,
  ): number {
    const map = this.guilds.get(String(guildId));
    if (!map) return 0;
    let count = 0;
    for (const [uid, cid] of map.entries()) {
      if (cid !== String(channelId)) continue;
      if (excludeUserId && uid === String(excludeUserId)) continue;
      count++;
    }
    return count;
  }

  public deleteGuild(guildId: string): void {
    this.guilds.delete(String(guildId));
  }
}

export function createFluxerSend(fluxer: FluxerClientLike): GatewaySendFn {
  return (_guildId, packet) => {
    if (typeof fluxer.send === "function") {
      fluxer.send(packet);
      return;
    }
    if (typeof fluxer.ws?.send === "function") {
      fluxer.ws.send(packet);
      return;
    }
    const shard = fluxer.ws?.shards?.get(0);
    if (typeof shard?.send === "function") {
      shard.send(packet);
      return;
    }
    throw new Error(
      "Could not find a gateway send method on the provided Fluxer client.",
    );
  };
}

export function attachFluxerClient(
  wavemux: WaveMuxClient,
  fluxer: FluxerClientLike,
  options: {
    tracker?: VoiceStateTracker;
    onError?: (error: unknown) => void;
  } = {},
): () => void {
  const onRaw = (raw: unknown) => {
    if (!raw || typeof raw !== "object") return;
    const packet = raw as IncomingGatewayPacket;

    if (options.tracker && packet.d && typeof packet.d === "object") {
      if (packet.t === "GUILD_CREATE") {
        const guild = packet.d as {
          id?: string;
          voice_states?: GatewayVoiceStateData[];
        };
        if (guild.id && Array.isArray(guild.voice_states)) {
          options.tracker.syncGuild(guild.id, guild.voice_states);
        }
      } else if (packet.t === "VOICE_STATE_UPDATE") {
        options.tracker.update(packet.d as GatewayVoiceStateData);
      }
    }

    void wavemux.packetUpdate(packet).catch((err) => {
      options.onError?.(err);
    });
  };

  fluxer.on("raw", onRaw);

  return () => {
    if (typeof fluxer.off === "function") {
      fluxer.off("raw", onRaw);
    } else if (typeof fluxer.removeListener === "function") {
      fluxer.removeListener("raw", onRaw);
    }
  };
}

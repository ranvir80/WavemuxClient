import type { IncomingMessage } from "node:http";
import WebSocket from "ws";
import type { WaveMuxClient } from "../client/WaveMuxClient.js";
import type {
  SourceHealthPacket,
  WaveMuxSocketPacket,
} from "../types/events.js";
import type { NodeInfo, NodeStats } from "../types/protocol.js";
import { Rest } from "./Rest.js";

const SNOWFLAKE_RE = /^\d{17,20}$/;

export interface NodeOptions {
  id: string;
  host: string;
  port?: number;
  password: string;
  secure?: boolean;
  basePath?: string;
  regions?: string[];
  requestTimeoutMs?: number;
}

export interface NodeReconnectConfig {
  resume: boolean;
  resumeTimeout: number;
  reconnectTimeoutMs: number;
  reconnectMaxAttempts: number;
  clientName: string;
}

function normalizeBasePath(basePath?: string): string {
  if (!basePath) return "";
  const trimmed = basePath.trim().replace(/\/+$/, "");
  if (!trimmed || trimmed === "/") return "";
  return trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
}

export class Node {
  public readonly id: string;
  public readonly options: NodeOptions;
  public readonly restURL: string;
  public readonly socketURL: string;
  public readonly regions: string[];
  public readonly rest: Rest;

  public ws: WebSocket | null = null;
  public sessionId: string | null = null;
  public isConnected = false;
  public isWavemux = false;
  public info: NodeInfo | null = null;
  public stats: NodeStats | null = null;

  private readonly client: WaveMuxClient;
  private readonly cfg: NodeReconnectConfig;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private reconnectAttempt = 0;
  private closingManually = false;

  constructor(
    client: WaveMuxClient,
    options: NodeOptions,
    cfg: NodeReconnectConfig,
  ) {
    this.client = client;
    this.options = options;
    this.cfg = cfg;
    this.id = options.id;
    const port = options.port ?? 3183;
    const secure = Boolean(options.secure);
    const basePath = normalizeBasePath(options.basePath);

    this.restURL = `${secure ? "https" : "http"}://${options.host}:${port}${basePath}`;
    this.socketURL = `${secure ? "wss" : "ws"}://${options.host}:${port}${basePath}/v4/websocket`;
    this.regions = (options.regions ?? []).map((r) => r.toLowerCase());
    this.rest = new Rest({
      baseUrl: this.restURL,
      password: options.password,
      timeoutMs: options.requestTimeoutMs,
    });
  }

  public get penalties(): number {
    if (!this.isConnected || !this.stats) return Number.MAX_SAFE_INTEGER;
    const { players, cpu, frameStats } = this.stats;
    let score = players;
    if (cpu.cores > 0) {
      score += Math.round(Math.pow(1.05, 100 * (cpu.systemLoad / cpu.cores)) * 10 - 10);
    }
    if (frameStats) {
      score += frameStats.deficit + frameStats.nulled * 2;
    }
    return score;
  }

  public async connect(): Promise<void> {
    if (this.isConnected && this.ws?.readyState === WebSocket.OPEN) return;

    const userId = this.client.userId;
    if (!userId || !SNOWFLAKE_RE.test(userId)) {
      throw new Error(
        `WaveMux requires a valid 17-20 digit snowflake User-Id (got ${JSON.stringify(userId)}).`,
      );
    }
    this.rest.setUserId(userId);

    this.clearReconnectTimer();
    this.closingManually = false;

    if (this.ws) {
      this.ws.removeAllListeners();
      this.ws.terminate();
      this.ws = null;
    }

    const headers: Record<string, string> = {
      Authorization: this.options.password,
      "User-Id": userId,
      "Client-Name": this.cfg.clientName,
    };
    if (this.cfg.resume && this.sessionId) {
      headers["Session-Id"] = this.sessionId;
    }

    await new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(this.socketURL, { headers });
      this.ws = ws;
      let settled = false;

      const finishResolve = () => {
        if (settled) return;
        settled = true;
        resolve();
      };
      const finishReject = (err: Error) => {
        if (settled) return;
        settled = true;
        reject(err);
      };

      ws.on("upgrade", (res: IncomingMessage) => {
        if (res.headers["iamwavemux"] === "true") {
          this.isWavemux = true;
        }
      });

      ws.on("open", () => {
        this.isConnected = true;
        this.reconnectAttempt = 0;
        this.client.emit("nodeConnect", this);
        this.client.emit(
          "debug",
          `node:${this.id}`,
          `Connected to ${this.socketURL}`,
        );
        void this.fetchInfo();
      });

      ws.on("message", (raw: WebSocket.RawData) => {
        void this.handleMessage(raw, finishResolve);
      });

      ws.on("error", (err: Error) => {
        this.client.emit("nodeError", this, err);
        finishReject(err);
      });

      ws.on("close", (code: number, reasonBuf: Buffer) => {
        const reason = reasonBuf.toString("utf8");
        this.isConnected = false;
        this.ws = null;
        this.client.emit("nodeDisconnect", this, code, reason);
        this.client.emit(
          "debug",
          `node:${this.id}`,
          `Disconnected (code=${code}, reason=${reason || "none"})`,
        );

        finishReject(
          new Error(`WaveMux WebSocket closed before ready (code=${code})`),
        );

        if (!this.closingManually && code !== 1000) {
          this.scheduleReconnect();
        }
      });
    });
  }

  public async disconnect(code = 1000, reason = "ClientDisconnect"): Promise<void> {
    this.closingManually = true;
    this.clearReconnectTimer();
    const ws = this.ws;
    this.ws = null;
    this.isConnected = false;
    if (ws) {
      ws.removeAllListeners("close");
      ws.close(code, reason);
      this.client.emit("nodeDisconnect", this, code, reason);
    }
  }

  private async fetchInfo(): Promise<void> {
    try {
      const info = await this.rest.getInfo();
      this.info = info;
      if (info.isWavemux) this.isWavemux = true;
    } catch (err) {
      this.client.emit(
        "debug",
        `node:${this.id}`,
        `Failed to fetch /v4/info: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  private async handleMessage(
    raw: WebSocket.RawData,
    onReady: () => void,
  ): Promise<void> {
    let packet: WaveMuxSocketPacket;
    try {
      const text =
        typeof raw === "string"
          ? raw
          : Array.isArray(raw)
            ? Buffer.concat(raw).toString("utf8")
            : raw instanceof ArrayBuffer
              ? Buffer.from(raw).toString("utf8")
              : raw.toString("utf8");
      packet = JSON.parse(text) as WaveMuxSocketPacket;
    } catch (err) {
      this.client.emit(
        "debug",
        `node:${this.id}`,
        `Failed to parse WebSocket packet: ${err instanceof Error ? err.message : String(err)}`,
      );
      return;
    }

    this.client.emit("raw", this, packet);

    if ("type" in packet && (packet.type === "SourceHealthSnapshotEvent" || packet.type === "SourceHealthChangeEvent")) {
      this.client.emit("sourceHealth", this, packet as SourceHealthPacket);
      return;
    }

    switch (packet.op) {
      case "ready": {
        this.sessionId = packet.sessionId;
        this.rest.setSessionId(packet.sessionId);
        if (this.cfg.resume && !packet.resumed) {
          try {
            await this.rest.updateSession({
              resuming: true,
              timeout: this.cfg.resumeTimeout,
            });
          } catch (err) {
            this.client.emit(
              "debug",
              `node:${this.id}`,
              `Failed to enable session resuming: ${err instanceof Error ? err.message : String(err)}`,
            );
          }
        }
        this.client.emit("nodeReady", this, packet.resumed, packet.sessionId);
        onReady();
        break;
      }
      case "stats": {
        const { op: _op, ...stats } = packet;
        this.stats = stats;
        this.client.emit("nodeStats", this, stats);
        break;
      }
      case "playerUpdate": {
        const player = this.client.players.get(packet.guildId);
        if (player) {
          player.handlePlayerUpdate(packet.state);
        }
        break;
      }
      case "event": {
        const eventPacket = packet as import("../types/events.js").PlayerEventPacket;
        if (typeof eventPacket.guildId !== "string" || !eventPacket.guildId) break;
        const player = this.client.players.get(eventPacket.guildId);
        if (player) {
          await player.handleServerEvent(eventPacket);
        }
        break;
      }
      default:
        break;
    }
  }

  private scheduleReconnect(): void {
    if (this.reconnectAttempt >= this.cfg.reconnectMaxAttempts) {
      this.client.emit(
        "nodeError",
        this,
        new Error(
          `Unable to reconnect to WaveMux node "${this.id}" after ${this.cfg.reconnectMaxAttempts} attempts.`,
        ),
      );
      return;
    }

    const attempt = ++this.reconnectAttempt;
    const delayMs = this.cfg.reconnectTimeoutMs * 2 ** (attempt - 1);
    this.clearReconnectTimer();
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.closingManually) return;
      this.client.emit("nodeReconnect", this, attempt);
      void this.connect().catch(() => {
        // nodeError already emitted by connect() listeners.
      });
    }, delayMs);
    this.reconnectTimer.unref?.();
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }
}

import type { Node } from "../node/Node.js";
import type { Player } from "../player/Player.js";
import type { Track } from "../track/Track.js";
import type {
  EncodedTrackPayload,
  NodeStats,
  PlayerStateSnapshot,
  TrackEndReason,
} from "./protocol.js";

export interface ReadyPacket {
  op: "ready";
  resumed: boolean;
  sessionId: string;
}

export interface PlayerUpdatePacket {
  op: "playerUpdate";
  guildId: string;
  state: PlayerStateSnapshot;
}

export interface StatsPacket extends NodeStats {
  op: "stats";
}

export interface TrackStartEvent {
  op: "event";
  type: "TrackStartEvent";
  guildId: string;
  track: EncodedTrackPayload;
}

export interface TrackEndEvent {
  op: "event";
  type: "TrackEndEvent";
  guildId: string;
  track: EncodedTrackPayload;
  reason: TrackEndReason;
}

export interface TrackStuckEvent {
  op: "event";
  type: "TrackStuckEvent";
  guildId: string;
  track: EncodedTrackPayload;
  thresholdMs: number;
}

export interface TrackExceptionEvent {
  op: "event";
  type: "TrackExceptionEvent";
  guildId: string;
  track?: EncodedTrackPayload;
  exception: {
    message?: string;
    severity?: string;
    cause?: string;
    [key: string]: unknown;
  };
}

export interface WebSocketClosedEvent {
  op: "event";
  type: "WebSocketClosedEvent";
  guildId: string;
  code: number;
  reason: string;
  byRemote: boolean;
}

export interface GenericWaveMuxEvent {
  op: "event";
  type:
    | "ConnectionStatusEvent"
    | "VolumeChangedEvent"
    | "FiltersChangedEvent"
    | "SeekEvent"
    | "PauseEvent"
    | "PlayerCreatedEvent"
    | "PlayerDestroyedEvent"
    | "PlayerReconnectingEvent"
    | "PlayerConnectedEvent"
    | "MixStartedEvent"
    | "MixEndedEvent"
    | "SponsorBlockSegmentsLoadedEvent"
    | "SponsorBlockSegmentSkippedEvent"
    | "EternalBoxInfoEvent"
    | "EternalBoxJumpEvent"
    | "StreamMetadataEvent"
    | (string & {});
  guildId?: string;
  [key: string]: unknown;
}

export interface SourceHealthPacket {
  op?: "event";
  type: "SourceHealthSnapshotEvent" | "SourceHealthChangeEvent";
  [key: string]: unknown;
}

export type PlayerEventPacket =
  | TrackStartEvent
  | TrackEndEvent
  | TrackStuckEvent
  | TrackExceptionEvent
  | WebSocketClosedEvent
  | GenericWaveMuxEvent;

export type WaveMuxSocketPacket =
  | ReadyPacket
  | PlayerUpdatePacket
  | StatsPacket
  | PlayerEventPacket
  | SourceHealthPacket;

export interface WaveMuxClientEvents {
  debug: (source: string, message: string, data?: unknown) => void;
  raw: (node: Node, packet: WaveMuxSocketPacket) => void;
  nodeConnect: (node: Node) => void;
  nodeReady: (node: Node, resumed: boolean, sessionId: string) => void;
  nodeDisconnect: (node: Node, code: number, reason: string) => void;
  nodeReconnect: (node: Node, attempt: number) => void;
  nodeError: (node: Node, error: Error) => void;
  nodeStats: (node: Node, stats: NodeStats) => void;
  sourceHealth: (node: Node, event: SourceHealthPacket) => void;
  playerCreate: (player: Player) => void;
  playerDestroy: (player: Player) => void;
  playerUpdate: (player: Player, state: PlayerStateSnapshot) => void;
  playerEvent: (player: Player, event: PlayerEventPacket) => void;
  trackStart: (player: Player, track: Track | null, event: TrackStartEvent) => void;
  trackEnd: (player: Player, track: Track | null, event: TrackEndEvent) => void;
  trackStuck: (player: Player, track: Track | null, event: TrackStuckEvent) => void;
  trackException: (player: Player, track: Track | null, event: TrackExceptionEvent) => void;
  queueEnd: (player: Player, previousTrack: Track | null) => void;
  socketClose: (player: Player, event: WebSocketClosedEvent) => void;
}

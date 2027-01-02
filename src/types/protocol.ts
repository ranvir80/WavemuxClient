import type { WaveMuxFilters } from "./filters.js";

export type Severity = "common" | "suspicious" | "fault";

export type TrackEndReason =
  | "finished"
  | "stopped"
  | "loadFailed"
  | "replaced"
  | "cleanup"
  | "gapless"
  | "crossfading";

export type LoadType = "track" | "playlist" | "search" | "empty" | "error";

export interface TrackInfo {
  identifier: string;
  isSeekable: boolean;
  author: string;
  length: number;
  isStream: boolean;
  position: number;
  title: string;
  uri: string | null;
  artworkUrl: string | null;
  isrc: string | null;
  sourceName: string;
}

export interface EncodedTrackPayload {
  encoded: string;
  info: TrackInfo;
  pluginInfo?: Record<string, unknown>;
  userData?: Record<string, unknown>;
}

export interface PlaylistMeta {
  name: string;
  selectedTrack: number;
}

export interface LoadTrackResultTrack {
  loadType: "track";
  data: EncodedTrackPayload;
}

export interface LoadTrackResultSearch {
  loadType: "search";
  data: EncodedTrackPayload[];
}

export interface LoadTrackResultPlaylist {
  loadType: "playlist";
  data: {
    info: PlaylistMeta;
    pluginInfo?: Record<string, unknown>;
    tracks: EncodedTrackPayload[];
  };
}

export interface LoadTrackResultEmpty {
  loadType: "empty";
  data: Record<string, never>;
}

export interface LoadTrackResultError {
  loadType: "error";
  data: {
    message?: string;
    severity: Severity;
    cause: string;
    trace?: string;
  };
}

export type LoadTrackResponse =
  | LoadTrackResultTrack
  | LoadTrackResultSearch
  | LoadTrackResultPlaylist
  | LoadTrackResultEmpty
  | LoadTrackResultError;

export interface WaveMuxErrorResponse {
  timestamp: number;
  status: number;
  error: string;
  message: string;
  path: string;
  trace?: string;
}

export interface NodeStats {
  players: number;
  playingPlayers: number;
  uptime: number;
  memory: {
    free: number;
    used: number;
    allocated: number;
    reservable: number;
  };
  cpu: {
    cores: number;
    systemLoad: number;
    lavalinkLoad: number;
  };
  frameStats: {
    sent: number;
    nulled: number;
    deficit: number;
  } | null;
}

export interface NodeInfo {
  version: {
    semver: string;
    major: number;
    minor: number;
    patch: number;
    prerelease?: string[];
    build?: string[];
  };
  buildTime: number | string;
  git: {
    branch: string;
    commit: string;
    commitTime: number | string;
  };
  node: string;
  voice?: {
    name: string;
    version: string;
    backends?: string[];
  };
  isWavemux?: boolean;
  sourceManagers: string[];
  filters: string[];
  plugins: Array<{
    name: string;
    version: string;
    author: string | null;
    path: string | null;
  }>;
  sourceHealth?: {
    enabled: boolean;
  };
}

export interface HealthResponse {
  status: string;
  uptime: number;
}

export interface VoiceCredentialsPayload {
  endpoint: string;
  token: string;
  sessionId: string;
  channelId?: string | null;
  room?: string | null;
  connectionId?: string | null;
  backend?: "livekit" | "fluxer_voice";
  fluxer_voice?: boolean;
  p2p?: boolean;
  selfMute?: boolean;
  selfDeaf?: boolean;
}

export interface FadingSection {
  duration?: number;
  curve?: string;
  type?: "volume" | "tape" | "scratch" | "both";
}

export interface FadingConfig {
  enabled?: boolean;
  trackStart?: FadingSection;
  trackEnd?: FadingSection;
  trackStop?: FadingSection;
  seek?: FadingSection;
  pause?: FadingSection;
  resume?: FadingSection;
  ducking?: {
    enabled?: boolean;
    duration?: number;
    targetVolume?: number;
    curve?: string;
  };
}

export interface CrossfadeConfig {
  enabled?: boolean;
  [key: string]: unknown;
}

export interface TrackUpdateInput {
  encoded?: string | null;
  identifier?: string;
  userData?: Record<string, unknown>;
  audioTrackId?: string | null;
  language?: string | null;
}

export interface PlayerPatchBody {
  track?: TrackUpdateInput | null;
  nextTrack?: TrackUpdateInput | null;
  position?: number;
  endTime?: number | null;
  volume?: number;
  paused?: boolean;
  loudnessNormalizer?: boolean;
  ducking?: boolean;
  filters?: WaveMuxFilters;
  fading?: FadingConfig;
  crossfade?: CrossfadeConfig;
  voice?: VoiceCredentialsPayload;
}

export interface PlayerStateSnapshot {
  time: number;
  position: number;
  connected: boolean;
  ping: number;
}

export interface PlayerApiState {
  guildId: string;
  track: EncodedTrackPayload | null;
  volume: number;
  paused: boolean;
  loudnessNormalizer?: boolean;
  fading?: FadingConfig;
  crossfade?: CrossfadeConfig;
  filters: WaveMuxFilters;
  state: PlayerStateSnapshot;
  voice: Partial<VoiceCredentialsPayload>;
}

export interface MixLayer {
  id: string;
  track: EncodedTrackPayload;
  volume: number;
  position?: number;
  startTime?: number;
}

export interface SponsorBlockSegment {
  segment: [number, number];
  category: string;
  UUID?: string;
  actionType?: string;
}

export interface SponsorBlockState {
  enabled: boolean;
  categories?: string[];
  segments?: SponsorBlockSegment[];
  lastSkippedUuid?: string | null;
}

export interface SessionPatchBody {
  resuming?: boolean;
  timeout?: number;
}

export interface SessionPatchResponse {
  resuming: boolean;
  timeout: number;
}

export interface LyricsOptions {
  encodedTrack: string;
  lang?: string;
  source?: string;
  type?: string;
}

export interface GatewayVoiceStateData {
  guild_id?: string | null;
  channel_id?: string | null;
  user_id?: string | null;
  session_id?: string | null;
  connection_id?: string | null;
  self_mute?: boolean;
  self_deaf?: boolean;
}

export interface GatewayVoiceServerData {
  guild_id?: string | null;
  channel_id?: string | null;
  session_id?: string | null;
  connection_id?: string | null;
  endpoint?: string | null;
  token?: string | null;
  room?: string | null;
  fluxer_voice?: boolean;
  p2p?: boolean;
}

export interface GatewayVoiceStateUpdatePacket {
  op: 4;
  d: {
    guild_id: string;
    channel_id: string | null;
    self_mute: boolean;
    self_deaf: boolean;
    connection_id?: string;
    mutation_id: string;
  };
}

export interface IncomingGatewayPacket {
  op?: number;
  t?: string | null;
  d?: unknown;
}

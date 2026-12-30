import type {
  LoadTrackResponse,
  LoadType,
  PlaylistMeta,
  Severity,
} from "../types/protocol.js";
import { Track } from "./Track.js";

export interface LoadException {
  message?: string;
  severity: Severity;
  cause: string;
  trace?: string;
}

export class LoadResponse<TRequester = unknown> {
  public readonly loadType: LoadType;
  public readonly tracks: Track<TRequester>[];
  public readonly playlistInfo: PlaylistMeta | null;
  public readonly exception: LoadException | null;

  constructor(response: LoadTrackResponse, requester?: TRequester) {
    this.loadType = response.loadType;

    switch (response.loadType) {
      case "playlist":
        this.tracks = (response.data.tracks ?? []).map(
          (item) => new Track(item, requester),
        );
        this.playlistInfo = response.data.info ?? null;
        this.exception = null;
        break;
      case "search":
        this.tracks = (response.data ?? []).map(
          (item) => new Track(item, requester),
        );
        this.playlistInfo = null;
        this.exception = null;
        break;
      case "track":
        this.tracks = [new Track(response.data, requester)];
        this.playlistInfo = null;
        this.exception = null;
        break;
      case "error":
        this.tracks = [];
        this.playlistInfo = null;
        this.exception = response.data;
        break;
      default:
        this.tracks = [];
        this.playlistInfo = null;
        this.exception = null;
        break;
    }
  }
}

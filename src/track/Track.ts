import type { EncodedTrackPayload, TrackInfo } from "../types/protocol.js";

export class Track<TRequester = unknown> {
  public encoded: string;
  public info: TrackInfo;
  public pluginInfo: Record<string, unknown>;
  public userData: Record<string, unknown>;
  public requester?: TRequester;

  constructor(data: EncodedTrackPayload, requester?: TRequester) {
    this.encoded = data.encoded;
    this.pluginInfo = data.pluginInfo ?? {};
    this.userData = data.userData ?? {};
    this.requester = requester;
    this.info = {
      ...data.info,
      uri: data.info.uri ?? null,
      artworkUrl: data.info.artworkUrl ?? null,
      isrc: data.info.isrc ?? null,
    };
  }

  public toJSON(): EncodedTrackPayload {
    return {
      encoded: this.encoded,
      info: { ...this.info },
      pluginInfo: { ...this.pluginInfo },
      userData: { ...this.userData },
    };
  }
}

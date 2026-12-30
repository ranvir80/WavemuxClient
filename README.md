# wavemux-client

Lightweight, framework-agnostic TypeScript/Node.js client built natively for **WaveMux** (Fluxer LiveKit audio server).

Adapted from the MIT-licensed architecture of [Poru](https://github.com/parasop/poru), stripped of Lavalink v3 and Discord-specific adapter baggage, and rebuilt directly against WaveMux's exact HTTP REST, WebSocket, and Fluxer LiveKit voice contracts.

## Install

```bash
npm install wavemux-client
```

## Quick Start

```ts
import { WaveMuxClient } from "wavemux-client";

const wavemux = new WaveMuxClient({
  nodes: [
    {
      id: "main",
      host: "127.0.0.1",
      port: 3183, // Docker compose default is 3000
      password: "youshallnotpass",
      secure: false,
    },
  ],
  send: (_guildId, packet) => {
    // Forward op 4 voice state update over your Fluxer gateway socket
    fluxerWs.send(JSON.stringify(packet));
  },
  defaultSource: "youtube",
});

wavemux.on("trackStart", (player, track) => {
  console.log(`Now playing: ${track?.info.title}`);
});

wavemux.on("trackEnd", (player, track, event) => {
  console.log(`Ended (${event.reason}): ${track?.info.title}`);
});

wavemux.on("queueEnd", (player) => {
  console.log(`Queue finished in guild ${player.guildId}`);
});

// Forward Fluxer gateway packets (READY, VOICE_STATE_ACK, VOICE_STATE_UPDATE, VOICE_SERVER_UPDATE)
fluxerClient.on("raw", (packet) => {
  void wavemux.packetUpdate(packet);
});

await wavemux.init(botUserId);

const player = wavemux.createPlayer({
  guildId,
  voiceChannelId,
  textChannelId,
});

const result = await wavemux.resolve({ query: "lofi hip hop" });
player.queue.add(result.tracks);
await player.play();
```

## Optional Fluxer Adapter

```ts
import {
  VoiceStateTracker,
  attachFluxerClient,
  createFluxerSend,
} from "wavemux-client/fluxer";
```

## WaveMux Features Covered

- Dual **ESM + CJS + TypeScript types** (`exports` for `.` and `./fluxer`)
- Fluxer LiveKit voice payload (`wss://` endpoint normalization, `READY.session_id` fallback, `connection_id` + `mutation_id` on `op: 4`, seamless mid-track JWT rotation)
- Full `TrackEndReason` handling (`finished`, `stopped`, `loadFailed`, `replaced`, `cleanup`, `gapless`, `crossfading`)
- Preload / gapless / crossfade (`player.preload(track)`, `player.setFading(...)`, `player.setCrossfade(...)`)
- Audio controls (`setVolume` 0–1000, `setLoudnessNormalizer`, `setDucking`, all 20 built-in WaveMux filters + bassboost/nightcore/vaporwave/8D presets)
- Mix layers (`getMixes`, `addMix`, `updateMix`, `removeMix`)
- SponsorBlock (`getSponsorBlock`, `updateSponsorBlock`, `setSponsorBlockSegments`, `clearSponsorBlock`)
- Lyrics & chapters (`getLyrics`, `getChapters`, `subscribeLyrics`, `unsubscribeLyrics`)
- Source health events, session resuming (`{ resuming: true, timeout }`), exponential backoff reconnect, typed `WaveMuxHttpError`

## Scripts

```bash
npm run type-check
npm run build
npm test
```

## License

MIT — see [LICENSE](LICENSE). Originally based on [Poru](https://github.com/parasop/poru) (`Copyright (c) 2024 parasop`).

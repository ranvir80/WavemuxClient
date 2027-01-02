import assert from "node:assert/strict";
import http from "node:http";
import { describe, it } from "node:test";
import { WebSocketServer } from "ws";
import {
  LoadResponse,
  Queue,
  Track,
  WaveMuxClient,
  WaveMuxHttpError,
  normalizeVoiceEndpoint,
} from "../dist/index.js";
import {
  VoiceStateTracker,
  attachFluxerClient,
  createFluxerSend,
} from "../dist/fluxer.js";
import { EventEmitter } from "node:events";

function sampleTrack(id = "t1", title = "Song") {
  return {
    encoded: `enc_${id}`,
    info: {
      identifier: id,
      isSeekable: true,
      author: "Artist",
      length: 180_000,
      isStream: false,
      position: 0,
      title,
      uri: `https://example.com/${id}`,
      artworkUrl: null,
      isrc: null,
      sourceName: "youtube",
    },
  };
}

describe("wavemux-client", () => {
  it("normalizeVoiceEndpoint converts bare hosts and HTTP schemes to ws(s)", () => {
    assert.equal(normalizeVoiceEndpoint("voice.fluxer.app"), "wss://voice.fluxer.app");
    assert.equal(normalizeVoiceEndpoint("https://voice.fluxer.app"), "wss://voice.fluxer.app");
    assert.equal(normalizeVoiceEndpoint("http://127.0.0.1:7880"), "ws://127.0.0.1:7880");
    assert.equal(normalizeVoiceEndpoint("wss://voice.fluxer.app"), "wss://voice.fluxer.app");
  });

  it("LoadResponse parses track, search, playlist, empty, and error shapes", () => {
    const single = new LoadResponse({ loadType: "track", data: sampleTrack("a") }, "u1");
    assert.equal(single.tracks.length, 1);
    assert.equal(single.tracks[0]?.requester, "u1");
    assert.equal(single.playlistInfo, null);

    const search = new LoadResponse({ loadType: "search", data: [sampleTrack("s1"), sampleTrack("s2")] });
    assert.equal(search.tracks.length, 2);

    const playlist = new LoadResponse({
      loadType: "playlist",
      data: { info: { name: "Mix", selectedTrack: 0 }, tracks: [sampleTrack("p1")] },
    });
    assert.equal(playlist.playlistInfo?.name, "Mix");
    assert.equal(playlist.tracks[0]?.encoded, "enc_p1");

    const empty = new LoadResponse({ loadType: "empty", data: {} });
    assert.equal(empty.tracks.length, 0);

    const err = new LoadResponse({
      loadType: "error",
      data: { message: "boom", severity: "common", cause: "TEST" },
    });
    assert.equal(err.exception?.message, "boom");
  });

  it("Queue supports add, first, remove, shuffle, and clear", () => {
    const q = new Queue();
    q.add([new Track(sampleTrack("1")), new Track(sampleTrack("2"))]);
    q.add(new Track(sampleTrack("3")));
    assert.equal(q.size, 3);
    assert.equal(q.first()?.info.identifier, "1");
    assert.equal(q.remove(1)?.info.identifier, "2");
    q.shuffle();
    assert.equal(q.size, 2);
    assert.equal(q.clear().length, 2);
    assert.equal(q.size, 0);
  });

  it("end-to-end: WS handshake, session resume PATCH, Fluxer voice + JWT rotation, preload, gapless, filters, mix, sponsorblock, error handling", async () => {
    const requests: Array<{ method: string; url: string; body: unknown; auth?: string }> = [];
    let wsHeaders: http.IncomingHttpHeaders = {};
    let activeSocket: import("ws").WebSocket | null = null;

    const server = http.createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      const raw = Buffer.concat(chunks).toString("utf8");
      const body = raw ? JSON.parse(raw) : undefined;
      const url = req.url ?? "/";
      requests.push({ method: req.method ?? "GET", url, body, auth: req.headers.authorization });

      const json = (status: number, payload: unknown) => {
        res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
        res.end(JSON.stringify(payload));
      };

      if (url === "/health") return json(200, { status: "ok", uptime: 42 });
      if (url === "/v4/info") {
        return json(200, {
          version: { semver: "1.0.0", major: 1, minor: 0, patch: 0 },
          buildTime: 0,
          git: { branch: "main", commit: "abc", commitTime: 0 },
          node: process.version,
          voice: { name: "wavemux-fluxer-livekit", version: "1.2.4" },
          isWavemux: true,
          sourceManagers: ["youtube"],
          filters: ["equalizer", "timescale"],
          plugins: [],
        });
      }
      if (url.startsWith("/v4/loadtracks")) {
        return json(200, { loadType: "track", data: sampleTrack("yt1", "Demo Track") });
      }
      if (url.startsWith("/v4/sessions/sess_123/players/1489002100000043904/mix")) {
        if (req.method === "POST") return json(200, { id: "mix1", track: sampleTrack("m1"), volume: 0.5 });
        res.writeHead(204);
        return res.end();
      }
      if (url.startsWith("/v4/sessions/sess_123/players/1489002100000043904/sponsorblock")) {
        return json(200, { enabled: true, categories: ["sponsor"] });
      }
      if (url === "/v4/sessions/sess_123") {
        return json(200, { resuming: true, timeout: 60 });
      }
      if (url === "/v4/sessions/sess_123/players/1489002100000043904") {
        if (req.method === "DELETE") {
          res.writeHead(204);
          return res.end();
        }
        return json(200, {
          guildId: "1489002100000043904",
          track: null,
          volume: 100,
          paused: false,
          filters: {},
          state: { time: Date.now(), position: 0, connected: true, ping: 22 },
          voice: {},
        });
      }
      if (url === "/v4/loadlyrics?encodedTrack=enc_yt1&lang=en") {
        return json(200, { loadType: "empty", data: {} });
      }
      return json(404, { timestamp: Date.now(), status: 404, error: "Not Found", message: "nope", path: url });
    });

    const wss = new WebSocketServer({ server, path: "/v4/websocket" });
    wss.on("headers", (headers) => {
      headers.push("iamwavemux: true");
    });
    wss.on("connection", (ws, req) => {
      wsHeaders = req.headers;
      activeSocket = ws;
      ws.send(JSON.stringify({ op: "ready", resumed: false, sessionId: "sess_123" }));
    });

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address() as { port: number };
    const sentPackets: unknown[] = [];

    const client = new WaveMuxClient({
      nodes: [{ id: "main", host: "127.0.0.1", port: addr.port, password: "secret" }],
      send: (_guildId, pkt) => {
        sentPackets.push(pkt);
      },
      resume: true,
      resumeTimeout: 60,
    });

    try {
      await client.init("1489002100000043901");
      assert.equal(wsHeaders["authorization"], "secret");
      assert.equal(wsHeaders["user-id"], "1489002100000043901");
      assert.equal(wsHeaders["client-name"], "wavemux-client/1.0.0");

      const node = client.getNode("main");
      assert.equal(node.isWavemux, true);
      assert.equal(node.sessionId, "sess_123");
      assert.equal((await client.getHealth()).status, "ok");

      const sessionPatch = requests.find((r) => r.url === "/v4/sessions/sess_123");
      assert.deepEqual(sessionPatch?.body, { resuming: true, timeout: 60 });

      const player = client.createPlayer({
        guildId: "1489002100000043904",
        voiceChannelId: "1489002100000043905",
      });
      assert.equal(sentPackets.length, 1);

      await client.packetUpdate({ t: "READY", d: { session_id: "gw_sess_1" } });
      await client.packetUpdate({
        t: "VOICE_STATE_ACK",
        d: { guild_id: "1489002100000043904", connection_id: "conn_1" },
      });
      await client.packetUpdate({
        t: "VOICE_SERVER_UPDATE",
        d: { guild_id: "1489002100000043904", endpoint: "voice.fluxer.local", token: "jwt_1" },
      });

      const voicePatch1 = requests.find((r) => r.url.endsWith("/players/1489002100000043904") && (r.body as { voice?: unknown })?.voice);
      assert.equal((voicePatch1?.body as { voice: { endpoint: string; sessionId: string; connectionId?: string } }).voice.endpoint, "wss://voice.fluxer.local");
      assert.equal((voicePatch1?.body as { voice: { sessionId: string } }).voice.sessionId, "gw_sess_1");
      assert.equal((voicePatch1?.body as { voice: { connectionId?: string } }).voice.connectionId, "conn_1");

      // Rotate token cleanly mid-track.
      await client.packetUpdate({
        t: "VOICE_SERVER_UPDATE",
        d: { guild_id: "1489002100000043904", endpoint: "voice.fluxer.local", token: "jwt_2" },
      });
      // Switch to Fluxer's new fluxer_voice backend (QUIC/DAVE).
      await client.packetUpdate({
        t: "VOICE_SERVER_UPDATE",
        d: {
          guild_id: "1489002100000043904",
          endpoint: "voice.fluxer.local",
          token: "fv_tok_1",
          connection_id: "conn_fv_1",
          fluxer_voice: true,
        },
      });
      const voicePatches = requests.filter((r) => r.url.endsWith("/players/1489002100000043904") && (r.body as { voice?: unknown })?.voice);
      assert.equal(voicePatches.length, 3);
      const fvVoice = (voicePatches[2]?.body as { voice: { backend?: string; fluxer_voice?: boolean; connectionId?: string } }).voice;
      assert.equal(fvVoice.backend, "fluxer_voice");
      assert.equal(fvVoice.fluxer_voice, true);
      assert.equal(fvVoice.connectionId, "conn_fv_1");

      const loaded = await client.resolve({ query: "lofi" });
      const track1 = loaded.tracks[0]!;
      const track2 = new Track(sampleTrack("yt2", "Next Track"));
      await player.play(track1);
      await player.preload(track2);
      await player.filters.setBassboost(3);
      await player.setLoudnessNormalizer(true);
      await player.addMix(track2, 0.5);
      await player.updateSponsorBlock({ enabled: true, categories: ["sponsor"] });
      await player.getLyrics("en");

      // TrackEndEvent must receive the actual ended track (not null) and promote preloaded track on gapless.
      const endedTitles: Array<string | null> = [];
      client.on("trackEnd", (_p, track) => {
        endedTitles.push(track?.info.title ?? null);
      });
      activeSocket!.send(
        JSON.stringify({
          op: "event",
          type: "TrackEndEvent",
          guildId: "1489002100000043904",
          track: sampleTrack("yt1", "Demo Track"),
          reason: "gapless",
        }),
      );
      // Unknown WaveMux extension event must not throw.
      activeSocket!.send(
        JSON.stringify({
          op: "event",
          type: "VolumeChangedEvent",
          guildId: "1489002100000043904",
          volume: 80,
        }),
      );
      await new Promise((r) => setTimeout(r, 50));
      assert.deepEqual(endedTitles, ["Demo Track"]);
      assert.equal(player.currentTrack?.encoded, "enc_yt2");

      // Verify typed error on 404.
      await assert.rejects(
        () => node.rest.get("/v4/does-not-exist"),
        (err) => err instanceof WaveMuxHttpError && err.status === 404,
      );

      await player.destroy();
      // Disconnect packet should carry connection_id and channel_id: null.
      const leave = sentPackets[sentPackets.length - 1] as { d: { channel_id: null; connection_id: string } };
      assert.equal(leave.d.channel_id, null);
      assert.equal(leave.d.connection_id, "conn_fv_1");
    } finally {
      await client.destroy();
      wss.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("fluxer adapter tracks voice states and forwards packets", async () => {
    const emitter = new EventEmitter();
    const sent: unknown[] = [];
    const fakeFluxer = Object.assign(emitter, {
      user: { id: "1489002100000043901" },
      send: (pkt: unknown) => sent.push(pkt),
    });

    const client = new WaveMuxClient({
      nodes: [],
      send: createFluxerSend(fakeFluxer),
    });
    const tracker = new VoiceStateTracker();
    const detach = attachFluxerClient(client, fakeFluxer, { tracker });

    fakeFluxer.emit("raw", {
      t: "GUILD_CREATE",
      d: {
        id: "g1",
        voice_states: [{ user_id: "u1", channel_id: "c1" }],
      },
    });
    assert.equal(tracker.getUserChannel("g1", "u1"), "c1");
    assert.equal(tracker.countUsers("g1", "c1"), 1);

    fakeFluxer.emit("raw", {
      t: "VOICE_STATE_UPDATE",
      d: { guild_id: "g1", user_id: "u1", channel_id: null },
    });
    assert.equal(tracker.getUserChannel("g1", "u1"), null);

    client.sendGatewayPacket("g1", {
      op: 4,
      d: {
        guild_id: "g1",
        channel_id: "c1",
        self_mute: false,
        self_deaf: true,
        mutation_id: "m1",
      },
    });
    assert.equal(sent.length, 1);
    detach();
  });
});

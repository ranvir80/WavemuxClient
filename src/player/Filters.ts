import type {
  ChannelMixFilter,
  ChorusFilter,
  CompressorFilter,
  DistortionFilter,
  EchoFilter,
  EqualizerBand,
  EqualizerFilter,
  FlangerFilter,
  HighpassFilter,
  KaraokeFilter,
  LowpassFilter,
  PhaserFilter,
  PhonographFilter,
  ReverbFilter,
  RotationFilter,
  SpatialFilter,
  TapeFilter,
  TesseractFilter,
  TimescaleFilter,
  TremoloFilter,
  VibratoFilter,
  WaveMuxFilters,
} from "../types/filters.js";
import type { Player } from "./Player.js";

export class Filters {
  private readonly player: Player;
  private state: WaveMuxFilters = {};

  constructor(player: Player, initial?: WaveMuxFilters) {
    this.player = player;
    if (initial) {
      this.state = { ...initial };
    }
  }

  public toJSON(): WaveMuxFilters {
    return { ...this.state };
  }

  public async set(filters: WaveMuxFilters): Promise<this> {
    this.state = { ...filters };
    return this.apply();
  }

  public async clear(): Promise<this> {
    this.state = {};
    return this.apply();
  }

  private async updateKey<K extends keyof WaveMuxFilters>(
    key: K,
    value: WaveMuxFilters[K] | undefined | null,
  ): Promise<this> {
    if (value === undefined || value === null) {
      delete this.state[key];
    } else {
      this.state[key] = value;
    }
    return this.apply();
  }

  public setEqualizer(eq?: EqualizerFilter | EqualizerBand[] | null): Promise<this> {
    if (Array.isArray(eq)) {
      return this.updateKey("equalizer", { bands: eq });
    }
    return this.updateKey("equalizer", eq);
  }

  public setTimescale(timescale?: TimescaleFilter | null): Promise<this> {
    return this.updateKey("timescale", timescale);
  }

  public setKaraoke(karaoke?: KaraokeFilter | null): Promise<this> {
    return this.updateKey("karaoke", karaoke);
  }

  public setTremolo(tremolo?: TremoloFilter | null): Promise<this> {
    return this.updateKey("tremolo", tremolo);
  }

  public setVibrato(vibrato?: VibratoFilter | null): Promise<this> {
    return this.updateKey("vibrato", vibrato);
  }

  public setRotation(rotation?: RotationFilter | null): Promise<this> {
    return this.updateKey("rotation", rotation);
  }

  public setTesseract(tesseract?: TesseractFilter | null): Promise<this> {
    return this.updateKey("tesseract", tesseract);
  }

  public setDistortion(distortion?: DistortionFilter | null): Promise<this> {
    return this.updateKey("distortion", distortion);
  }

  public setChannelMix(channelMix?: ChannelMixFilter | null): Promise<this> {
    return this.updateKey("channelMix", channelMix);
  }

  public setLowpass(lowpass?: LowpassFilter | null): Promise<this> {
    return this.updateKey("lowpass", lowpass);
  }

  public setHighpass(highpass?: HighpassFilter | null): Promise<this> {
    return this.updateKey("highpass", highpass);
  }

  public setEcho(echo?: EchoFilter | null): Promise<this> {
    return this.updateKey("echo", echo);
  }

  public setReverb(reverb?: ReverbFilter | null): Promise<this> {
    return this.updateKey("reverb", reverb);
  }

  public setChorus(chorus?: ChorusFilter | null): Promise<this> {
    return this.updateKey("chorus", chorus);
  }

  public setPhaser(phaser?: PhaserFilter | null): Promise<this> {
    return this.updateKey("phaser", phaser);
  }

  public setFlanger(flanger?: FlangerFilter | null): Promise<this> {
    return this.updateKey("flanger", flanger);
  }

  public setSpatial(spatial?: SpatialFilter | null): Promise<this> {
    return this.updateKey("spatial", spatial);
  }

  public setCompressor(compressor?: CompressorFilter | null): Promise<this> {
    return this.updateKey("compressor", compressor);
  }

  public setPhonograph(phonograph?: PhonographFilter | null): Promise<this> {
    return this.updateKey("phonograph", phonograph);
  }

  public setTape(tape?: TapeFilter | null): Promise<this> {
    return this.updateKey("tape", tape);
  }

  public setBassboost(level: number): Promise<this> {
    if (!Number.isFinite(level) || level < 0 || level > 5) {
      throw new RangeError("Bassboost level must be between 0 and 5.");
    }
    if (level === 0) return this.setEqualizer(null);
    const gain = Math.min(1, level * 0.12);
    return this.setEqualizer([
      { band: 0, gain },
      { band: 1, gain: gain * 0.85 },
      { band: 2, gain: gain * 0.6 },
      { band: 3, gain: gain * 0.3 },
    ]);
  }

  public setNightcore(enabled: boolean): Promise<this> {
    return this.setTimescale(
      enabled ? { speed: 1.15, pitch: 1.15, rate: 1.0 } : null,
    );
  }

  public setVaporwave(enabled: boolean): Promise<this> {
    return this.setTimescale(
      enabled ? { speed: 0.85, pitch: 0.85, rate: 1.0 } : null,
    );
  }

  public set8D(enabled: boolean): Promise<this> {
    return this.setRotation(enabled ? { rotationHz: 0.2 } : null);
  }

  public async apply(): Promise<this> {
    await this.player.node.rest.updatePlayer(this.player.guildId, {
      filters: this.toJSON(),
    });
    return this;
  }
}

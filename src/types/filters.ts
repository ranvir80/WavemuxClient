export interface AnimationTransition {
  durationMs: number;
  curve?: string;
}

export interface EqualizerBand {
  band: number;
  gain: number;
}

export interface EqualizerFilter {
  bands?: EqualizerBand[];
  transition?: AnimationTransition;
}

export interface TimescaleFilter {
  speed?: number;
  pitch?: number;
  rate?: number;
  transition?: AnimationTransition;
}

export interface KaraokeFilter {
  level?: number;
  monoLevel?: number;
  filterBand?: number;
  filterWidth?: number;
  transition?: AnimationTransition;
  alpha?: number;
}

export interface TremoloFilter {
  frequency?: number;
  depth?: number;
  transition?: AnimationTransition;
  alpha?: number;
}

export interface VibratoFilter {
  frequency?: number;
  depth?: number;
  transition?: AnimationTransition;
  alpha?: number;
}

export interface RotationFilter {
  rotationHz?: number;
  transition?: AnimationTransition;
  alpha?: number;
}

export interface TesseractFilter {
  rotationHz?: number;
  transition?: AnimationTransition;
  alpha?: number;
}

export interface DistortionFilter {
  sinOffset?: number;
  sinScale?: number;
  cosOffset?: number;
  cosScale?: number;
  tanOffset?: number;
  tanScale?: number;
  offset?: number;
  scale?: number;
  transition?: AnimationTransition;
  alpha?: number;
}

export interface ChannelMixFilter {
  leftToLeft?: number;
  leftToRight?: number;
  rightToLeft?: number;
  rightToRight?: number;
  transition?: AnimationTransition;
}

export interface LowpassFilter {
  smoothing?: number;
  targetAlpha?: number;
  logSmoothing?: number;
  transition?: AnimationTransition;
}

export interface HighpassFilter {
  smoothing?: number;
  targetAlpha?: number;
  transition?: AnimationTransition;
}

export interface EchoFilter {
  delay?: number;
  feedback?: number;
  mix?: number;
  transition?: AnimationTransition;
  alpha?: number;
}

export interface ReverbFilter {
  roomSize?: number;
  damping?: number;
  wetLevel?: number;
  dryLevel?: number;
  width?: number;
  mix?: number;
  transition?: AnimationTransition;
  alpha?: number;
}

export interface ChorusFilter {
  rate?: number;
  depth?: number;
  feedback?: number;
  delay?: number;
  mix?: number;
  transition?: AnimationTransition;
  alpha?: number;
}

export interface PhaserFilter {
  rate?: number;
  depth?: number;
  feedback?: number;
  delay?: number;
  mix?: number;
  stages?: number;
  minFrequency?: number;
  maxFrequency?: number;
  transition?: AnimationTransition;
  alpha?: number;
}

export interface FlangerFilter {
  rate?: number;
  depth?: number;
  feedback?: number;
  delay?: number;
  mix?: number;
  transition?: AnimationTransition;
  alpha?: number;
}

export interface SpatialFilter {
  x?: number;
  y?: number;
  z?: number;
  depth?: number;
  rate?: number;
  transition?: AnimationTransition;
  alpha?: number;
}

export interface CompressorFilter {
  threshold?: number;
  ratio?: number;
  attack?: number;
  release?: number;
  gain?: number;
  makeupGain?: number;
  transition?: AnimationTransition;
  alpha?: number;
}

export interface PhonographFilter {
  frequency?: number;
  depth?: number;
  crackle?: number;
  flutter?: number;
  room?: number;
  micAgc?: number;
  drive?: number;
  transition?: AnimationTransition;
  alpha?: number;
}

export interface TapeFilter {
  duration?: number;
  type?: "start" | "stop";
  curve?: string;
}

export interface WaveMuxFilters {
  equalizer?: EqualizerFilter | EqualizerBand[];
  timescale?: TimescaleFilter;
  karaoke?: KaraokeFilter;
  tremolo?: TremoloFilter;
  vibrato?: VibratoFilter;
  rotation?: RotationFilter;
  tesseract?: TesseractFilter;
  distortion?: DistortionFilter;
  channelMix?: ChannelMixFilter;
  lowpass?: LowpassFilter;
  highpass?: HighpassFilter;
  echo?: EchoFilter;
  reverb?: ReverbFilter;
  chorus?: ChorusFilter;
  phaser?: PhaserFilter;
  flanger?: FlangerFilter;
  spatial?: SpatialFilter;
  compressor?: CompressorFilter;
  phonograph?: PhonographFilter;
  tape?: TapeFilter;
  [key: string]: unknown;
}

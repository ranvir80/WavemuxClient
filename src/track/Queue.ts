import type { Track } from "./Track.js";

export class Queue<TRequester = unknown> extends Array<Track<TRequester>> {
  public get size(): number {
    return this.length;
  }

  public first(): Track<TRequester> | undefined {
    return this[0];
  }

  public add(track: Track<TRequester> | Track<TRequester>[]): this {
    if (Array.isArray(track)) {
      this.push(...track);
    } else {
      this.push(track);
    }
    return this;
  }

  public remove(index: number): Track<TRequester> | undefined {
    if (index < 0 || index >= this.length) return undefined;
    return super.splice(index, 1)[0];
  }

  public clear(): Track<TRequester>[] {
    return super.splice(0);
  }

  public shuffle(): this {
    for (let i = this.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const a = this[i]!;
      const b = this[j]!;
      this[i] = b;
      this[j] = a;
    }
    return this;
  }
}

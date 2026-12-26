const SOUNDS = ['band', 'murmur', 'ring', 'receiver', 'trapdoor', 'whistle', 'cards', 'card', 'flip', 'glass', 'gasp', 'win'] as const;
export type Sound = (typeof SOUNDS)[number];

const LEVEL: Partial<Record<Sound, number>> = { band: 0.42, murmur: 0.3, ring: 0.7, card: 0.6, cards: 0.7, glass: 0.4, gasp: 0.6 };

const LOOPS: readonly Sound[] = ['murmur', 'band'];
/** iPhones only allow sound once a finger lifts, everything else already when it lands. */
const WAKERS = ['pointerdown', 'pointerup', 'keydown'] as const;

/** The bar's sound. Waits for the first click, rests while the page is hidden, and a missing file is simply silent. */
export class Audio {
  private context?: AudioContext;
  private master?: GainNode;
  private room?: GainNode;
  private readonly buffers = new Map<Sound, AudioBuffer>();
  private readonly playing = new Map<Sound, AudioBufferSourceNode>();
  private on = true;
  private readonly wake = (): void => {
    if (!this.context) void this.start();
    else if (this.context.state !== 'running') void this.context.resume().catch(() => undefined);
  };
  private readonly rest = (): void => {
    const { context } = this;
    void (document.hidden ? context?.suspend() : context?.resume())?.catch(() => undefined);
  };

  constructor() {
    for (const event of WAKERS) window.addEventListener(event, this.wake);
    document.addEventListener('visibilitychange', this.rest);
  }

  private async start(): Promise<void> {
    if (this.context) return;
    const context = new AudioContext();
    this.context = context;
    this.master = context.createGain();
    this.master.gain.value = this.on ? 1 : 0;
    this.master.connect(context.destination);
    this.room = context.createGain();
    this.room.connect(this.master);
    await Promise.all(SOUNDS.map(async (name) => {
      await this.load(context, name);
      if (LOOPS.includes(name)) this.loop(name);
    }));
  }

  private async load(context: AudioContext, name: Sound): Promise<void> {
    try {
      const response = await fetch(`${import.meta.env.BASE_URL}sound/${name}.mp3`);
      const isSound = response.ok && !(response.headers.get('content-type') ?? '').includes('html');
      if (isSound) this.buffers.set(name, await context.decodeAudioData(await response.arrayBuffer()));
    } catch {
      this.buffers.delete(name);
    }
  }

  private source(name: Sound, into: GainNode | undefined, loop: boolean): AudioBufferSourceNode | undefined {
    const buffer = this.buffers.get(name);
    if (!this.context || !into || !buffer) return undefined;
    const node = this.context.createBufferSource();
    const gain = this.context.createGain();
    gain.gain.value = LEVEL[name] ?? 0.65;
    node.buffer = buffer;
    node.loop = loop;
    node.connect(gain).connect(into);
    node.start();
    return node;
  }

  private loop(name: Sound): void {
    const node = this.source(name, this.room, true);
    if (node) this.playing.set(name, node);
  }

  play(name: Sound): void {
    // Sounds started while the page is hidden would all go off together on the way back.
    if (this.context?.state !== 'running') return;
    const node = this.source(name, this.master, false);
    if (node) this.playing.set(name, node);
  }

  halt(name: Sound): void {
    this.playing.get(name)?.stop();
    this.playing.delete(name);
  }

  /** Cuts the band and the chatter dead, or brings them back. */
  hush(quiet: boolean): void {
    if (!this.context || !this.room) return;
    const { gain } = this.room;
    const now = this.context.currentTime;
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(gain.value, now);
    gain.linearRampToValueAtTime(quiet ? 0 : 1, now + (quiet ? 0.05 : 0.9));
  }

  setOn(on: boolean): void {
    this.on = on;
    if (this.context && this.master) this.master.gain.setTargetAtTime(on ? 1 : 0, this.context.currentTime, 0.05);
  }

  dispose(): void {
    for (const event of WAKERS) window.removeEventListener(event, this.wake);
    document.removeEventListener('visibilitychange', this.rest);
    void this.context?.close();
  }
}

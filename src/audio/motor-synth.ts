interface Voice {
  oscillator: OscillatorNode;
  harmonic: OscillatorNode;
  gain: GainNode;
  harmonicGain: GainNode;
  panner: StereoPannerNode;
}

/** Four-motor WebAudio synth driven directly by the simulation's RPM values. */
export class MotorSynth {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private voices: Voice[] = [];
  private noiseGain: GainNode | null = null;
  private windGain: GainNode | null = null;
  private volume = 0.32;
  muted = false;
  unlocked = false;

  unlock(): void {
    if (this.context) {
      void this.context.resume();
      return;
    }
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    const ctx = new Ctor();
    this.context = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : this.volume;
    this.compressor = ctx.createDynamicsCompressor();
    this.compressor.threshold.value = -18;
    this.compressor.knee.value = 18;
    this.compressor.ratio.value = 4;
    this.compressor.attack.value = 0.008;
    this.compressor.release.value = 0.2;
    this.master.connect(this.compressor);
    this.compressor.connect(ctx.destination);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 2600;
    filter.Q.value = 0.7;
    filter.connect(this.master);

    for (let i = 0; i < 4; i++) {
      const oscillator = ctx.createOscillator();
      oscillator.type = 'sawtooth';
      oscillator.frequency.value = 80;
      const harmonic = ctx.createOscillator();
      harmonic.type = 'square';
      harmonic.frequency.value = 160;
      const harmonicGain = ctx.createGain();
      harmonicGain.gain.value = 0.15;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      const panner = ctx.createStereoPanner();
      panner.pan.value = i === 0 || i === 3 ? 0.42 : -0.42;
      oscillator.connect(gain);
      harmonic.connect(harmonicGain);
      harmonicGain.connect(gain);
      gain.connect(panner);
      panner.connect(filter);
      oscillator.start();
      harmonic.start();
      this.voices.push({ oscillator, harmonic, gain, harmonicGain, panner });
    }

    // Propwash / wind noise bed.
    const buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let seed = 1234567;
    for (let i = 0; i < data.length; i++) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      data[i] = (seed / 4294967296) * 2 - 1;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;
    const bandpass = ctx.createBiquadFilter();
    bandpass.type = 'bandpass';
    bandpass.frequency.value = 420;
    bandpass.Q.value = 0.8;
    this.noiseGain = ctx.createGain();
    this.noiseGain.gain.value = 0;
    noise.connect(bandpass);
    bandpass.connect(this.noiseGain);
    this.noiseGain.connect(this.master);
    noise.start();

    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'lowpass';
    windFilter.frequency.value = 700;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    noise.connect(windFilter);
    windFilter.connect(this.windGain);
    this.windGain.connect(this.master);

    this.unlocked = true;
    void ctx.resume();
  }

  update(rpmNorm: number[], propwash: number, airspeedKmh: number, dt: number): void {
    if (!this.context || !this.master) return;
    const now = this.context.currentTime;
    for (let i = 0; i < this.voices.length; i++) {
      const rpm = Math.max(0, Math.min(1, rpmNorm[i] ?? 0));
      const voice = this.voices[i];
      const bladePass = 48 + rpm * 930 + (i - 1.5) * 1.7;
      voice.oscillator.frequency.setTargetAtTime(bladePass, now, 0.02);
      voice.harmonic.frequency.setTargetAtTime(bladePass * 2.02 + 3, now, 0.02);
      const level = Math.pow(rpm, 1.35) * 0.2;
      voice.gain.gain.setTargetAtTime(level, now, 0.03);
      voice.harmonicGain.gain.setTargetAtTime(0.14 + rpm * 0.22, now, 0.03);
    }
    const noiseLevel = 0.02 + propwash * 0.6;
    this.noiseGain?.gain.setTargetAtTime(this.muted ? 0 : noiseLevel, now, 0.04);
    this.windGain?.gain.setTargetAtTime(this.muted ? 0 : Math.min(0.16, airspeedKmh / 900), now, 0.08);
    void dt;
  }

  setVolume(value: number): void {
    this.volume = Math.max(0, Math.min(1, value));
    if (this.master && this.context) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume * 0.55, this.context.currentTime, 0.05);
    }
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.master && this.context) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume * 0.55, this.context.currentTime, 0.05);
    }
    return this.muted;
  }

  setPaused(paused: boolean): void {
    if (!this.context) return;
    if (paused) void this.context.suspend();
    else void this.context.resume();
  }

  get active(): boolean {
    return this.unlocked && !this.muted;
  }
}

function synthesize({ preset, seed, pitch, seconds, intensity, bpm, bars, notes }) {
  if (!Number.isInteger(seed) || seed < 1 || seed > 2147483646) throw Error('seedError');
  if (preset === 'notes') {
    if (![2, 4].includes(bars) || !Number.isInteger(bpm) || bpm < 40 || bpm > 200 ||
        notes.length !== 8 || notes.some(n => !Number.isInteger(n) || n < 0 || n > 36))
      throw Error('tempoError');
    return zzfxM([0.32, 0, 261.6256, 0.008, 0.035, 0.66, 0, 0.8], notes, bpm, bars);
  }
  const ambience = preset === 'wind' || preset === 'rain';
  if (!Number.isFinite(seconds) || seconds < (ambience ? 4 : 0.1) || seconds > (ambience ? 12 : 3))
    throw Error('durationError');
  const frames = Math.round(44100 * seconds);
  if (ambience) {
    // Run the same noise through the filter twice so the first frame inherits
    // the last one's history. The gust envelope is periodic too.
    const wave = new Float32Array(frames);
    let low = 0;
    for (let pass = 0; pass < 2; pass++) {
      let state = seed;
      for (let i = 0; i < frames; i++) {
        state = state * 48271 % 2147483647;
        const noise = state / 1073741824 - 1;
        const phase = 2 * Math.PI * i / frames;
        const gust = 0.65 + 0.23 * Math.sin(phase) + 0.12 * Math.sin(phase * 3);
        low += (noise - low) * (preset === 'wind' ? 0.026 * gust : 0.18);
        wave[i] = (preset === 'wind' ? low * 2 * gust : (noise - low) * 0.23) * intensity / 100;
      }
    }
    return wave;
  }
  const ratio = 2 ** (pitch / 12);
  const [hz, shape, slide, jump, noise] = {
    coin: [740, 0, 0, 370, 0],
    hit: [155, 1, -0.15, 0, 1.6],
    jump: [225, 1, 1.3, 0, 0],
    laser: [1000, 2, -1.7, 0, 0],
  }[preset];
  const attack = 132;
  const samples = zzfxG(0.56, 0, hz * ratio, attack / 44100, 0, (frames - attack + 0.5) / 44100,
    shape, 1, slide * ratio / seconds, 0, jump * ratio, seconds * 0.18,
    0, noise, 0, 0, 0, 1, 0, 0, 0, seed);
  return samples;
}

// ZzFX Music Renderer 2.0.3, Keith Clark and Frank Force (MIT).
// See assets/ZzFXM-LICENSE.txt. One centered instrument, one note per beat.
// Round absolute beat positions instead of accumulating truncated sixteenths.
// Mixing modulo the cycle folds every release into the next pass.
function zzfxM(instrument, notes, bpm, bars) {
  const beat = 44100 * 60 / bpm;
  const cycle = new Float32Array(Math.round(beat * bars * 4));
  const cache = new Map();
  for (let i = 0; i < bars * 4; i++) {
    const note = notes[i % notes.length];
    if (!note) continue;
    if (!cache.has(note)) {
      const parameters = [...instrument];
      parameters[2] *= 2 ** ((note - 12) / 12);
      cache.set(note, zzfxG(...parameters));
    }
    const samples = cache.get(note);
    const offset = Math.round(i * beat);
    for (let j = 0; j < samples.length; j++) {
      cycle[(offset + j) % cycle.length] += samples[j];
    }
  }
  return cycle;
}

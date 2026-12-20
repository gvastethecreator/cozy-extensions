// Storyboard panels read best as landscape film frames.
const CINEMATIC_PANEL_ASPECT = 16 / 9;

/** Keep an existing sheet's layout. For a new size, aim for 16:9 panels. */
export function getCinematicGrid(frames: number, sheetAspect: number, saved?: Record<string, unknown>) {
  const rows = Number(saved?.rows);
  const cols = Number(saved?.cols);
  if (Number.isInteger(rows) && rows > 0 && Number.isInteger(cols) && cols > 0 && rows * cols === frames) {
    return { rows, cols };
  }
  let best = { rows: 1, cols: frames };
  let bestScore = Infinity;
  for (let rows = 1; rows <= frames; rows += 1) {
    if (frames % rows !== 0) continue;
    const cols = frames / rows;
    const score = Math.abs(Math.log((sheetAspect * rows) / cols / CINEMATIC_PANEL_ASPECT));
    // On a tie, the later split has wider panels; keep it.
    if (score <= bestScore + 1e-9) {
      best = { rows, cols };
      bestScore = score;
    }
  }
  return best;
}

export const SAMPLE = [
  'Extreme Wide',
  'Full',
  'Medium',
  'POV',
  'Close-Up',
  'Over the Shoulder',
  'Wide',
  'Extreme Close-Up',
  'Extreme Wide',
];
export const pictures: Record<string, string> = {
  'Extreme Wide': 'panoramic',
  Wide: 'wide',
  Full: 'full',
  Medium: 'medium',
  'Close-Up': 'close-up',
  'Extreme Close-Up': 'detail',
  POV: 'pov',
  'Over the Shoulder': 'over-shoulder',
};
export const auto =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 61"><rect width="100" height="61" fill="#3b3434"/><path d="M50 10Q52 30 71 31Q52 33 50 52Q48 33 29 31Q48 30 50 10M69 8L71 15L78 17L71 19L69 26L67 19L60 17L67 15Z" fill="#ffe3ba"/></svg>';


/** Keep hidden picks in the open editor only. Jobs and saved drafts see visible picks. */
export function splitShots(shots: Record<string, string>, frames: number) {
  const visible: Record<string, string> = {};
  const hidden: Record<string, string> = {};
  for (const [index, shot] of Object.entries(shots)) {
    if (Number(index) < frames) visible[index] = shot;
    else hidden[index] = shot;
  }
  return { visible, hidden };
}

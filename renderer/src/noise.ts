export interface FbmOptions {
  /** Number of noise layers summed (default 3). */
  octaves?: number;
  /** Frequency multiplier per octave (default 2). */
  lacunarity?: number;
  /** Amplitude multiplier per octave (default 0.5). */
  gain?: number;
}

/** Pseudo-random value in [-1, 1] for an integer lattice point. */
function latticeValue(ix: number, iy: number, seed: number): number {
  let h = Math.imul(ix, 0x27d4eb2d) ^ Math.imul(iy, 0x165667b1) ^ Math.imul(seed, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 0x7fffffff - 1;
}

/** Quintic fade: zero first and second derivatives at the lattice points. */
function fade(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function mix(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Smooth, deterministic 2D value noise in [-1, 1] with unit feature size. */
export function noise2D(x: number, y: number, seed = 0): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const u = fade(x - ix);
  const v = fade(y - iy);
  const top = mix(latticeValue(ix, iy, seed), latticeValue(ix + 1, iy, seed), u);
  const bottom = mix(latticeValue(ix, iy + 1, seed), latticeValue(ix + 1, iy + 1, seed), u);
  return Math.max(-1, Math.min(1, mix(top, bottom, v)));
}

/** Fractal (multi-octave) value noise, normalized to [-1, 1]. */
export function fbm2D(x: number, y: number, seed = 0, options: FbmOptions = {}): number {
  const { octaves = 3, lacunarity = 2, gain = 0.5 } = options;
  let sum = 0;
  let totalAmplitude = 0;
  let amplitude = 1;
  let frequency = 1;
  for (let octave = 0; octave < octaves; octave++) {
    sum += amplitude * noise2D(x * frequency, y * frequency, seed + octave);
    totalAmplitude += amplitude;
    amplitude *= gain;
    frequency *= lacunarity;
  }
  return totalAmplitude > 0 ? sum / totalAmplitude : 0;
}

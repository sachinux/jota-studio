// Colour-side randomness. Everything is a pure function of (seed, algorithmVersion, stream, key),
// so a node's colour never depends on how many nodes came before it.

import { hash01, makeRng } from '../core/rng.js';

export const ALGORITHM_VERSION = 1;

export function colourHash(seed, stream, key, algorithmVersion = ALGORITHM_VERSION) {
  return hash01(seed, algorithmVersion, 'colour', stream, key);
}

export function colourRng(seed, stream, algorithmVersion = ALGORITHM_VERSION) {
  return makeRng(seed, algorithmVersion, 'colour', stream);
}

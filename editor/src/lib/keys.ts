/** Which way an arrow key moves a horizontal slider or splitter: -1, 1, or 0 for other keys. */
export function horizontalStep(key: string): -1 | 0 | 1 {
  if (key === 'ArrowLeft') return -1;
  if (key === 'ArrowRight') return 1;
  return 0;
}

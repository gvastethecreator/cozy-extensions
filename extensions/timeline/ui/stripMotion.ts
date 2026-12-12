/** Keep the selected frame centered without moving the rest of Create. */
export function centerFrame(strip: HTMLElement) {
  const selected = strip.querySelector<HTMLButtonElement>('button[aria-pressed="true"]');
  if (!selected) return;
  const shift = selected.getBoundingClientRect().left - strip.getBoundingClientRect().left;
  strip.scrollTo({
    left: strip.scrollLeft + shift + (selected.offsetWidth - strip.clientWidth) / 2,
    behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
  });
}

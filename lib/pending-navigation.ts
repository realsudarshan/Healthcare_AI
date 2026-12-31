const GIVE_UP_AFTER_MS = 15_000;

let startedAt: number | null = null;

/**
 * Next.js drops a page change that is still loading if the URL is replaced
 * meanwhile. Code that replaces the URL in the background checks this first.
 */
export function startNavigation() {
  startedAt = Date.now();
}

export function finishNavigation() {
  startedAt = null;
}

export function isNavigating() {
  return startedAt !== null && Date.now() - startedAt < GIVE_UP_AFTER_MS;
}

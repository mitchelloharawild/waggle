/**
 * Moving between screens, and asking before a move loses changes that were not
 * saved. Links and the browser's back button both come through here. The parts
 * React needs are in navigation.tsx and unsaved.tsx.
 */

/** Another screen is shown, by a link or by the back button. Listen to this, not to popstate, which may yet be undone. */
export const CHANGED = "beekeep:navigate";

/** Saves a form without moving on. Resolves to whether it worked; it says itself what went wrong. */
export type Save = () => Promise<boolean>;

/** The forms on the screen, in the order they opened. */
export const forms = new Map<string, { dirty: boolean; save: Save | null }>();
export const dirtyForms = () => [...forms.values()].filter((f) => f.dirty);

/** The move waiting for an answer, or null. */
export interface Question {
  go: () => void;
  canSave: boolean;
}
let question: Question | null = null;
const listeners = new Set<() => void>();
export const currentQuestion = () => question;
export function ask(next: Question | null): void {
  question = next;
  for (const l of listeners) l();
}
export function onQuestion(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Do something that closes a form, after asking about changes in it. */
export function leave(go: () => void): void {
  const dirty = dirtyForms();
  if (dirty.length === 0) go();
  else ask({ go, canSave: dirty.every((f) => f.save) });
}

/** Each history entry holds its place in line, to tell how far the back button went. */
const PLACE = "beekeepPlace";
const placeOf = (state: unknown): number => Number((state as Record<string, unknown> | null)?.[PLACE]) || 0;
let place = 0;

/** A screen was accepted: nothing on the last one is asked about again. */
function moved() {
  forms.clear();
  window.dispatchEvent(new Event(CHANGED));
}

/** Go to another screen of the app. Does not ask about unsaved changes: `AppLink` and `leave` do. */
export function navigate(href: string, opts: { replace?: boolean } = {}): void {
  if (opts.replace) window.history.replaceState({ [PLACE]: place }, "", href);
  else window.history.pushState({ [PLACE]: ++place }, "", href);
  window.scrollTo(0, 0);
  moved();
}

/** How far a press of the back button went, while it is being undone to ask about unsaved changes. */
let undoing: number | null = null;
/** The next move through the history was agreed to. */
let agreed = false;

/** The browser has already moved when it says so. Go back to the form, ask, then move again. */
function onPopState(e: PopStateEvent) {
  const next = placeOf(e.state);
  if (undoing !== null) {
    e.stopImmediatePropagation();
    if (next !== place) return window.history.go(place - next);
    const steps = undoing;
    undoing = null;
    return leave(() => {
      agreed = true;
      window.history.go(steps);
    });
  }
  if (!agreed && next !== place && dirtyForms().length > 0) {
    e.stopImmediatePropagation();
    undoing = next - place;
    return window.history.go(-undoing);
  }
  agreed = false;
  place = next;
  moved();
}

/**
 * Called by src/instrumentation-client.ts, before Next.js listens for popstate
 * itself. Listeners run in the order they were added, and Next.js must not see
 * a move that is undone: it may load the page again, and the form with it.
 */
export function watchHistory(): void {
  place = placeOf(window.history.state);
  window.addEventListener("popstate", onPopState);
  // Closing or reloading the page. Only the browser's own question can be shown then.
  window.addEventListener("beforeunload", (e) => {
    if (dirtyForms().length > 0) e.preventDefault();
  });
}

/** The address of the screen shown. It stays the same while a move is being undone. */
let shown: string | null = null;
export function currentHref(): string {
  if (undoing === null || shown === null) shown = window.location.href;
  return shown;
}

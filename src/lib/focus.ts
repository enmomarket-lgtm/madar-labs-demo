/**
 * Moves the keyboard to an element a moment after the screen has changed, once the new part is drawn.
 * If the person has gone somewhere else in that moment (a field they began to type in), it stays where they put it:
 * a key must never land on a title because a timer fired between two of them.
 * `from`: where the person was when the move was asked for. Given by a caller that asks only later, after a save has answered.
 * Answers the timer, to cancel it when the screen goes away.
 */
export function focusSoon(target: string | (() => HTMLElement | null), delay = 60, from: Element | null = document.activeElement): number {
  return window.setTimeout(() => {
    const el = typeof target === "string" ? document.getElementById(target) : target(), now = document.activeElement;
    // Elsewhere than where they were when this was asked. These are not "elsewhere": the page itself, a button that went with
    // the old screen, and the part of the page the target is in (the frame takes the keyboard there when the address changes).
    if (now && now !== from && now !== document.body && now.isConnected && !now.contains(el)) return;
    el?.focus();
  }, delay);
}

import "@testing-library/jest-dom/vitest";
import { cleanup, configure } from "@testing-library/react";
import { toast } from "sonner";
import { afterEach } from "vitest";

// messages are kept outside React, so they are cleared too, or the next test would see them
afterEach(() => { cleanup(); toast.dismiss(); localStorage.clear(); });

// Screens are loaded on demand, so the first render of a file can take seconds on a busy machine (four were not
// always enough). This is only how long a test waits before giving up: a test that finds what it looks for is no slower.
configure({ asyncUtilTimeout: 8000 });

// The router builds a Request with an abort signal. In tests the signal comes from jsdom and Request from Node,
// and Node refuses a signal it did not make. Navigation in tests never needs to be aborted, so the signal is dropped.
const NodeRequest = globalThis.Request;
globalThis.Request = class extends NodeRequest {
  constructor(input: RequestInfo | URL, init?: RequestInit) {
    super(input, init ? { ...init, signal: undefined } : init);
  }
};

// jsdom lacks a few browser APIs that the component library expects
class Observer { observe() {} unobserve() {} disconnect() {} }
globalThis.ResizeObserver ??= Observer as unknown as typeof ResizeObserver;
globalThis.IntersectionObserver ??= Observer as unknown as typeof IntersectionObserver;
Element.prototype.scrollIntoView ??= () => {};
Element.prototype.hasPointerCapture ??= () => false;
Element.prototype.setPointerCapture ??= () => {};
Element.prototype.releasePointerCapture ??= () => {};
window.matchMedia ??= ((query: string) => ({ matches: false, media: query, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false })) as typeof window.matchMedia;

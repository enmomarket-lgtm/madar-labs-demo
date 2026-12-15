import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { live, watchServer } from "./live";

/** The browser's EventSource, driven by the test. */
class FakeSource {
  static last: FakeSource;
  static readonly CLOSED = 2;
  readyState = 0;
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  private named = new Map<string, () => void>();
  constructor(public url: string) { FakeSource.last = this; }
  addEventListener(name: string, fn: () => void) { this.named.set(name, fn); }
  close() { this.readyState = FakeSource.CLOSED; }
  opens() { this.readyState = 1; this.onopen?.(); }
  beats() { this.named.get("beat")?.(); }
  says(data: string) { this.onmessage?.({ data }); }
}

describe("listening to the server", () => {
  let topics: string[], stop: () => void;
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("EventSource", FakeSource);
    topics = [];
    stop = watchServer((t) => topics.push(t));
  });
  afterEach(() => { stop(); vi.unstubAllGlobals(); vi.useRealTimers(); });
  const source = () => FakeSource.last;

  it("trusts the stream once its first sign of life has come, not just because it opened", () => {
    source().opens();
    expect(live.connected).toBe(false);
    source().beats();
    expect(live.connected).toBe(true);
    source().says("receipts");
    expect(topics).toEqual(["receipts"]);
  });

  it("never trusts a stream whose lines are held back on the way, and still uses what arrives", () => {
    source().opens();
    vi.advanceTimersByTime(30_000);
    // the proxy lets everything through in one late piece
    source().beats(); source().beats(); source().says("receipts");
    expect(live.connected).toBe(false);
    expect(topics).toEqual(["receipts"]);
  });

  it("stops trusting a stream that went silent, and asks for everything again when it is back", () => {
    source().opens(); source().beats();
    vi.advanceTimersByTime(25_000); source().beats();
    expect(live.connected).toBe(true);
    vi.advanceTimersByTime(46_000);
    expect(live.connected).toBe(false);
    expect(topics).toEqual([]);
    source().beats();
    expect(live.connected).toBe(true);
    expect(topics).toEqual(["all"]);
  });

  it("is not trusted while the connection is interrupted, nor after it reopens until a sign of life comes", () => {
    source().opens(); source().beats();
    source().onerror?.();
    expect(live.connected).toBe(false);
    source().opens();
    expect(live.connected).toBe(false);
    source().beats();
    expect(live.connected).toBe(true);
    expect(topics).toEqual(["all"]);
  });

  it("opens a new stream a little later when the server closed this one, and is off for good once stopped", () => {
    const first = source();
    first.opens(); first.beats();
    first.close(); first.onerror?.();
    vi.advanceTimersByTime(15_000);
    expect(source()).not.toBe(first);
    source().opens(); source().beats();
    expect(live.connected).toBe(true);
    stop();
    expect(live.connected).toBe(false);
  });
});

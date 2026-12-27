import { describe, expect, it } from "vitest";
import { defaultDataset, readDataset } from "./dataset";

const memory = (first: Record<string, string> = {}) => { const kept = new Map(Object.entries(first)); return { kept, getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); } }; };

describe("which data the trial shows", () => {
  it("the default on a first visit", () => {
    expect(readDataset("", memory(), "lab")).toBe("lab");
    expect(readDataset("?lang=fr", memory(), "demo")).toBe("demo");
  });

  it("what the address asks for, remembered for the next visit", () => {
    const storage = memory();
    expect(readDataset("?data=demo", storage, "lab")).toBe("demo");
    expect(readDataset("", storage, "lab")).toBe("demo");
    expect(readDataset("?lang=ar&data=lab", storage, "demo")).toBe("lab");
    expect(readDataset("", storage, "demo")).toBe("lab");
  });

  it("anything else in the address or in the storage is no choice at all", () => {
    expect(readDataset("?data=everything", memory(), "lab")).toBe("lab");
    expect(readDataset("?data=everything", memory({ "madar-labs-data": "demo" }), "lab")).toBe("demo");
    expect(readDataset("", memory({ "madar-labs-data": "<script>" }), "lab")).toBe("lab");
  });

  it("works where the browser keeps nothing: the address still decides", () => {
    const closed = { getItem: () => { throw new Error("closed"); }, setItem: () => { throw new Error("closed"); } };
    expect(readDataset("?data=demo", closed, "lab")).toBe("demo");
    expect(readDataset("", closed, "lab")).toBe("lab");
    expect(readDataset("?data=demo", null, "lab")).toBe("demo");
  });
});

describe("the data a first visit opens on", () => {
  it("is the lab's own list on the published program, and the invented story where the tests run or a build asks for it", () => {
    expect(defaultDataset("production", undefined)).toBe("lab");
    expect(defaultDataset("development", undefined)).toBe("lab");
    expect(defaultDataset("test", undefined)).toBe("demo");
    expect(defaultDataset("production", "demo")).toBe("demo");
  });
});

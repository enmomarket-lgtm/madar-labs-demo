import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { focusSoon } from "./focus";

describe("focusSoon", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = `<button id="open">Open</button><h2 id="title" tabindex="-1">Title</h2><input id="field" />`;
  });
  afterEach(() => { vi.useRealTimers(); document.body.innerHTML = ""; });
  const el = (id: string) => document.getElementById(id)!;

  it("moves the keyboard to the element after the wait", () => {
    el("open").focus();
    focusSoon("title");
    expect(el("open")).toHaveFocus();
    vi.advanceTimersByTime(60);
    expect(el("title")).toHaveFocus();
  });

  it("also when the button that was pressed has gone with the old screen", () => {
    el("open").focus();
    focusSoon("title");
    el("open").remove();
    vi.advanceTimersByTime(60);
    expect(el("title")).toHaveFocus();
  });

  it("leaves it in the field the person went to meanwhile", () => {
    el("open").focus();
    focusSoon("title");
    el("field").focus();
    vi.advanceTimersByTime(60);
    expect(el("field")).toHaveFocus();
  });

  it("moves all the same when the keyboard is on the part of the page the element is in", () => {
    document.body.innerHTML = `<button id="open">Open</button><main id="content" tabindex="-1"><h2 id="title" tabindex="-1">Title</h2></main>`;
    el("open").focus();
    focusSoon("title");
    // the frame takes the keyboard to the page when the address changes: that is nowhere in particular
    el("content").focus();
    vi.advanceTimersByTime(60);
    expect(el("title")).toHaveFocus();
  });

  it("asked late, it is told where the person was at the time: a field they went to since keeps the keyboard", () => {
    el("open").focus();
    const from = document.activeElement;
    el("field").focus();
    focusSoon("title", 0, from);
    vi.advanceTimersByTime(0);
    expect(el("field")).toHaveFocus();
  });

  it("takes a function for an element found only when the time comes, and can be cancelled", () => {
    focusSoon(() => document.getElementById("late"), 120);
    document.body.insertAdjacentHTML("beforeend", `<h2 id="late" tabindex="-1">Late</h2>`);
    vi.advanceTimersByTime(120);
    expect(el("late")).toHaveFocus();
    el("open").focus();
    window.clearTimeout(focusSoon("title"));
    vi.advanceTimersByTime(60);
    expect(el("open")).toHaveFocus();
  });
});

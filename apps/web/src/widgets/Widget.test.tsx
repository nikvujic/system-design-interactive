// @vitest-environment jsdom
import { WIDGETS } from "@sdi/schema";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StepWidget } from "./Widget";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

/** What a broken calculation leaves on the page, in text or in a drawing's coordinates. */
const BROKEN = /\b(NaN|undefined|Infinity)\b|\[object Object\]/;

/** Fails when anything on the page shows, or is drawn at, a value that is not one. */
function expectSound(container: HTMLElement, after: string) {
  expect(container.textContent, after).not.toMatch(BROKEN);
  for (const element of container.querySelectorAll("*")) {
    for (const { name, value } of element.attributes) expect(`${name}=${value}`, after).not.toMatch(BROKEN);
  }
}

/** Every control that can be used right now; looked up again after each use, since a click can replace them. */
const controls = (container: HTMLElement) =>
  [
    ...container.querySelectorAll<HTMLButtonElement | HTMLInputElement | HTMLSelectElement>(
      "button, input, select",
    ),
  ].filter((control) => !control.disabled);

function use(
  control: HTMLButtonElement | HTMLInputElement | HTMLSelectElement,
  sound: (after: string) => void,
) {
  const name = control.getAttribute("aria-label") ?? control.textContent ?? control.id;
  if (control instanceof HTMLSelectElement) {
    for (const { value } of [...control.options]) {
      fireEvent.change(control, { target: { value } });
      sound(`${name} set to ${value}`);
    }
  } else if (control instanceof HTMLInputElement && control.type === "range") {
    for (const value of [control.min, control.max]) {
      fireEvent.change(control, { target: { value } });
      sound(`${name} set to ${value}`);
    }
  } else if (control instanceof HTMLInputElement && control.type === "text") {
    for (const value of ["", "a", "Zürich 42"]) {
      fireEvent.change(control, { target: { value } });
      sound(`${name} set to "${value}"`);
    }
  } else {
    fireEvent.click(control);
    sound(`${name} pressed`);
  }
}

describe("every diagram", () => {
  it.each(WIDGETS)("%s shows something and keeps working whatever is pressed", (widget) => {
    vi.useFakeTimers();
    const { container } = render(<StepWidget widget={widget} />);
    const sound = (after: string) => expectSound(container, after);
    expect(container.textContent?.trim()).not.toBe("");
    sound("at first");
    expect(controls(container).length).toBeGreaterThan(0);
    // Three rounds, so controls that only appear or end after others were used are reached as well.
    for (let round = 0; round < 3; round++) {
      for (let i = 0; i < controls(container).length; i++) use(controls(container)[i]!, sound);
    }
  });
});

import { describe, expect, it } from "vitest";
import { deadlocked, playTransfers } from "./deadlock";

describe("two transfers in opposite directions", () => {
  it("wait for each other when each locks the account it takes money from first", () => {
    const steps = playTransfers("asWritten");
    expect(steps.map((step) => `${step.by} ${step.action}`)).toEqual([
      "X locks account 1",
      "Y locks account 2",
      "X needs account 2 and waits for Y",
      "Y needs account 1 and waits for X",
      "Database sees that they wait for each other, and ends Y",
      "X locks account 2",
      "X saves both changes and gives its locks back",
    ]);
    expect(steps[3]?.held).toEqual({ 1: "X", 2: "Y" });
    expect(steps[4]?.held).toEqual({ 1: "X", 2: undefined });
    expect(deadlocked(steps)).toBe(true);
  });

  it("both finish, one after the other, when both begin with the lower account number", () => {
    const steps = playTransfers("lowerFirst");
    expect(steps.map((step) => `${step.by} ${step.action}`)).toEqual([
      "X locks account 1",
      "Y needs account 1 and waits for X",
      "X locks account 2",
      "X saves both changes and gives its locks back",
      "Y locks account 1",
      "Y locks account 2",
      "Y saves both changes and gives its locks back",
    ]);
    expect(deadlocked(steps)).toBe(false);
  });
});

import type { SharedRun } from "@sdi/schema";
import { describe, expect, it } from "vitest";
import { EXAMPLES, twoServers } from "../examples";
import { embedCode, readSharedCode, sharedCode, shareLink } from "./share-link";

const PAGE = "https://example.org/app/#old";
const run: SharedRun = {
  version: 1,
  design: twoServers,
  seed: 1,
  changes: [{ type: "outage", at: 5_000_000, node: "api-1", down: true }],
};
const open = (link: string) => readSharedCode(sharedCode(new URL(link).hash)!);

describe("share links", () => {
  it("carry a run in the part of the address that is not sent to the server", async () => {
    const link = await shareLink(run, PAGE);
    const url = new URL(link);
    expect(url.origin + url.pathname + url.search).toBe("https://example.org/app/");
    expect(await open(link)).toEqual({ ok: true, run });
  });

  it("stay short enough to paste for every example design", async () => {
    for (const { design } of EXAMPLES) {
      const link = await shareLink({ ...run, design, changes: [] }, PAGE);
      expect(link.length).toBeLessThan(4_000);
      expect((await open(link)).ok).toBe(true);
    }
  });

  it("say when they are cut short or hold something else", async () => {
    const link = await shareLink(run, PAGE);
    expect(await open(link.slice(0, -20))).toMatchObject({
      ok: false,
      errors: [expect.stringMatching(/damaged/)],
    });
    expect((await open(await shareLink({ hello: 1 } as unknown as SharedRun, PAGE))).ok).toBe(false);
    expect(sharedCode("#something-else")).toBeUndefined();
  });

  it("do not unpack without limit", async () => {
    const huge = { ...run, padding: "a".repeat(5_000_000) } as unknown as SharedRun;
    const link = await shareLink(huge, PAGE);
    expect(link.length).toBeLessThan(20_000);
    expect(await open(link)).toMatchObject({ ok: false, errors: [expect.stringMatching(/damaged/)] });
  });

  it("can be put in another page without breaking its HTML", () => {
    expect(embedCode('https://example.org/?a=1&b="x"#run=abc')).toContain(
      'src="https://example.org/?a=1&amp;b=&quot;x&quot;#run=abc"',
    );
  });
});

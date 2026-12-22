import { type Node, nodeJsonSchema } from "@sdi/schema";
import { describe, expect, it } from "vitest";
import { editableFields, editNode, optionLabel, setAt, variantOf } from "./form";

const server: Node = {
  id: "api-1",
  type: "server",
  cores: 4,
  queueCapacity: 100,
  maxInProgress: 0,
  serviceTime: { kind: "lognormal", medianMs: 2, p99Ms: 8 },
  location: "none",
  dnsWeight: 1,
  zone: "none",
  position: { x: 1, y: 2 },
};

describe("form helpers", () => {
  it("lists the fields a user can edit, from the schema", () => {
    expect(editableFields(nodeJsonSchema("server")).map(([name]) => name)).toEqual([
      "cores",
      "queueCapacity",
      "maxInProgress",
      "serviceTime",
      "location",
      "dnsWeight",
      "zone",
    ]);
    expect(editableFields(nodeJsonSchema("clients")).map(([name]) => name)).toEqual([
      "requestsPerSecond",
      "dataItems",
      "popularitySkew",
      "writeShare",
      "searchShare",
      "networkRoundTripMs",
      "timeoutMs",
      "retries",
      "retryDelayMs",
      "retryBackoff",
      "location",
      "lateShare",
      "lateBySeconds",
    ]);
  });

  it("finds the variant that matches a value", () => {
    const field = nodeJsonSchema("server").properties!.serviceTime!;
    expect(variantOf(field, server.type === "server" ? server.serviceTime : undefined)?.title).toBe(
      "Typical with a slow tail",
    );
  });

  it("offers the load balancer algorithms as choices with readable labels", () => {
    const field = nodeJsonSchema("load_balancer").properties!.algorithm!;
    expect(field.enum?.map(optionLabel)).toEqual(["Round robin", "Least connections"]);
  });

  it("replaces a nested value without changing the original", () => {
    const updated = setAt(server, ["serviceTime", "p99Ms"], 20) as typeof server;
    expect(updated).toMatchObject({ serviceTime: { medianMs: 2, p99Ms: 20 } });
    expect(server).toMatchObject({ serviceTime: { p99Ms: 8 } });
  });
});

describe("editNode", () => {
  it("accepts a valid change", () => {
    const result = editNode(server, ["cores"], 8);
    expect(result).toMatchObject({ ok: true, node: { cores: 8, position: { x: 1, y: 2 } } });
  });

  it("reports why a change is refused, by field", () => {
    const tooFew = editNode(server, ["cores"], 0);
    expect(tooFew.ok).toBe(false);
    if (!tooFew.ok) expect(tooFew.errors.has("cores")).toBe(true);

    const fractional = editNode(server, ["cores"], 2.5);
    expect(fractional.ok).toBe(false);

    const tail = editNode(server, ["serviceTime", "p99Ms"], 1);
    expect(tail.ok).toBe(false);
    if (!tail.ok) expect(tail.errors.get("serviceTime.p99Ms")).toMatch(/typical/);
  });
});

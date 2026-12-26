import { ProblemSchema } from "@sdi/schema";
import { design } from "../foundations-designs";
import { clients, edge, loadBalancer, server } from "../parts";

/** 2,400 requests a second through a load balancer that checks every second to three 4-core servers in these zones. */
const zonedShop = (zones: ("a" | "b" | "c")[]) =>
  design(
    [
      { ...clients(2400), writeShare: 0 },
      { ...loadBalancer(), healthCheckIntervalMs: 1000 },
      ...zones.map((zone, i) => ({ ...server(`api-${i + 1}`, 4), zone })),
    ],
    [edge("users", "lb"), ...zones.map((_, i) => edge("lb", `api-${i + 1}`))],
  );

/** A minute and a half in which one availability zone fails for 40 seconds. */
const zoneDown = (name: string, zone: "a" | "b" | "c") => ({
  name,
  durationSeconds: 90,
  warmupSeconds: 10,
  events: [{ atSeconds: 0, requestsPerSecond: 2400 }],
  zoneOutages: [{ zone, atSeconds: 30, durationSeconds: 40 }],
});

export const A_DATA_CENTER_FAILS = ProblemSchema.parse({
  id: "found-36-a-data-center-fails",
  version: 1,
  title: "A data center fails",
  track: "foundations",
  difficulty: 4,
  concepts: ["availability-zones", "redundancy", "health-checks"],
  lessons: ["lesson-70-server-crashes"],
  unlockedComponents: ["server"],
  story: `Your shop runs three servers behind a load balancer that checks them every second, enough that any two can carry the traffic. All three were started in zone a of the region, a single data center. Last month its power failed, and the shop was down with it.

Keep errors under 2% and the p99 under 50 ms while any one zone fails. The check plays a minute and a half in which zone a fails for 40 seconds, and the same with zone b.

The users, the load balancer and the servers' sizes stay as they are, for less than $400 a month.`,
  startingDesign: zonedShop(["a", "a", "a"]),
  locks: [
    { node: "users" },
    { node: "lb" },
    ...["api-1", "api-2", "api-3"].map((node) => ({
      node,
      fields: ["cores", "queueCapacity", "maxInProgress", "serviceTime", "location", "dnsWeight"],
    })),
  ],
  visibleScenario: zoneDown("Zone a fails", "a"),
  hiddenScenarios: [zoneDown("Zone b fails", "b")],
  targets: [
    { metric: "errorRate", max: 0.02 },
    { metric: "latencyP99Ms", max: 50 },
    { metric: "monthlyCost", max: 400 },
  ],
  hints: [
    "Press play, select a server and press Take zone a down. How many servers are left?",
    "Each server has a Zone setting. How many can be in one zone if any two must carry the traffic?",
  ],
  referenceSolutions: [zonedShop(["a", "b", "c"]), zonedShop(["c", "a", "b"])],
  debrief: `Three servers protect against one machine failing, not against the data center they share. An [[availabilityZone|availability zone]] is a failure domain: power, cooling or the network can take all of it down at once.

With one server in each of three zones, losing any zone leaves two, which carry the traffic at about 70% busy, and the health checks move everyone to them within two seconds. Two in one zone and one in another would survive only the zone with one.

Spreading over zones costs nothing here, since the zones of a region are a millisecond or two apart. That is why it is the usual first step, before spreading over regions.`,
  guide: [
    {
      title: "All in one data center",
      body: `All three servers run in zone a.`,
      task: {
        instruction: "Press play. Select api-1 and, in the Inspect tab, press Take zone a down.",
        done: {
          kind: "all",
          conditions: [
            { kind: "outage", node: "api-1" },
            { kind: "outage", node: "api-2" },
            { kind: "outage", node: "api-3" },
            { kind: "metric", metric: "errorRate", above: 0.9 },
          ],
        },
        feedback: `All three crash together, and the load balancer has nothing left to send to.`,
      },
    },
    {
      title: "One per zone",
      body: `Any two servers can carry the traffic, so no zone may hold more than one.`,
      task: {
        instruction:
          "Bring zone a back. Set api-2's \"Zone\" to Zone b and api-3's to Zone c. Then press **Check solution**.",
        done: {
          kind: "all",
          conditions: [
            { kind: "setting", type: "server", field: "zone", equals: "b" },
            { kind: "setting", type: "server", field: "zone", equals: "c" },
            { kind: "runs" },
          ],
        },
        feedback: `Now each zone holds one server. When one fails, the other two carry the traffic. Press **Check solution**.`,
        example: zonedShop(["a", "b", "c"]),
      },
    },
  ],
});

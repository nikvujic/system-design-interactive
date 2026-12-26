import { ProblemSchema } from "@sdi/schema";
import { design } from "../foundations-designs";
import { clients, edge, server } from "../parts";

/**
 * A shop whose product pages ask another company's service for suggestions: one server with room for 100
 * open pages. `calls` is how the shop treats those calls; by default it waits for as long as it takes.
 */
const suggestionShop = (
  calls: {
    timeoutMs?: number;
    onFailure?: "fail_request" | "go_without";
    breakerFailures?: number;
    breakerOpenMs?: number;
  } = {},
) =>
  design(
    [
      { ...clients(700), writeShare: 0 },
      { ...server("shop", 4), queueCapacity: 50, maxInProgress: 100 },
      {
        id: "suggestions",
        type: "external_service" as const,
        responseTime: { kind: "lognormal" as const, medianMs: 60, p99Ms: 200 },
        ...calls,
      },
    ],
    [edge("users", "shop"), edge("shop", "suggestions")],
  );

/** Two minutes of shop traffic during which the suggestions service is down for 20 seconds. */
const suggestionsOutage = (name: string, requestsPerSecond: number) => ({
  name,
  durationSeconds: 130,
  warmupSeconds: 10,
  events: [{ atSeconds: 0, requestsPerSecond }],
  outages: [{ node: "suggestions", atSeconds: 40, durationSeconds: 20 }],
});

export const TAKEN_DOWN_BY_AN_EXTRA = ProblemSchema.parse({
  id: "found-26-taken-down-by-an-extra",
  version: 1,
  title: "Taken down by an extra",
  track: "foundations",
  difficulty: 6,
  concepts: ["external-services", "timeouts", "circuit-breakers", "graceful-degradation"],
  lessons: ["lesson-25-timeouts-and-breakers", "lesson-45-bulkheads"],
  unlockedComponents: ["external_service"],
  story: `Every product page in your shop shows a few suggestions ("you may also like"), which the server fetches from another company's service. Yesterday that service stopped answering for 20 seconds, and your whole shop went down with it, although nobody needs suggestions to buy something.

The check plays two minutes with such an outage in the middle, the same with 10% more visitors, and a calm day. Keep errors under 0.5% and the p99 under 250 ms. Suggestions still sell things, so at most 20% of the pages may go without them; the outage alone costs you about 17%.

The shop's server stays as it is. What you can change is how it treats its calls: select **suggestions** to see the settings. The same panel has a button that takes the service down while you watch.`,
  startingDesign: suggestionShop(),
  locks: [
    { node: "users" },
    { node: "shop" },
    { node: "suggestions", fields: ["rateLimitPerSecond", "failureShare"] },
  ],
  visibleScenario: suggestionsOutage("The outage", 700),
  hiddenScenarios: [
    suggestionsOutage("The outage with 10% more visitors", 770),
    { ...suggestionsOutage("A calm day", 700), outages: [] },
  ],
  targets: [
    { metric: "errorRate", max: 0.005 },
    { metric: "latencyP99Ms", max: 250 },
    { metric: "wentWithoutShare", max: 0.2 },
  ],
  hints: [
    "Press play, take suggestions down and watch the shop's server. Its cores are idle; what is full?",
    "A page can only go without its suggestions once the server stops waiting for them. How long is worth waiting, if nearly every answer comes within 200 ms?",
    "Giving up after 300 ms still keeps 700 × 0.3 = 210 pages open, and there is room for 100. Giving up much sooner throws away good answers on calm days too. How could the server avoid waiting at all while it knows the service is down?",
  ],
  referenceSolutions: [
    suggestionShop({ timeoutMs: 300, onFailure: "go_without", breakerFailures: 20 }),
    suggestionShop({ timeoutMs: 500, onFailure: "go_without", breakerFailures: 5, breakerOpenMs: 2000 }),
  ],
  debrief: `An outage of something unimportant became an outage of everything, because every page waited for it. This is a [[cascadingFailure|cascading failure]], and it took three settings together to stop it.

The [[timeout]] makes the server notice that no answer is coming. On its own it only turns a hang into an error. The [[fallback]], a page without suggestions, makes that failure harmless. Without a timeout it never gets its turn. The [[circuitBreaker|circuit breaker]] makes it cheap. After a run of failures the server stops asking, so pages no longer spend 300 ms each on finding out what it already knows. Every few seconds one call checks whether the service is back.

Each setting has a price. A timeout close to the normal answer time throws away answers that were about to arrive. A breaker that opens after one or two failures opens on ordinary bad luck, and one that stays open for a minute keeps the suggestions away long after the service has recovered.

None of this suits a call the page cannot do without, such as a payment: a breaker still protects the server there, but the order fails or has to wait in a [[messageQueue|queue]]. So for every call to another service, the first question is what the user should get when it does not answer.`,
  guide: [
    {
      title: "Play the outage",
      body: `On a calm day everything works. See for yourself what happened yesterday.`,
      task: {
        instruction:
          "Press play and let it run for a few seconds. Then select suggestions and, in the Inspect tab, press Take it down.",
        done: {
          kind: "all",
          conditions: [
            { kind: "outage", type: "external_service" },
            { kind: "metric", metric: "errorRate", above: 0.5 },
          ],
        },
        feedback: `Within a second the shop turns nearly everyone away. Its cores have nothing to do, but its 100 open pages are all waiting for suggestions, and they will wait for as long as the service is down.`,
      },
    },
    {
      title: "Stop waiting, and do without",
      body: `A page without suggestions is far better than no page. For that, the server has to give up on the call at some point, and then carry on.

Nearly every answer comes within 200 ms, so a [[timeout]] of 300 ms loses almost none of them.`,
      task: {
        instruction:
          'Select suggestions. Set the timeout to 300 ms, and the setting for when a call fails to "Go without".',
        done: {
          kind: "all",
          conditions: [
            { kind: "setting", type: "external_service", field: "timeoutMs", atLeast: 200, atMost: 700 },
            { kind: "setting", type: "external_service", field: "onFailure", equals: "go_without" },
          ],
        },
        feedback: `Better, but not enough: while the service is down, about half of the visitors are still turned away. Each page gives up after 300 ms, but 700 pages a second, each open for 0.3 seconds, need 210 places ([[littlesLaw|Little's law]]), and the server has 100.`,
        example: suggestionShop({ timeoutMs: 300, onFailure: "go_without" }),
      },
    },
    {
      title: "What about a shorter timeout?",
      body: `At 130 ms, 700 pages a second need only about 90 places, so the server would survive the outage.`,
      question: {
        prompt: "What would a timeout of 130 ms cost on a calm day?",
        options: [
          {
            text: "About 7% of pages would lose their suggestions, although the service is fine.",
            correct: true,
            explanation:
              "Half of the answers take longer than 60 ms, and about 7% longer than 130 ms. Together with the outage, that is more than the 20% of pages that may go without.",
          },
          {
            text: "Nothing, since the service usually answers in 60 ms, less than half of that.",
            correct: false,
            explanation:
              "Sixty milliseconds is the median, so half of the answers take longer. A timeout has to leave room for the slow ones.",
          },
          {
            text: "More errors, since every call that takes too long would make its page fail.",
            correct: false,
            explanation:
              "The page now carries on without the answer, so it does not fail. It is the suggestions that go missing.",
          },
        ],
      },
    },
    {
      title: "Stop asking",
      body: `During the outage each page waits 300 ms to learn what the one before it already found out. A [[circuitBreaker|circuit breaker]] remembers: after several failures in a row, the server stops calling for a while, and pages go without suggestions at once.`,
      task: {
        instruction:
          "Set the circuit breaker of suggestions to 20 failures in a row. Then take the service down again, if it is not down now.",
        done: {
          kind: "all",
          conditions: [
            {
              kind: "setting",
              type: "external_service",
              field: "breakerFailures",
              atLeast: 3,
              atMost: 100,
            },
            { kind: "outage", type: "external_service" },
            { kind: "metric", metric: "errorRate", below: 0.005 },
            { kind: "metric", metric: "latencyP99Ms", below: 250 },
          ],
        },
        feedback: `The service is down and the shop does not notice. Every page goes without suggestions for now, which the target allows for: it counts the whole two minutes. Now bring it back: the next trial call works, the breaker closes, and the suggestions return within a few seconds. Press **Check solution**.`,
        example: suggestionShop({ timeoutMs: 300, onFailure: "go_without", breakerFailures: 20 }),
      },
    },
  ],
});

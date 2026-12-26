import { LessonSchema } from "@sdi/schema";
import { design } from "../designs";

export const BULKHEADS = LessonSchema.parse({
  id: "lesson-45-bulkheads",
  title: "When one part hangs",
  level: 7,
  summary:
    "How a single hanging dependency can take down unrelated features by using up every thread, and how bulkheads, timeouts and fallbacks keep the rest working.",
  concepts: ["bulkheads", "timeouts", "fallbacks", "graceful-degradation", "cascading-failures"],
  unlockedComponents: [],
  startingDesign: design([], []),
  steps: [
    {
      title: "One slow dependency",
      body: `A shop's app server has 10 threads. Product pages call a recommendations service; checkouts call payments. From second 2 to 8, recommendations stop answering, but payments works the whole time.

The diagram plays those ten seconds. With no protection, see what happens to checkouts.`,
      widget: "bulkhead",
      question: {
        prompt: "Payments never had a problem. Why do checkouts fail?",
        options: [
          {
            text: "Product pages that wait for recommendations hold every thread.",
            correct: true,
            explanation:
              "Each product page keeps its thread while it waits. At 20 a second, the 10 threads are gone half a second into the hang, and every request, checkout or not, is turned away: a [[cascadingFailure|cascading failure]].",
          },
          {
            text: "Checkouts also call recommendations, and so they wait as well.",
            correct: false,
            explanation: "They do not; they only call payments. They fail because they share the threads.",
          },
          {
            text: "The payments service slowed down too, as the shop got busier.",
            correct: false,
            explanation: "Payments answers in 50 ms throughout. The server never gets to call it.",
          },
        ],
      },
    },
    {
      title: "Bulkheads",
      body: `A [[bulkhead]] gives each dependency its own limited share: here, at most 3 of the 10 threads may wait on recommendations at once. A product page that would need a fourth is turned away at once, and the other 7 threads stay free for everything else.

Turn on the bulkhead in the diagram. In real systems the share is often a separate thread pool or connection pool per dependency, or separate servers per feature.`,
      widget: "bulkhead",
      question: {
        prompt: "With the bulkhead, checkouts all succeed. What does it cost?",
        options: [
          {
            text: "While recommendations hang, product pages beyond the three slots fail at once.",
            correct: true,
            explanation:
              "The bulkhead does not make recommendations work; it stops their failure from spreading. Those pages would have failed anyway, only more slowly and taking checkouts with them.",
          },
          {
            text: "Checkouts get slower, since they now have fewer threads for themselves.",
            correct: false,
            explanation: "They keep their threads and take the same 50 ms as before.",
          },
          {
            text: "Nothing at all: each kind of page now has the threads that it needs.",
            correct: false,
            explanation:
              "Look at the product pages in the table: during the hang, those beyond the three slots fail. A smaller share also limits recommendations on a normal day, so it must be sized for normal traffic.",
          },
        ],
      },
    },
    {
      title: "Timeouts",
      body: `A [[timeout]] limits **how long** a thread waits; a bulkhead limits **how many** wait. With a 200 ms timeout alone, each product page gives its thread back after 200 ms, so only about four are ever waiting. Try the timeout alone, then both.`,
      widget: "bulkhead",
      question: {
        prompt: "The timeout alone works here. When would it not be enough?",
        options: [
          {
            text: "With much more traffic: at 100 product pages a second, the waits fill 20 threads.",
            correct: true,
            explanation:
              "Threads held = arrivals per second × wait. A timeout caps the wait, so the number held still grows with traffic; a bulkhead caps the number directly. Systems use both.",
          },
          {
            text: "When it is shorter than a normal answer, so that healthy calls are given up too.",
            correct: false,
            explanation:
              "That would be a badly chosen timeout, failing healthy calls; it does not explain when a good one falls short.",
          },
          {
            text: "Never: with a timeout, no call can hold a thread for long, whatever the traffic is.",
            correct: false,
            explanation: "It only shortens each wait. Enough waits at once still use up every thread.",
          },
        ],
      },
    },
    {
      title: "Degrade, do not fail",
      body: `Turned-away product pages still show an error. A [[fallback]] shows the page without recommendations instead. That is [[gracefulDegradation|graceful degradation]]: the main thing, the product and the buy button, keeps working while an extra is missing. Turn on the fallback with the other two.`,
      widget: "bulkhead",
      question: {
        prompt: "Which of these can a shop safely replace with a fallback when its service fails?",
        options: [
          {
            text: "Recommendations and review counts: show the page without them.",
            correct: true,
            explanation:
              "They are extras, and a missing or slightly stale one does little harm. Plan fallbacks for these before an outage, and test them.",
          },
          {
            text: "Charging the card: assume that it worked, and ship the order.",
            correct: false,
            explanation:
              "Pretending a payment succeeded ships goods that were never paid for. Core steps should fail clearly, or be queued and confirmed later.",
          },
          {
            text: "Checking stock: say that every item in the shop is in stock.",
            correct: false,
            explanation:
              "Selling items that are not there causes cancellations and angry customers. Some shops accept that risk briefly, but it is a business decision, not a safe default.",
          },
        ],
      },
    },
  ],
});

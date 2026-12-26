import { LessonSchema } from "@sdi/schema";
import { design } from "../designs";

export const API_DESIGN = LessonSchema.parse({
  id: "lesson-48-api-design",
  title: "Designing an API",
  level: 8,
  summary:
    "How to page through long lists without repeating or skipping items, and how to change an API without breaking the apps that already use it.",
  concepts: ["api-design", "pagination", "cursors", "versioning", "backward-compatibility"],
  unlockedComponents: [],
  startingDesign: design([], []),
  steps: [
    {
      title: "Pages of a feed",
      body: `An [[api|API]] is the set of requests a service accepts, which apps are written against. Lists are returned in pages ([[pagination]]) so no answer is huge. The simplest way is an offset: page 2 is "skip 5, take 5".

The diagram loads page 1 of a newest-first feed, then two new posts arrive before page 2 loads.`,
      widget: "pagination",
      question: {
        prompt: "With an offset, two new posts arrive between the pages. What does the reader see?",
        options: [
          {
            text: "Two posts from page 1 again, because everything moved down by two.",
            correct: true,
            explanation:
              "Skip 5 now skips the two new posts and three old ones, so posts 17 and 16 come back. A deleted post does the opposite: everything moves up and one post is never shown. Try it in the diagram.",
          },
          {
            text: "The two new posts at the top of page 2, and three older ones after them.",
            correct: false,
            explanation:
              "The new posts are at the very top of the feed, on page 1, which the reader already loaded.",
          },
          {
            text: "Exactly the five posts that come after the ones they have read.",
            correct: false,
            explanation: "Only if nothing changed between the two requests, which on a busy feed is rare.",
          },
        ],
      },
    },
    {
      title: "Cursors",
      body: `[[cursorPagination|Cursor pagination]] asks for the next page by where the last one ended: "5 posts older than post 16". The answer carries a cursor, usually an opaque string, that the app sends back for the next page. Switch to the cursor in the diagram and try both changes.`,
      widget: "pagination",
      question: {
        prompt: "Why do large services prefer cursors, besides avoiding repeats?",
        options: [
          {
            text: "A deep offset makes the database read and throw away every row before the page.",
            correct: true,
            explanation:
              "Page 1,000 with an offset reads 5,000 rows to show 5, and it gets slower the deeper the reader goes. With a cursor, an index leads straight to the first row of the page, so every page costs the same.",
          },
          {
            text: "A cursor lets the reader jump straight to page 1,000 without loading the others.",
            correct: false,
            explanation:
              "That is the one thing offsets do better. A cursor can only continue from a page already seen, which suits infinite scrolling, not numbered pages.",
          },
          {
            text: "A cursor uses less of the network, since each page holds only what is new to the app.",
            correct: false,
            explanation: "The pages are the same size either way.",
          },
        ],
      },
    },
    {
      title: "Changing an API",
      body: `Once apps use an API, changing it is like the schema migrations earlier: old app versions stay installed on phones for months. A change is [[backwardCompatible|backward compatible]] if those apps keep working: adding an optional field is; removing or renaming one is not.`,
      widget: "pagination",
      question: {
        prompt: "The team wants to rename the field user_name to display_name. How is it done safely?",
        options: [
          {
            text: "Add display_name next to it, move the apps over, and remove user_name last.",
            correct: true,
            explanation:
              "It is the same expand and contract as for a database column. Request logs show which app versions still read the old field; some APIs instead publish a new version, such as /v2/, and run both for a while.",
          },
          {
            text: "Rename it, and show everyone a message that asks them to update their app.",
            correct: false,
            explanation:
              "Many users update late or never; their app would break the moment the field disappears.",
          },
          {
            text: "Rename it in the database only, and keep the API exactly as it was before.",
            correct: false,
            explanation:
              "That changes the storage, not the API. It is often fine, but the question is how to change what apps see.",
          },
        ],
      },
    },
    {
      title: "Retries and limits",
      body: `Two more choices every API needs. Requests will be retried, by apps or by the network, so changes should be safe to repeat: an [[idempotency]] key on each payment or order lets the server recognize a repeat. And to protect the service, each client gets a quota, enforced by [[rateLimiting|rate limiting]], with a clear answer (HTTP 429) when it is used up.`,
      widget: "pagination",
      question: {
        prompt: "Many companies share one API. What stops one of them from slowing it down for everyone?",
        options: [
          {
            text: "A quota per company, enforced by a rate limiter, so each can use only its share.",
            correct: true,
            explanation:
              "This is the multi-tenant version of a bulkhead: each tenant's usage is capped, so a runaway script at one company cannot use up the capacity the others need. Large tenants can buy a bigger quota.",
          },
          {
            text: "More servers, added automatically whenever one of the companies sends more.",
            correct: false,
            explanation:
              "It helps until the next spike, and lets one company decide everyone's costs. A quota keeps each tenant within its share.",
          },
          {
            text: "The load balancer, which spreads each company's traffic over all the servers.",
            correct: false,
            explanation:
              "They spread it over the servers, but one company's flood still uses up the capacity of all of them.",
          },
        ],
      },
    },
  ],
});

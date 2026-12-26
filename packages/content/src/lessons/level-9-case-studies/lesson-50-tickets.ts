import { LessonSchema } from "@sdi/schema";
import { design } from "../designs";

export const TICKETS = LessonSchema.parse({
  id: "lesson-50-tickets",
  title: "Case study: selling concert tickets",
  level: 9,
  summary:
    "Selling 20,000 seats to half a million fans at once: never promising a seat twice, holding seats while fans pay, and letting fans in at a pace the system can serve.",
  concepts: ["contention", "unique-constraints", "conditional-updates", "holds", "waiting-rooms", "caching"],
  unlockedComponents: [],
  startingDesign: design([], []),
  steps: [
    {
      title: "The numbers",
      body: `A popular concert has 20,000 seats, and about 500,000 fans arrive when sales open. Most of them want the same best seats, and they want them in the first few minutes.

Spread over ten minutes, half a million fans are about 830 a second, each loading the seat map and trying a few seats. That is busy but not huge. What makes this hard is that so many requests fight over the same few rows: **contention**.`,
      widget: "booking",
      question: {
        prompt: "Which part of the system needs the most care?",
        options: [
          {
            text: "Booking a seat: thousands of fans try to claim the same few rows.",
            correct: true,
            explanation:
              "Showing pages can be scaled with copies and caches, because a slightly old seat map does little harm. Claiming a seat cannot: two fans must never both be told a seat is theirs.",
          },
          {
            text: "Storing the seats: 20,000 rows for each concert are a lot of data.",
            correct: false,
            explanation:
              "20,000 rows fit easily on one database. The difficulty is many writers wanting the same rows at once.",
          },
          {
            text: "Serving images of the venue: every fan loads them again and again.",
            correct: false,
            explanation: "Static files go through a CDN and barely touch the booking system.",
          },
        ],
      },
    },
    {
      title: "The last seat",
      body: `The diagram plays two fans booking seat 7 at the same moment. Step through the first approach, a check followed by an insert, then the other two.`,
      widget: "booking",
      question: {
        prompt: "Why does checking first not stop a double booking?",
        options: [
          {
            text: "Both checks can run before either insert, so both see a free seat.",
            correct: true,
            explanation:
              "A unique constraint makes the database refuse the second booking; a conditional update claims the seat only where it is still free, in a single statement. Either way the database, not the timing, decides.",
          },
          {
            text: "The check was too slow. A faster database would have closed the gap.",
            correct: false,
            explanation:
              "Speed only makes the gap smaller. Under load, two requests will land in it eventually.",
          },
          {
            text: "It does stop it, except when two fans click in the same millisecond.",
            correct: false,
            explanation:
              "With thousands of fans trying the same seats, overlapping requests happen constantly.",
          },
        ],
      },
    },
    {
      title: "Holding a seat while paying",
      body: `Paying takes a fan a few minutes. Selling the seat to someone else meanwhile would be cruel; keeping it forever for a fan who walks away would waste it. So a seat is **held**: claimed with an expiry time, about ten minutes ahead, and sold for good once the payment goes through.`,
      widget: "booking",
      question: {
        prompt: "How do held seats come back on sale when a fan walks away?",
        options: [
          {
            text: "Each hold stores its expiry time, and a seat counts as free once that has passed.",
            correct: true,
            explanation:
              "The conditional update then claims a seat if it is free or its hold has expired, so a seat comes back the moment its time runs out, even if the tidy-up job is behind.",
          },
          {
            text: "The fan's browser releases the seat as soon as the tab is closed or left alone.",
            correct: false,
            explanation:
              "Browsers crash, phones lose signal, and tabs stay open. The server cannot rely on the client to tidy up.",
          },
          {
            text: "An administrator releases them all together, once the first rush of the sale is over.",
            correct: false,
            explanation: "By then the sale is over; the seats would sit unsold during the rush.",
          },
        ],
      },
    },
    {
      title: "A waiting room",
      body: `Even with correct bookings, letting half a million fans in at once overloads the booking database, and every fan gets slow pages and errors. Many ticket sites put fans in a **virtual waiting room**: a queue page that lets them in at the rate the booking system can serve, a form of [[rateLimiting|rate limiting]] at the front door.`,
      widget: "booking",
      question: {
        prompt: "Besides protecting the database, what does a waiting room do for fans?",
        options: [
          {
            text: "It gives them a fair order instead of a race, and a fast site once they are in.",
            correct: true,
            explanation:
              "Without it, scripts and fast refreshers win, and everyone suffers errors that cause yet more retries. With it, fans wait in a known place, often with their position shown.",
          },
          {
            text: "It sells more tickets to them, since no seat is lost to errors during the rush.",
            correct: false,
            explanation:
              "The number of seats is fixed. It changes who gets them and how the experience feels.",
          },
          {
            text: "Nothing: they would rather try at once, and the waiting serves only the site.",
            correct: false,
            explanation:
              "Trying immediately against an overloaded system means errors and retries, which overload it further, as the retries lesson showed.",
          },
        ],
      },
    },
    {
      title: "The seat map",
      body: `Every fan inside loads the seat map, again and again. Reading every seat from the booking database for each of them would compete with the bookings themselves.`,
      widget: "booking",
      question: {
        prompt: "How can the seat map be served without slowing the bookings?",
        options: [
          {
            text: "From a cache refreshed every second or two; the booking makes its own check.",
            correct: true,
            explanation:
              "The map can be slightly out of date because it only guides fans. The decision is made by the unique constraint or conditional update, which always sees the truth, and the fan is offered another seat.",
          },
          {
            text: "From the booking database, each time, or else fans will see the wrong seats.",
            correct: false,
            explanation:
              "A slightly old map is fine as long as the booking step checks for real. Reading the database for every map view spends its capacity on pages instead of bookings.",
          },
          {
            text: "Not at all: the site assigns seats at random, so that nobody needs a map.",
            correct: false,
            explanation:
              "Some sites do assign the best available seats, which reduces contention, but fans usually want to choose, and the map can be served cheaply.",
          },
        ],
      },
    },
  ],
});

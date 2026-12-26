import { LessonSchema } from "@sdi/schema";
import { design } from "../designs";
import { drawing } from "../drawing";

export const NEWS_FEED = LessonSchema.parse({
  id: "lesson-26-news-feed",
  title: "Case study: a news feed",
  level: 9,
  summary: "Building every user's feed from the people they follow, and the celebrity problem.",
  concepts: ["case-study", "fan-out", "caching", "interviews"],
  unlockedComponents: [],
  startingDesign: design([], []),
  steps: [
    {
      title: "Copy on write",
      body: `"Design a news feed": each user sees recent posts from the accounts they follow. The diagram sizes one app: 10 million users following 200 accounts each, posting twice and loading their feed 20 times a day.

The first approach precomputes feeds: when someone posts, the post is copied into the stored feed of each follower ([[fanout|fan-out]] on write). Loading a feed is then one read.`,
      widget: "fanout",
      question: {
        prompt: "With fan-out on write, what happens when a celebrity with 5 million followers posts?",
        options: [
          {
            text: "One post triggers 5 million feed writes, so some followers see it minutes later.",
            correct: true,
            explanation:
              "Average costs look fine, around 46,000 feed writes a second, but celebrities make the work very uneven: one post equals a day of posting by thousands of ordinary users.",
          },
          {
            text: "Nothing special: a post is written once, so each one costs the same as any other.",
            correct: false,
            explanation:
              "Each post costs one write per follower, so a post by someone with 5 million followers costs 5 million writes.",
          },
          {
            text: "The celebrity's followers have to load their feeds twice before the post shows up.",
            correct: false,
            explanation: "Feed loads stay one read; the cost is on the writing side.",
          },
        ],
      },
    },
    {
      title: "Gather on read",
      body: `The opposite approach stores each post once and builds a feed when it is loaded, by fetching recent posts from every followed account and merging them. Choose it in the diagram.`,
      widget: "fanout",
      question: {
        prompt: "Why is pure fan-out on read expensive for this app?",
        options: [
          {
            text: "Loads are ten times more frequent than posts, and each fetches from 200 accounts.",
            correct: true,
            explanation:
              "About 2,300 loads a second × 200 accounts is over 460,000 lookups a second, all on the path a user is waiting for. Posting became cheap, but posting is the rarer operation.",
          },
          {
            text: "Each post has to be written into the feed of every follower as soon as it is made.",
            correct: false,
            explanation: "That is fan-out on write; with fan-out on read, a post is written once.",
          },
          {
            text: "The posts of a celebrity cannot be fetched this way, so they need a second system.",
            correct: false,
            explanation: "It shows them fine: a celebrity is just one of the 200 accounts fetched.",
          },
        ],
      },
    },
    {
      title: "Both, depending on the account",
      body: `Most large feeds combine the two. Choose the hybrid.`,
      widget: "fanout",
      question: {
        prompt: "How does the hybrid keep both costs down?",
        options: [
          {
            text: "Ordinary posts are pushed into feeds; the celebrities' are merged in at load time.",
            correct: true,
            explanation:
              "Ordinary posts have few followers, so pushing them is cheap and loads stay one read. Celebrities are few, so merging their posts at load time adds only a handful of lookups, and a celebrity post costs one write.",
          },
          {
            text: "Posts are pushed during the day, when people read, and pulled together at night.",
            correct: false,
            explanation:
              "The split is by account, not by time: whether pushing a post is cheap depends on how many followers its author has.",
          },
          {
            text: "The posts of celebrities are left out of feeds, and shown only on their profiles.",
            correct: false,
            explanation:
              "They are still shown; they are just added when the feed is loaded instead of copied in advance.",
          },
        ],
      },
    },
    {
      title: "Where feeds live",
      body: `Precomputed feeds are read constantly, so where they are stored matters.`,
      design: drawing(`
          app u 0,0.7 Someone opens the app
          service s 1,0.7 Feed service
          data f 2.2,0 Ready-made feeds: ?
          data p 2.2,1.4 Posts database
          u > s
          s > f : a list of post ids
          s > p : the posts themselves
        `),
      question: {
        prompt: "Where should each user's precomputed feed be kept?",
        options: [
          {
            text: "In memory, keyed by user, with only the most recent few hundred entries.",
            correct: true,
            explanation:
              "Almost all loads want the newest posts, so a short list per user covers them from memory. Users who stop visiting can have their feed dropped and rebuilt when they return. Older posts come from the database when someone scrolls that far.",
          },
          {
            text: "In the main database, with one row for every feed entry, kept forever.",
            correct: false,
            explanation:
              "Tens of thousands of writes a second and the most frequent reads would all land on the database, mostly for old entries nobody looks at.",
          },
          {
            text: "On each user's phone only, which has enough room for everything they follow.",
            correct: false,
            explanation:
              "A phone can cache a feed, but the posts still have to be gathered on the server; and users switch devices.",
          },
        ],
      },
    },
    {
      title: "In the interview",
      body: `A strong answer to this question walks the same path: estimate posts and loads per second, show that loads dominate, propose fan-out on write, spot the celebrity problem, and move to the hybrid. Follow-ups often cover ranking (ordering by relevance rather than time), pagination, and what happens to a feed when someone unfollows an account.`,
      design: drawing(`
          service post 0,0 Someone posts
          data feeds 1.33,0 Followers' feeds
          app read 2.49,0 A follower reads
          post > feeds : copied on write
          feeds > read : ready to show
          service star 0,1.4 A celebrity posts
          data one 1.33,1.4 Stored once
          star > one : not copied
          one > read : added on read
        `),
    },
  ],
});

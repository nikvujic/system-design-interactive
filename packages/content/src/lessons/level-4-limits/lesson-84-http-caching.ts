import { LessonSchema } from "@sdi/schema";
import { design } from "../designs";
import { drawing } from "../drawing";

export const HTTP_CACHING = LessonSchema.parse({
  id: "lesson-84-http-caching",
  title: "Caching in browsers and CDNs",
  level: 4,
  summary:
    "The copies a website does not control: how long browsers and CDNs may keep a file, how they ask whether it changed, and how to publish a new version without anyone seeing the old one.",
  concepts: ["http", "caching", "cdn", "ttl", "deployment"],
  unlockedComponents: [],
  startingDesign: design([], []),
  steps: [
    {
      title: "Copies outside your servers",
      body: `The fastest request is the one that is never sent. A browser keeps copies of what it has loaded, and so does a [[cdn|CDN]] on the way. Every answer can say how long, in its [[cacheControl|Cache-Control]] header: **max-age=600** lets both use a copy for ten minutes without asking.

In the diagram, open the page twice. Then publish a version and open it again.`,
      widget: "httpCaching",
      question: {
        prompt:
          "The page was loaded a minute ago and may be kept for ten. A new version comes out. What does the visitor get when they open the page again?",
        options: [
          {
            text: "The old version, from their own browser.",
            correct: true,
            explanation:
              "The browser was told that its copy is good for ten minutes, so it does not ask, and nobody can tell it otherwise. It is the same trade as with any cache: fewer requests, and data that may be old for a while.",
          },
          {
            text: "The new version, since the site has changed.",
            correct: false,
            explanation: "The browser would have to ask to find that out, and it was told that it need not.",
          },
          {
            text: "An error, because the versions do not match.",
            correct: false,
            explanation: "Nothing compares them. The browser shows its copy as if nothing had happened.",
          },
        ],
      },
    },
    {
      title: "Has it changed?",
      body: `A copy that is too old is not useless. The origin can send a label with each version, an [[etag|ETag]]. When the browser asks again it sends the label back, and if the version is still the same, the origin answers **304 Not Modified** with no contents.

With **no-cache** a browser does this before every use. Despite the name, it does keep a copy. Try "Keep it, but ask before every use" in the diagram.`,
      widget: "httpCaching",
      question: {
        prompt: "A 300 KB file has not changed, and the server is 100 ms away. What does a 304 save?",
        options: [
          {
            text: "Sending the 300 KB, but not the 100 ms for asking.",
            correct: true,
            explanation:
              "The question still travels there and back. That is worth a lot for large files and slow connections, and little for a small file: there the trip is most of the wait.",
          },
          {
            text: "The whole request.",
            correct: false,
            explanation: "Only a copy that may be used without asking saves the request.",
          },
          {
            text: "Nothing, since the server has to look at the file anyway.",
            correct: false,
            explanation:
              "It has to know the version, which is often cheap, but 300 KB that need not travel is a real saving.",
          },
        ],
      },
    },
    {
      title: "Kept for long, and never old",
      body: `Asking every time is safe but costs a trip. Keeping is fast but can be old. Files that belong to a release, such as scripts, styles and images, can have both: put a fingerprint of the contents in the name, as in **app.3f9a1c.js**, and let everyone keep it for a year.

A new version is then a new name, and no copy of it exists anywhere. Try the last choice in the diagram.`,
      widget: "httpCaching",
      question: {
        prompt: "The HTML page is what names the script. How should the page itself be cached?",
        options: [
          {
            text: "Kept, but checked before every use (no-cache).",
            correct: true,
            explanation:
              "The page is small and must be current, because it leads to everything else. One short question per visit, and all the large files come from the visitor's own disk.",
          },
          {
            text: "For a year too, so that the whole site is fast.",
            correct: false,
            explanation:
              "Then visitors keep a page that names the old script, for up to a year, and a release never reaches them. The page has a fixed address, so its name cannot change.",
          },
          {
            text: "Not at all, on any page.",
            correct: false,
            explanation:
              "That works, but sends the whole page every time, even when a 304 with no contents would do.",
          },
        ],
      },
    },
    {
      title: "The copy you can clear",
      body: `You cannot reach into a visitor's browser, but a CDN lets you remove a copy, called a **purge**. So the two can get different rules: **s-maxage** is for shared caches such as a CDN, and with it **max-age** only counts for browsers. A **max-age** of 0 makes a browser ask before every use, while **no-cache** would make the CDN ask every time too.

In the diagram, choose "Only the CDN keeps it", publish a version, and clear the CDN.`,
      widget: "httpCaching",
      question: {
        prompt: "A news article is read by thousands a minute and corrected now and then. Which rule fits?",
        options: [
          {
            text: "The CDN keeps it for long, browsers ask the CDN each time, and a correction purges it.",
            correct: true,
            explanation:
              "Readers ask an edge nearby, which costs little, and the origin sees almost none of them. When the article is corrected, one purge makes the new text visible to everyone.",
          },
          {
            text: "Browsers keep it for a day, and a correction purges the copy that the CDN has.",
            correct: false,
            explanation:
              "The purge does not reach browsers. Whoever has read the article keeps the uncorrected text for the rest of the day.",
          },
          {
            text: "Nobody keeps it, since it can change at any time and readers must not see an error.",
            correct: false,
            explanation:
              "Then every reader goes all the way to the origin, for a text that is the same for all and changes a few times a day.",
          },
        ],
      },
    },
    {
      title: "Pages that belong to one person",
      body: `A CDN gives everyone who asks for an address the same copy. That is the point of it, and also its danger: a page such as **/account** has one address and different contents for each person.`,
      design: drawing(`
          user ana 0,-0.6 Ana
          user ben 0,0.6 Ben, a minute later
          cdn cdn 1,0 CDN
          service shop 2,0 Shop
          ana > cdn : /account
          ben > cdn : /account
          cdn > shop : asks once
          note 1,0.9 One address, one copy: /account, kept for 600 seconds.
        `),
      question: {
        prompt:
          "By mistake, /account is sent with max-age=600 for everyone, and the CDN keeps it. What happens?",
        options: [
          {
            text: "Someone else opens /account within ten minutes and sees the first person's page.",
            correct: true,
            explanation:
              "The CDN looks at the address, not at who asks. Mark such answers private, so that only the person's own browser may keep them, or no-store, so that nobody does, which suits bank statements and the like. Many CDNs keep nothing with a login cookie, but that is a setting to check, not a law.",
          },
          {
            text: "The page gets slow, since the CDN has to keep a separate copy for each person.",
            correct: false,
            explanation:
              "It is fast, and that is the trouble: the copy is handed out without asking whose it is.",
          },
          {
            text: "Nothing, because the connection is encrypted and the CDN cannot read what it passes on.",
            correct: false,
            explanation:
              "Encryption protects the page on its way. The CDN is one end of that connection and sees everything it passes on.",
          },
        ],
      },
    },
    {
      title: "What counts as the same",
      body: `A cache finds copies by a **key**, normally the full address with everything after the question mark. Sometimes the answer depends on more, such as the reader's language, and a **Vary** header adds that to the key. And sometimes the address holds things that change nothing, such as **?from=newsletter**.`,
      design: drawing(`
          user a 0,-1 Visitor 1
          user b 0,0 Visitor 2
          user c 0,1 Visitor 3
          cdn cdn 1.2,0 CDN
          service shop 2.2,0 Shop
          a > cdn : /sale?ref=8841
          b > cdn : /sale?ref=8842
          c > cdn : /sale?ref=8843
          cdn > shop : ?
          note 1.2,0.9 One campaign, and a link of its own for each person who got the email.
        `),
      question: {
        prompt:
          "A shop's campaign adds a different tracking code to every link: /sale?ref=8841, /sale?ref=8842, and so on. What happens at the CDN?",
        options: [
          {
            text: "Every visitor misses, because each address is a new key, and the origin gets the whole campaign.",
            correct: true,
            explanation:
              "The page is the same, but the cache cannot know that. Tell the CDN to leave such codes out of the key. The opposite mistake is worse: leaving out something that does matter, such as the language, shows people the wrong page.",
          },
          {
            text: "Nothing changes, since the page behind all the links is the same, and the CDN has it.",
            correct: false,
            explanation: "The cache compares addresses, not pages. Two different addresses are two copies.",
          },
          {
            text: "The CDN refuses addresses with a question mark, so visitors of the campaign see an error.",
            correct: false,
            explanation:
              "Some do not keep them unless told to, but they pass them on. Either way the origin does the work.",
          },
        ],
      },
    },
    {
      title: "When the copy runs out",
      body: `Two more directions help at the moment a popular copy gets too old. **stale-while-revalidate=60** lets a cache hand out the old copy for up to 60 seconds more while it fetches a new one behind the scenes. **stale-if-error** lets it do so when the origin is failing.`,
      design: drawing(`
          user readers 0,0 Readers
          cdn cdn 1,0 CDN
          service origin 2,0 Origin
          readers > cdn : 2,000 a second
          cdn > origin : 500 ms to build
          note 1,0.9 The copy of the front page got too old a moment ago.
        `),
      question: {
        prompt:
          "The front page is kept for a minute, and 2,000 people a second ask for it. The origin needs 500 ms to build it. What does stale-while-revalidate change?",
        options: [
          {
            text: "Nobody waits for the new page: all get the old copy for the half second it takes to build.",
            correct: true,
            explanation:
              "Without it, everyone who comes in that half second waits, or all of them go to the origin at once: a [[cacheStampede|cache stampede]]. The price is a page that is a moment older than promised, which a front page can bear and an account balance cannot.",
          },
          {
            text: "The origin builds the page less often, since an old copy counts as fresh for longer.",
            correct: false,
            explanation:
              "It is still fetched about once a minute. What changes is that nobody has to wait for it.",
          },
          {
            text: "Visitors never see an old page, since the CDN checks for a new one before it answers.",
            correct: false,
            explanation:
              "It is the other way round: it allows a slightly old page on purpose, for a limited time.",
          },
        ],
      },
    },
  ],
});

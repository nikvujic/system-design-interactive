import { LessonSchema } from "@sdi/schema";
import { drawing } from "../drawing";

export const AVAILABILITY = LessonSchema.parse({
  id: "lesson-40-availability",
  title: "Availability, SLOs and error budgets",
  level: 7,
  summary:
    "How available a system is when it needs many parts, why spare copies help so much, and how a target with an error budget decides when to slow down.",
  concepts: ["availability", "redundancy", "slo", "error-budget"],
  unlockedComponents: [],
  startingDesign: drawing(`
      user u 0,0 Users
      service s 1,0 Service
      u > s : a month: 720 hours
      note 2,-1 99%: 7 hours down
      note 2,-0.2 99.9%: 43 minutes down
      note 2,0.6 99.99%: 4 minutes down
      note 2,1.4 99.999%: 26 seconds down
    `),
  steps: [
    {
      title: "Counting nines",
      body: `[[availability|Availability]] is the share of time, or of requests, that a system works. It is usually quoted in "nines": 99.9% is three nines. Each extra nine is ten times less downtime. Over a 30-day month, 99% allows about 7 hours down, 99.9% about 43 minutes, 99.99% about 4 minutes, and 99.999% about 26 seconds.`,
      question: {
        prompt: "A service is down for one hour this month. Which target did it still meet?",
        options: [
          {
            text: "99%: about 7 hours a month are allowed.",
            correct: true,
            explanation:
              "One hour is about 0.14% of a 30-day month, so the service was up about 99.86% of the time: above 99%, below 99.9%.",
          },
          {
            text: "99.9%: an hour is a small part of a month.",
            correct: false,
            explanation: "99.9% allows only about 43 minutes a month, so a full hour misses it.",
          },
          {
            text: "99.99%: it was up almost the whole month.",
            correct: false,
            explanation: "99.99% allows about 4 minutes a month; an hour is fifteen times that.",
          },
        ],
      },
    },
    {
      title: "Parts in a row",
      body: `A request often passes through several parts, and fails if any one of them is down. The availabilities then multiply: three parts at 99.9% each give 0.999 × 0.999 × 0.999, about 99.7%, roughly three times the downtime of any one part. The more parts a request needs, the lower the whole, so a system is less available than its weakest part.

Try it with one copy of each part. Then give the app server and the database a second copy each.`,
      widget: "availability",
      question: {
        prompt: "With one copy each, which change raises the path's availability most?",
        options: [
          {
            text: "A second copy of one of the 99.9% parts, such as the database.",
            correct: true,
            explanation:
              "Two copies at 99.9% are both down only 0.1% of 0.1% of the time, so that part goes from 99.9% to 99.9999% and stops being a weak link.",
          },
          {
            text: "A second load balancer, since every one of the requests passes it.",
            correct: false,
            explanation:
              "The load balancer is already the most available part at 99.99%. Doubling it helps least; the 99.9% parts set the limit.",
          },
          {
            text: "None: the availability of a path is fixed by its hardware.",
            correct: false,
            explanation:
              "Spare copies are exactly how designs get past the availability of a single machine.",
          },
        ],
      },
    },
    {
      title: "Spare copies",
      body: `A part with spare copies works as long as any one copy does, so it fails only when all of them fail at once. Two copies at 99% are both down 1% of 1% of the time: 99.99%. This is why a design removes every [[singlePointOfFailure|single point of failure]].

The arithmetic assumes copies fail independently. Copies in the same rack, the same data center or running the same bad release fail together, and then a second copy helps far less. Real designs spread copies across machines, zones and regions, and roll out changes to one copy at a time.`,
      widget: "availability",
      question: {
        prompt: "Two copies of a database sit on the same machine. Why is that not 99.99%?",
        options: [
          {
            text: "When the machine fails, both of the copies fail with it.",
            correct: true,
            explanation:
              "The multiplication only holds when one copy failing says nothing about the other. Copies on shared hardware, power or network fail together.",
          },
          {
            text: "Because two copies of a database can never be independent.",
            correct: false,
            explanation: "Databases are commonly copied; the problem is where the copies run.",
          },
          {
            text: "It is 99.99%: only the number of copies counts, not the place.",
            correct: false,
            explanation:
              "It matters a great deal: shared failure causes are the main reason real availability falls short of the arithmetic.",
          },
        ],
      },
    },
    {
      title: "Targets: SLIs, SLOs and SLAs",
      body: `Teams make availability measurable in three layers. A **service level indicator** ([[sli|SLI]]) is the measurement, such as the share of requests that succeed in under 300 ms. A **service level objective** ([[slo|SLO]]) is the target for it, such as 99.9% over 30 days. A **service level agreement** ([[sla|SLA]]) is a promise to customers, with refunds if it is broken; it is set looser than the SLO, so the team notices trouble before it costs money.

Good SLIs measure what users feel: successful, fast answers, counted where the request arrives, not how busy a server's processor is.`,
      design: drawing(`
          data sli 0,0 SLI: what is measured
          data slo 1.1,0 SLO: the team's target
          data sla 2.2,0 SLA: the promise
          sli > slo : compared with
          slo > sla : stricter than
          note 0,0.8 99.93% of requests succeeded in under 300 ms.
          note 1.1,0.8 99.9% over 30 days.
          note 2.2,0.8 99.5%, or customers get money back.
        `),
      question: {
        prompt: "Which is the best SLI for a checkout service?",
        options: [
          {
            text: "The share of checkout requests that succeed within 500 ms.",
            correct: true,
            explanation:
              "It counts what customers experience, failures and slowness alike, and turns directly into a target such as 99.9%.",
          },
          {
            text: "The average processor use of the checkout servers.",
            correct: false,
            explanation:
              "Servers can be calm while checkouts fail, or busy while every customer is served well. It is useful for capacity, not as a measure of service.",
          },
          {
            text: "The number of checkout servers that are running.",
            correct: false,
            explanation:
              "Servers running says nothing about whether checkouts work; a running server can still return errors.",
          },
        ],
      },
    },
    {
      title: "The error budget",
      body: `An SLO of 99.9% also says how much failure is acceptable: 0.1% of requests, about 43 minutes of full outage a month. That allowance is the [[errorBudget|error budget]]. Incidents spend it, in proportion to the share of requests they fail: three hours at 10% failing costs as much as 18 minutes of complete outage.

The budget turns reliability into a decision. While budget is left, the team ships features and takes risks. Once it is spent, releases stop and the effort goes to reliability until it recovers. Pick a target and some incidents.`,
      widget: "errorBudget",
      question: {
        prompt: "Why not set the SLO at 100%?",
        options: [
          {
            text: "No budget would be left for change, and users cannot tell 100% from a little less.",
            correct: true,
            explanation:
              "Every release, migration and experiment risks some failure. A 100% target forbids all of them, and the extra effort buys nothing users notice.",
          },
          {
            text: "It would be too easy to meet, since a service that is well built hardly ever fails.",
            correct: false,
            explanation: "It is impossible to meet: hardware, networks and releases all fail sometimes.",
          },
          {
            text: "An SLO must be below 99%, since the providers underneath promise no more than that.",
            correct: false,
            explanation:
              "Many services target 99.9% or 99.95%. The point is to choose a level users need, not the highest number.",
          },
        ],
      },
    },
  ],
});

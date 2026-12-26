import { LessonSchema } from "@sdi/schema";
import { drawing } from "../drawing";

export const ESTIMATES = LessonSchema.parse({
  id: "lesson-18-estimates",
  title: "Back-of-the-envelope estimates",
  level: 8,
  summary: "Turning users into requests per second, servers and storage with quick, rounded arithmetic.",
  concepts: ["estimation", "capacity-planning", "interviews"],
  unlockedComponents: [],
  startingDesign: drawing(`
      user one 0,0 50 requests a second
      service s 1.2,0 One small server
      one > s
      user many 0,1.5 50,000 a second
      service f1 1.2,1.2 Many servers
      service f2 1.2,1.9 More servers
      data d1 2.4,1.2 Shard 1
      data d2 2.4,1.9 Shard 2
      many > f1
      many > f2
      f1 > d1
      f2 > d2
    `),
  steps: [
    {
      title: "Why estimate",
      body: `Before drawing a design, it helps to know its size. 50 requests a second fits on one small server; 50,000 needs a fleet and probably a sharded database. A [[backOfTheEnvelope|back-of-the-envelope estimate]] finds which, with rounded numbers and a few minutes of arithmetic. Being within a factor of two or three is good enough: it is the order of magnitude that decides the design.

Two facts do most of the work. A day has 86,400 seconds, about 100,000. So 1 million requests a day is about 12 a second on average.`,
    },
    {
      title: "Users to requests",
      body: `Start from people and what they do, then divide by the seconds in a day.`,
      design: drawing(`
          user u 0,0 10 million people
          service r 1.24,0 Requests a day
          service s 2.49,0 Requests a second
          u > r : 50 requests each
          r > s : divided by 86,400
          note 1.24,0.8 One day has 24 × 60 × 60 = 86,400 seconds.
        `),
      question: {
        prompt:
          "An app has 10 million daily active users, each making about 50 requests a day. About how many requests per second does it get on average?",
        options: [
          {
            text: "About 600",
            correct: false,
            explanation:
              "10 million × 50 is 500 million a day; divided by about 86,400 seconds that is nearer 5,800 a second, ten times more.",
          },
          {
            text: "About 5,800",
            correct: true,
            explanation:
              "10 million × 50 = 500 million requests a day, and 500 million ÷ 86,400 ≈ 5,800 a second. With the rounded 100,000 seconds, 5,000: close enough.",
          },
          {
            text: "About 58,000",
            correct: false,
            explanation:
              "That would be 500 requests per user per day. Check the zeros: 500 million ÷ about 100,000 is about 5,000.",
          },
        ],
      },
    },
    {
      title: "Plan for the peak",
      body: `Traffic is not flat: most apps are busiest in the evening and quietest at night. As a rough rule, peaks are often two to three times the average, and the design has to handle the peak. Servers also need headroom: the latency lesson showed the slowest requests suffer as a server passes about 70 to 80% busy.`,
      design: drawing(`
          user avg 0,0 Average: 5,800/s
          user peak 0,1.4 Evening: 17,400/s
          service s 1.4,0.7 How many servers?
          avg > s
          peak > s : three times as many
          note 2.2,0.5 Each server: 1,600 a second when it has no time to spare at all.
        `),
      question: {
        prompt:
          "The same app peaks at three times its average, about 17,400 requests a second. Each server can handle about 1,600 a second at full use. How many servers should it plan for, keeping each under about 70% busy?",
        options: [
          {
            text: "About 4",
            correct: false,
            explanation:
              "That covers the average, 5,800 a second, at full use; the peak is three times that, and full use leaves no headroom.",
          },
          {
            text: "About 11",
            correct: false,
            explanation:
              "17,400 ÷ 1,600 ≈ 11 runs every server at 100% at the peak, where queues and slow requests pile up.",
          },
          {
            text: "About 16",
            correct: true,
            explanation:
              "At 70%, each server takes about 1,600 × 0.7 ≈ 1,100 a second, and 17,400 ÷ 1,100 ≈ 16. Teams usually add a little more so the system survives losing a server or two.",
          },
        ],
      },
    },
    {
      title: "Storage",
      body: `Storage estimates multiply how much is added per day by how long it is kept, and then by the number of copies kept for safety, often three.`,
      design: drawing(`
          user u 0,0 10 million people
          files d 1.29,0 New photos in a day
          files c1 2.49,-0.7 Copy 1
          files c2 2.49,0.2 Copy 2
          files c3 2.49,1.1 Copy 3
          u > d : 2 photos of 200 KB each
          d > c1
          d > c2
          d > c3
        `),
      question: {
        prompt:
          "10 million users each upload 2 photos a day of about 200 KB. How much new photo storage is that per day, before copies?",
        options: [
          {
            text: "About 4 GB",
            correct: false,
            explanation: "20 million photos × 200 KB is 4 billion KB, which is 4 TB, a thousand times more.",
          },
          {
            text: "About 4 TB",
            correct: true,
            explanation:
              "10 million × 2 × 200 KB = 4,000,000,000 KB = 4 TB a day. Over a year that is about 1.5 PB, and with three copies about 4.4 PB: far beyond one machine, so the photos belong in object storage built for that.",
          },
          {
            text: "About 40 TB",
            correct: false,
            explanation: "Recount the zeros: 20 million × 200 KB = 4 billion KB = 4 TB.",
          },
        ],
      },
    },
    {
      title: "Numbers worth knowing",
      body: `A few approximate figures make estimates faster; exact values depend on hardware, so treat them as orders of magnitude. Reading from memory takes about 100 nanoseconds. A random read from an SSD takes about 100 microseconds, a thousand times longer. A round trip between machines in one data center takes about half a millisecond, and between continents about 100 milliseconds or more.

So a request that makes ten database calls in sequence across a data center spends about 5 ms just waiting on the network, and a user on another continent waits at least 100 ms for any answer, which is why services put copies of data near their users.`,
      design: drawing(`
          service cpu 0,1.2 Server
          data mem 1.6,0 Memory: 100 ns
          data ssd 1.6,0.8 SSD: 100 µs
          service near 1.6,1.6 Same building: 0.5 ms
          service far 1.6,2.4 Next continent: 100 ms
          cpu > mem
          cpu > ssd : 1,000 × memory
          cpu > near : 5,000 × memory
          cpu > far : 1,000,000 × memory
        `),
    },
  ],
});

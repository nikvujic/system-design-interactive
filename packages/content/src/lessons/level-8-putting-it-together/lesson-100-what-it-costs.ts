import { LessonSchema } from "@sdi/schema";
import { drawing } from "../drawing";

export const WHAT_IT_COSTS = LessonSchema.parse({
  id: "lesson-100-what-it-costs",
  title: "What a system costs",
  level: 8,
  summary:
    "Where the money goes as traffic grows: machines, data sent to users, fees per request, traffic between zones and logs, and which change to a design lowers the bill.",
  concepts: ["cost", "estimation", "cdn", "trade-offs"],
  unlockedComponents: [],
  startingDesign: drawing(`
  user u 0,0.7 Users
  service l 0.9,0.7 Load balancer
  service s 1.7,0.7 Servers
  data d 2.49,0.7 Database
  l > s
  s > d
  u > l : what costs most?
`),
  steps: [
    {
      title: "The bill of a shop",
      body: `The diagram works out what a shop pays each month: machines that are large enough for the traffic, and the data it sends to its users. Data that comes in is usually free. Data that goes out has a price for every gigabyte.

Start with 10 requests a second and go up.`,
      widget: "monthlyBill",
      question: {
        prompt: "At 1,000 requests a second and 20 KB each, what costs the most?",
        options: [
          {
            text: "The data sent to users, about nine times as much as the servers and the database together.",
            correct: true,
            explanation:
              "1,000 × 20 KB is 20 MB a second, and a month of that is over 50,000 GB. Two small servers can produce it easily. That is why a design's traffic in bytes belongs in an estimate, next to its requests.",
          },
          {
            text: "The servers and the database, since they are what does all of the work for the requests.",
            correct: false,
            explanation:
              "They cost $480 of about $5,400. At 10 requests a second it is true: there the machines are nearly the whole bill, and mostly idle.",
          },
          {
            text: "The load balancer, since every single request and every answer has to pass through it.",
            correct: false,
            explanation:
              "It charges for that, about a tenth of what sending the same data to the internet costs.",
          },
        ],
      },
    },
    {
      title: "Making it smaller",
      body: `Now choose photos of 200 KB, at 1,000 requests a second. The bill is about $35,000 a month. Try the CDN as well.`,
      widget: "monthlyBill",
      question: {
        prompt: "Which change lowers this bill the most?",
        options: [
          {
            text: "Photos of half the size, in a newer format or fitted to the screen.",
            correct: true,
            explanation:
              "Half the bytes cost a little over half: about $17,000 for the data instead of $30,000. The pages also load faster. A CDN saves around a sixth here, mostly because nine tenths of the photos no longer pass the load balancer, which also charges by the gigabyte. Large customers of either negotiate, and some CDNs charge a flat price.",
          },
          {
            text: "A CDN in front, since it then answers nine out of ten requests.",
            correct: false,
            explanation:
              "It is worth having, and faster for users. But every photo still travels to a user, and the CDN charges for that too: about $29,000 in all.",
          },
          {
            text: "Servers of half the size, since they are far from being busy.",
            correct: false,
            explanation: "The servers are $240 of $35,000. Look for the largest line first.",
          },
        ],
      },
    },
    {
      title: "By the month or by use",
      body: `A job runs a million times a month and takes 0.1 seconds each time. A function costs $0.20 for a million runs and about $0.0000167 for each second it runs. A server with 4 cores costs $120 a month, used or not.`,
      design: drawing(`
  service j 0,0.7 A million runs a month
  service f 1.4,0 Function: by use
  service s 1.4,1.4 Server: $120
  j > f
  j > s
`),
      question: {
        prompt: "What does the job cost each way?",
        options: [
          {
            text: "About $2 as a function and $120 on the server, until it runs about 60 times as often.",
            correct: true,
            explanation:
              "100,000 seconds × $0.0000167 is $1.67, plus $0.20. At about 64 million runs a month, or 24 every second, both cost the same, and the server could do more still. Paying by use suits what is rare or comes in bursts. Paying by the month suits what is steady.",
          },
          {
            text: "About $20 as a function and $120 on the server, until it runs about 6 times as often.",
            correct: false,
            explanation: "Check the zeros: a million × 0.1 seconds is 100,000 seconds, at $0.0000167 each.",
          },
          {
            text: "About $170 as a function and $120 on the server, so the server is already cheaper.",
            correct: false,
            explanation: "That would be 10 million seconds. The job runs for 100,000.",
          },
        ],
      },
    },
    {
      title: "Paying for the peak",
      body: `A shop needs 20 servers at its evening peak, 12 during the day and 6 at night. It pays for 20 around the clock. The provider takes a third off the price of any server that is booked for a whole year.`,
      design: drawing(`
  service n 0,0.7 Night: 6 servers
  service d 1,0.7 Day: 12 servers
  service e 2,0.7 Evening: 20 servers
  n > d
  d > e
`),
      question: {
        prompt: "How should it buy its servers?",
        options: [
          {
            text: "Book 6 for the year, and let a group add and remove the others by the hour.",
            correct: true,
            explanation:
              "The 6 are busy day and night, so the lower price is safe. The others run only while they are needed. With work that can be interrupted, such as converting videos, there is a third way: leftover machines at a large discount, called spot or preemptible, which the provider can take back at short notice.",
          },
          {
            text: "Book all 20 for the year, since a third off is the best price that there is.",
            correct: false,
            explanation:
              "The last 8 are needed for a few hours a day. A third off a server that mostly idles is no saving.",
          },
          {
            text: "Book none, and let a group add and remove all of the servers by the hour.",
            correct: false,
            explanation:
              "Better than 20 all the time, but 6 of them never go away and could cost a third less.",
          },
        ],
      },
    },
    {
      title: "The toll between zones",
      body: `Data that crosses from one [[availabilityZone|zone]] to another costs about 2 cents per GB at some providers, counting both ends. A service reads 500 MB a second from a cache.`,
      design: drawing(`
  service a 0,0 Service in zone a
  data b 1.4,0 Cache in zone b
  service c 0,1.2 Service in zone a
  data d 1.4,1.2 Cache in zone a
  a > b : 500 MB a second
  c > d : 500 MB a second
`),
      question: {
        prompt: "What does it cost to have the cache in the other zone?",
        options: [
          {
            text: "About $26,000 a month. Read from a copy in the same zone if there is one.",
            correct: true,
            explanation:
              "500 MB × 2.6 million seconds is 1.3 million GB. Hardly anyone expects this line on the first bill. Copies in several zones are still right, for the day when one fails: let each service read from the nearest copy, and send only the writes across. Between regions the price is similar or higher, and the wait is far longer.",
          },
          {
            text: "About $260 a month, which is a fair price for being safe if a zone fails.",
            correct: false,
            explanation: "That is off by a hundred. 1.3 million GB at 2 cents each are $26,000.",
          },
          {
            text: "Nothing, since a provider charges only for what leaves its own network.",
            correct: false,
            explanation: "Many charge between zones too. Within a zone it is usually free.",
          },
        ],
      },
    },
    {
      title: "Paying to watch",
      body: `An app answers 1,000 requests a second and writes 20 log lines of 2 KB for each. The log service charges 50 cents for each GB it takes in.`,
      design: drawing(`
  service a 0,0.7 App: $500 a month
  logs l 1.4,0.7 Log service
  a > l : 40 MB a second
`),
      question: {
        prompt: "What happens to the bill?",
        options: [
          {
            text: "The logs cost about $50,000 a month. Keep all errors, and a sample of the rest.",
            correct: true,
            explanation:
              "40 MB × 2.6 million seconds is about 105,000 GB. One request in a hundred is enough to see what is normal, and errors and slow requests are kept in full. Numbers such as counts and latencies belong in metrics, which cost the same at any traffic. Set how long logs are kept, too.",
          },
          {
            text: "The logs cost about $500 a month. That is as much as the app, but worth it.",
            correct: false,
            explanation: "That would be 1,000 GB. The app writes that much every seven hours.",
          },
          {
            text: "The logs cost very little, as text compresses well and storage is cheap.",
            correct: false,
            explanation: "Storing them is cheap. The price is for taking them in and making them searchable.",
          },
        ],
      },
    },
    {
      title: "Is it too much?",
      body: `The bill rose from $20,000 to $30,000 a month within a year. In the same time, orders rose from 1 million to 2 million a month.`,
      design: drawing(`
  note 0,0 Last year: $20,000 for 1 million orders
  note 1.2,0 Now: $30,000 for 2 million orders
`),
      question: {
        prompt: "Should the team worry?",
        options: [
          {
            text: "No: an order costs 1.5 cents instead of 2. Watch that number, not the total.",
            correct: true,
            explanation:
              "A growing service costs more. The price for each order, user or video tells whether the design scales well, and whether the business can live on it. When it rises, find the largest line, and ask whose it is: labels that name the team or feature behind every part make that possible.",
          },
          {
            text: "Yes: costs rose by half, and a good design costs the same at any traffic.",
            correct: false,
            explanation: "No design does. Data and work grow with the orders. The question is how fast.",
          },
          {
            text: "Yes: it should have doubled with the orders, so something must be missing.",
            correct: false,
            explanation:
              "Some parts do not grow with traffic, and prices fall in bulk, so it is normal to grow more slowly.",
          },
        ],
      },
    },
    {
      title: "Cost in this app",
      body: `The cost shown under a design counts its machines, at prices in the range of what clouds charge. Targets are checked against that number.

While a simulation runs, click an empty spot on the canvas: the Inspect tab then also estimates what its traffic would add, for a size of answers that you choose. In an interview, two or three such numbers are plenty. "About 50 TB a month goes out, so data will cost more than the servers" is worth more than an exact price.`,
      design: drawing(`
  service m 0,0 Machines: per month
  service t 0,1 Traffic: per GB
  service r 0,2 Requests: per million
  service b 1.4,1 The bill
  m > b
  t > b
  r > b
`),
    },
  ],
});

import { LessonSchema } from "@sdi/schema";
import { drawing } from "../drawing";

export const ATTACKS_AND_ABUSE = LessonSchema.parse({
  id: "lesson-98-attacks-and-abuse",
  title: "Attacks and abuse",
  level: 8,
  summary:
    "What a design must expect from people who mean harm: input that turns into commands, stolen passwords, floods, expensive requests, leaked keys, and bots that buy everything.",
  concepts: ["security", "rate-limiting", "authorization"],
  unlockedComponents: [],
  startingDesign: drawing(`
  user u 0,0 A visitor
  service a 1.1,0 App: joins text
  data d 2.4,0 Database
  u > a : name' or 'a' = 'a
  a > d : one piece of text
`),
  steps: [
    {
      title: "Text that becomes a command",
      body: `A page searches orders by name. The app builds its query by joining text: "… where name = '" + what the user typed + "'". Someone types a quote and then a piece of SQL.`,
      question: {
        prompt: "The page now lists all orders of all customers. What is the right fix?",
        options: [
          {
            text: "Send the query and the values separately, so that no value is read as a command.",
            correct: true,
            explanation:
              "These are parameterized queries, and every database library has them. The rule is the same for web pages, shell commands and file names: data from outside must not end up where code is expected. The attack is called **SQL injection**, and it is decades old and still common.",
          },
          {
            text: "Remove quotes and other special characters from everything that users type in.",
            correct: false,
            explanation:
              "Then O'Brien cannot search for their own name, and there are ways around such a filter. The mistake is mixing text and commands at all.",
          },
          {
            text: "Hide the search from visitors who are not signed in, so that each user is known.",
            correct: false,
            explanation: "An attacker can sign up. Every user would still be able to read all orders.",
          },
        ],
      },
    },
    {
      title: "Keys from another house",
      body: `Another website lost a million names with passwords. Many people use the same password everywhere, so attackers try all of them here. The tries come from 50,000 addresses, about 20 from each.`,
      design: drawing(`
  user a 0,0.7 50,000 addresses
  service s 1.3,0.7 Sign-in
  data d 2.49,0.7 Accounts
  a > s : 20 tries from each
  s > d
`),
      question: {
        prompt: "The sign-in allows 100 tries an hour from each address. What does help?",
        options: [
          {
            text: "Refusing passwords known to have leaked, and asking for a second factor.",
            correct: true,
            explanation:
              "No single address does anything unusual, so a limit for each address sees nothing. All together, failures jump from 5% to 95%, which an alert can catch. Then ask for a puzzle or a code by email, only while it lasts.",
          },
          {
            text: "A lower limit for each address, such as ten tries an hour instead of 100.",
            correct: false,
            explanation:
              "The attacker takes more addresses, and offices where hundreds of people share one address are locked out.",
          },
          {
            text: "Locking an account after three wrong tries, until its owner writes in.",
            correct: false,
            explanation:
              "Here each account is tried only once or twice. It would also let anyone lock out anyone else, by typing three wrong passwords.",
          },
        ],
      },
    },
    {
      title: "More than the line can carry",
      body: `Thousands of infected cameras and routers send 500 Gbit of nonsense a second to the shop's address. The shop's connection carries 10. This is a [[ddos|DDoS attack]].`,
      design: drawing(`
  user a 0,0 Attack: 500 Gbit/s
  user c 0,1.4 Customers
  service l 1.4,0.7 Line: 10 Gbit/s
  service s 2.49,0.7 Servers: idle
  a > l
  c > l
  l > s
`),
      question: {
        prompt: "Where can this be stopped?",
        options: [
          {
            text: "Before the line, by a network large enough to filter it, such as a CDN.",
            correct: true,
            explanation:
              "A CDN spreads the flood over hundreds of places and passes on only real requests. The shop's own address must then stay secret and accept nothing but the CDN, or the attacker goes around it. Arrange this before it is needed.",
          },
          {
            text: "At the servers, with a firewall in front that drops all of the nonsense.",
            correct: false,
            explanation:
              "The servers are not the trouble. The line in front of them is full, whatever happens behind it.",
          },
          {
            text: "At the load balancer, by adding servers until all of it can be answered.",
            correct: false,
            explanation: "They are idle already. Nothing useful reaches them.",
          },
        ],
      },
    },
    {
      title: "Few, but expensive",
      body: `Another attacker sends only 50 requests a second, no more than a busy customer. Each asks for a report over ten years, which takes 2 seconds of a database core. The database has 16 cores.`,
      design: drawing(`
  user a 0,0 50 requests a second
  service s 1.1,0 App
  data d 2.4,0 16 cores
  a > s
  s > d : 2 seconds of a core
`),
      question: {
        prompt: "The gateway counts requests and lets them all through. What protects the database?",
        options: [
          {
            text: "Limits that count what a request costs, and a fixed number of reports at once.",
            correct: true,
            explanation:
              "50 × 2 seconds are 100 cores' worth of work. Give each account a budget in which a report counts a thousand times as much as a page, let reports run in a small pool of their own, and set a limit on how long a query may take. The same limits help against customers who mean no harm.",
          },
          {
            text: "A limit of 1,000 requests a second for each of the addresses.",
            correct: false,
            explanation:
              "The attack stays far below it. The trouble is the price of each request, not their number.",
          },
          {
            text: "Twice as many cores, so that the reports take half as long.",
            correct: false,
            explanation: "32 are as busy as 16 were, and the attacker only has to ask twice as often.",
          },
        ],
      },
    },
    {
      title: "An address from outside",
      body: `A messaging app shows a preview for every link: its server opens the address that a user typed and takes the title and a picture. Someone types an address that exists only inside the company's own network.`,
      design: drawing(`
  user u 0,0 A user
  service p 1.1,0 Preview server
  data i 2.4,0 Internal admin page
  u > p : a link
  p > i : opens it
`),
      question: {
        prompt: "Why is this dangerous, and what is the safest arrangement?",
        options: [
          {
            text: "The server can reach what the user cannot. Run previews apart from everything inside.",
            correct: true,
            explanation:
              "This is called server-side request forgery. Checking the address helps, but a harmless name can lead to an internal address, and a page can forward to one. A machine that cannot reach anything inside has nothing to give away.",
          },
          {
            text: "It is not dangerous, since the user only ever gets to see a title and a small picture.",
            correct: false,
            explanation:
              "Titles and error messages can already say a lot, and some internal addresses hand out keys to any machine that asks.",
          },
          {
            text: "The server might download something very large. Stop each download after a few megabytes.",
            correct: false,
            explanation: "It might, and needs a limit for that. The larger danger is what it can reach.",
          },
        ],
      },
    },
    {
      title: "A key in the code",
      body: `A developer put the key for the payment provider into the code by mistake and removed it an hour later. The code is on a public site for sharing code.`,
      design: drawing(`
  service d 0,0 Developer
  files r 1.2,0 Public code
  user x 2.4,0 Anyone
  d > r : key, one hour
  r > x : keeps every version
`),
      question: {
        prompt: "What has to happen first?",
        options: [
          {
            text: "Make the key useless at the provider and create a new one.",
            correct: true,
            explanation:
              "The old versions still hold it, and programs search public code for keys within minutes. After that, check what was done with it. Keys belong in a store for secrets, which gives them to the app when it starts, records who read them, and makes changing them routine.",
          },
          {
            text: "Delete the old versions from the history of the code.",
            correct: false,
            explanation: "That is good to do later. Whoever copied the key still has it.",
          },
          {
            text: "Nothing, since the key was gone after only an hour.",
            correct: false,
            explanation: "An hour is long. Automatic searches need only minutes.",
          },
        ],
      },
    },
    {
      title: "Customers who are none",
      body: `A shop sells 1,000 pairs of rare shoes at noon. By 12:00:02 they are gone, most to a few people with programs that ordered through hundreds of accounts. Each order was valid.`,
      design: drawing(`
  user b 0,0 Programs
  user p 0,1.4 People
  service s 1.4,0.7 1,000 pairs at noon
  b > s : in 2 seconds
  p > s : in 30 seconds
`),
      question: {
        prompt: "What makes this sale fairer?",
        options: [
          {
            text: "Let everyone enter for ten minutes, draw the winners, and allow one pair per card.",
            correct: true,
            explanation:
              "As long as the fastest wins, programs win. A draw takes the value out of speed, and a limit on things that are hard to have hundreds of takes the value out of many accounts. Nothing stops all abuse: the aim is to make it cost more than it brings.",
          },
          {
            text: "Use faster servers, so that people get through before the programs have it all.",
            correct: false,
            explanation: "The programs get faster along with them. People need seconds to click.",
          },
          {
            text: "Allow only one order a second for each account, which no person would exceed.",
            correct: false,
            explanation: "Each account orders only once. The programs have hundreds of them.",
          },
        ],
      },
    },
  ],
});

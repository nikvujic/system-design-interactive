import { LessonSchema } from "@sdi/schema";
import { drawing } from "../drawing";

export const MANY_CUSTOMERS = LessonSchema.parse({
  id: "lesson-97-many-customers",
  title: "Many customers in one system",
  level: 8,
  summary:
    "Serving thousands of companies from one system: shared or separate databases, keeping their data apart, one that takes everything, limiting how far a failure spreads, and data that has to stay in a country.",
  concepts: ["multi-tenancy", "isolation", "rate-limiting"],
  unlockedComponents: [],
  startingDesign: drawing(`
  user a 0,0 1,997 small ones
  user b 0,1.4 3 very large ones
  service s 1.2,0.7 One application
  data d 2.4,0.7 One database, or many?
  a > s
  b > s
`),
  steps: [
    {
      title: "Together or apart",
      body: `A company sells accounting software to 2,000 other companies. Most have ten employees; three have more than ten thousand. Each customer, called a tenant, must see only its own data. This is [[multiTenancy|multi-tenancy]].`,
      question: {
        prompt: "How should the data be stored?",
        options: [
          {
            text: "Shared tables with the tenant's id in each row, and separate databases for the largest.",
            correct: true,
            explanation:
              "2,000 databases mean 2,000 backups and 2,000 schema changes for each release. Shared tables are cheap and easy to run. The largest tenants get their own, since each has as much data as hundreds of others, and often a contract that asks for it. The application reaches both in the same way.",
          },
          {
            text: "A database for each of the tenants, since nothing else keeps their data truly apart.",
            correct: false,
            explanation:
              "It separates them best and is right for a few dozen large customers. For 2,000 small ones, the work for each database is more than the customer is worth.",
          },
          {
            text: "Shared tables for all of them, without exceptions, so that there is one way to do it.",
            correct: false,
            explanation:
              "It is the simplest, until the import of one large tenant slows down everybody and its rows fill half the disk.",
          },
        ],
      },
    },
    {
      title: "One forgotten line",
      body: `Every query has to say which tenant it is for: "where tenant = 17". There are 600 queries in the code, and a new one is added every other day.`,
      design: drawing(`
  user u 0,0 Tenant 17
  service a 1,0 600 queries
  data d 2.2,0 Rows of everybody
  u > a
  a > d : where tenant = ?
`),
      question: {
        prompt: "What keeps a forgotten condition from showing another company's books?",
        options: [
          {
            text: "One place that adds it to every query, or a rule in the database itself.",
            correct: true,
            explanation:
              "Many databases can be told, for each connection, whose rows exist at all. A query without the condition then returns too little and never too much. Tests with two tenants that try to read each other's data are a good second net.",
          },
          {
            text: "A careful review of every change, by someone other than its author.",
            correct: false,
            explanation:
              "People overlook things, and one miss in 600 is enough. Review is good, but it is no lock.",
          },
          {
            text: "Tenant ids that are long and random, so that they cannot be guessed.",
            correct: false,
            explanation: "Nobody has to guess anything here: the query itself returns the rows of all.",
          },
        ],
      },
    },
    {
      title: "One takes everything",
      body: `All tenants share a queue for making PDF invoices, and the workers finish 100 a second. At the end of the month, one tenant orders 50,000 at once. A moment later, another tenant wants a single one.`,
      design: drawing(`
  user a 0,0 Tenant 1: 50,000
  user b 0,1.4 Tenant 2: 1
  data q 1.2,0.7 One queue
  service w 2.4,0.7 100 a second
  a > q
  b > q
  q > w
`),
      question: {
        prompt: "How long does the second tenant wait, and what would be fair?",
        options: [
          {
            text: "Over eight minutes. Give each tenant a queue, and take one job from each in turn.",
            correct: true,
            explanation:
              "50,000 / 100 is 500 seconds. In turns, the single invoice is next or the one after, and the large order takes hardly any longer. Such a tenant is called a noisy neighbor, and a limit on jobs at once for each does the same for databases and servers.",
          },
          {
            text: "Over eight minutes. Refuse orders of more than 1,000 invoices from any one tenant.",
            correct: false,
            explanation:
              "The large tenant needs its invoices, and nobody minds if they take ten minutes. What hurts is that others have to wait for them.",
          },
          {
            text: "Hardly any time, since it only wants a single invoice. It is fair as it is now.",
            correct: false,
            explanation: "The queue does not know that. The one job stands behind 50,000 others.",
          },
        ],
      },
    },
    {
      title: "How far a failure spreads",
      body: `One release with a bug, or one tenant with a strange file, can take the system down for all 2,000. More servers do not help, since they all run the same code on the same database.`,
      design: drawing(`
  service a 0,0 Cell 1: 200 tenants
  service b 0,0.7 Cell 2: 200 tenants
  service c 0,1.4 Cell 10: 200 tenants
  note 0.8,0.2 Each cell is a whole system, with servers, a queue and a database of its own.
`),
      question: {
        prompt: "The company builds ten such copies, called cells, with 200 tenants each. What does it gain?",
        options: [
          {
            text: "A failure reaches a tenth of the tenants, and a release can go to one cell first.",
            correct: true,
            explanation:
              "Nothing is shared between cells, apart from a thin layer that knows which tenant is where, so that layer must be simple. A cell also has a known size that can be tested, and growing means adding cells. The price is ten systems to run, which only works when everything is automated.",
          },
          {
            text: "Ten times the speed, since each tenant now shares its system with fewer others.",
            correct: false,
            explanation:
              "Together, the cells have about as much capacity as before. The gain is in what does not fail.",
          },
          {
            text: "No failures any more, since nine other cells can take over from a broken one.",
            correct: false,
            explanation:
              "There may even be more of them, since there are more parts. Each one hurts fewer people.",
          },
        ],
      },
    },
    {
      title: "Data that must stay",
      body: `Customers in the European Union ask for their data to be kept in the Union. A database in Frankfurt is quickly set up, and their rows are moved there.`,
      design: drawing(`
  data d 0,0 Database: Frankfurt
  files b 1.4,0 Backups: Virginia
  logs l 1.4,0.7 Logs: Virginia
  warehouse w 1.4,1.4 Reports: Virginia
  d > b
  d > l
  d > w
`),
      question: {
        prompt: "What is left to do?",
        options: [
          {
            text: "To find every copy: backups, logs, reports, caches, and the email provider.",
            correct: true,
            explanation:
              "Data travels along with everything a system does. Draw a map of where it goes before promising anything, and run the whole cell in the region rather than only the database. What exactly has to stay is a question for a lawyer.",
          },
          {
            text: "Nothing, since only the database counts and all of its rows have moved.",
            correct: false,
            explanation: "Last night's backup in Virginia holds the same rows.",
          },
          {
            text: "To encrypt what lies in Virginia, so that nobody there can read it.",
            correct: false,
            explanation:
              "It is a good idea, and may help with the rules. But the data is still there, and whoever has the key can read it.",
          },
        ],
      },
    },
    {
      title: "One tenant wants yesterday back",
      body: `At noon, a tenant deletes 3,000 projects by mistake. The shared database has a backup from each night, and the log of all changes since.`,
      design: drawing(`
  files b 0,0 Backup: all tenants
  data s 1.3,0 ?
  data l 2.49,0 Live: all tenants
  b > s
  s > l
  note 0,0.8 Everyone else has been working since.
`),
      question: {
        prompt: "How do they get the projects back?",
        options: [
          {
            text: "Restore the backup into a separate database, and copy this tenant's rows from there.",
            correct: true,
            explanation:
              "Restoring over the live database would take away everyone else's morning. Practice it before it is needed. For mistakes like this it is kinder to only mark things as deleted, and to remove them after 30 days.",
          },
          {
            text: "Restore last night's backup into the live database, while everyone is asleep.",
            correct: false,
            explanation:
              "That brings back 3,000 projects, and undoes half a day of work for 1,999 other companies.",
          },
          {
            text: "They cannot, since a backup is meant for disasters and holds all tenants together.",
            correct: false,
            explanation: "It takes some work, but the rows are in the backup.",
          },
        ],
      },
    },
  ],
});

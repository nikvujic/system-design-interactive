import { LessonSchema } from "@sdi/schema";
import { clients, edge, loadBalancer, server } from "../../problems/parts";
import { design } from "../designs";
import { drawing } from "../drawing";

/** 2,000 requests a second to three web servers behind a load balancer that checks them every second. */
const rollingDeploy = () =>
  design(
    [
      { ...clients(2000), writeShare: 0 },
      { ...loadBalancer(), healthCheckIntervalMs: 1000 },
      server("web-1", 4),
      server("web-2", 4),
      server("web-3", 4),
    ],
    [edge("users", "lb"), edge("lb", "web-1"), edge("lb", "web-2"), edge("lb", "web-3")],
  );

export const CODE_DEPLOYMENT = LessonSchema.parse({
  id: "lesson-69-code-deployment",
  title: "Case study: deploying code",
  level: 9,
  summary:
    "Getting a change onto thousands of servers: one package built once, copying it quickly, trying it on a few servers first, going back automatically, and servers that correct themselves.",
  concepts: ["deployment", "canary-release", "rollback", "desired-state", "idempotency"],
  unlockedComponents: [],
  startingDesign: drawing(`
      user e 0,0.8 A merged change
      service b 1,0.8 Build and test: 10 min
      service t 2.4,0 Test environment
      service p1 2.4,0.8 Data center 1
      service p2 2.4,1.6 Data center 2
      e > b
      b > t : ?
      b > p1 : ?
      b > p2 : ?
    `),
  steps: [
    {
      title: "Build once",
      body: `"Design a system that deploys code": engineers merge changes all day, and each should reach thousands of servers safely. A change is first built and tested, which takes 10 minutes; then the result has to run in a test environment and in several data centers.`,
      question: {
        prompt: "What should be sent to the servers?",
        options: [
          {
            text: "The one package that was built and tested, under a version that never changes.",
            correct: true,
            explanation:
              "Every server then runs exactly what was tested, and going back means running an earlier package that is still there. Builds are jobs in a [[queue]], done by workers, so a busy morning makes them wait rather than fail.",
          },
          {
            text: "The source code, so that every server builds a version that fits it exactly.",
            correct: false,
            explanation:
              "Thousands of servers would each spend 10 minutes on it, and a newer library on one of them could make its build differ from the tested one.",
          },
          {
            text: "A new build for each data center, made from the same version of the code.",
            correct: false,
            explanation:
              "Then what runs in one place is not quite what was tested in another, and a bug may show in only some of them.",
          },
        ],
      },
    },
    {
      title: "One file, thousands of servers",
      body: `The package is 500 MB, and 5,000 servers need it: 2,500 GB in all. The storage it lies in can send 10 GB a second.`,
      design: drawing(`
          files f 0,1 Package: 500 MB
          service a 1.4,0 Server 1
          service b 1.4,1 Server 2
          service c 1.4,2 Server 5,000
          f > a : 500 MB
          f > b : 500 MB
          f > c : 500 MB
          note 0,1.8 Can send 10 GB a second in all. 2,500 GB would take over 4 minutes.
        `),
      question: {
        prompt: "How do all servers get it within a minute or two?",
        options: [
          {
            text: "Servers pass pieces of it on to each other, so every copy helps make the next.",
            correct: true,
            explanation:
              "From the storage alone it takes over four minutes, and a second deployment at the same time doubles that. When servers share pieces, the sending capacity grows with the number of servers. A cache in each data center is a simpler step in the same direction.",
          },
          {
            text: "All of the servers download it from the storage directly, at the same moment.",
            correct: false,
            explanation: "2,500 GB at 10 GB a second is 250 seconds, with nothing left for anyone else.",
          },
          {
            text: "The servers download it one after the other, so that the storage is never busy.",
            correct: false,
            explanation:
              "It would be just as many bytes through the same storage, and most servers would wait longer.",
          },
        ],
      },
    },
    {
      title: "Not everywhere at once",
      body: `Tests do not find every bug. The last test of a new version is real traffic, so the question is how much of it to risk.

The diagram puts a version with a bug on 20 servers. Compare the three ways for a bad bug and for a rare one.`,
      widget: "rollout",
      question: {
        prompt: "What does trying one server first cost, and what does it buy?",
        options: [
          {
            text: "It costs time. In return, about twenty times fewer requests fail with a bad bug.",
            correct: true,
            explanation:
              "The rollout takes ten minutes instead of one. This is a canary release. The new version is compared with the old one under the same traffic. With few requests on it, a bug that fails 1% of them takes a few minutes to tell from chance, so the watch must be long enough.",
          },
          {
            text: "It costs nothing: trying one server first is better in every line of the table.",
            correct: false,
            explanation: "Compare the last line of the table, and how long it takes to notice the 1% bug.",
          },
          {
            text: "It costs money, since an additional server is needed to try the new version on.",
            correct: false,
            explanation: "The first server is one of the twenty; nothing is added.",
          },
        ],
      },
    },
    {
      title: "Going back",
      body: `The new version fails more requests than the old one. The deployment system can see it in the metrics.`,
      design: drawing(`
          service d 0,0.7 Deployment system
          service n 1.32,0 100 servers: new
          service o 1.32,1.4 4,900 servers: old
          data m 2.49,0.7 Metrics
          d > n
          d > o
          n > m : 4% of requests fail
          o > m : 0.1% fail
        `),
      question: {
        prompt: "What should happen next?",
        options: [
          {
            text: "The system puts the previous version back by itself, then tells the team.",
            correct: true,
            explanation:
              "Going back to a version that worked is nearly always safe, and needs nobody awake. It works only if the old version can still run, so database changes are made in steps that both versions can live with.",
          },
          {
            text: "The system tells the team, and waits until someone has found the cause.",
            correct: false,
            explanation:
              "Every minute of waiting fails more requests, and at night it can take many. Looking for the cause can wait until the old version is back.",
          },
          {
            text: "The system carries on, since the next version will repair the problem.",
            correct: false,
            explanation:
              "That puts the bug on every server, and the fix still has to be found, built and rolled out.",
          },
        ],
      },
    },
    {
      title: "What should be running where?",
      body: `A deployment touches thousands of machines. Some are restarting, some lose the network halfway, and the deployment system itself can crash in the middle.`,
      design: drawing(`
          service d 0,1 Deployment system
          service a 1.4,0 Server 1: version 8
          service b 1.4,1 Server 2: restarting
          service c 1.4,2 Server 3: version 7
          d > a : install version 8
          d > b : install version 8
          d > c : install version 8
          note 2.2,1.8 Lost the network halfway through.
          note 0,1.8 Crashed as well, and starts again now.
        `),
      question: {
        prompt: "How does it make sure every server ends up right?",
        options: [
          {
            text: "An agent on each server compares what runs with what should run, and corrects it.",
            correct: true,
            explanation:
              "It no longer matters which messages got lost or who crashed: a server that comes back an hour later sees the difference and catches up. Doing it twice changes nothing ([[idempotency]]). Systems that run containers work this way.",
          },
          {
            text: "It sends every server a command to install the version, and records that as done.",
            correct: false,
            explanation:
              "A server that was restarting never got it, and nothing would notice. It would go on running the old version.",
          },
          {
            text: "It starts the whole deployment over whenever one of the servers has failed.",
            correct: false,
            explanation: "With thousands of machines something always fails, so it might never finish.",
          },
        ],
      },
    },
    {
      title: "Restart one server",
      body: `Deploying a new version restarts each server, and a server is down while it restarts. Here three servers share 2,000 requests a second, and the load balancer checks them every second.`,
      design: rollingDeploy(),
      task: {
        instruction: "Press play. Select web-1 and press Crash it, as its restart would take it down.",
        done: {
          kind: "all",
          conditions: [
            { kind: "outage", node: "web-1" },
            { kind: "metric", metric: "errorRate", below: 0.01 },
          ],
        },
        feedback: `About a second of errors, until the load balancer's checks take web-1 out; then nothing fails, and the other two servers are about 60% busy. Restarting one server at a time, a rolling deploy, works because the others have room for its share.`,
      },
    },
    {
      title: "Two at a time",
      body: `Restarting two servers at once would finish the deploy sooner.`,
      task: {
        instruction: "With web-1 still down, crash web-2 as well.",
        done: {
          kind: "all",
          conditions: [
            { kind: "outage", node: "web-1" },
            { kind: "outage", node: "web-2" },
            { kind: "metric", metric: "errorRate", above: 0.05 },
          ],
        },
        feedback: `Now web-3 is 100% busy and about one request in six fails. A deploy may only take out what the rest can cover, so large fleets restart a small share at a time, or start extra servers with the new version first and stop old ones after.`,
      },
    },
  ],
});

import { ProblemSchema } from "@sdi/schema";
import { design } from "../foundations-designs";
import { clients, database, edge, loadBalancer, server } from "../parts";

const lognormal = (medianMs: number, p99Ms: number) => ({ kind: "lognormal" as const, medianMs, p99Ms });

/**
 * A place for files: browsing -> api -> db for the lists of files, and uploads for the files themselves, through a
 * load balancer and this many servers, or straight to the storage.
 */
const fileSite = (uploadServers: number) => {
  const ids = Array.from({ length: uploadServers }, (_, i) => `upload-${i + 1}`);
  return design(
    [
      { ...clients(500), id: "browsing", writeShare: 0.3 },
      { ...clients(150), id: "uploads", writeShare: 1 },
      { ...server("api", 2), queueCapacity: 200, serviceTime: lognormal(1, 4) },
      { ...database(4), maxConnections: 200, readTime: lognormal(1.5, 6), writeTime: lognormal(5, 20) },
      ...(ids.length > 0 ? [loadBalancer("least_connections")] : []),
      ...ids.map((id) => ({ ...server(id, 2), queueCapacity: 50, serviceTime: lognormal(80, 300) })),
      { id: "storage", type: "object_storage" as const, responseTime: lognormal(30, 100) },
    ],
    [
      edge("browsing", "api"),
      edge("api", "db"),
      ...(ids.length > 0 ? [edge("uploads", "lb")] : [edge("uploads", "storage")]),
      ...ids.map((id) => edge("lb", id)),
    ],
  );
};

const morning = (name: string, uploads: number) => ({
  name,
  durationSeconds: 60,
  warmupSeconds: 10,
  events: [{ clients: "uploads", atSeconds: 0, requestsPerSecond: uploads }],
});

export const FILES_THROUGH_THE_FRONT_DOOR = ProblemSchema.parse({
  id: "found-51-files-through-the-front-door",
  version: 1,
  title: "Files through the front door",
  track: "foundations",
  difficulty: 3,
  concepts: ["object-storage", "uploads", "cost", "bottlenecks"],
  lessons: ["lesson-54-file-sync", "lesson-31-cdn-and-object-storage", "lesson-90-object-storage"],
  unlockedComponents: ["server", "load_balancer", "cdn", "object_storage"],
  story: `"Design Dropbox" begins with a simple question: which way does a file take?

In your app, people upload 150 pieces of files a second. Each goes to one of four upload servers, which receives it, checks it and passes it on to the object storage. That keeps a processor core busy for about 100 ms. On Monday mornings the servers are full, and four in ten uploads fail.

Keep errors under 0.1% and the p99 under 300 ms, for at most $500 a month. The check also plays a busier morning with 10% more uploads.

The api, the database and the storage stay as they are. The lists of files and their permissions are the api's work, and it has room to spare.`,
  startingDesign: fileSite(4),
  locks: ["browsing", "uploads", "api", "db", "storage"].map((node) => ({ node })),
  visibleScenario: morning("Monday morning", 150),
  hiddenScenarios: [morning("A busier morning", 165)],
  targets: [
    { metric: "errorRate", max: 0.001 },
    { metric: "latencyP99Ms", max: 300 },
    { metric: "monthlyCost", max: 500 },
  ],
  hints: [
    "How many cores do 150 uploads a second keep busy at 100 ms each? What would those cost?",
    "The upload servers do nothing with a file except pass it on. Who could receive it instead?",
    "Object storage takes any number of files at once. What would the app have to do so that not everyone may put files there?",
  ],
  referenceSolutions: [fileSite(0)],
  debrief: `The upload servers were expensive pipes. Every byte came in and went out again, and nothing was done with it on the way. The storage is built to receive any number of files at once, so the shortest way is also the cheapest and the fastest.

The app still decides who may upload. A phone asks the api first, which checks the permissions and answers with a [[signedUrl|signed URL]]: a link that allows this one upload for a few minutes. The phone sends the bytes to that address, and then tells the api that it is done, or the storage tells it. So the api handles two tiny requests instead of a large one.

The same idea works for downloads: a signed link to the storage, or to a [[cdn|CDN]] in front of it. A CDN in front of the uploads would bring nothing here, because each piece is new and has to travel on to the storage anyway.

In an interview, separate the bytes from the facts about them early. Names, folders, versions and permissions are small and belong in a database. The bytes are large and should touch as few of your machines as possible.`,
  guide: [
    {
      title: "Busy passing things on",
      body: `The app has two kinds of traffic. Lists of files come from the api and its database. The files themselves go through the upload servers.`,
      task: {
        instruction: "Press play and compare the api with the upload servers for ten seconds.",
        done: {
          kind: "all",
          conditions: [
            { kind: "runFor", seconds: 10 },
            { kind: "nodeMetric", type: "server", metric: "utilization", above: 0.95 },
          ],
        },
        feedback: `The upload servers are full, and the api is only a third busy. 150 uploads at about 100 ms each would need 15 cores, with nothing to spare, and there are 8.`,
      },
    },
    {
      title: "Who may put files there?",
      body: `The object storage accepts files from anyone who is allowed to send them, as many at once as come. The phones could send theirs to it directly.`,
      question: {
        prompt: "How does the app keep strangers from uploading?",
        options: [
          {
            text: "The api signs a link for one upload, which is valid for a few minutes.",
            correct: true,
            explanation:
              "The api checks who is asking and whether there is room, and signs the link with its key. The storage checks the signature by itself. A stolen link is worth one file, for a few minutes.",
          },
          {
            text: "The app contains the key to the storage, well hidden inside its program.",
            correct: false,
            explanation:
              "Anyone can take an app apart. With that key, they could read and delete the files of everyone.",
          },
          {
            text: "It cannot, which is why every file has to pass through one of its servers.",
            correct: false,
            explanation: "The permission has to pass through a server. The file does not.",
          },
        ],
      },
    },
    {
      title: "Straight to the storage",
      body: `The api already hands out the lists of files, and signing a link is no more work than that.`,
      task: {
        instruction:
          "Remove the load balancer and the four upload servers. Connect **uploads** to **storage**, and let it run for ten seconds.",
        done: {
          kind: "all",
          conditions: [
            { kind: "connection", from: "clients", to: "object_storage", nodes: ["uploads"] },
            { kind: "node", type: "server", max: 1 },
            { kind: "runFor", seconds: 10 },
            { kind: "metric", metric: "errorRate", below: 0.001 },
            { kind: "metric", metric: "latencyP99Ms", below: 300 },
          ],
        },
        feedback: `Faster, without errors, and $260 a month cheaper. Press **Check solution**.`,
        example: fileSite(0),
      },
    },
  ],
});

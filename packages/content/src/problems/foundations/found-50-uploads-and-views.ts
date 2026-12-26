import { ProblemSchema } from "@sdi/schema";
import { design } from "../foundations-designs";
import { clients, database, edge, server } from "../parts";

/**
 * A video site. By itself only what the problem sets: viewers, uploaders, the video files and the catalog. With
 * `transcoderCores`, uploads go through a server and a queue to that many cores of transcoding; with `edgeItems`, a
 * CDN with room for as many videos stands between the viewers and the files.
 */
const videoSite = ({ transcoderCores, edgeItems }: { transcoderCores?: number; edgeItems?: number } = {}) =>
  design(
    [
      { ...clients(3000), id: "viewers", dataItems: 20_000, writeShare: 0, networkRoundTripMs: 150 },
      { ...clients(2), id: "uploaders", writeShare: 1 },
      {
        id: "videos",
        type: "object_storage" as const,
        responseTime: { kind: "lognormal" as const, medianMs: 30, p99Ms: 100 },
      },
      { ...database(2), id: "catalog" },
      ...(edgeItems
        ? [
            {
              id: "cdn",
              type: "cdn" as const,
              edgeRoundTripMs: 20,
              cacheableShare: 1,
              capacityItems: edgeItems,
              ttlSeconds: 0,
            },
          ]
        : []),
      ...(transcoderCores
        ? [
            server("api", 2),
            { id: "uploads", type: "queue" as const, maxDepth: 100_000 },
            {
              id: "transcoder",
              type: "worker" as const,
              cores: transcoderCores,
              serviceTime: { kind: "lognormal" as const, medianMs: 4000, p99Ms: 12_000 },
            },
          ]
        : []),
    ],
    [
      ...(edgeItems ? [edge("viewers", "cdn"), edge("cdn", "videos")] : []),
      ...(transcoderCores
        ? [
            edge("uploaders", "api"),
            edge("api", "uploads"),
            edge("uploads", "transcoder"),
            edge("transcoder", "catalog"),
          ]
        : []),
    ],
  );

/** An evening in short: uploads rise from 2 a second to this many for a minute, and fall again. */
const evening = (name: string, viewers: number, uploads: number) => ({
  name,
  durationSeconds: 150,
  warmupSeconds: 30,
  events: [
    { clients: "viewers", atSeconds: 0, requestsPerSecond: viewers },
    { clients: "uploaders", atSeconds: 0, requestsPerSecond: 2 },
    { clients: "uploaders", atSeconds: 40, requestsPerSecond: uploads },
    { clients: "uploaders", atSeconds: 100, requestsPerSecond: 2 },
  ],
});

export const UPLOADS_AND_VIEWS = ProblemSchema.parse({
  id: "found-50-uploads-and-views",
  version: 1,
  title: "A video site from nothing",
  track: "foundations",
  difficulty: 6,
  concepts: ["building-from-scratch", "cdn", "object-storage", "background-work", "queues"],
  lessons: ["lesson-53-video", "lesson-31-cdn-and-object-storage", "lesson-10-background-work"],
  unlockedComponents: ["server", "load_balancer", "queue", "worker", "cdn", "cache"],
  story: `"Design YouTube", in small. The video files lie in object storage, and a database holds the **catalog** of videos that are ready to watch. The rest is up to you.

**Viewers** open 3,000 videos a second and are 150 ms away. There are 20,000 videos. Let 99% of viewers start within 220 ms.

**Uploaders** send 2 videos a second, and 6 a second for a minute in the evening. Each has to be converted, which keeps a processor core busy for about 4.5 seconds, and is then entered in the catalog. Uploaders get their answer at once, and no video may wait longer than a minute for its conversion to begin.

Keep errors under 0.1% and spend at most $850 a month. The check also plays an evening with 10% more of both. The file of an upload goes straight to the storage and is not shown here.`,
  startingDesign: videoSite(),
  locks: [{ node: "viewers" }, { node: "uploaders" }, { node: "videos" }, { node: "catalog" }],
  visibleScenario: evening("An evening", 3000, 6),
  hiddenScenarios: [evening("A busier evening", 3300, 6.6)],
  targets: [
    { metric: "latencyP99Ms", max: 220 },
    { metric: "errorRate", max: 0.001 },
    { metric: "jobWaitMs", max: 60_000 },
    { metric: "monthlyCost", max: 850 },
  ],
  hints: [
    "Viewing and uploading hardly touch each other. Solve one, then the other.",
    "The storage takes up to 100 ms to begin, and the trip 150. What stands closer to the viewers, and how many videos does it need room for?",
    "At 6 a second, 4.5 seconds of work each, how many cores would it take to keep up? And how many if the work may wait for up to a minute?",
  ],
  referenceSolutions: [
    videoSite({ transcoderCores: 16, edgeItems: 20_000 }),
    videoSite({ transcoderCores: 18, edgeItems: 100_000 }),
  ],
  debrief: `A video site is two systems that meet in the storage. One takes a few uploads and does a lot of work for each. The other does almost no work, for a great many viewers.

Viewers need a short way. The files are the same for everyone and never change, which is what a [[cdn|CDN]] is best at. It needs room for the whole collection here: with a quarter of it, more than one viewer in a hundred would still wait for the distant storage, and the slowest 1% is what the target measures. A real collection never fits, so real sites accept a slower start for rare videos.

Uploads need patience. At the peak, 6 a second need about 27 cores. With a [[messageQueue|queue]] in between, 16 are enough, because work that piles up in the evening minute is done soon after it. The uploader is not kept waiting, and only sees "being processed" for a while.

In an interview, say early that the two sides can be designed one at a time. Then mention what was left out here: the file is sent in pieces straight to the storage, and converted into several qualities, in parallel.`,
  guide: [
    {
      title: "Viewers first",
      body: `The trip to the storage and back takes 150 ms, and the storage up to 100 more. A [[cdn|CDN]] has its machines about 20 ms away from the viewers.`,
      task: {
        instruction:
          "Add a CDN. Connect viewers to it, and the CDN to videos. Every video is the same for everyone, so set its **Cacheable share** to 1, and its **Capacity** to 20,000 items.",
        done: {
          kind: "all",
          conditions: [
            { kind: "connection", from: "clients", to: "cdn", nodes: ["viewers"] },
            { kind: "connection", from: "cdn", to: "object_storage" },
            { kind: "setting", type: "cdn", field: "cacheableShare", atLeast: 1 },
            { kind: "setting", type: "cdn", field: "capacityItems", atLeast: 15_000 },
          ],
        },
        feedback: `Nearly all viewers will be answered from close by, once each video has made the long trip one time. It cannot run yet, since the uploaders lead nowhere.`,
        example: videoSite({ edgeItems: 20_000 }),
      },
    },
    {
      title: "How much converting?",
      body: `In the evening minute, 6 videos arrive every second, and each needs a core for about 4.5 seconds. Before and after it, 2 a second arrive. A video may wait for up to a minute.`,
      question: {
        prompt: "How many cores should convert?",
        options: [
          {
            text: "About 16: more than 2 a second need, and the rest waits its turn.",
            correct: true,
            explanation:
              "Two a second keep 9 cores busy. The peak needs 27 to keep up. With 16, about 3.5 a second are done, so roughly 150 pile up within the minute. The last of them waits for less than a minute, and the queue empties after that.",
          },
          {
            text: "About 27, since the queue must never hold more than a few videos.",
            correct: false,
            explanation:
              "They keep up with the peak and cost $810 a month, and most of them stand idle for the rest of the day. The videos may wait.",
          },
          {
            text: "About 9, which is what the 2 a second outside the peak keep busy.",
            correct: false,
            explanation:
              "Then nothing is left over to catch up with what piled up, and videos wait for longer than a minute.",
          },
        ],
      },
    },
    {
      title: "Then the uploaders",
      body: `An uploader should not wait for the conversion. A server takes the upload, puts the work into a queue, and answers.`,
      task: {
        instruction:
          "Add a server with 2 cores, a queue, and a worker with 16 cores. Connect uploaders to the server, the server to the queue, the queue to the worker, and the worker to **catalog**. Press play and let it run for half a minute, while the CDN fills.",
        done: {
          kind: "all",
          conditions: [
            { kind: "connection", from: "clients", to: "server", nodes: ["uploaders"] },
            { kind: "connection", from: "server", to: "queue" },
            { kind: "connection", from: "queue", to: "worker" },
            { kind: "connection", from: "worker", to: "database" },
            { kind: "setting", type: "worker", field: "cores", atLeast: 14 },
            { kind: "runFor", seconds: 30 },
            { kind: "metric", metric: "errorRate", below: 0.001 },
            { kind: "metric", metric: "latencyP99Ms", below: 230 },
          ],
        },
        feedback: `Both sides work, and neither notices the other. Press **Check solution** to play the evening, with its minute of many uploads.`,
        example: videoSite({ transcoderCores: 16, edgeItems: 20_000 }),
      },
    },
  ],
});

import { LessonSchema } from "@sdi/schema";
import { clients, edge, server } from "../../problems/parts";
import { design } from "../designs";

/**
 * Video uploads cut into 4-second segments that arrive at `rate` a second; an upload server queues
 * each segment, and transcoder workers turn it into every quality the player offers, about 1 s of
 * work per segment on one core.
 */
const transcoding = (rate: number, transcoders: number) => {
  const ids = Array.from({ length: transcoders }, (_, i) => `transcoder-${i + 1}`);
  return design(
    [
      { ...clients(rate), id: "uploads", writeShare: 0 },
      server("upload", 4),
      { id: "segments", type: "queue" as const, maxDepth: 1_000_000 },
      ...ids.map((id) => ({
        id,
        type: "worker" as const,
        cores: 32,
        serviceTime: { kind: "lognormal" as const, medianMs: 1000, p99Ms: 3000 },
      })),
    ],
    [edge("uploads", "upload"), edge("upload", "segments"), ...ids.map((id) => edge("segments", id))],
  );
};

export const VIDEO = LessonSchema.parse({
  id: "lesson-53-video",
  title: "Case study: video streaming",
  level: 9,
  summary:
    "Turning uploads into streams: transcoding in parallel segments, letting the player pick a quality per segment, and serving terabits a second from CDNs instead of the origin.",
  concepts: ["video-streaming", "transcoding", "workers", "adaptive-bitrate", "cdn", "estimates"],
  startingDesign: transcoding(100, 2),
  steps: [
    {
      title: "Transcoding in segments",
      body: `A video site must turn each upload into several qualities (say 240p up to 4K) before anyone can watch it. That is slow work, so it runs in the background: the upload is cut into short **segments** of a few seconds, each segment goes into a queue, and transcoder workers convert them in parallel.

Here segments arrive at 100 a second, and converting one into every quality takes about a second of one core. Each transcoder has 32 cores.`,
      task: {
        instruction: "Press play and select the segments queue.",
        done: { kind: "nodeMetric", type: "queue", metric: "oldestJobAgeMs", above: 3000 },
        feedback: `Two transcoders finish about 57 segments a second, but 100 arrive, so the backlog grows and new videos take longer and longer to appear.`,
      },
    },
    {
      title: "Enough transcoders",
      body: `Each transcoder does 32 segments at a time, a little over a second each: about 28 a second.`,
      task: {
        instruction:
          "Select transcoder-1 and press Duplicate in its toolbar until the backlog stops growing.",
        done: {
          kind: "all",
          conditions: [
            { kind: "node", type: "worker", min: 4 },
            { kind: "nodeMetric", type: "queue", metric: "queueLength", below: 50 },
          ],
        },
        feedback: `Four transcoders keep up at about 90% busy; a fifth gives room for upload peaks at about 75%. Because segments are converted in parallel, a one-hour video is ready in minutes, not in an hour of transcoding.`,
        example: transcoding(100, 5),
      },
    },
    {
      title: "A quality per segment",
      body: `Viewers' connections vary, from fiber to a train going through a tunnel. Since every segment exists in every quality, the player can choose a quality for each segment as it goes: **adaptive bitrate streaming**. It keeps a buffer of upcoming segments and watches how fast they download.`,
      question: {
        prompt: "The connection slows suddenly. What does an adaptive player do?",
        options: [
          {
            text: "It asks for the next segments in a lower quality, and goes on from its buffer.",
            correct: true,
            explanation:
              "The picture gets softer for a while instead of freezing. When downloads speed up again, the player steps back up. Short segments let it react within seconds.",
          },
          {
            text: "It pauses until the connection is fast again, and then goes on where it was.",
            correct: false,
            explanation:
              "That is the freeze adaptive streaming exists to avoid, by switching to a quality the connection can carry.",
          },
          {
            text: "It asks the server to encode the rest of the video again for this connection.",
            correct: false,
            explanation:
              "Every quality was made once, at upload. Choosing among them costs the server nothing.",
          },
        ],
      },
    },
    {
      title: "Serving the views",
      body: `Watching is far bigger than uploading. One million people watching at 5 megabits a second need 5 terabits a second, more than any single data center's connection to the internet.`,
      question: {
        prompt: "Where does that traffic come from?",
        options: [
          {
            text: "From CDN servers close to the viewers, which keep popular segments.",
            correct: true,
            explanation:
              "A popular video is fetched from the origin once per CDN location, then served to everyone nearby. The few very popular videos make up most of the views, so CDN caches answer the great majority.",
          },
          {
            text: "From the object storage that the transcoders wrote to, scaled up.",
            correct: false,
            explanation:
              "Storage holds every segment, but serving every view from one place would need that place's network to carry terabits, and viewers far away would wait.",
          },
          {
            text: "From the upload servers, which already have a copy of each video.",
            correct: false,
            explanation: "Upload servers only receive videos; viewing never touches them.",
          },
        ],
      },
    },
    {
      title: "Storing the long tail",
      body: `Every video is kept in several qualities forever, and most videos are rarely watched after their first weeks.`,
      question: {
        prompt: "How can the site keep its storage bill down?",
        options: [
          {
            text: "Move rarely watched videos to cheaper storage, and drop their least used qualities.",
            correct: true,
            explanation:
              "Popular videos stay on fast storage and in CDN caches; the long tail can take a moment longer to start. Some sites even re-create a missing quality on demand.",
          },
          {
            text: "Delete the videos that nobody watched this month, after a warning to the uploader.",
            correct: false,
            explanation:
              "Users expect their uploads to stay; old videos are sometimes watched again in bursts.",
          },
          {
            text: "Keep only the 4K version of each video, and shrink it for each viewer who asks.",
            correct: false,
            explanation:
              "That would mean transcoding for every view, which costs far more computing than the storage it saves.",
          },
        ],
      },
    },
  ],
});

import { LessonSchema } from "@sdi/schema";
import { clients, edge, server } from "../../problems/parts";
import { design } from "../designs";
import { drawing } from "../drawing";

/**
 * A file sync service: devices send 300 metadata requests a second (listing folders, recording new
 * versions) and 400 chunk uploads a second. The 16-core app server spends about 20 ms on either.
 * With `direct`, chunk uploads go straight to object storage instead of through the app server.
 */
const fileSync = (direct: boolean) =>
  design(
    [
      { ...clients(300), id: "sync", writeShare: 0 },
      { ...clients(400), id: "uploads", writeShare: 0 },
      {
        ...server("api", 16),
        queueCapacity: 200,
        serviceTime: { kind: "lognormal" as const, medianMs: 20, p99Ms: 80 },
      },
      {
        id: "blocks",
        type: "object_storage" as const,
        responseTime: { kind: "lognormal" as const, medianMs: 40, p99Ms: 150 },
      },
    ],
    [edge("sync", "api"), edge("uploads", direct ? "blocks" : "api")],
  );

export const FILE_SYNC = LessonSchema.parse({
  id: "lesson-54-file-sync",
  title: "Case study: file storage and sync",
  level: 9,
  summary:
    "Keeping everyone's files on every device: metadata apart from the bytes, files cut into chunks that upload once, uploads that bypass the app servers, and changes pushed to other devices.",
  concepts: ["file-sync", "object-storage", "chunking", "deduplication", "notifications"],
  unlockedComponents: [],
  startingDesign: drawing(`
      app l 0,0.7 Laptop
      service s 1,0.7 Sync service
      data a 2.4,0 ?
      data b 2.4,1.4 ?
      l > s : holiday.mp4
      s > a : name, folder, version
      s > b : 1 GB of bytes
    `),
  steps: [
    {
      title: "Two kinds of data",
      body: `A file sync service keeps a folder the same on a user's laptop, phone and the web. It holds two very different kinds of data: the **files' bytes**, huge and written once per version, and their **metadata**: names, folders, versions, who may see them, and which pieces make up each file. Metadata is small and changes all the time, and it is what every device asks about.`,
      question: {
        prompt: "Where should each live?",
        options: [
          {
            text: "Metadata in a database, and the bytes in object storage, each piece under its own key.",
            correct: true,
            explanation:
              "Listing a folder or recording a new version is a small transaction, which databases do well. The bytes only need to be stored durably and fetched by key, which [[objectStorage|object storage]] does cheaply at any size.",
          },
          {
            text: "Both in the database, so that a file and its metadata always change together.",
            correct: false,
            explanation:
              "Petabytes of file contents would make the database huge, slow to back up and expensive, for data it never needs to query.",
          },
          {
            text: "Both in object storage, as one object for each file that has its metadata inside.",
            correct: false,
            explanation:
              "Then listing a folder or finding a file's latest version would mean reading many objects; object storage cannot answer queries.",
          },
        ],
      },
    },
    {
      title: "Files in chunks",
      body: `Uploading a whole 2 GB video again because one second of it changed would be wasteful, and a dropped connection would mean starting over. So clients cut files into **chunks** of a few megabytes and name each chunk by a hash of its contents. A file's metadata lists its chunks in order. After an edit, the client uploads only chunks the server does not already have.

The diagram cuts a short note into chunks; highlighted ones are new and get uploaded.`,
      widget: "chunking",
      question: {
        prompt: "With fixed-size chunks, the user types one word at the start of the note. What is uploaded?",
        options: [
          {
            text: "Almost every chunk, because every later boundary shifts.",
            correct: true,
            explanation:
              "Fixed boundaries sit at the same byte offsets, so an insert pushes every byte after it into a different chunk. Try content-defined chunking: its boundaries follow the text, so only the chunks around the insert change.",
          },
          {
            text: "Only the first chunk, which is where the new word went.",
            correct: false,
            explanation:
              "That holds for changing a word in place, not for inserting one: the rest of the file moves along by the inserted length.",
          },
          {
            text: "Nothing at all, until the note is closed.",
            correct: false,
            explanation:
              "When it is sent is a separate choice; whatever is sent is decided by which chunks changed.",
          },
        ],
      },
    },
    {
      title: "The same chunk, stored once",
      body: `Since a chunk is named by its contents, two identical chunks have the same name. The service can keep just one copy: [[deduplication|deduplication]]. A thousand people saving the same installer, or one person copying a folder, adds almost nothing to storage.`,
      design: drawing(`
          app a 0,0 Ana: holiday.mp4
          app b 0,1.4 Ben: the same video
          service s 1.2,0.7 Sync service
          files f 2.4,0.7 Chunks 9a, 4c, e1, 07
          a > s : 1 uploads it all
          b > s : 2 what to send?
          s > f : named by contents
        `),
      question: {
        prompt: "Two users upload the same 1 GB video. What does the second upload send?",
        options: [
          {
            text: "Only the list of chunk hashes, since the server already has every chunk.",
            correct: true,
            explanation:
              "The client asks which hashes are missing before sending bytes. Because that answer reveals whether someone else stored a file, many services deduplicate only within one user's or one company's files.",
          },
          {
            text: "The whole video, since the files of different users have to be kept apart.",
            correct: false,
            explanation:
              "Keeping the metadata apart does not require separate copies of identical bytes, though some services choose that for privacy.",
          },
          {
            text: "A compressed copy of the video, which the server then compares with the first.",
            correct: false,
            explanation:
              "Compression helps for new chunks; deduplication avoids sending chunks that already exist at all.",
          },
        ],
      },
    },
    {
      title: "Uploads that bypass the app servers",
      body: `Here devices make 300 metadata requests a second and upload 400 chunks a second, and the app server handles both, about 20 ms each. Its 16 cores are not enough for both.`,
      design: fileSync(false),
      task: {
        instruction:
          "Press play and watch the server's load. Then remove the connection from uploads to the server and connect uploads to the blocks storage instead.",
        done: {
          kind: "all",
          conditions: [
            { kind: "connection", from: "clients", to: "object_storage" },
            { kind: "metric", metric: "errorRate", below: 0.001 },
          ],
        },
        feedback: `With the chunks going straight to object storage, the app server only answers metadata requests and drops to about half busy. In practice the server still decides who may upload: it hands the device a short-lived signed link for each missing chunk, and the device uploads with that. The bytes never pass through the app servers, and object storage takes any number of uploads at once.`,
        example: fileSync(true),
      },
    },
    {
      title: "Telling the other devices",
      body: `When the laptop saves a new version, the phone should learn about it within seconds. Asking "anything new?" every few seconds from every device is simple but wasteful: 50 million devices asking every 30 seconds is about 1.7 million requests a second, nearly all answered "no".`,
      question: {
        prompt: "How can devices hear about changes quickly without that flood of empty answers?",
        options: [
          {
            text: "The server answers a waiting request only when something changes; the device then fetches it.",
            correct: true,
            explanation:
              "With [[longPolling|long polling]] or a [[webSocket|WebSocket]], idle devices cost an open connection, not a stream of requests. The notification only says that something changed; the device asks the metadata service what, and downloads the chunks it lacks.",
          },
          {
            text: "The server sends the changed file itself to every device, as soon as the file has been saved.",
            correct: false,
            explanation:
              "Devices may be offline, on mobile data or not interested in that folder; a small notice lets each device decide what to download and when.",
          },
          {
            text: "Each device goes on asking every 30 seconds, since a question about metadata is very small.",
            correct: false,
            explanation:
              "That is the 1.7 million mostly useless requests a second, and changes still take up to 30 seconds to appear.",
          },
        ],
      },
    },
    {
      title: "Two devices, one file",
      body: `A user edits a document on a plane, offline, and a colleague edits the same document at the office. When the laptop reconnects, both have changed the version they started from.`,
      question: {
        prompt: "What should the service do?",
        options: [
          {
            text: "Keep the version that arrived first, and save the other as a conflicted copy.",
            correct: true,
            explanation:
              "The client sends the version it started from with every change, so the server can tell the second edit was based on an older version. It cannot merge arbitrary files safely, so it keeps both and lets a person decide. Editors built for this, such as shared documents, merge edits as they happen instead.",
          },
          {
            text: "Keep the version that arrived last, since it holds the most recent work.",
            correct: false,
            explanation: "Then the earlier edit disappears without anyone noticing: a lost update.",
          },
          {
            text: "Lock a file while someone has it open, so that a conflict cannot arise.",
            correct: false,
            explanation:
              "A device that is offline cannot take or release a lock, so the file would stay locked for everyone.",
          },
        ],
      },
    },
  ],
});

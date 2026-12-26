import { LessonSchema } from "@sdi/schema";
import { drawing } from "../drawing";

export const OBJECT_STORAGE = LessonSchema.parse({
  id: "lesson-90-object-storage",
  title: "Case study: object storage",
  level: 9,
  summary:
    "Building the service that keeps everyone's files: bytes apart from their index, when an upload counts as done, surviving failed disks without three copies, finding damage before a reader does, big uploads, listing by name, and cold storage.",
  concepts: ["object-storage", "estimates", "erasure-coding", "durability", "sharding", "cost"],
  unlockedComponents: [],
  startingDesign: drawing(`
      user u 0,0.7 Apps
      service f 1,0.7 Front servers
      files b 2.2,0 Bytes: 100 PB
      data i 2.2,1.4 Index: name, place
      u > f : put, get, delete
      f > b
      f > i
    `),
  steps: [
    {
      title: "Two very different halves",
      body: `Most designs use [[objectStorage|object storage]] as a finished part. This one builds it. Apps put an object under a name, get it back by name, and delete it. The service should hold 100 PB, in objects of 1 MB on average. For each object it also keeps about 1 KB: its name, owner, size, and where its bytes are.`,
      question: {
        prompt: "How many objects are there, and how large is what is kept about them?",
        options: [
          {
            text: "100 billion objects, and 100 TB about them.",
            correct: true,
            explanation:
              "100 PB ÷ 1 MB is 100 billion, and 1 KB for each is 100 TB. The index is a thousandth of the data, and still too large for one database. The two are built apart: plain machines full of disks for the bytes, and a [[sharding|sharded]] database for the index.",
          },
          {
            text: "100 million objects, and 100 GB about them.",
            correct: false,
            explanation:
              "100 million objects of 1 MB are 100 TB. A petabyte is a thousand terabytes, so 100 PB hold a thousand times as many.",
          },
          {
            text: "100 billion objects, and 100 PB about them.",
            correct: false,
            explanation:
              "That would be 1 MB about each object, as much as the object itself. 1 KB is a thousandth of it.",
          },
        ],
      },
    },
    {
      title: "When an upload is done",
      body: `An upload changes two places: the bytes go to the disks, and a row with the name and the place goes to the index. A server can crash between the two.`,
      design: drawing(`
          user u 0,0.7 App
          service f 1,0.7 Front server
          files b 2.2,0 Disks: the bytes
          data i 2.2,1.4 Index: a row
          u > f : put cat.jpg
          f > b
          f > i
          note 0.8,1.5 It may crash after the first of the two.
        `),
      question: {
        prompt: "Which should be written first?",
        options: [
          {
            text: "The bytes; the object exists once its row is in the index.",
            correct: true,
            explanation:
              "After a crash, the disks hold bytes that no row points to. Nobody sees them, the app tries again, and a job deletes such leftovers later. The single row also makes replacing an object safe: readers get the old one or the new one, never half of each.",
          },
          {
            text: "The row, so that nobody else can take the name meanwhile.",
            correct: false,
            explanation:
              "After a crash, the index would promise an object whose bytes do not exist, and readers would get errors for something that is listed.",
          },
          {
            text: "Either of them, if both are written at the same moment.",
            correct: false,
            explanation:
              "Two machines never write at exactly the same moment, and one of them can fail alone. The order decides what is left behind.",
          },
        ],
      },
    },
    {
      title: "Millions of small objects",
      body: `The average is 1 MB, but many objects are tiny. If each is a file of its own, the disk has to find the folder, then the file's record, then the bytes. Each time, a hard disk moves its arm, which takes about 10 ms.`,
      design: drawing(`
          service r 0,0.7 Read one object
          data a 1.2,0 1. The folder
          data b 1.2,0.7 2. The file's record
          data c 1.2,1.4 3. The bytes
          r > a : 10 ms
          r > b : 10 ms
          r > c : 10 ms
        `),
      question: {
        prompt: "How can a small object be read with one movement?",
        options: [
          {
            text: "Append objects to large files, and keep each one's file and position in the index.",
            correct: true,
            explanation:
              "The server already has the large file open and goes straight to the position: 10 ms instead of 30. Writing is faster too, since everything goes to the end of one file.",
          },
          {
            text: "Give every object a folder of its own, so that no folder has a long list of files.",
            correct: false,
            explanation: "That leaves the same three places to visit, with billions of folders on top.",
          },
          {
            text: "Compress the objects before they are stored, so that there are fewer bytes to read.",
            correct: false,
            explanation:
              "The bytes of a small object are read in no time. The time goes into finding them, whatever their size.",
          },
        ],
      },
    },
    {
      title: "Surviving failed machines",
      body: `Keeping three copies is simple, but 100 PB then fill 300 PB of disks. **Erasure coding** cuts an object into pieces and computes spare ones from them. The idea in small: keep 5, 9 and their sum 14 on three machines, and any two of the numbers give back the third. Real codes do the same with more spares. In the diagram, choose how one object is kept, and stop machines.`,
      widget: "erasureCoding",
      question: {
        prompt: "Which way keeps the object readable whichever three machines stop?",
        options: [
          {
            text: "Only 8 pieces + 4 computed, in half the space of three copies.",
            correct: true,
            explanation:
              "Any 8 of its 12 pieces are enough, so any four machines may stop. 100 PB fill 150 PB instead of 300. The price is work: a read needs 8 machines, and restoring one lost piece means reading 8 others. So objects that are small or read all the time are often kept as copies.",
          },
          {
            text: "Three whole copies, since each of them is complete on its own.",
            correct: false,
            explanation: "They survive any two failures. Stop machines 1, 2 and 3, and all copies are gone.",
          },
          {
            text: "4 pieces + 2 computed, since it has twice as many pieces as copies.",
            correct: false,
            explanation:
              "It needs 4 of the 6, so it survives any two failures, as three copies do, in half the space. The third is one too many.",
          },
        ],
      },
    },
    {
      title: "Racing the next failure",
      body: `With thousands of disks, one fails nearly every day. Until its pieces are made again elsewhere, everything that was on it has one spare less. A disk holds 20 TB and writes 100 MB a second.`,
      design: drawing(`
          files d 0,0.7 Failed disk: 20 TB
          service r 1.2,0.7 Makes pieces again
          files n 2.4,0.7 New disk: 100 MB/s
          d > r : what it held
          r > n
        `),
      question: {
        prompt: "Writing everything to one new disk takes over two days. What shortens that most?",
        options: [
          {
            text: "Spreading each disk's pieces over many others, which each restore a little.",
            correct: true,
            explanation:
              "20 TB at 100 MB/s are 200,000 seconds, about 2.3 days. Shared by 1,000 disks, that is 200 seconds of writing each. Reading the other pieces adds more, with 8 + 4 about eight times as much, and it is still done within an hour. The faster the repair, the less likely that more disks fail in the meantime.",
          },
          {
            text: "Keeping an empty spare disk in every machine, ready to be written to.",
            correct: false,
            explanation:
              "It saves the time to bring a new disk, and then writes for the same 2.3 days. The one disk is the bottleneck.",
          },
          {
            text: "Waiting until several disks have failed, and then restoring them together.",
            correct: false,
            explanation:
              "Every hour with fewer spares is an hour in which another failure hurts more. Waiting makes losing data more likely.",
          },
        ],
      },
    },
    {
      title: "Damage that nobody reports",
      body: `Disks do not only fail. Now and then one returns bytes that differ from what was written, without an error. So the service keeps a [[checksum]] with every piece and compares it on every read.`,
      design: drawing(`
          data w 0,0 Written in January
          data r 1.4,0 Read in June
          w > r : one bit has changed
          note 0,0.7 Checksum: 7f3a
          note 1.4,0.7 Checksum: c210
        `),
      question: {
        prompt: "Most objects are not read for years. What is missing?",
        options: [
          {
            text: "A job that reads everything now and then, and replaces what is damaged.",
            correct: true,
            explanation:
              "This is called scrubbing. Without it, damage gathers quietly, until a disk fails and the pieces needed to restore it turn out to be bad as well. Found early, a damaged piece is simply made again from the others.",
          },
          {
            text: "Nothing: the checksum is compared whenever someone reads the object.",
            correct: false,
            explanation:
              "By then, several pieces of the same object may be damaged, and there may be too few good ones left.",
          },
          {
            text: "A second checksum for each piece, in case the first one is damaged.",
            correct: false,
            explanation:
              "A damaged checksum also shows up as a mismatch, and the piece is made again. The problem is that nobody looks.",
          },
        ],
      },
    },
    {
      title: "A 10 GB upload",
      body: `Someone uploads a 10 GB video over a connection of 100 Mbit/s. That takes 800 seconds, more than 13 minutes. The connection breaks at 95%.`,
      design: drawing(`
          user u 0,0 Laptop
          files s 1.6,0 Object storage
          u > s : 10 GB in one request, 800 s
          note 0.75,0.6 Broken after 760 seconds.
        `),
      question: {
        prompt: "How should large uploads work?",
        options: [
          {
            text: "In parts of 100 MB, for example, with a last request that joins them.",
            correct: true,
            explanation:
              "This is a multipart upload. After a break, only the part that was on its way is sent again: 8 seconds instead of 760. The last request writes the row in the index, so nobody sees half a video. Parts of uploads that are never finished have to be deleted after a while, as they take up space.",
          },
          {
            text: "In one piece, with a timeout that is long enough for a slow connection.",
            correct: false,
            explanation: "Nothing timed out; the connection broke. The whole upload still starts from zero.",
          },
          {
            text: "Through the app's servers, which have a much better connection.",
            correct: false,
            explanation:
              "The weak link is between the laptop and the internet. The upload would still break there, and it would also occupy an app server.",
          },
        ],
      },
    },
    {
      title: "Folders that do not exist",
      body: `Names such as **photos/2026/cat.jpg** look like folders, but the slash is only a character. "Show the folder photos/2026/" means: list all names that start with it. To answer that quickly, the index is kept sorted by name, and each shard holds a range of names.`,
      design: drawing(`
          user u 0,0.7 Many uploads
          service f 1,0.7 Front servers
          data a 2.2,0 Names from a to h
          data b 2.2,0.7 Names from i to p
          data c 2.2,1.4 Names from q to z
          u > f
          f > a
          f > b
          f > c
        `),
      question: {
        prompt:
          "An app names each upload by date and time, such as **uploads/2026-12-26/10-15-03.jpg**. What happens at its busiest hour?",
        options: [
          {
            text: "All new names are neighbors, so one shard of the index takes every write.",
            correct: true,
            explanation:
              "Sorted names make listing fast and keep neighbors together, the hot ones too. The service can split a busy range in two, but new names still go to its end. Starting the name with something that varies, such as the customer's id, spreads the writes. The bytes are no problem: they go to any disk.",
          },
          {
            text: "The disks that hold the uploads of December fill up before all the others.",
            correct: false,
            explanation:
              "The name decides the place in the index only. The bytes go wherever there is room, and the row says where.",
          },
          {
            text: "Nothing, since every name is different and so they spread over the shards.",
            correct: false,
            explanation:
              "Different names would be spread by a hash. Here the index is sorted, so names that begin alike sit together.",
          },
        ],
      },
    },
    {
      title: "Deleting",
      body: `Someone deletes an object of 1 MB. Its bytes are in the middle of a packed file of 1 GB, between objects that are still needed.`,
      design: drawing(`
          data x 0,0 Other objects
          data y 0.7,0 Deleted: 1 MB
          data z 1.4,0 Other objects
          area One packed file, 1 GB : x y z
        `),
      question: {
        prompt: "How is the space won back?",
        options: [
          {
            text: "Once much of a packed file is unused, the rest is copied to a new file.",
            correct: true,
            explanation:
              "The object's row in the index is removed at once. Without its row the object is gone for everyone, although its bytes stay for a while. Rewriting 1 GB to win back 1 MB would be a waste, so the service waits until it pays off. An LSM tree cleans up its files in the same way. If customers ask for old versions to be kept, a delete only adds a marker, and both the marker and the old version can be removed later.",
          },
          {
            text: "Everything behind it in the packed file is moved forward by 1 MB.",
            correct: false,
            explanation:
              "That rewrites hundreds of megabytes for every delete, and changes the position of thousands of objects in the index.",
          },
          {
            text: "The next object that is 1 MB or smaller is written into the gap.",
            correct: false,
            explanation:
              "Few objects have exactly the right size, so ever smaller gaps would remain, and writing would no longer mean adding to the end.",
          },
        ],
      },
    },
    {
      title: "Storage for what nobody reads",
      body: `A company keeps 100 TB of old logs. At example prices, ordinary storage costs $23 per terabyte a month. Cold storage costs $4, plus $10 for each terabyte read, and an object may take hours to arrive.`,
      design: drawing(`
          files h 0,0 Ordinary: $23 a month
          files c 0,1 Cold: $4 a month
          user r 1.4,0.5 Reads all 100 TB
          h > r : no extra cost
          c > r : $10 per TB, hours
          note 0,1.7 Prices are for one terabyte.
        `),
      question: {
        prompt:
          "Read once a year, cold storage costs $5,800 a year instead of $27,600. What if all of it is read every week?",
        options: [
          {
            text: "Ordinary storage is cheaper: the weekly reads alone cost $52,000 a year.",
            correct: true,
            explanation:
              "100 TB × $10 × 52 weeks is $52,000, on top of $4,800 for keeping the data. How often data is read decides where it belongs. Rules by age do this without anyone thinking of it, such as moving logs to cold storage after 90 days and deleting them after seven years.",
          },
          {
            text: "Cold storage stays cheaper, since it costs only a sixth per terabyte.",
            correct: false,
            explanation:
              "That is the price for keeping the data. At 52 reads a year, reading is most of the bill.",
          },
          {
            text: "Both cost about the same, since the reads make up for the difference.",
            correct: false,
            explanation:
              "Ordinary storage stays at $27,600. Cold storage comes to $4,800 for keeping and $52,000 for reading, about twice as much. They would be equal at about 23 reads a year.",
          },
        ],
      },
    },
  ],
});

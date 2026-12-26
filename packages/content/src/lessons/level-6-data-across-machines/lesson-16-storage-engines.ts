import { LessonSchema } from "@sdi/schema";
import { drawing } from "../drawing";

export const STORAGE_ENGINES = LessonSchema.parse({
  id: "lesson-16-storage-engines",
  title: "Storage engines: B-trees and LSM trees",
  level: 6,
  summary: "How databases lay data out on disk, and why one design favors reads and another favors writes.",
  concepts: ["storage-engines", "b-trees", "lsm-trees", "write-amplification"],
  unlockedComponents: [],
  startingDesign: drawing(`
      service query 0,0 Find order 7,212,004
      data index 1,0.9 Index
      data table 2.2,0 Table: 50M rows
      query > table : without an index: reads every row
      query > index : a few steps
      index > table : straight to the row
    `),
  steps: [
    {
      title: "Finding a row without reading everything",
      body: `A database with millions of rows cannot read them all to find one. It keeps an **index**: a structure that leads straight to the row. How that structure is kept on disk decides how fast reads and writes are, and two families dominate: [[bTree|B-trees]] and [[lsmTree|LSM trees]].`,
    },
    {
      title: "B-trees",
      body: `A B-tree keeps keys sorted in fixed-size pages, often 4 to 16 KB, arranged as a tree. Each page points to hundreds of pages below it, so even a billion keys are only about four levels deep. A lookup reads one page per level. An update finds the key's page and rewrites that page in place, after first noting the change in a log so a crash cannot leave the page half-written.`,
      design: drawing(`
          data root 0,1 Root page
          data a 1,0 A to F
          data b 1,1 G to P
          data c 1,2 Q to Z
          data l1 2,0.5 Ga to Gz
          data l2 2,1.5 Ha to Hz
          root > b : Hana?
          b > l1
          b > l2 : Hana?
          root > a
          root > c
          note 0,2 Each page points to hundreds of others. Here are only three.
        `),
      question: {
        prompt: "Why does a B-tree lookup stay fast even with a billion keys?",
        options: [
          {
            text: "Each page points to hundreds of others, so only a few pages have to be read.",
            correct: true,
            explanation:
              "With hundreds of children per page, each level narrows the search a hundredfold or more: four levels of 500 already cover over 60 billion keys.",
          },
          {
            text: "It keeps every key in memory, so that a lookup never has to wait for the disk.",
            correct: false,
            explanation:
              "The upper levels are small enough to stay cached, but the tree as a whole lives on disk; it is the shallow shape that makes lookups cheap.",
          },
          {
            text: "It searches all of its pages at the same time, so their number does not matter.",
            correct: false,
            explanation: "It follows one path from the top page down, reading one page per level.",
          },
        ],
      },
    },
    {
      title: "LSM trees",
      body: `An LSM tree never changes data in place. Writes go to a sorted table in memory and to an append-only log for safety. When the memory table fills up, it is written to disk in one go as a sorted file that is never modified again. Over time there are many such files, and background [[compaction]] merges them, keeping only the newest value of each key.`,
      design: drawing(`
          service w 0,0.5 Writes
          data mem 1,0 Sorted, in memory
          data log 1,1 Log on disk
          data f1 2.2,-0.6 File 3, newest
          data f2 2.2,0.1 File 2
          data f3 2.2,0.8 File 1, oldest
          w > mem : 1 into memory
          w > log : 1 and at the end
          mem > f1 : 2 when full, all at once
          note 2.2,1.5 In the background, files are merged and old values dropped.
        `),
      question: {
        prompt: "Why are writes cheap on an LSM tree?",
        options: [
          {
            text: "A write touches memory and appends to a log; larger files are written later.",
            correct: true,
            explanation:
              "Appending and writing big sorted files is the cheapest thing a disk does. There is no page to find, read and rewrite for each individual write.",
          },
          {
            text: "It keeps new data in memory only, and saves nothing until compaction runs.",
            correct: false,
            explanation:
              "Each write is in the append-only log right away, so it survives a crash; compaction only reorganizes files that are already on disk.",
          },
          {
            text: "It compresses each write very heavily, so that hardly any bytes reach the disk.",
            correct: false,
            explanation:
              "Compression helps both designs. The difference is appending and batching instead of updating pages in place.",
          },
        ],
      },
    },
    {
      title: "The price of cheap writes",
      body: `The same key can be in the memory table and in several files on disk, from different times. A read has to find the newest value.

Try it: press **Write 4** a few times, then read a key that was written early, and "z", which was never written. Turn the Bloom filters on and read "z" again.`,
      widget: "lsmTree",
      question: {
        prompt: "Why can reading a key cost more on an LSM tree than on a B-tree?",
        options: [
          {
            text: "The key may be in memory or in any of several files, checked from newest to oldest.",
            correct: true,
            explanation:
              "A B-tree has one place for each key. An LSM tree keeps a small [[bloomFilter|Bloom filter]] per file to rule files out without opening them, and compaction keeps the number of files down, but reads still do more work, especially for keys that do not exist.",
          },
          {
            text: "The files of an LSM tree are not sorted, so each one has to be read from its start.",
            correct: false,
            explanation:
              "Each file is sorted; the extra work comes from having several files that might hold the key.",
          },
          {
            text: "Compaction locks the files while it runs, and a read has to wait until it is done.",
            correct: false,
            explanation:
              "Files are never modified, so reads continue during compaction; it costs disk bandwidth rather than blocking reads.",
          },
        ],
      },
    },
    {
      title: "What compaction costs",
      body: `Press **Write 4** until there are three files, note how many entries have been written to disk, then press **Compact** and read a key again.`,
      widget: "lsmTree",
      question: {
        prompt: "What did compaction change?",
        options: [
          {
            text: "Reads now check a single file, but every entry kept was written to disk again.",
            correct: true,
            explanation:
              "This rewriting is called write amplification. Real LSM trees compact in levels so that each entry is rewritten a bounded number of times, and they schedule compaction so it does not starve normal reads and writes of disk bandwidth.",
          },
          {
            text: "It made writes cheaper, since there are fewer files that a new entry must go into.",
            correct: false,
            explanation: "Writes still go to memory first; compaction adds disk work on top of them.",
          },
          {
            text: "It threw away older values, so some data was deleted that should have been kept.",
            correct: false,
            explanation:
              "Only values that a newer write had replaced were dropped; a read could never have returned them anyway.",
          },
        ],
      },
    },
    {
      title: "Choosing",
      body: `Neither is better in general. B-trees give predictable reads and are what most relational databases use. LSM trees take very high write rates, which is why many stores built for heavy writes use them, but compaction rewrites data several times in the background and can compete with requests for disk.`,
      design: drawing(`
          service sensors 0,0 100,000 sensors
          data store 1.2,0 Measurements
          user team 2.2,0 On-call engineer
          sensors > store : 3 million a second
          store > team : the last hour
          note 1.2,0.9 Nearly everything that happens here is a write, and nothing is ever changed.
        `),
      question: {
        prompt:
          "A monitoring system stores millions of measurements per second and reads them back occasionally, mostly the recent ones. Which storage engine fits?",
        options: [
          {
            text: "An LSM tree.",
            correct: true,
            explanation:
              "Writes dominate by far. Appending them is what an LSM tree does best, and recent data is likely still in memory or in the newest files.",
          },
          {
            text: "A B-tree.",
            correct: false,
            explanation:
              "Each of millions of writes a second would find and rewrite a page somewhere on disk; the reads it would speed up are rare.",
          },
          {
            text: "Either of them.",
            correct: false,
            explanation:
              "At millions of writes a second, how a write reaches disk is exactly where the two differ most.",
          },
        ],
      },
    },
  ],
});

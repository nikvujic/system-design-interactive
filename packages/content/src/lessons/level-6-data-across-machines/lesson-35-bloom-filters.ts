import { LessonSchema } from "@sdi/schema";
import { design } from "../designs";
import { drawing } from "../drawing";

export const BLOOM_FILTERS = LessonSchema.parse({
  id: "lesson-35-bloom-filters",
  title: "Bloom filters",
  level: 6,
  summary:
    'A few bits per item that answer "definitely not here" or "maybe here", and save a disk read or a network call when the answer is no.',
  concepts: ["bloom-filters", "probabilistic-data-structures", "storage-engines", "caching"],
  unlockedComponents: [],
  startingDesign: design([], []),
  steps: [
    {
      title: 'A fast "no"',
      body: `Many systems spend effort looking for things that are not there: an [[lsmTree|LSM tree]] checking file after file for a key that was never written, or a sign-up form checking whether a name is taken. A [[bloomFilter|Bloom filter]] answers such questions from memory, using a few bits per item.

It is an array of bits, all 0 at first, and a few hash functions. Adding an item sets the bit at each of its hash positions to 1. Looking an item up checks those same bits. Try it below: look up a name from the list, then one that is not.`,
      widget: "bloomFilter",
      question: {
        prompt: "The filter says a name is definitely not in the set. Can that be wrong?",
        options: [
          {
            text: "No. Had the name been added, all of its bits would have been set.",
            correct: true,
            explanation:
              'A single 0 among an item\'s bits proves it was never added. That is what makes the filter useful: a "no" can be trusted and the expensive lookup skipped.',
          },
          {
            text: "Yes, if another name has the same hash and has taken its bits.",
            correct: false,
            explanation:
              "Shared bits can only make a missing name look present, never a present one look missing.",
          },
          {
            text: "Yes, about as often as the filter gives a false positive.",
            correct: false,
            explanation: "Bloom filters have false positives but no false negatives.",
          },
        ],
      },
    },
    {
      title: "Maybe",
      body: `With 4 bits per name and 2 hash functions, press "Find a false positive": it tries names that were never added until the filter calls one "may be in the set". The widget also measures how often that happens over 2,000 names that were never added.`,
      widget: "bloomFilter",
      question: {
        prompt: 'Why does the filter sometimes say "maybe" for a name that was never added?',
        options: [
          {
            text: "Other names happened to set every one of its bits.",
            correct: true,
            explanation:
              "The more bits are set, the likelier a new name lands only on 1s. That is a false positive, and it costs only the lookup the filter was meant to save.",
          },
          {
            text: "The filter also remembers names that were only looked up.",
            correct: false,
            explanation: "Looking up never changes any bit; only adding does.",
          },
          {
            text: "The hash function is broken, since a good one is never wrong.",
            correct: false,
            explanation:
              "Even perfect hash functions give false positives: the filter has far fewer bits than it would need to tell every possible name apart.",
          },
        ],
      },
    },
    {
      title: "Tuning",
      body: `Two settings decide the false-positive rate: bits per item and the number of hash functions. Raise the bits per name and watch the rate drop. Then, at 4 bits per name, try 1 to 8 hash functions.`,
      widget: "bloomFilter",
      question: {
        prompt: "At 4 bits per name, why do 6 hash functions give more false positives than 3?",
        options: [
          {
            text: "Each name sets more bits, so the array fills up with 1s sooner.",
            correct: true,
            explanation:
              "More hash functions mean more bits must all be 1 for a false positive, but also many more 1s. The best number is about 0.7 times the bits per item. At 10 bits per item and 7 hash functions, false positives are under 1%: a million keys need about 1.2 MB.",
          },
          {
            text: "Computing twice as many hashes for each name leads to more mistakes.",
            correct: false,
            explanation: "That costs time, not accuracy; the rate itself goes up because the bits fill.",
          },
          {
            text: "With so many of them, the hash functions collide with each other.",
            correct: false,
            explanation:
              "They can share a position for one item, but that is rare and minor; the main effect is the array filling with 1s.",
          },
        ],
      },
    },
    {
      title: "What it cannot do",
      body: `A Bloom filter only answers "maybe" or "no". It cannot list what it holds, and it cannot forget.`,
      design: drawing(`
          data ana 0,0 Ana
          data ben 0,1.4 Ben
          data bits 1.4,0.7 0 1 0 1 1 0 0 1
          ana > bits : bits 2, 4 and 8
          ben > bits : bits 4, 5 and 8
          note 2.2,0.5 To remove Ana, somebody sets her three bits back to 0. Is Ben still there?
        `),
      question: {
        prompt: "Why can't a name be removed by setting its bits back to 0?",
        options: [
          {
            text: "Other names may share those bits and would then look as if they were absent.",
            correct: true,
            explanation:
              "The filter would then lie in the one direction it promises never to. Variants that keep a small counter per position instead of a bit support removal, at several times the memory.",
          },
          {
            text: "Bits in memory cannot be changed one by one after they have been written.",
            correct: false,
            explanation: "They can; the problem is that bits are shared between items.",
          },
          {
            text: "It would take too long to find out which of the bits belong to the name.",
            correct: false,
            explanation: "Finding them is as quick as a lookup; it is clearing them that is unsafe.",
          },
        ],
      },
    },
    {
      title: "Where they pay off",
      body: `A service looks up products by ID through a [[cache]] in front of its database. A scraper starts requesting millions of random IDs that do not exist. Every request misses the cache and reaches the database.`,
      design: drawing(`
          user bot 0,0 Scraper
          service api 1,0 Product pages
          data cache 2,-0.7 Cache
          data db 2,0.7 Database
          bot > api : /product/x9f3...
          api > cache : not here
          api > db : not here either
          note 0,0.9 Millions of ids that were never given to a product. Each costs a query.
        `),
      question: {
        prompt: "How can a Bloom filter help here?",
        options: [
          {
            text: 'A filter of all existing IDs answers "not found" without asking the database.',
            correct: true,
            explanation:
              "Nearly all random IDs get a definite no from memory. The few false positives still reach the database, which answers them correctly. The filter has to learn new IDs as products are added.",
          },
          {
            text: "Store the products themselves in the filter, so that it answers every lookup.",
            correct: false,
            explanation: "A filter holds no data, only bits saying whether something might be present.",
          },
          {
            text: 'It does not: caching the "not found" answers does the same with less effort.',
            correct: false,
            explanation:
              "Caching misses helps when the same missing IDs repeat. Random IDs rarely repeat, so each one would still miss once and fill the cache with junk.",
          },
        ],
      },
    },
  ],
});

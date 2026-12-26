import { LessonSchema } from "@sdi/schema";
import { drawing } from "../drawing";

export const VECTOR_SEARCH = LessonSchema.parse({
  id: "lesson-86-vector-search",
  title: "Case study: searching by meaning",
  level: 9,
  summary:
    "Finding products and answers that mean the same in other words: items as points, an index that trades a little accuracy for a lot of work, memory, filters, and changing the model behind it all.",
  concepts: ["vector-search", "search", "estimates", "indexes", "sharding", "llm"],
  unlockedComponents: [],
  startingDesign: drawing(`
      user u 0,0.7 A shopper
      search w 1.64,0 Index of words
      data v 1.64,1.4 Embeddings
      u > w : something to put my feet on
      u > v : 0.12, -0.80, 0.33, ...
      note 2.41,-0.2 No product has these words.
      note 2.41,1.2 Footstool: 0.14, -0.77, 0.30. Close to the search.
    `),
  steps: [
    {
      title: "No word in common",
      body: `A furniture shop has 20 million products. Someone searches for "something to put my feet on", and the shop has footstools and ottomans, but no text with those words. The [[invertedIndex|index of words]] finds nothing.

A trained model can turn any text or picture into a list of numbers, an [[embedding]], so that things with similar meanings get similar numbers. Store one for every product, turn the search into one too, and look for the products whose numbers are closest.`,
      question: {
        prompt: "Someone searches for the exact part number KX-2214-B. Which search serves them better?",
        options: [
          {
            text: "The one over words, so the shop should run both and combine the results.",
            correct: true,
            explanation:
              "A part number has no meaning to be near to, and the model may find KX-2241-B just as good. Words are exact, meanings are forgiving. Most search systems ask both and merge the two lists, putting items that rank high in either near the top.",
          },
          {
            text: "The one by meaning, since it also understands what the number stands for.",
            correct: false,
            explanation:
              "It finds things that are alike. For a part number, something alike is something wrong.",
          },
          {
            text: "Neither of them: a shop needs a separate page for finding part numbers.",
            correct: false,
            explanation:
              "People type everything into the one search box they see. The system behind it can do both.",
          },
        ],
      },
    },
    {
      title: "Comparing with everything",
      body: `Say each embedding has 768 numbers of 4 bytes. The simple way to find the closest is to compare the search with all 20 million. On one core, comparing a million of them takes about 100 ms, a rough figure that depends on the machine.`,
      design: drawing(`
          service s 0,0 One search
          data d 1.5,0 20 million embeddings
          s > d : compared with each of them
          note 1.5,0.8 768 numbers of 4 bytes for each product.
          note 0,0.8 A core compares a million of them in about 100 ms.
        `),
      question: {
        prompt: "What does the simple way cost?",
        options: [
          {
            text: "About 61 GB of memory, and 2 seconds of a core for every search.",
            correct: true,
            explanation:
              "20 million × 768 × 4 bytes is 61 GB, and 20 × 100 ms is 2 s. At 100 searches a second that is 200 cores. For 100,000 products the same thing takes 10 ms, so small collections need nothing cleverer.",
          },
          {
            text: "About 61 MB of memory, and 2 ms of a core for every search.",
            correct: false,
            explanation: "Off by a thousand: 20 million items of 3 KB each are 61 GB.",
          },
          {
            text: "It cannot be done, since nothing can compare 768 dimensions.",
            correct: false,
            explanation:
              "Each comparison is a short sum over 768 numbers. It can be done, only many times over.",
          },
        ],
      },
    },
    {
      title: "Looking in the right corner",
      body: `An index can divide the items into groups of similar ones and remember the middle of each group. A search first finds the nearest middles, and then compares only the items in those groups.

The diagram shows 200 items in 12 groups, with two numbers each instead of 768. Start with one group and the query between groups, then look into more.`,
      widget: "vectorSearch",
      question: {
        prompt: "Why does the search miss some of the closest items when it looks into one group?",
        options: [
          {
            text: "They lie just across the border, in a group whose middle is farther away.",
            correct: true,
            explanation:
              "The nearest middle does not promise the nearest items. A few more groups find nearly all of them, for a fraction of the comparisons. This is called approximate search, and the share of the true closest items it finds is its **recall**. Other indexes link each item to its neighbors and walk from one to the next, with the same trade.",
          },
          {
            text: "They were added after the groups were made, and are not in any group yet.",
            correct: false,
            explanation:
              "Each item is in the group with the nearest middle. The misses come from the borders.",
          },
          {
            text: "They are in no group that the search can find, as the query has none itself.",
            correct: false,
            explanation:
              "It does not need to be. The search picks the groups whose middles are nearest to it.",
          },
        ],
      },
    },
    {
      title: "Good enough?",
      body: `With 20 million items in 4,000 groups, looking into 40 of them means about 200,000 comparisons instead of 20 million: 20 ms instead of 2 seconds. Say that this finds 95% of the true top ten.`,
      design: drawing(`
          service s 0,0.7 One search
          data a 1.5,0 40 groups: 200,000
          data b 1.5,1.4 3,960 other groups
          s > a : compared, in 20 ms
          note 2.3,-0.2 19 of 20 of the best matches are in here.
          note 2.3,1.2 1 of 20 is somewhere in here, and is not found.
        `),
      question: {
        prompt: "Is it a problem that one in twenty of the best matches is missing?",
        options: [
          {
            text: "Usually not. Measure it, and choose the number of groups by what people click.",
            correct: true,
            explanation:
              "The eleventh closest footstool is often as good as the tenth. But recall falls silently as data grows or changes, so compare a sample of searches with the exact answer now and then. Where nothing may be missed, such as looking for duplicate payments, use an exact search.",
          },
          {
            text: "Yes. A search always has to return the right results, whatever the time it takes.",
            correct: false,
            explanation:
              "There is no exactly right order of footstools. The hundredfold saving is worth more to the shopper, as an answer in 20 ms.",
          },
          {
            text: "No. Nobody notices what is missing, and so there is no need to measure it.",
            correct: false,
            explanation:
              "Nothing fails when recall drops from 95% to 60%. The results just get worse, and without measuring nobody knows why.",
          },
        ],
      },
    },
    {
      title: "Only what is in stock",
      body: `Shoppers also filter: in stock, under $50, delivered by Friday. The simple way is to find the 100 closest products and then drop those that do not fit.`,
      design: drawing(`
          service s 0,0 One search
          data a 0.83,0 The 100 closest
          service f 1.66,0 Filter
          user u 2.49,0 The shopper sees: ?
          s > a
          a > f
          f > u
          note 1.66,0.8 In stock, under $50, by Friday. 1 product in 200 fits.
        `),
      question: {
        prompt: "Only 1 in 200 products fits a shopper's filters. What do they see?",
        options: [
          {
            text: "Often an empty page, although thousands of products fit.",
            correct: true,
            explanation:
              "Of 100 candidates, half a product fits on average. The filter has to be part of the search: skip items that do not fit while walking the index. With a filter that leaves only a few thousand, forget the index and compare them all.",
          },
          {
            text: "The 100 closest products among all of those that do fit.",
            correct: false,
            explanation:
              "That is what they want. But the 100 were picked before anyone looked at the filter.",
          },
          {
            text: "The 100 closest products, whether they fit or not.",
            correct: false,
            explanation: "Those are dropped at the end. The trouble is how little is left.",
          },
        ],
      },
    },
    {
      title: "Too large for one machine",
      body: `The products grow to 200 million, 610 GB of embeddings. Two things help. Storing each number in 1 byte instead of 4 loses little and makes them four times smaller, about 150 GB. And they can be split over several machines.`,
      design: drawing(`
          service s 0,1 One search
          data a 1.5,0 Machine 1: 25 million
          data b 1.5,1 Machine 2: 25 million
          data c 1.5,2 Machine 8: 25 million
          s > a
          s > b
          s > c
          note 2.3,0.7 Each product was put on a machine at random.
        `),
      question: {
        prompt:
          "The embeddings are split over 8 machines at random. How many must one search ask, and what follows?",
        options: [
          {
            text: "All 8, each for its own best ten, and the slowest of them sets the time.",
            correct: true,
            explanation:
              "The closest items can be on any machine. The answers are merged, as in any search over [[sharding|shards]]. More machines make each one's part smaller but do not reduce how many are asked, so copies of all 8 are what brings more searches a second.",
          },
          {
            text: "One, chosen by a hash of the search, so the machines share the searches.",
            correct: false,
            explanation: "That finds the best ten of an eighth of the products, not of all.",
          },
          {
            text: "One, since each machine has all of the groups and can answer on its own.",
            correct: false,
            explanation:
              "Each has a part of every group. Leaving machines out leaves items out, whatever group they are in.",
          },
        ],
      },
    },
    {
      title: "A better model",
      body: `A year later there is a better model. Its numbers mean something else than the old one's, so an embedding from one cannot be compared with an embedding from the other.`,
      design: drawing(`
          service q 0,0.7 A search, new model
          data o 1.5,0 Embeddings, old model
          data n 1.5,1.4 Embeddings, new model
          q > o : cannot be compared
          q > n : none computed yet
          note 2.3,-0.2 200 million products, and people are searching right now.
        `),
      question: {
        prompt: "How does the shop move to the new model without breaking its search?",
        options: [
          {
            text: "Compute all embeddings again into a second index, compare the two, then switch.",
            correct: true,
            explanation:
              "It is a [[backfill]]: 200 million products at 2,000 a second take about 28 hours. New and changed products go into both indexes meanwhile. The old index stays for a while, so that switching back takes seconds. Store which model made an embedding, and keep the original texts.",
          },
          {
            text: "Use it for searches and new products, and replace the old embeddings over time.",
            correct: false,
            explanation:
              "New searches would be compared with old embeddings. The distances would mean nothing, and the results would look random.",
          },
          {
            text: "Convert the old embeddings into those of the new model, which needs no texts.",
            correct: false,
            explanation:
              "An embedding does not contain the text it came from. The new model needs the original.",
          },
        ],
      },
    },
    {
      title: "Answers instead of results",
      body: `The same search can feed a language model: find the passages of the shop's manuals closest to a question, and ask the model to answer from them. Manuals are long, so they are cut into passages of a few paragraphs, each with an embedding of its own.`,
      design: drawing(`
          user u 0,0 A customer's question
          service s 0.74,0 Search
          data p 1.57,0 Passages of manuals
          service m 2.49,0 Language model
          u > s
          s > p : the closest
          p > m : answer from these
          note 1.57,0.8 Some of these passages are only for employees.
        `),
      question: {
        prompt: "Some manuals are only for employees. Where must that be enforced?",
        options: [
          {
            text: "In the search, so that the model never sees what the person may not read.",
            correct: true,
            explanation:
              "Whatever the model is given can end up in its answer, however it is told not to. So a person's [[authorization|permissions]] are a filter on the search, and when a manual is deleted, its passages must leave the index too.",
          },
          {
            text: "In the instructions to the model, which tell it not to reveal those manuals.",
            correct: false,
            explanation:
              "Instructions are often followed and can be talked around. Text that was never given cannot leak.",
          },
          {
            text: "In the page that shows the answer, which removes the sentences from them.",
            correct: false,
            explanation: "By then the content is woven into sentences, and no filter can find it reliably.",
          },
        ],
      },
    },
  ],
});

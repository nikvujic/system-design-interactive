import { LessonSchema } from "@sdi/schema";
import { drawing } from "../drawing";

export const RECOMMENDATIONS = LessonSchema.parse({
  id: "lesson-87-recommendations",
  title: "Case study: recommendations",
  level: 9,
  summary:
    "Choosing twenty products out of millions while a page loads: narrowing down before ranking, what to compute ahead, new people and products, a system that learns from its own choices, and finding out whether it helps.",
  concepts: ["recommendations", "ranking", "estimates", "caching", "graceful-degradation", "experiments"],
  unlockedComponents: [],
  startingDesign: drawing(`
      data p 0,0 5 million products
      service m 1.25,0 Trained model
      user u 2.49,0 20 for this visitor
      p > m : 0.1 ms for each
      m > u : within 100 ms
    `),
  steps: [
    {
      title: "Millions into twenty",
      body: `A shop has 5 million products and wants to show each visitor the 20 they are most likely to buy. A trained model can score one product for one person, from what both have done before, in about 0.1 ms.`,
      question: {
        prompt: "The page has 100 ms. How can the model's scores be used at all?",
        options: [
          {
            text: "Something cheap picks a few hundred candidates, and the model scores only those.",
            correct: true,
            explanation:
              "All 5 million would take 500 seconds per visitor; 500 candidates take 50 ms. The first stage only has to contain good products somewhere, and the second puts them in order. Search engines and news feeds work in the same two stages.",
          },
          {
            text: "The model scores all of the products, spread over enough machines to be in time.",
            correct: false,
            explanation:
              "One page would need 5,000 cores for a tenth of a second. A hundred visitors a second would need 50,000.",
          },
          {
            text: "The model scores 500 products picked at random, which is few enough to be in time.",
            correct: false,
            explanation:
              "It would be fast enough, but the chance that a random 500 of 5 million contain what this visitor wants is tiny. The first stage has to be cheap, not blind.",
          },
        ],
      },
    },
    {
      title: "Where candidates come from",
      body: `Several cheap sources are used side by side: products often bought together with what the visitor looked at, products whose [[embedding|embeddings]] are close to those they liked, and the best sellers of the week in their country. Each gives a hundred or so.`,
      design: drawing(`
          data a 0,0 Bought together
          data b 0,1 Similar embeddings
          data c 0,2 Best sellers
          service m 1.34,1 Model scores them
          user u 2.49,1 20 products
          a > m : about 100
          b > m : about 100
          c > m : about 100
          m > u
        `),
      question: {
        prompt:
          "Someone visits for the first time, and a product was added this morning. Which sources know them?",
        options: [
          {
            text: "For the person, only best sellers; for the product, only its text and picture.",
            correct: true,
            explanation:
              "This is the **cold start**. Whatever learns from behavior knows nothing about newcomers. So keep at least one source that needs no history, and use what the visitor does in the first minute: two product views say more than their country.",
          },
          {
            text: "For both of them, the products bought together, which cover the whole shop.",
            correct: false,
            explanation:
              "Nobody has bought the new product with anything yet, and the new visitor has not looked at anything to start from.",
          },
          {
            text: "For both of them, none, so the page stays empty until there is enough data.",
            correct: false,
            explanation:
              "An empty page earns nothing and gives no data either. Best sellers are a good start.",
          },
        ],
      },
    },
    {
      title: "Learning from its own choices",
      body: `The system learns from clicks, but only products that are shown can be clicked. In the diagram, a shop shows each visitor the product with the most clicks per view so far. Go to day 20 with 0% of visitors seeing other products, then try 10% and 50%.`,
      widget: "exploring",
      question: {
        prompt: "Why does the shop at 0% never find out that people like the tent most?",
        options: [
          {
            text: "The tent had bad luck in its first 40 views, and is never shown again.",
            correct: true,
            explanation:
              "The shop's data confirm what it already believes. Giving a small share of the views to other products costs a little every day and pays off once something better is found: 10% earns far more over 20 days than never trying, and more than trying half the time.",
          },
          {
            text: "Twenty days are too short. After some more weeks, its number would rise.",
            correct: false,
            explanation:
              "It would be the same after a thousand days. The tent's number never changes, because it is never shown.",
          },
          {
            text: "The backpack is really the better product, and people click it more often.",
            correct: false,
            explanation:
              "6% of people click the backpack when they see it, and 9% would click the tent. The shop just cannot see the last column.",
          },
        ],
      },
    },
    {
      title: "Ahead of time, or when asked",
      body: `Everything could be computed at night: 20 products for each of 50 million accounts, stored by account and read in a millisecond. At 50 ms of a core per account, that is about 29 cores busy for 24 hours. About 5 million of the accounts visit on a given day.`,
      design: drawing(`
          service n 0,0 Every night
          data s 1.24,0 50 million lists
          user u 2.49,0 5 million visitors
          n > s : 29 cores, all day
          s > u : read in 1 ms
          service w 1.24,1.4 When the page is asked
          w > u : 50 ms of a core each
        `),
      question: {
        prompt: "What speaks against computing all pages at night?",
        options: [
          {
            text: "Nine in ten are never looked at, and none knows what the visitor did today.",
            correct: true,
            explanation:
              "So the parts are split: what changes slowly, such as products bought together, is computed ahead, and the final ranking happens when someone comes, with what they did a minute ago. A finished list from the night is still useful, for the mail in the morning and for when the ranking fails.",
          },
          {
            text: "50 million lists of products are far too much for any machine to store.",
            correct: false,
            explanation:
              "50 million × 20 product ids of 8 bytes are 8 GB. That fits in one machine's memory.",
          },
          {
            text: "To read a stored list takes longer than to rank the products on the spot.",
            correct: false,
            explanation: "It is much faster. Speed is what speaks for computing ahead.",
          },
        ],
      },
    },
    {
      title: "The same number twice",
      body: `The model is trained on last month's data from the [[dataWarehouse|warehouse]]. One of its inputs is how many products a person viewed in the last hour. The warehouse computes it in SQL. The website computes it in its own code, while the page loads, and leaves out views on the phone app by mistake.`,
      design: drawing(`
          warehouse w 0,0 Warehouse: 14 views
          service t 1.4,0 Training and tests
          w > t : views in the last hour
          service s 0,1.4 Website's code: 5 views
          service l 1.4,1.4 The model, live
          s > l : views in the last hour
          note 2.2,0.4 The same person, at the same moment. The other 9 views were on the phone.
        `),
      question: {
        prompt: "What does this do?",
        options: [
          {
            text: "The model does worse on the website than in any test, and nothing reports an error.",
            correct: true,
            explanation:
              "It learned what 14 views mean and is now told 5. This is called training-serving skew. Compute each input in one place for both uses, or store the inputs as the website saw them and train on those. The stored values also show what was known at that moment, so that the model does not learn from things that happened later.",
          },
          {
            text: "The website reports an error, since the two numbers for a visitor do not match.",
            correct: false,
            explanation:
              "Nobody compares them. Both are plausible numbers, and the model accepts any number.",
          },
          {
            text: "Nothing, since a single input among hundreds hardly changes any of the scores.",
            correct: false,
            explanation:
              "It may matter a lot, as recent behavior often says the most. And where one input differs, others tend to as well.",
          },
        ],
      },
    },
    {
      title: "When the ranking is slow",
      body: `The product page can live without recommendations; the shop cannot live without the product page. On the busiest day of the year, the ranking takes 2 seconds instead of 50 ms.`,
      design: drawing(`
          user u 0,0.7 Shopper
          service p 1,0.7 Product page
          data d 2.2,0 Product: 5 ms
          service r 2.2,1.4 Ranking: 2 seconds
          u > p : the busiest day
          p > d
          p > r
        `),
      question: {
        prompt: "What should visitors see?",
        options: [
          {
            text: "The page on time, with last night's list or best sellers instead.",
            correct: true,
            explanation:
              "Give the ranking 100 ms, then use a [[fallback]] that is already in memory. That is [[gracefulDegradation|graceful degradation]]. Count how often it happens: a fallback that looks fine can hide a broken ranking for weeks.",
          },
          {
            text: "The page after 2 seconds, with the products the model has ranked.",
            correct: false,
            explanation:
              "Every visitor pays for something few came for, and the waiting requests can fill up the servers.",
          },
          {
            text: "An error message, so that the team notices the problem at once.",
            correct: false,
            explanation:
              "The team should notice it through a metric and an alert, not through visitors who cannot buy.",
          },
        ],
      },
    },
    {
      title: "Does it help?",
      body: `A new model scored better on last month's data. The team released it on Monday, and sales went up 4% that week. There was also a holiday.`,
      design: drawing(`
          data a 0,0 Last week: 100
          data b 1.4,0 This week: 104
          a > b : sales, up 4%
          note 0.35,0.8 Monday: the new model is released.
          note 1.4,0.8 Wednesday: a public holiday.
        `),
      question: {
        prompt: "How could they know what the model contributed?",
        options: [
          {
            text: "Give it to half of the visitors, chosen by a hash of their id, and compare the halves.",
            correct: true,
            explanation:
              "In such an A/B test the holiday reaches both halves alike, so what differs is the model. The hash keeps each person in the same half on every visit. Decide beforehand what to compare and for how long, and look at sales and returns, not only clicks: it is easy to win clicks with products people do not keep.",
          },
          {
            text: "Give it to all of the visitors, and compare the sales with the same week last year.",
            correct: false,
            explanation: "A year changes prices, products, visitors and the date of the holiday.",
          },
          {
            text: "Give it last month's data, and compare its score there with that of the old model.",
            correct: false,
            explanation:
              "That data comes from pages the old model filled. It shows how people reacted to what they were shown, and nothing about products the old model never chose.",
          },
        ],
      },
    },
  ],
});

import { LessonSchema } from "@sdi/schema";
import { clients, database, edge, loadBalancer, server } from "../../problems/parts";
import { design } from "../designs";
import { drawing } from "../drawing";

/**
 * A city's 20,000 drivers each sending their location every 4 seconds, 5,000 updates a second, through
 * two servers to an in-memory location store of 2 cores (about 0.45 ms a write), split into `shards`.
 */
const driverLocations = (shards: number) => {
  const ids = ["api-1", "api-2"];
  return design(
    [
      { ...clients(5000), id: "drivers", dataItems: 20_000, popularitySkew: 0, writeShare: 1 },
      loadBalancer(),
      ...ids.map((id) => ({
        ...server(id, 4),
        serviceTime: { kind: "lognormal" as const, medianMs: 0.5, p99Ms: 2 },
      })),
      {
        ...database(2),
        id: "locations",
        shards,
        writeTime: { kind: "lognormal" as const, medianMs: 0.4, p99Ms: 1.5 },
      },
    ],
    [edge("drivers", "lb"), ...ids.flatMap((id) => [edge("lb", id), edge(id, "locations")])],
  );
};

export const RIDE_SHARING = LessonSchema.parse({
  id: "lesson-32-ride-sharing",
  title: "Case study: ride sharing",
  level: 9,
  summary:
    "Tracking a million moving drivers, finding the nearest ones fast, and never giving one driver two riders.",
  concepts: ["case-study", "geospatial", "sharding", "transactions", "interviews"],
  unlockedComponents: [],
  startingDesign: drawing(`
      app d 0,0 1 million drivers
      app r 0,1.4 Riders
      service s 1.5,0.7 Ride service
      d > s : where I am, every 4 seconds
      r > s : 20 million rides a day
    `),
  steps: [
    {
      title: "Where the load really is",
      body: `"Design a ride-sharing service": riders ask for a ride, see nearby drivers, and get matched to one. Suppose 1 million drivers are online at the busiest time, each phone sending its location every 4 seconds, and 20 million rides are booked a day.`,
      question: {
        prompt: "Which part of the traffic is largest?",
        options: [
          {
            text: "Location updates: 1 million drivers, one every 4 seconds each.",
            correct: true,
            explanation:
              '20 million rides a day is only about 230 bookings a second on average. A quick [[backOfTheEnvelope|estimate]] shows the design is mostly about absorbing location updates and answering "who is near here?".',
          },
          {
            text: "Ride bookings: 20 million of them a day, each with a payment.",
            correct: false,
            explanation:
              "Spread over 86,400 seconds that is about 230 a second, tiny next to a quarter of a million location updates.",
          },
          {
            text: "Riders who open the app: far more people look than book.",
            correct: false,
            explanation:
              "That matters too, but each opening is one request, while every online driver sends an update every few seconds all shift long.",
          },
        ],
      },
    },
    {
      title: "Keeping locations",
      body: `For matching, only each driver's latest position matters, and a position older than a few seconds is already wrong.`,
      design: drawing(`
          app d 0,0 Driver 17
          service s 1,0 Location service
          data p 2.2,0 Position of driver 17
          d > s : every 4 seconds
          s > p : ?
          note 2.2,0.8 12:00:00 Main Street. 12:00:04 Bridge. 12:00:08 Station. Only the last one is of use.
        `),
      question: {
        prompt: "Where should the latest driver positions live?",
        options: [
          {
            text: "In memory, one entry per driver that each update overwrites.",
            correct: true,
            explanation:
              "Overwriting an in-memory entry is cheap, and losing a few seconds of positions in a crash costs nothing: the next update arrives within 4 seconds. If trip history is needed, updates can also go to a log or queue and be stored in bulk.",
          },
          {
            text: "In the main database, as a new row for each of the updates.",
            correct: false,
            explanation:
              "That is 250,000 durable writes a second, almost all of which are never read again, kept in the same database that holds bookings and payments.",
          },
          {
            text: "On the drivers' phones, which are asked when a ride is requested.",
            correct: false,
            explanation:
              "Asking every phone nearby at request time is slow and unreliable on mobile networks, and the server would not know which phones are nearby to ask.",
          },
        ],
      },
    },
    {
      title: "Who is near here?",
      body: `Checking the distance to all million drivers for each request is far too slow. Instead, the map is divided into cells and drivers are indexed by the cell they are in. A [[geohash]] names cells so that cells inside a bigger cell share its name as a prefix; six characters give cells of about 1.2 by 0.6 km. A search looks up the rider's cell and returns the drivers in it. Try it on the map: move the rider to a cell edge and compare the two searches.`,
      widget: "nearby",
      question: {
        prompt: "Why does the search also look at the eight cells around the rider's cell?",
        options: [
          {
            text: "A rider near an edge can be closer to a driver just across it than to any inside.",
            correct: true,
            explanation:
              "Cell edges are arbitrary lines. Two people 50 m apart can sit in different cells, and their geohashes may not even share a prefix, so the neighbors must be checked explicitly.",
          },
          {
            text: "A rider should see many cars on the map, and one cell alone often looks too empty.",
            correct: false,
            explanation: "That is a side effect; the reason is correctness at cell edges.",
          },
          {
            text: "A driver is stored in nine cells at once, so all nine have to be read each time.",
            correct: false,
            explanation:
              "Each driver is in exactly one cell, which keeps updates cheap; searching nine cells is the price paid at query time.",
          },
        ],
      },
    },
    {
      title: "Busy and empty places",
      body: `A downtown cell at rush hour may hold hundreds of drivers, while a cell in the countryside has none for kilometers around.`,
      design: drawing(`
          app a 0,0 Rider in the center
          data c1 0.9,0 Cell: 400 drivers
          app b 0,1.4 Rider in a village
          data c2 0.9,1.4 Cell: no driver
          data c3 1.6,1.4 Next cell: none
          data c4 2.3,1.4 Third cell: 2 drivers
          a > c1
          b > c2
          note 1.6,-0.1 All cells have the same size.
        `),
      question: {
        prompt: "How can one design serve both a dense city center and an empty rural area?",
        options: [
          {
            text: "Widen the search until enough drivers are found, or split the cells that are dense.",
            correct: true,
            explanation:
              "Widening the search by shortening the geohash prefix finds the few rural drivers. A quadtree goes further and keeps splitting a cell into four whenever it holds too many drivers, so busy areas get small cells and empty areas big ones.",
          },
          {
            text: "Make all of the cells very small, so that a search in the city finds only a few.",
            correct: false,
            explanation: "Then a rural search has to check thousands of empty cells to find anyone.",
          },
          {
            text: "Make all of the cells very large, so that a search in the country finds someone.",
            correct: false,
            explanation:
              "Then a downtown search returns thousands of drivers that must each be checked for distance, which is the slow scan the cells were meant to avoid.",
          },
        ],
      },
    },
    {
      title: "One driver, one rider",
      body: `Two riders a block apart request at the same moment, and both are matched to the same nearest driver. Matching servers each read "available", then each assign the driver: a [[lostUpdate|lost update]] with real people waiting on the street.`,
      design: drawing(`
          app a 0,0 Rider 1
          app b 0,1.4 Rider 2
          service m1 1,0 Matching server 1
          service m2 1,1.4 Matching server 2
          data d 2.4,0.7 Driver 17: available
          a > m1
          b > m2
          m1 > d : 1 available? yes
          m2 > d : 1 available? yes
          note 2.4,1.4 2 Both are about to write: driver 17 is mine.
        `),
      question: {
        prompt: "How should a matcher claim a driver so that only one rider gets them?",
        options: [
          {
            text: "With one conditional write: set the driver to busy only if they are still available.",
            correct: true,
            explanation:
              "The check and the change happen as one step on the store that owns the driver's state, so exactly one claim succeeds. The losing matcher offers the next nearest driver instead.",
          },
          {
            text: "By reading the driver's status twice, once before and once just after the matching.",
            correct: false,
            explanation:
              'Both matchers can read twice and still both see "available"; reading more does not close the gap.',
          },
          {
            text: "By letting the driver's app reject the second ride, since it knows about the first.",
            correct: false,
            explanation:
              "Then a rider is told they have a car that is not coming, and the phone becomes the place where consistency is decided.",
          },
        ],
      },
    },
    {
      title: "Splitting by place",
      body: `Matching is local: a rider in Paris never needs a driver in Tokyo. So locations and matching are [[sharding|sharded]] by region, each city or part of a city on its own machines.`,
      design: drawing(`
          app r 0,1 Riders
          data p1 1.4,0 Paris: calm
          data p2 1.4,1 Stadium: 40,000 rides
          data p3 1.4,2 Tokyo: calm
          r > p1
          r > p2 : nearly all requests
          r > p3
        `),
      question: {
        prompt:
          "A stadium empties after a concert and 40,000 people request rides in the same few cells. What is this, in sharding terms?",
        options: [
          {
            text: "A hot key: one shard gets far more load than all of the others.",
            correct: true,
            explanation:
              "As with any [[hotKey|hot key]], adding shards elsewhere does not help. The busy region needs its own capacity, finer cells so its load can be split, or limits on how fast requests are taken in.",
          },
          {
            text: "A replication lag: the copies cannot keep up with the requests.",
            correct: false,
            explanation:
              "Nothing here waits for copies to catch up; one shard simply receives too much traffic.",
          },
          {
            text: "An uneven ring, which consistent hashing solves on its own.",
            correct: false,
            explanation:
              "[[consistentHashing|Consistent hashing]] spreads many keys evenly, but all these requests are for the same few keys, so they still land together.",
          },
        ],
      },
    },
    {
      title: "One city's locations",
      body: `Take one city: 20,000 drivers, each phone sending its location every 4 seconds, so 5,000 updates a second. They go to a location store kept in memory, drawn here as a database with 2 cores that takes about 0.45 ms per write.`,
      design: driverLocations(1),
      task: {
        instruction: "Press play.",
        done: {
          kind: "all",
          conditions: [
            { kind: "runFor", seconds: 3 },
            { kind: "metric", metric: "errorRate", above: 0.1 },
          ],
        },
        feedback: `The store can write about 4,400 locations a second, fewer than arrive. It is always full: about one update in seven is refused, and the rest wait around 25 ms. Reads are not the problem here; writes are, and a read replica would not help with them.`,
      },
    },
    {
      title: "Split the drivers",
      body: `[[sharding|Shards]] each hold part of the drivers, so each takes part of the writes.`,
      task: {
        instruction: 'Select the location store and set "Shards" to 2.',
        done: {
          kind: "all",
          conditions: [
            { kind: "setting", type: "database", field: "shards", atLeast: 2 },
            { kind: "runFor", seconds: 5 },
            { kind: "metric", metric: "errorRate", below: 0.01 },
          ],
        },
        feedback: `Each shard holds about half of the drivers and is about 60% busy, and no update is refused. Here drivers are split by their id, which spreads them evenly. Split by place, as in the step before, each city's searches stay on one shard, but a busy downtown can make its shard the hot one.`,
        example: driverLocations(2),
      },
    },
  ],
});

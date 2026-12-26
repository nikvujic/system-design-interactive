import { LessonSchema } from "@sdi/schema";
import { drawing } from "../drawing";

export const COLLABORATIVE_EDITING = LessonSchema.parse({
  id: "lesson-57-collaborative-editing",
  title: "Case study: collaborative editing",
  level: 9,
  summary:
    "Several people typing in one document at once: sending edits instead of documents, merging edits made at the same moment, one server per document, and an edit log with snapshots.",
  concepts: ["collaborative-editing", "operational-transformation", "crdt", "websockets", "event-log"],
  unlockedComponents: [],
  startingDesign: drawing(`
      user a 0,0 Ana, typing
      user b 0,1 Ben, typing
      user c 0,2 Cleo, typing
      data d 1.4,1 One document
      a > d : adds a title
      b > d : fixes a word
      c > d : deletes a line
    `),
  steps: [
    {
      title: "Everyone in one document",
      body: `In a shared document, several people type at once and see each other's changes within a fraction of a second, cursors included.`,
      question: {
        prompt: "Why not lock the document while someone types, or keep whichever copy was saved last?",
        options: [
          {
            text: "A lock lets one person type at a time, and the last copy erases everyone else's work.",
            correct: true,
            explanation:
              "Both lose what makes the document shared. The system has to accept everyone's edits as they happen and merge them.",
          },
          {
            text: "Locks are too slow: taking one for every letter would cost a database far too much.",
            correct: false,
            explanation: "The trouble is what a lock means for the people, not its speed.",
          },
          {
            text: "Both work well for a small document, and only go wrong when it grows to many pages.",
            correct: false,
            explanation:
              "Even two people in a one-line note would block each other or lose each other's words.",
          },
        ],
      },
    },
    {
      title: "Edits, not documents",
      body: `Each keystroke becomes a small edit, such as "insert 's' at position 3" or "delete 6 characters at position 4". The editor applies it right away, so typing never waits for the network, and sends it to the server over a [[webSocket|WebSocket]]. The server puts every document's edits in one order and passes each on to the other editors.`,
      design: drawing(`
          app a 0,0 Ana: "cats"
          service s 1.35,0 Server: "cat"
          app b 2.49,0 Ben: "cat"
          a > s : insert "s" at position 3
          s > b : on its way
          note 0,0.8 Ana sees her letter at once. The server has not heard of it yet.
        `),
      question: {
        prompt:
          "What does applying your own edit at once, before the server confirms it, mean for other people's edits?",
        options: [
          {
            text: "They may arrive for a text without your edit, and point at the wrong position.",
            correct: true,
            explanation:
              "Positions are only right for the text the edit was made on. The next step shows what goes wrong and how to fix it.",
          },
          {
            text: "Nothing: a position means the same place in the text on everybody's screen.",
            correct: false,
            explanation:
              "Once your own edit is in, everything after it has moved; positions differ between copies.",
          },
          {
            text: "They have to wait on the server until your own edit has been confirmed.",
            correct: false,
            explanation:
              "That would make everyone's typing wait for the network, the delay this design avoids.",
          },
        ],
      },
    },
    {
      title: "Edits at the same moment",
      body: `Ana and Ben each make an edit at the same moment on the same text, apply their own, and then receive the other's. [[operationalTransformation|Operational transformation]] adjusts an incoming edit for the edits already applied: text inserted before it moves it along, text deleted before it moves it back.`,
      widget: "collab",
      question: {
        prompt:
          'Ana adds \'s\' at position 3 of "cat" while Ben types "the " at the start. Without transformation, what does Ben\'s copy end up as?',
        options: [
          {
            text: "\"thes cat\": the 's' lands at position 3 of his changed text.",
            correct: true,
            explanation:
              'Ana\'s copy reads "the cats", Ben\'s "thes cat", and they stay different. Transforming moves Ana\'s edit along by the 4 characters Ben inserted, to position 7, and both read "the cats".',
          },
          {
            text: '"the cats": the same as Ana\'s, since both edits are applied.',
            correct: false,
            explanation:
              "That needs Ana's edit moved along by Ben's four characters first; as sent, it lands at position 3.",
          },
          {
            text: "\"cats\": Ben's own edit is lost when Ana's arrives.",
            correct: false,
            explanation: "Nothing is lost; the trouble is where Ana's letter lands in Ben's copy.",
          },
        ],
      },
    },
    {
      title: "Without a central order",
      body: `Transformation relies on the server putting all edits of a document in one order. Some editors work offline or peer to peer, with no server in the middle.`,
      design: drawing(`
          app a 0,0 Ana, on a plane
          app b 1.5,0 Ben, on a train
          a > b : edits, some time later
          note 0,0.8 c1 a1 t1, and Ana adds: "s" after t1.
          note 1.5,0.8 c1 a1 t1, and Ben adds: "h" after c1.
        `),
      question: {
        prompt: "How do they merge edits?",
        options: [
          {
            text: "Every character gets a permanent id, and edits refer to ids instead of positions.",
            correct: true,
            explanation:
              'An edit says "insert after character X", so the edits give the same text in any order. A [[crdt|CRDT]] needs no central order, which suits offline work, at the cost of keeping ids (and markers for deleted characters) for every character. Many editors use transformation with a server; others use CRDTs.',
          },
          {
            text: "The one who comes back online last wins, since their copy has the newest edits.",
            correct: false,
            explanation: "That loses the other person's typing, as the first step showed.",
          },
          {
            text: "They cannot be merged: an editor has to stay read-only while it is offline.",
            correct: false,
            explanation: "It is possible, and CRDTs are one of the main ways to do it.",
          },
        ],
      },
    },
    {
      title: "One server per document",
      body: `Each open document has an ordered stream of edits and a list of who is connected, with their cursors.`,
      design: drawing(`
          app a 0,0 Ana
          app b 0,1 Ben
          app c 0,2 Cleo
          gateway r 1,1 Router
          service s1 2.2,0 Server 1
          service s2 2.2,1 Server 2: document 9
          service s3 2.2,2 Server 3
          a > r : document 9
          b > r : document 9
          c > r : document 9
          r > s2 : all of document 9
          r > s1
          r > s3
        `),
      question: {
        prompt: "Why route everyone editing one document to the same server?",
        options: [
          {
            text: "It can order the document's edits and pass them on from memory, without asking others.",
            correct: true,
            explanation:
              "Routing by document id (a consistent hash, say) spreads documents over many servers while each document lives on one. If that server fails, editors reconnect and another server loads the document from storage.",
          },
          {
            text: "One large server is faster than many small ones, and it is also much simpler to run.",
            correct: false,
            explanation:
              "There are many servers in total; the point is that one document's edits meet in one place.",
          },
          {
            text: "An edit that comes in over a WebSocket cannot be passed on to any other server.",
            correct: false,
            explanation:
              "Any server can hold WebSockets; keeping one document's editors together is the design choice.",
          },
        ],
      },
    },
    {
      title: "Storing a document",
      body: `The server writes every edit to the document's [[eventLog|edit log]] before passing it on, which also gives the history to undo, show versions and see who changed what.`,
      design: drawing(`
          service s 0,0 Server
          logs l 1.15,0 Log of edits
          app o 2.49,0 Someone opens it
          s > l : every edit
          l > o : a million edits?
          note 1.15,0.8 insert "D", insert "e", insert "a", insert "r", delete 1, and so on.
        `),
      question: {
        prompt: "A document has a million edits in its log. How does it open quickly?",
        options: [
          {
            text: "Load the latest saved snapshot, and replay only the edits made after it.",
            correct: true,
            explanation:
              "Snapshots bound the replay to a few hundred edits. Old edits can move to cheaper storage for the version history.",
          },
          {
            text: "Replay all of the million edits each time, on a computer that is fast enough.",
            correct: false,
            explanation:
              "It works, but it gets slower with every edit ever made, and popular documents are opened constantly.",
          },
          {
            text: "Keep only the latest text, and drop each edit once it has been applied.",
            correct: false,
            explanation: "Then there is no history and nothing to recover a lost edit from.",
          },
        ],
      },
    },
  ],
});

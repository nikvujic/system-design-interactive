import { LessonSchema } from "@sdi/schema";
import { design } from "../designs";

export const SCHEMA_MIGRATIONS = LessonSchema.parse({
  id: "lesson-44-schema-migrations",
  title: "Changing a database without downtime",
  level: 7,
  summary:
    "Why renaming a column breaks a running app, and how expand, migrate and contract changes a schema in steps that every running version can live with.",
  concepts: ["schema-migrations", "rolling-deploys", "backfills", "expand-contract", "rollbacks"],
  unlockedComponents: [],
  startingDesign: design([], []),
  steps: [
    {
      title: "Old and new code at once",
      body: `A [[schemaMigration|schema migration]] changes a database that is already full of data and in use. Here the team renames the column **name** to **display_name**. Version v1 of the app uses **name**; v4 uses **display_name**.

Servers are updated with a [[rollingDeploy|rolling deploy]], a few at a time, so the site stays up. That means old and new versions run side by side for minutes. Step through the first plan in the diagram.`,
      widget: "migration",
      question: {
        prompt: "The rename and the deploy happen one right after the other. Why do users still see errors?",
        options: [
          {
            text: "Until every server runs v4, the old ones ask for a column that is gone.",
            correct: true,
            explanation:
              "The rename takes effect for every server at once, but the deploy reaches them one by one. Deploying v4 first would fail the other way: v4 would ask for display_name before it exists.",
          },
          {
            text: "The rename deletes the data in the column, so the new one is still empty.",
            correct: false,
            explanation: "A rename keeps the data. The problem is the code that still uses the old name.",
          },
          {
            text: "Databases cannot rename a column while they are answering queries.",
            correct: false,
            explanation:
              "Most can, often in an instant. The schema change itself is fine; the running code is not ready for it.",
          },
        ],
      },
    },
    {
      title: "Expand, migrate, contract",
      body: `[[expandContract|Expand and contract]] splits the change into steps that each work for every version running at that moment.

1. **Expand:** add **display_name** next to **name**. v1 ignores it.

2. Deploy v2, which writes both columns but still reads **name**.

3. **Migrate:** [[backfill]] **display_name** for the rows that existed before.

4. Deploy v3, which reads **display_name** and still writes both.

5. Deploy v4, which uses only **display_name**.

6. **Contract:** drop **name**.

Pick the second plan and step through it. Nothing fails at any step.`,
      widget: "migration",
      question: {
        prompt: "Why does v2 write both columns before the backfill, instead of backfilling first?",
        options: [
          {
            text: "Servers on v1 keep saving only to name, so rows changed after the backfill would lack it.",
            correct: true,
            explanation:
              "Pick the last plan to see it: the backfill copies every row once, but v1 keeps writing name only, so those changes never reach display_name, and v3 later shows old names.",
          },
          {
            text: "The backfill is faster once two columns are written, since half of its work is then done.",
            correct: false,
            explanation: "The speed is the same. The order matters for correctness, not speed.",
          },
          {
            text: "Either order works: in the end, both columns are written and every old row is filled in.",
            correct: false,
            explanation:
              "Try the last plan in the diagram: backfilling before both columns are written leaves a gap.",
          },
        ],
      },
    },
    {
      title: "A backfill on a large table",
      body: `On a small table, the backfill is one quick statement. On a table with hundreds of millions of rows, one statement that updates every row can hold locks for a long time, fill the database's log, and leave read replicas far behind ([[replicationLag|replication lag]]).`,
      widget: "migration",
      question: {
        prompt: "How is a backfill of 500 million rows usually run?",
        options: [
          {
            text: "In small batches, such as 1,000 rows, with a pause between them for normal traffic.",
            correct: true,
            explanation:
              "Each batch is a short transaction, so locks are brief and replicas keep up. It takes longer, but the database stays healthy, and the job can stop and resume where it left off.",
          },
          {
            text: "In one statement, at night when traffic is low, so that it is all done by morning.",
            correct: false,
            explanation:
              "It can still run for hours, holding locks and causing replication lag, and if it fails halfway it may roll back for hours too.",
          },
          {
            text: "By copying the whole table to a new one, and switching over once it is complete.",
            correct: false,
            explanation:
              "Some tools do this, but they copy in batches and capture changes made meanwhile; a plain copy would miss writes that happen during it.",
          },
        ],
      },
    },
    {
      title: "A way back",
      body: `Each step of expand and contract can be undone until the contract. If v3 has a bug, the team can deploy v2 again: it reads **name**, which v3 kept writing.`,
      widget: "migration",
      question: {
        prompt: "When is it safe to drop the old column?",
        options: [
          {
            text: "Once v4 runs everywhere, and no rollback to a version that reads it will be needed.",
            correct: true,
            explanation:
              "After v4 stops writing name, rolling back to v2 or v3 would read stale names, and after the drop it would fail outright. Teams often wait days before contracting.",
          },
          {
            text: "Right after the backfill, since every row then has its value in the new column.",
            correct: false,
            explanation: "v1 and v2 still read name then; dropping it breaks them, as in the first plan.",
          },
          {
            text: "Never: old columns should be kept, since something may still depend on them.",
            correct: false,
            explanation:
              "Unused columns cost storage and confuse readers of the schema. Dropping them is the last step, once nothing needs them.",
          },
        ],
      },
    },
  ],
});

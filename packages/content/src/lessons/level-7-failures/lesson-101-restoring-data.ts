import { LessonSchema } from "@sdi/schema";
import { drawing } from "../drawing";

export const RESTORING_DATA = LessonSchema.parse({
  id: "lesson-101-restoring-data",
  title: "The data is gone: restoring it",
  level: 7,
  summary:
    "A database lost two hours after the nightly backup: what to do first, where the missing hours can still be found, opening the shop before everything is back, and why a copy is not a backup.",
  concepts: ["backups", "rpo", "rto", "point-in-time-recovery", "incidents"],
  unlockedComponents: [],
  startingDesign: drawing(`
  user c 0,0.7 20,000 customers
  service s 1.1,0.7 Shop
  data d 2.2,0 Database, empty
  files b 2.2,1.4 Backup of midnight
  c > s
  s > d : 02:00 fails
`),
  steps: [
    {
      title: "Ten past two",
      body: `This is a common interview question, and a real night for many teams. The database is backed up every day at midnight. At 02:00 it is lost, with every record in it. It is now 02:10, and thousands of customers are using the shop.`,
      question: {
        prompt: "What do you do first?",
        options: [
          {
            text: "Stop the shop from writing, and leave the broken database exactly as it is.",
            correct: true,
            explanation:
              "Until you know what happened, every write can make it worse: into a half-empty database, or over files that could still be rescued. Show a page that says so, or let customers read only. Then tell the others who need to know, and look at what is left.",
          },
          {
            text: "Load the backup of midnight into the broken database, since every minute counts.",
            correct: false,
            explanation:
              "That overwrites the only place where the last two hours may still be. And if a program deleted the data, it may delete it again.",
          },
          {
            text: "Restart the database, and let the customers go on in the meantime as well as they can.",
            correct: false,
            explanation:
              "Their orders would go into a database without products or accounts, and would have to be merged later.",
          },
        ],
      },
    },
    {
      title: "How much is missing",
      body: `The shop takes 5 orders a second at night, and 50 a second at its busiest. The backup is made once a day.`,
      design: drawing(`
  files a 0,0 Backup 00:00
  data b 1.2,0 Lost 02:00
  files c 2.4,0 Next backup 00:00
  a > b : 2 hours
  b > c : 22 hours
`),
      question: {
        prompt: "How many orders are missing, and how many could it have been?",
        options: [
          {
            text: "About 36,000 now. Just before the next backup it would have been a whole day of them.",
            correct: true,
            explanation:
              "Two hours are 7,200 seconds, times 5. The time was lucky: with one backup a day, the promise is only that at most a day is lost. That is the [[rpo|RPO]], and it is worth asking the business whether it knows. An interviewer wants to hear the number, and that it is a choice.",
          },
          {
            text: "About 36,000, and never many more, since a backup is made on every single day.",
            correct: false,
            explanation:
              "At 23:59 everything since midnight would be missing, the busiest hours included. The time since the last backup decides.",
          },
          {
            text: "None that matter, since customers whose order is missing will simply order again.",
            correct: false,
            explanation: "They have paid. To them the order exists, and so does the charge on their card.",
          },
        ],
      },
    },
    {
      title: "Who else knows?",
      body: `The backup brings back everything up to midnight. The two hours after it are in no backup.`,
      design: drawing(`
  service s 0,1 Shop
  data d 1.2,0 Database, lost
  external p 1.2,1 Payment provider
  external m 1.2,2 Email service
  s > d
  s > p : charges
  s > m : confirmations
  note 2,1 What do they remember?
`),
      question: {
        prompt: "Where would you look for them first?",
        options: [
          {
            text: "In the database's own log of changes, if it is also kept on another machine.",
            correct: true,
            explanation:
              "A database writes each change to its [[writeAheadLog|write-ahead log]] first. If the finished pieces are copied elsewhere every few minutes, the backup plus the log gives nearly everything back, in the right order. Without it, collect from whoever saw the orders: the payment provider's list of charges, the confirmation emails, events in a queue or stream, the search index, a reporting copy. Each knows a part.",
          },
          {
            text: "In the cache, which holds what the customers have looked at most recently.",
            correct: false,
            explanation:
              "It may hold a few popular things, and is worth saving before it expires. It never had most of the orders.",
          },
          {
            text: "With the customers: ask each of them to enter the last two hours again.",
            correct: false,
            explanation:
              "That is the last resort, for what nobody else recorded. Most of it can be found without them.",
          },
        ],
      },
    },
    {
      title: "Next to it, not over it",
      body: `The disk of the broken machine can still be read in places. The backup is 2 TB and can be copied at 200 MB a second.`,
      design: drawing(`
  files b 0,0.7 Backup, 2 TB
  data o 1.6,0 Broken database
  data n 1.6,1.4 New machine
  b > o : ?
  b > n : ?
`),
      question: {
        prompt: "Where do you restore to, and when is it ready?",
        options: [
          {
            text: "To a new machine, in about three hours. The old one stays untouched.",
            correct: true,
            explanation:
              "2,000,000 MB at 200 MB a second are 10,000 seconds, before the log is even replayed. That is most of the [[rto|RTO]], and it grows with the data. Snapshots of the disk, which a cloud provider can attach within minutes, shorten it. The old machine is evidence, and perhaps the only source for some of the rows.",
          },
          {
            text: "To the old machine, in about three hours. A new one would take longer.",
            correct: false,
            explanation:
              "The copy takes as long on either. On the old one it destroys what is left, and nobody knows yet whether that machine can be trusted.",
          },
          {
            text: "To a new machine, in about three minutes, so there is no hurry to decide.",
            correct: false,
            explanation: "2 TB in three minutes would need more than 10 GB a second.",
          },
        ],
      },
    },
    {
      title: "Open with a gap",
      body: `At 05:30 the backup is in place. Putting the two missing hours together from the log and the payment provider will take until noon. Meanwhile customers are waiting.`,
      design: drawing(`
  user c 0,0 Customers
  service s 1,0 Shop
  data d 2.2,0.7 Data up to 00:00
  files g 1,1.4 Two hours, until noon
  c > s
  s > d
  g > d : being collected
`),
      question: {
        prompt: "Can the shop open before noon?",
        options: [
          {
            text: "Yes, with a note that orders of last night are being restored.",
            correct: true,
            explanation:
              "Most people want to buy something new, and nothing prevents that. A clear note saves thousands of calls: a customer who sees no order and reads nothing will order twice. If missing data makes something unsafe, such as a bank balance or the stock of a product, keep only that part closed.",
          },
          {
            text: "No, a database has to be complete before anyone may use it.",
            correct: false,
            explanation:
              "That closes the shop for six more hours over orders that can be added later, one by one.",
          },
          {
            text: "Yes, and customers need not be told, since few would notice it.",
            correct: false,
            explanation:
              "36,000 orders are missing. Their owners notice first, and trust the shop less for finding out alone.",
          },
        ],
      },
    },
    {
      title: "Two orders, one number",
      body: `The last order in the backup has the number 81,000. The shop opens and gives the next customer 81,001. Then the lost orders come back, and the first of them is 81,001 too.`,
      design: drawing(`
  files g 0,0 Lost order 81,001
  service s 0,1.4 New order 81,001
  data d 1.6,0.7 Orders up to 81,000
  g > d
  s > d
`),
      question: {
        prompt: "How do you prevent this?",
        options: [
          {
            text: "Before opening, let new numbers start far above the lost ones, such as at 200,000.",
            correct: true,
            explanation:
              "The lost orders keep their numbers, which already stand in emails, on invoices and at the payment provider. A gap in the numbers hurts nobody. Random ids ([[uuid|UUIDs]]) would have avoided the question. This is the kind of detail that shows an interviewer you have thought the restore through.",
          },
          {
            text: "Give each of the lost orders a new number when it is put back into the database.",
            correct: false,
            explanation:
              "Then the number in the customer's email belongs to somebody else's order, and the payment provider's records match nothing.",
          },
          {
            text: "Put the lost orders in first and overwrite the new ones, since they came earlier.",
            correct: false,
            explanation: "That loses orders for a second time, this time on purpose.",
          },
        ],
      },
    },
    {
      title: "Putting the hours back",
      body: `A program puts the missing changes back while customers use the shop. It will be stopped and started a few times. In the lost hours, Ana changed her address. This morning she changed it again.`,
      design: drawing(`
  files g 0,0 Change of 01:15
  user a 0,1.4 Change of 06:40
  data d 1.7,0.7 Ana's address
  g > d : replayed at 09:00
  a > d
`),
      question: {
        prompt: "What must the program get right?",
        options: [
          {
            text: "Leave newer data alone, and do no harm when a change is applied twice.",
            correct: true,
            explanation:
              "Compare the times, and keep the address of 06:40. Give each change an id and skip those already applied ([[idempotency|idempotency]]), so that a restart is safe. It must also work slowly enough for the customers not to notice: a [[backfill]] shares the database with them. Problem 47 lets you try that part.",
          },
          {
            text: "Apply each change in the order it was found, as fast as the database allows.",
            correct: false,
            explanation:
              "Ana's old address would replace her new one, and the customers would wait behind the program.",
          },
          {
            text: "Skip every customer who has been active since, because their data is newer.",
            correct: false,
            explanation:
              "Ana's address is newer, but her order of 01:20 is still missing. Decide for each piece of data, not for each customer.",
          },
        ],
      },
    },
    {
      title: "But we have a copy",
      body: `"This cannot happen to us", says another team. Their database has a [[readReplica|replica]] that is at most a second behind, and takes over when the main one fails. Then a faulty script runs: DELETE FROM orders.`,
      design: drawing(`
  service s 0,0.7 Faulty script
  data m 1.2,0.7 Main database
  data r 2.4,0.7 Replica
  s > m : delete all
  m > r : every change
`),
      question: {
        prompt: "What does the replica have a second later?",
        options: [
          {
            text: "No orders either, since it copies every change, the wrong ones too.",
            correct: true,
            explanation:
              "A replica protects against a machine that dies. A backup protects against mistakes, attacks and faulty programs, because it does not follow along. A system needs both, and the backup should lie where a stolen account cannot delete it. Some teams also keep a replica an hour behind on purpose.",
          },
          {
            text: "All of the orders, since a replica answers reads and refuses writes.",
            correct: false,
            explanation:
              "It refuses writes from clients. What the main database changes, it has to repeat, or it would not be a copy.",
          },
          {
            text: "All but the orders of the last second, which had not been copied yet.",
            correct: false,
            explanation:
              "That holds when the main machine dies. Here it lives on, and passes the deletion along.",
          },
        ],
      },
    },
    {
      title: "Never two hours again",
      body: `The next morning, the team may change one thing first. Today it has one backup a day, which nobody had tried to restore before last night.`,
      design: drawing(`
  data d 0,0.7 Database
  files b 1.6,0 Full backup, daily
  files l 1.6,1.4 ?
  d > b
  d > l
`),
      question: {
        prompt: "Which change reduces what can be lost the most?",
        options: [
          {
            text: "Copy the log of changes to other storage all the time.",
            correct: true,
            explanation:
              "This allows [[pointInTimeRecovery|point-in-time recovery]]: load the last full backup, then replay the log up to any moment, such as one second before the faulty script. What can be lost falls from a day to a few minutes or less. Managed databases offer it as a setting. The next step costs only time: restore a backup every month, and measure how long it takes. A backup nobody has restored is a hope.",
          },
          {
            text: "Make the full backup every hour instead of every day.",
            correct: false,
            explanation:
              "An hour can still be lost. And copying 2 TB takes almost three hours, so each backup would start before the last one had ended.",
          },
          {
            text: "Buy a larger machine that is less likely to break.",
            correct: false,
            explanation: "It breaks more rarely, and faulty scripts run on it just as well.",
          },
        ],
      },
    },
    {
      title: "In the interview",
      body: `The interviewer says: "Your database failed at 2 am, the last backup is from midnight, and there are many active users. What do you do?" There is no single right answer, but there is a good order.

Limit the damage. Find out what is lost and who else has it. Restore next to the old machine. Open as early as is safe. Fill the gap with care. Then make sure that it cannot cost as much again.`,
      design: drawing(`
  service a 0,0 Limit the damage
  service b 1,0 What is lost?
  service c 2,0 Restore
  service d 0,1.4 Open
  service e 1,1.4 Fill the gap
  service f 2,1.4 Prevent
  a > b
  b > c
  d > e
  e > f
`),
      question: {
        prompt: "What is worth asking the interviewer before you go into detail?",
        options: [
          {
            text: "What the data is, how much of it may be lost, and how long users can wait.",
            correct: true,
            explanation:
              "The answers change the plan. A bank stays closed until every payment is back. A forum opens at once and may let two hours go. Saying which of the two you assume, and why, is worth more than a list of tools.",
          },
          {
            text: "Which database product it is, since each of them is restored in another way.",
            correct: false,
            explanation:
              "The commands differ, and you can look those up. The order of the steps and the choices are the same for all.",
          },
          {
            text: "Whether the failure was somebody's mistake, and who will have to explain it.",
            correct: false,
            explanation:
              "Whether a program deleted the data does matter, since it may still be running. Who wrote it does not help anyone at 2 am.",
          },
        ],
      },
    },
  ],
});

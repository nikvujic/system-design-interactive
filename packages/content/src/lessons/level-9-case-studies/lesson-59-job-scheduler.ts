import { LessonSchema } from "@sdi/schema";
import { drawing } from "../drawing";

export const JOB_SCHEDULER = LessonSchema.parse({
  id: "lesson-59-job-scheduler",
  title: "Case study: a job scheduler",
  level: 9,
  summary:
    "Running millions of scheduled jobs on time: finding the due ones, spreading the top of the hour, making sure each run happens once, and what to do after an outage.",
  concepts: ["job-scheduling", "queues", "jitter", "leases", "idempotency"],
  unlockedComponents: [],
  startingDesign: drawing(`
      data j 0,0 Jobs and their times
      service s 1.2,0 Scheduler
      service r 2.4,0 Runs the job
      j > s : what is due?
      s > r : export the orders
      note 1.2,0.8 Looks for due jobs all the time.
      note 2.4,0.8 One export can take an hour.
    `),
  steps: [
    {
      title: "What a scheduler does",
      body: `Customers of a cloud platform schedule jobs: "every day at 2:00, export the orders", "every 5 minutes, check the payment provider". The service stores each job's schedule, notices when one is due, and runs it.`,
      question: {
        prompt:
          "Why do schedulers usually only put due jobs into a [[messageQueue|queue]], and leave running them to separate workers?",
        options: [
          {
            text: "Finding due jobs is light and must be on time; running them is heavy and varies.",
            correct: true,
            explanation:
              "A slow job then never delays noticing the next one. The scheduler only reads schedules and hands out work. The queue absorbs bursts, and the number of workers follows the backlog.",
          },
          {
            text: "A job that has gone through a queue runs faster than one that is started directly.",
            correct: false,
            explanation: "A queue adds a short wait; what it buys is separation and absorbing bursts.",
          },
          {
            text: "Workers have no way to read the schedules, so something has to do it for them.",
            correct: false,
            explanation:
              "They could, but then every worker would compete to scan schedules instead of doing work.",
          },
        ],
      },
    },
    {
      title: "Finding the due jobs",
      body: `There are 50 million scheduled jobs, and every second some of them are due.`,
      design: drawing(`
          service s 0,0 Scheduler
          data d 1.4,0 50 million jobs
          s > d : which are due by 02:00:00?
          note 2.2,-0.2 Every day at 02:00. Every 5 minutes. Mondays at 09:00. The first of each month.
        `),
      question: {
        prompt: "How does the scheduler find them without reading all 50 million each second?",
        options: [
          {
            text: "Keep each job's next run time in an index, and ask for the jobs that are due by now.",
            correct: true,
            explanation:
              'The [[index]] turns "due by now" into reading only the few rows that are due. Large systems split the jobs over several schedulers by job id, each scanning its share. After handing out a job, the scheduler works out its next run time and saves it.',
          },
          {
            text: "Go through the schedules of all jobs once a second, split over many machines.",
            correct: false,
            explanation: 'That is 50 million schedule checks a second, almost all answering "not yet".',
          },
          {
            text: "Start a timer in memory for each of the jobs, and let it go off at the right time.",
            correct: false,
            explanation:
              "Fine for a few thousand jobs on one machine, but the timers vanish when it restarts, and 50 million do not fit.",
          },
        ],
      },
    },
    {
      title: "Everyone picks 2:00",
      body: `People choose round times: on the hour, at midnight, at 2:00. A thousand customers' jobs all become due in the same second, while the rest of the hour is quiet.

The diagram runs 1,200 jobs scheduled for 2:00, each taking 2 seconds of a worker.`,
      widget: "jitter",
      question: {
        prompt: "What does starting each job after a random delay of up to a minute change?",
        options: [
          {
            text: "The busiest moment has far fewer jobs at once, so far fewer workers are enough.",
            correct: true,
            explanation:
              "The peak falls from 1,200 jobs at once to about 50, and the price is that a job may start up to a minute late. This is [[jitter]] again, as with retries: the same total work, spread out. Jobs that must start at an exact second are rare, and can be marked so.",
          },
          {
            text: "Each of the jobs finishes sooner, since it has a worker to itself for longer.",
            correct: false,
            explanation: "Each job takes as long as before; only when they start changes.",
          },
          {
            text: "Nothing, since the same jobs still have to be done, with the same total work.",
            correct: false,
            explanation: "The total is the same, but the workers needed depend on the peak, not the total.",
          },
        ],
      },
    },
    {
      title: "Two schedulers, one run",
      body: `One scheduler is a single point of failure, so two run at once. Now both may see the same job as due.`,
      design: drawing(`
          service a 0,0 Scheduler 1
          service b 0,1.4 Scheduler 2
          data j 1.33,0.7 Job 88: next at 2:00
          data q 2.49,0.7 Queue
          a > j : due? yes
          b > j : due? yes
          j > q : once, or twice?
        `),
      question: {
        prompt: "How do you keep a job from running twice?",
        options: [
          {
            text: "A scheduler claims each job with a conditional update, and only one of them succeeds.",
            correct: true,
            explanation:
              "The database decides the race, and the loser skips the job. Another way is for one scheduler to hold a [[lease|lease]] and do all the scheduling while the other waits to take over.",
          },
          {
            text: "The two schedulers look for due jobs at different times, half a second apart.",
            correct: false,
            explanation:
              "Clocks drift and machines pause; timing alone does not stop both from picking the same job.",
          },
          {
            text: "Only one scheduler runs, and it is restarted quickly whenever it has failed.",
            correct: false,
            explanation: "Every job due while it is down runs late, and the restart itself can fail.",
          },
        ],
      },
    },
    {
      title: "A worker crashes mid-job",
      body: `A worker takes the 2:00 export, works on it for three minutes and crashes.`,
      design: drawing(`
          data q 0,0 Queue: empty
          service w 1.2,0 Worker 1: crashed
          files f 2.4,0 Export: half written
          q > w : took the 2:00 export
          w > f : for three minutes
          service w2 1.2,1.2 Worker 2: idle
        `),
      question: {
        prompt: "How does the job still get done?",
        options: [
          {
            text: "The worker's lease on the job runs out, and another worker runs the job again.",
            correct: true,
            explanation:
              "The worker renews its lease while it works, so a lease that runs out means that the worker is gone. That is [[atLeastOnce|at-least-once]] delivery: a crash after the work but before reporting it means a second run. Writing the export to a fixed name, or recording a run id, makes the repeat harmless ([[idempotency|idempotent]]).",
          },
          {
            text: "It is marked as failed, and the customer is asked to schedule it once more.",
            correct: false,
            explanation: "Losing jobs on every crash is exactly what a scheduling service is paid to avoid.",
          },
          {
            text: "The scheduler waits until the worker has restarted and can go on with it.",
            correct: false,
            explanation: "The machine may never come back; another worker should take the job.",
          },
        ],
      },
    },
    {
      title: "After an outage",
      body: `The service was down from 1:00 to 4:00. An hourly job missed three runs, and a daily 2:00 report missed one.`,
      design: drawing(`
          data a 0,0 0:00 ran
          data b 0,1.1 1:00 missed
          data c 0,1.9 2:00 missed
          data d 0,2.7 3:00 missed
          area Out of service : b c d
          data e 0,3.6 4:00 back again
          note 1,1.8 The daily report was due at 2:00 as well.
        `),
      question: {
        prompt: "What should happen when it comes back?",
        options: [
          {
            text: "Let each job choose: run once for the missed runs, run each of them, or skip them.",
            correct: true,
            explanation:
              "An hourly cleanup only needs to run once; billing needs every hour accounted for. Running everything missed at once also creates its own burst, so catch-up runs are spread out like the top of the hour.",
          },
          {
            text: "Run every missed run of every job at once, so that nothing is left out.",
            correct: false,
            explanation:
              "Some jobs make no sense to repeat, and three hours of catch-up starting together is a burst the workers cannot take.",
          },
          {
            text: "Skip everything that was missed, since the next run of each job will catch up.",
            correct: false,
            explanation: "Fine for some jobs, but a daily report would silently be missing a day.",
          },
        ],
      },
    },
  ],
});

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { type CliIo, EXIT_FAILED, EXIT_OK, EXIT_USAGE, runCli } from "./cli";

const EXAMPLES_DIR = join(import.meta.dirname, "../../../examples");

/** Runs the CLI against in-memory files and captures what it prints. */
function cli(args: string[], files: Record<string, string> = {}) {
  const out: string[] = [];
  const err: string[] = [];
  const io: CliIo = {
    cwd: "/work",
    readFile: (path) => {
      const content = files[path];
      if (content === undefined) throw new Error("ENOENT");
      return content;
    },
    stdout: (text) => out.push(text),
    stderr: (text) => err.push(text),
    now: () => 0,
  };
  const code = runCli(args, io);
  return { code, stdout: out.join("\n"), stderr: err.join("\n") };
}

const example = (name: string) => readFileSync(join(EXAMPLES_DIR, name), "utf8");

describe("sim run", () => {
  it("simulates a design and prints a report", () => {
    const result = cli(["run", "two-servers.json", "--duration", "20"], {
      "/work/two-servers.json": example("two-servers.json"),
    });
    expect(result.code).toBe(EXIT_OK);
    expect(result.stderr).toBe("");
    expect(result.stdout).toMatchSnapshot();
  });

  it("reports rejections for an overloaded design", () => {
    const result = cli(["run", "overloaded.json", "--duration", "20"], {
      "/work/overloaded.json": example("one-server-overloaded.json"),
    });
    expect(result.code).toBe(EXIT_OK);
    expect(result.stdout).not.toMatch(/error rate 0\.00%/);
  });

  it("lists every shard of a sharded database below it", () => {
    const result = cli(["run", "sharded.json", "--duration", "10"], {
      "/work/sharded.json": example("sharded-database.json"),
    });
    expect(result.code).toBe(EXIT_OK);
    for (const shard of [1, 2, 3, 4]) expect(result.stdout).toMatch(new RegExp(`db shard ${shard}\\s+shard`));
  });

  it("lists every machine of a NoSQL database below it", () => {
    const result = cli(["run", "carts.json", "--duration", "10"], {
      "/work/carts.json": example("nosql-database.json"),
    });
    expect(result.code).toBe(EXIT_OK);
    for (const machine of [1, 6]) {
      expect(result.stdout).toMatch(new RegExp(`carts machine ${machine}\\s+machine`));
    }
    expect(result.stdout).toMatch(/0\.00% of reads returned out-of-date data/);
  });

  it("says how late window counts came out and what they missed", () => {
    const { stdout } = cli(["run", "late-events.json", "--duration", "60"], {
      "/work/late-events.json": example("late-events.json"),
    });
    // The counter waits 8 seconds for late events before each count.
    expect(stdout).toMatch(
      /Windows\s+counter: counts came out up to 8\.\d+ s after their window ended, without the 0\.\d\d% of events/,
    );
  });

  it("prices a worker on a schedule at the time it ran", () => {
    const { stdout } = cli(["run", "scheduled-batch.json", "--duration", "360", "--warmup", "120"], {
      "/work/scheduled-batch.json": example("scheduled-batch.json"),
    });
    // Always on it would be 8 cores. Each minute pays for 10 seconds of starting and about 7 of work.
    expect(stdout).toMatch(/Schedule\s+loader: paid for 2\.[23]\d cores on average/);
    expect(stdout).toMatch(/Cost\s+\$1\d\d\/month/);
  });

  it("says when a run is too short to price a worker on a schedule", () => {
    const { stdout } = cli(["run", "scheduled-batch.json", "--duration", "60"], {
      "/work/scheduled-batch.json": example("scheduled-batch.json"),
    });
    expect(stdout).toMatch(/Schedule\s+loader: not in the cost/);
  });

  it("prices a serverless function at what the run used, as a check does", () => {
    const { stdout } = cli(["run", "examples/serverless-api.json"], {
      "/work/examples/serverless-api.json": example("serverless-api.json"),
    });
    // The database's $240, plus about 200 requests a second and their run time.
    const cost = Number(stdout.match(/Cost\s+\$([\d,]+)/)![1]!.replace(",", ""));
    expect(cost).toBeGreaterThan(300);
  });

  it("lists the validation problems and exits with 1", () => {
    const design = JSON.parse(example("two-servers.json"));
    design.nodes[2].cores = "four";
    design.nodes[3].queueCapacity = -1;
    const result = cli(["run", "bad.json"], { "/work/bad.json": JSON.stringify(design) });
    expect(result.code).toBe(EXIT_FAILED);
    expect(result.stderr).toContain("bad.json is not a valid design:");
    expect(result.stderr).toContain("nodes[2].cores");
    expect(result.stderr).toContain("nodes[3].queueCapacity");
  });

  it("reports graph problems once every field is valid", () => {
    const design = JSON.parse(example("two-servers.json"));
    design.edges.push({ from: "lb", to: "ghost" });
    const result = cli(["run", "bad.json"], { "/work/bad.json": JSON.stringify(design) });
    expect(result.code).toBe(EXIT_FAILED);
    expect(result.stderr).toContain('Unknown node "ghost"');
  });

  it("exits with 1 for a missing file or invalid JSON", () => {
    expect(cli(["run", "missing.json"]).code).toBe(EXIT_FAILED);
    const broken = cli(["run", "broken.json"], { "/work/broken.json": "{ not json" });
    expect(broken.code).toBe(EXIT_FAILED);
    expect(broken.stderr).toMatch(/not valid JSON/);
  });

  it("exits with 2 and shows usage for invalid arguments", () => {
    for (const args of [
      [],
      ["walk", "x.json"],
      ["run"],
      ["run", "x.json", "--unknown"],
      ["run", "x.json", "--duration", "abc"],
      ["run", "x.json", "--duration", "10", "--warmup", "10"],
      ["run", "x.json", "--seed", "1.5"],
    ]) {
      const result = cli(args);
      expect(result.code, args.join(" ")).toBe(EXIT_USAGE);
      expect(result.stderr).toContain("Usage: sim run");
    }
  });

  it("prints help", () => {
    const result = cli(["--help"]);
    expect(result.code).toBe(EXIT_OK);
    expect(result.stdout).toContain("Usage: sim run");
  });
});

describe("sim run --scenario", () => {
  const files = {
    "/work/two-servers.json": example("two-servers.json"),
    "/work/spike.json": example("scenarios/traffic-spike.json"),
  };

  it("runs the scenario's duration and warm-up and names it in the report", () => {
    const result = cli(["run", "two-servers.json", "--scenario", "spike.json"], files);
    expect(result.code).toBe(EXIT_OK);
    expect(result.stdout).toContain("Scenario    Traffic spike (2 traffic changes)");
    expect(result.stdout).toContain("Run         60 s simulated, first 5 s excluded as warm-up");
  });

  it("counts a scenario's outages and the requests a crashed server lost", () => {
    const result = cli(["run", "two-servers.json", "--scenario", "crash.json"], {
      ...files,
      "/work/crash.json": example("scenarios/server-crash.json"),
    });
    expect(result.code).toBe(EXIT_OK);
    expect(result.stdout).toContain("Scenario    Server crash (0 traffic changes, 1 outage)");
    expect(result.stdout).toMatch(/Lost {8}api-1: [\d,]+ requests lost to a crash/);
  });

  it("reports the servers a server group ran during a scenario", () => {
    const result = cli(["run", "autoscaling.json", "--scenario", "rush.json"], {
      "/work/autoscaling.json": example("autoscaling.json"),
      "/work/rush.json": example("scenarios/morning-rush.json"),
    });
    expect(result.code).toBe(EXIT_OK);
    expect(result.stdout).toMatch(/Servers {5}web: [\d.]+ on average, at most \d+/);
  });

  it("refuses --duration or --warmup next to a scenario", () => {
    const result = cli(["run", "two-servers.json", "--scenario", "spike.json", "--duration", "10"], files);
    expect(result.code).toBe(EXIT_USAGE);
    expect(result.stderr).toContain("come from the scenario");
  });

  it("lists what is wrong with a scenario that does not fit the design", () => {
    const result = cli(["run", "two-servers.json", "--scenario", "typo.json"], {
      ...files,
      "/work/typo.json": JSON.stringify({
        name: "Typo",
        durationSeconds: 30,
        events: [{ atSeconds: 5, clients: "api-1", requestsPerSecond: 100 }],
      }),
    });
    expect(result.code).toBe(EXIT_FAILED);
    expect(result.stderr).toContain('events[0].clients: "api-1" is not a clients node of the design');
  });
});

describe("examples/", () => {
  const files = readdirSync(EXAMPLES_DIR).filter((name) => name.endsWith(".json"));

  it("has example designs", () => {
    expect(files.length).toBeGreaterThan(0);
  });

  for (const name of files) {
    it(`${name} is a valid design that runs`, () => {
      const result = cli(["run", name, "--duration", "5", "--warmup", "1"], {
        [`/work/${name}`]: example(name),
      });
      expect(result.stderr).toBe("");
      expect(result.code).toBe(EXIT_OK);
    });
  }
});

import type { Server, ServerConfig, SimRequest } from "./server";
import type { Simulation } from "./simulation";
import { type Micros, seconds } from "./time";

/** How often a server group compares how busy it is with its target. */
export const SCALING_CHECK: Micros = seconds(10);

export interface ScalingSettings {
  minServers: number;
  maxServers: number;
  /** Share of busy cores the group aims for, from 0 to 1. */
  targetUtilization: number;
  /** From a server being started to it taking requests. */
  bootSeconds: number;
}

/**
 * Identical servers that grow and shrink in number with their load, as an auto scaling group does.
 * Requests take turns among the running servers. Every `SCALING_CHECK` the group works out how many
 * servers the cores busy since the last check need to be at the target, and starts the missing ones,
 * which take requests once booted, or stops one, which takes no more requests and goes once its
 * requests are finished.
 */
export class ServerGroup {
  private readonly running: Server[] = [];
  private starting = 0;
  /** Every server it ever ran, for its totals; stopped ones keep what they did. */
  private readonly all: Server[] = [];
  private next = 0;
  /** Busy core-microseconds of all servers at the last check. */
  private busyAtCheck = 0;
  /** Core-microseconds of the servers it pays for: running, starting and finishing their requests. */
  private capacityArea = 0;
  /** Server-microseconds it paid for, starting ones included, for the average number of servers. */
  private serverArea = 0;
  private finishing = 0;
  private lastChange: Micros;
  private most = 0;

  constructor(
    private readonly sim: Simulation,
    private config: Omit<ServerConfig, "onCoreFree">,
    private settings: ScalingSettings,
    /** Makes a server with the given config; each needs its own random stream. */
    private readonly makeServer: (config: Omit<ServerConfig, "onCoreFree">, index: number) => Server,
  ) {
    this.lastChange = sim.now;
    for (let i = 0; i < settings.minServers; i++) this.join();
    this.most = this.running.length;
    const check = () => {
      this.check();
      sim.schedule(SCALING_CHECK, check);
    };
    sim.schedule(SCALING_CHECK, check);
  }

  get serversRunning(): number {
    return this.running.length;
  }

  get serversStarting(): number {
    return this.starting;
  }

  /** Requests on a core and waiting for one, over all running and finishing servers. */
  get inService(): number {
    return this.all.reduce((sum, server) => sum + server.inService, 0);
  }

  get queueLength(): number {
    return this.all.reduce((sum, server) => sum + server.queueLength, 0);
  }

  /** Totals since the start, in the shape of a server's: requests, and busy and paid-for core time. */
  get stats(): {
    completed: number;
    rejected: number;
    busyCoreMicros: number;
    capacityMicros: number;
    averageServers: number;
    mostServers: number;
  } {
    this.accumulate();
    let completed = 0;
    let rejected = 0;
    for (const server of this.all) {
      completed += server.stats.completed;
      rejected += server.stats.rejected;
    }
    return {
      completed,
      rejected,
      busyCoreMicros: this.busyCores(),
      capacityMicros: this.capacityArea,
      averageServers: this.sim.now === 0 ? this.running.length : this.serverArea / this.sim.now,
      mostServers: this.most,
    };
  }

  receive(request: SimRequest): void {
    const server = this.running[this.next % this.running.length]!;
    this.next = (this.next + 1) % this.running.length;
    server.receive(request);
  }

  /** Changes the servers' settings, the running ones' included, and the scaling settings from the next check. */
  reconfigure(config: Partial<Omit<ServerConfig, "onCoreFree" | "call">>, settings: ScalingSettings): void {
    this.accumulate();
    this.config = { ...this.config, ...config };
    this.settings = settings;
    for (const server of this.all) server.reconfigure(config);
  }

  private check(): void {
    const busy = this.busyCores();
    const busyCores = (busy - this.busyAtCheck) / SCALING_CHECK;
    this.busyAtCheck = busy;
    const { minServers, maxServers, targetUtilization } = this.settings;
    const wanted = Math.ceil(busyCores / (this.config.cores * targetUtilization) - 1e-9);
    const desired = Math.min(maxServers, Math.max(minServers, wanted));
    const planned = this.running.length + this.starting;
    if (desired > planned) {
      for (let i = planned; i < desired; i++) this.start();
    } else if (desired < this.running.length && this.starting === 0) {
      this.stopOne();
    }
  }

  private start(): void {
    this.accumulate();
    this.starting++;
    this.most = Math.max(this.most, this.running.length + this.starting);
    this.sim.schedule(seconds(this.settings.bootSeconds), () => {
      this.accumulate();
      this.starting--;
      this.join();
    });
  }

  private join(): void {
    this.accumulate();
    const server = this.makeServer(this.config, this.all.length);
    this.running.push(server);
    this.all.push(server);
  }

  /** The newest server takes no more requests; it is paid for until its last request is finished. */
  private stopOne(): void {
    this.accumulate();
    const server = this.running.pop()!;
    this.next %= this.running.length;
    this.finishing++;
    const done = () => {
      if (server.inService + server.queueLength + server.waitingOnCalls > 0) {
        this.sim.schedule(seconds(0.1), done);
        return;
      }
      this.accumulate();
      this.finishing--;
    };
    done();
  }

  private busyCores(): number {
    return this.all.reduce((sum, server) => sum + server.stats.busyCoreMicros, 0);
  }

  /** Adds the time since the last change to the paid-for totals. Call before any change. */
  private accumulate(): void {
    const elapsed = this.sim.now - this.lastChange;
    const paid = this.running.length + this.starting + this.finishing;
    this.serverArea += paid * elapsed;
    this.capacityArea += (this.running.length + this.finishing) * this.config.cores * elapsed;
    this.lastChange = this.sim.now;
  }
}

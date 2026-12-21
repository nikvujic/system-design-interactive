# 8. Open Design Questions

This document tracks project-level questions that affect implementation. Record resolved decisions in
architecture decision records under `docs/adr/` when the repository is ready for them.

## Current project direction

- The project is an exploratory prototype for interactive system design simulations. Productization may be
  considered as the project develops; current plans do not assume a commercial launch.
- The project is named System Design Interactive. Internal packages use the `@sdi/` scope.
- The initial build does not require account creation. Designs can be stored locally and exported.
- The product should teach through realistic, observable outcomes while clearly communicating the limits
  of its simulation model.
- Content should be original. Research may inform topic selection, but published text, diagrams, and
  solutions should not be copied.

## Questions answered during implementation

### Product and content

- **First end-to-end example:** problem 1, one server that cannot carry its traffic, fixed by adding a load
  balancer and a second server. It shows queueing, rejections and the effect of horizontal scaling.
- **Results visible from the start:** latency (p50 and p99), error rate, throughput and monthly cost as tiles,
  traffic and failures on each connection, and how busy each component is, with charts over time
  ([UX & visualization](06-ux-and-visualization.md)).

### Simulation

- **Engine model:** discrete-event simulation, as proposed in [Simulation Engine](02-simulation-engine.md). The
  editor was built after the validation suite (M/M/1, M/M/c and Little's law within tolerance) passed.
- **Benchmark target:** a three-node design at 5,000 requests a second simulates 60 seconds in under 2 seconds of
  wall time; the benchmark runs with `pnpm bench` and takes about 90 ms for that design on a development machine.
- **Calibration:** component defaults are labelled as initial estimates in the
  [Component catalog](03-component-catalog.md). None is presented as measured.
- **Server resource model:** cores, a bounded queue, and connection or in-progress limits where a component needs
  them. Memory is not modelled.

### Implementation

- **Backend API style:** not needed. The app has no backend, and Phase 3 is optional and not planned.
- **Routing library:** none. The app has three modes (Sandbox, Lessons, Problems) kept in a store, without URLs
  per page.
- **Persistence:** designs and progress are stored in the browser's local storage, with JSON export and import.

## Questions still open

- **Determinism across browsers.** Results are identical for the same design, scenario and seed on the same
  JavaScript engine. The engine uses `Math.log` and `Math.exp`, whose last bits may differ between engines, so
  results are not guaranteed to be bit-identical across browsers. This would matter only if checks ran on a
  server and had to match the browser exactly.
- **Hosting.** If the prototype grows beyond local use, persistence and hosting would need to be revisited
  (see Phase 3 in the [Roadmap](07-roadmap.md)).

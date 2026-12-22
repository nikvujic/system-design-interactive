# 8. Design Questions

This document tracks project-level questions that affect implementation. Significant decisions are recorded as
architecture decision records in `docs/adr/`.

## Current project direction

- The project is a tool for learning system design through interactive simulations. It is not a commercial
  product, and there are no plans for monetization.
- The project is named System Design Interactive. Internal packages use the `@sdi/` scope.
- The app is a static front end with no accounts and no backend, and none is planned. Designs, progress and problems
  made in the app are stored in the browser and can be exported; shared runs travel inside their links.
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
  [Component catalog](03-component-catalog.md). None is presented as measured; [Accuracy](10-accuracy.md) compares
  them with published figures and the engine with a real service.
- **Server resource model:** cores, a bounded queue, and connection or in-progress limits where a component needs
  them. Memory is not modelled.

### Implementation

- **Routing library:** none. The app has three modes (Sandbox, Lessons, Problems) kept in a store, without URLs
  per page.
- **Persistence:** designs and progress are stored in the browser's local storage, with JSON export and import.

## Questions still open

- **Determinism across browsers.** Results are identical for the same design, scenario and seed on the same
  JavaScript engine. The engine uses `Math.log` and `Math.exp`, whose last bits may differ between engines, so
  results are not guaranteed to be bit-identical across browsers. A shared run opened in another browser can
  therefore differ slightly from the one its author saw.
- **Hosting.** The build is a folder of static files that any static host can serve. No host is chosen.

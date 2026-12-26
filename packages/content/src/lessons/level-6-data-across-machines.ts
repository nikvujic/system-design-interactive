import type { Lesson } from "@sdi/schema";
import { QUORUMS } from "./level-6-data-across-machines/lesson-11-quorums";
import { CONSISTENT_HASHING } from "./level-6-data-across-machines/lesson-12-consistent-hashing";
import { SHARD_KEYS } from "./level-6-data-across-machines/lesson-13-shard-keys";
import { LOST_UPDATES } from "./level-6-data-across-machines/lesson-15-lost-updates";
import { STORAGE_ENGINES } from "./level-6-data-across-machines/lesson-16-storage-engines";
import { REPLICATION_MODES } from "./level-6-data-across-machines/lesson-17-replication-modes";
import { PARTITIONS_AND_CAP } from "./level-6-data-across-machines/lesson-24-partitions-and-cap";
import { LEADER_ELECTION } from "./level-6-data-across-machines/lesson-27-leader-election";
import { INDEXES_AND_MODELS } from "./level-6-data-across-machines/lesson-28-indexes-and-models";
import { UNIQUE_IDS } from "./level-6-data-across-machines/lesson-30-unique-ids";
import { SAGAS } from "./level-6-data-across-machines/lesson-34-sagas";
import { BLOOM_FILTERS } from "./level-6-data-across-machines/lesson-35-bloom-filters";
import { CONSISTENCY_MODELS } from "./level-6-data-across-machines/lesson-36-consistency-models";
import { OUTBOX } from "./level-6-data-across-machines/lesson-39-outbox";
import { SHARDING } from "./level-6-data-across-machines/lesson-42-sharding";
import { OLTP_OLAP } from "./level-6-data-across-machines/lesson-49-oltp-olap";
import { NOSQL } from "./level-6-data-across-machines/lesson-75-nosql";
import { SEARCH_INDEX } from "./level-6-data-across-machines/lesson-76-search-index";
import { DATA_PIPELINES } from "./level-6-data-across-machines/lesson-77-data-pipelines";
import { DATA_MODELING } from "./level-6-data-across-machines/lesson-80-data-modeling";
import { CONSENSUS } from "./level-6-data-across-machines/lesson-81-consensus";
import { EVENT_SOURCING } from "./level-6-data-across-machines/lesson-88-event-sourcing";
import { ISOLATION_AND_DEADLOCKS } from "./level-6-data-across-machines/lesson-92-isolation-and-deadlocks";
import { RESHARDING } from "./level-6-data-across-machines/lesson-93-resharding";
import { CHOOSING_A_DATABASE } from "./level-6-data-across-machines/lesson-94-choosing-a-database";
import { BATCH_JOBS } from "./level-6-data-across-machines/lesson-95-batch-jobs";

/** Level 6: Data across machines. */
export const DATA_ACROSS_MACHINES: Lesson[] = [
  SHARDING,
  SHARD_KEYS,
  CONSISTENT_HASHING,
  RESHARDING,
  REPLICATION_MODES,
  QUORUMS,
  CONSISTENCY_MODELS,
  PARTITIONS_AND_CAP,
  LEADER_ELECTION,
  CONSENSUS,
  INDEXES_AND_MODELS,
  STORAGE_ENGINES,
  BLOOM_FILTERS,
  LOST_UPDATES,
  ISOLATION_AND_DEADLOCKS,
  UNIQUE_IDS,
  SAGAS,
  OUTBOX,
  EVENT_SOURCING,
  OLTP_OLAP,
  DATA_PIPELINES,
  BATCH_JOBS,
  DATA_MODELING,
  NOSQL,
  SEARCH_INDEX,
  CHOOSING_A_DATABASE,
];

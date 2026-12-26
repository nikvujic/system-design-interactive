import type { Widget } from "@sdi/schema";
import type { ReactNode } from "react";
import { AuctionWidget } from "./AuctionWidget";
import { AvailabilityWidget } from "./AvailabilityWidget";
import { BatchingWidget } from "./BatchingWidget";
import { BloomFilterWidget } from "./BloomFilterWidget";
import { BookingWidget } from "./BookingWidget";
import { BreakerWidget } from "./BreakerWidget";
import { BulkheadWidget } from "./BulkheadWidget";
import { CardinalityWidget } from "./CardinalityWidget";
import { ChunkingWidget } from "./ChunkingWidget";
import { CollabWidget } from "./CollabWidget";
import { ConsensusWidget } from "./ConsensusWidget";
import { ConsistentHashingWidget } from "./ConsistentHashingWidget";
import { ConsumerGroupWidget } from "./ConsumerGroupWidget";
import { CountMinWidget } from "./CountMinWidget";
import { CustomerHistoryWidget } from "./CustomerHistoryWidget";
import { DeadlockWidget } from "./DeadlockWidget";
import { ErasureCodingWidget } from "./ErasureCodingWidget";
import { ErrorBudgetWidget } from "./ErrorBudgetWidget";
import { EventSourcingWidget } from "./EventSourcingWidget";
import { EvictionWidget } from "./EvictionWidget";
import { ExploringWidget } from "./ExploringWidget";
import { FanoutWidget } from "./FanoutWidget";
import { HotKeyWidget } from "./HotKeyWidget";
import { HttpCachingWidget } from "./HttpCachingWidget";
import { HyperLogLogWidget } from "./HyperLogLogWidget";
import { InvertedIndexWidget } from "./InvertedIndexWidget";
import { JitterWidget } from "./JitterWidget";
import { LiveCommentsWidget } from "./LiveCommentsWidget";
import { LostUpdateWidget } from "./LostUpdateWidget";
import { LsmTreeWidget } from "./LsmTreeWidget";
import { MigrationWidget } from "./MigrationWidget";
import { MonthlyBillWidget } from "./MonthlyBillWidget";
import { NearbyWidget } from "./NearbyWidget";
import { OrderBookWidget } from "./OrderBookWidget";
import { OrderingWidget } from "./OrderingWidget";
import { OutboxWidget } from "./OutboxWidget";
import { PaginationWidget } from "./PaginationWidget";
import { PartitionWidget } from "./PartitionWidget";
import { QuorumWidget } from "./QuorumWidget";
import { RateLimitWidget } from "./RateLimitWidget";
import { RegionsWidget } from "./RegionsWidget";
import { ReplicationWidget } from "./ReplicationWidget";
import { RetriesWidget } from "./RetriesWidget";
import { RolloutWidget } from "./RolloutWidget";
import { ShardKeysWidget } from "./ShardKeysWidget";
import { StorageLayoutWidget } from "./StorageLayoutWidget";
import { TailWidget } from "./TailWidget";
import { TilesWidget } from "./TilesWidget";
import { VectorSearchWidget } from "./VectorSearchWidget";
import { VersionVectorWidget } from "./VersionVectorWidget";
import { WindowsWidget } from "./WindowsWidget";

/** The interactive diagram a lesson step names. */
export function StepWidget({ widget }: { widget: Widget }): ReactNode {
  switch (widget) {
    case "quorum":
      return <QuorumWidget />;
    case "consistentHashing":
      return <ConsistentHashingWidget />;
    case "shardKeys":
      return <ShardKeysWidget />;
    case "retries":
      return <RetriesWidget />;
    case "lostUpdate":
      return <LostUpdateWidget />;
    case "rateLimit":
      return <RateLimitWidget />;
    case "fanout":
      return <FanoutWidget />;
    case "nearby":
      return <NearbyWidget />;
    case "bloomFilter":
      return <BloomFilterWidget />;
    case "lsmTree":
      return <LsmTreeWidget />;
    case "replication":
      return <ReplicationWidget />;
    case "partition":
      return <PartitionWidget />;
    case "breaker":
      return <BreakerWidget />;
    case "versionVectors":
      return <VersionVectorWidget />;
    case "outbox":
      return <OutboxWidget />;
    case "availability":
      return <AvailabilityWidget />;
    case "errorBudget":
      return <ErrorBudgetWidget />;
    case "ordering":
      return <OrderingWidget />;
    case "migration":
      return <MigrationWidget />;
    case "bulkhead":
      return <BulkheadWidget />;
    case "tail":
      return <TailWidget />;
    case "regions":
      return <RegionsWidget />;
    case "pagination":
      return <PaginationWidget />;
    case "storageLayout":
      return <StorageLayoutWidget />;
    case "booking":
      return <BookingWidget />;
    case "chunking":
      return <ChunkingWidget />;
    case "windows":
      return <WindowsWidget />;
    case "countMin":
      return <CountMinWidget />;
    case "collab":
      return <CollabWidget />;
    case "cardinality":
      return <CardinalityWidget />;
    case "jitter":
      return <JitterWidget />;
    case "invertedIndex":
      return <InvertedIndexWidget />;
    case "consumerGroups":
      return <ConsumerGroupWidget />;
    case "tiles":
      return <TilesWidget />;
    case "orderBook":
      return <OrderBookWidget />;
    case "rollout":
      return <RolloutWidget />;
    case "hotKey":
      return <HotKeyWidget />;
    case "auction":
      return <AuctionWidget />;
    case "liveComments":
      return <LiveCommentsWidget />;
    case "batching":
      return <BatchingWidget />;
    case "customerHistory":
      return <CustomerHistoryWidget />;
    case "hyperLogLog":
      return <HyperLogLogWidget />;
    case "vectorSearch":
      return <VectorSearchWidget />;
    case "eventSourcing":
      return <EventSourcingWidget />;
    case "exploring":
      return <ExploringWidget />;
    case "httpCaching":
      return <HttpCachingWidget />;
    case "eviction":
      return <EvictionWidget />;
    case "deadlock":
      return <DeadlockWidget />;
    case "erasureCoding":
      return <ErasureCodingWidget />;
    case "monthlyBill":
      return <MonthlyBillWidget />;
    case "consensus":
      return <ConsensusWidget />;
  }
}

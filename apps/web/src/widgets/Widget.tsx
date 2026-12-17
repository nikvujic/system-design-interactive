import type { Widget } from "@sdi/schema";
import type { ReactNode } from "react";
import { ConsistentHashingWidget } from "./ConsistentHashingWidget";
import { QuorumWidget } from "./QuorumWidget";
import { ShardKeysWidget } from "./ShardKeysWidget";

/** The interactive diagram a lesson step names; kinds not built yet show nothing. */
export function StepWidget({ widget }: { widget: Widget }): ReactNode {
  switch (widget) {
    case "quorum":
      return <QuorumWidget />;
    case "consistentHashing":
      return <ConsistentHashingWidget />;
    case "shardKeys":
      return <ShardKeysWidget />;
    default:
      return null;
  }
}

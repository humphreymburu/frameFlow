import type { NodeKind, NodeHandler, TypedHandlers } from "@frameflow/contracts";

const store: Partial<TypedHandlers> = {};

export function registerNode<K extends NodeKind>(kind: K, handler: NodeHandler<K>): void {
  if (kind in store) throw new Error(`Node kind "${kind}" is already registered`);

  // A write through an unresolved generic key is checked against the *intersection* of every
  // slot type (`NodeHandler<"compose"> & NodeHandler<"export"> & ...`), which no single handler
  // can satisfy - hence TS2322. The pair is correlated all the same: the one `K` in this
  // signature fixes both the key and the handler, and `NodeHandler<K>` is exactly the value
  // type of slot `K` in `TypedHandlers`. This assertion is the single place where that
  // invariant gets stated rather than proved; keep it confined here.
  store[kind] = handler as never;
}

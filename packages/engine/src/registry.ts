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

export function getHandler<K extends NodeKind>(kind: K): NodeHandler<K> {
  // No cast here: `Partial<TypedHandlers>` is a homomorphic mapped type, and indexing one by a
  // generic `K` yields `NodeHandler<K> | undefined` - the key-to-value correlation survives, so
  // this is not the union of all handlers. The throw narrows the rest away, leaving exactly
  // `NodeHandler<K>`. A cast would assert what the compiler already knows.
  const handler = store[kind];
  if (!handler) throw new Error(`Node kind "${kind}" is not registered`);
  return handler;
}

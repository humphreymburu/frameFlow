import type { NodeKind, NodeHandler, TypedHandlers } from "@frameflow/contracts";

const store: Partial<TypedHandlers> = {};

export function registerNode<K extends NodeKind>(kind: K, handler: NodeHandler<K>): void {
  if (kind in store) throw new Error(`Node kind "${kind}" is already registered`);

  store[kind] = handler as never;
}

export function getHandler<K extends NodeKind>(kind: K): NodeHandler<K> {
  const handler = store[kind];
  if (!handler) throw new Error(`Node kind "${kind}" is not registered`);
  return handler;
}

export function clearRegistry(): void {
    for (const kind of Object.keys(store) as NodeKind[]) {
        delete store[kind];
    }
}
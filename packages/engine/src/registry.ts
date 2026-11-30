import type { NodeKind, NodeHandler, TypedHandlers } from "@frameflow/contracts";

const store: Partial<TypedHandlers> = {};

export function registerNode<K extends NodeKind>(kind: K, handler: NodeHandler<K>): void {
  if (kind in store) throw new Error(`Node kind "${kind}" is already registered`);

  // `store` is `Partial<TypedHandlers>`, keyed by the whole `NodeKind` union, so writing through
  // a generic `K` asks for a value assignable to *every* kind's handler at once - an intersection
  // TypeScript cannot build here, even though the kind/handler pairing is correct. `never` is
  // assignable to all of them, so the cast silences this one assignment and nothing else;
  // `getHandler<K>` hands the handler back at its precise type, which is what callers rely on.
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
# TYPE_MISTAKES.md

Deliberate type errors from Day 1 (`packages/contracts`), with what each one teaches.
Checked with `pnpm tsc --noEmit` (TypeScript 7.0.2) from `packages/contracts`.

Cases 5-6 come from the registry acceptance checks in
`packages/engine/tests/type/registry.test.ts`; check those with `pnpm exec tsc --noEmit` from
`packages/engine`.

Baseline: a `switch` over `NodeConfig` and over `RunEvent`, each with `assertNever` in
`default`, plus a `TypedHandlers` object, all compile with no errors.

---

## 1. Added a fifth `NodeConfig` variant, `switch` not updated

**Change:** added `{ readonly kind: "export"; resolution: "720p" }` to the `NodeConfig` union.

**Error:**
```
error TS2345: Argument of type '{ readonly kind: "export"; resolution: "720p"; }'
is not assignable to parameter of type 'never'.
```

**Why:** in `default`, TypeScript has removed every handled `kind` from `c`. The new
variant is left over, so `c` is no longer `never` and `assertNever(c)` rejects it.
The error names the missing variant.

**Lesson:** exhaustiveness checking only works if the `default` branch passes the value to a
parameter of type `never`. Without `assertNever`, the new variant would silently fall through.

---

## 2. Added a sixth `RunEvent`, `switch` not updated

**Change:** added `{ type: "run_cancelled"; runId: string }` to `RunEvent`.

**Error:**
```
error TS2345: Argument of type '{ type: "run_cancelled"; runId: string; }'
is not assignable to parameter of type 'never'.
```

**Why:** same mechanism as #1, now on the `type` discriminant.

**Lesson:** the pattern works on any discriminated union. The error always shows the exact
unhandled member.

---

## 3. `videoGenerate` handler returned an audio output

**Change:** in a `TypedHandlers` object, `videoGenerate` returned `{ audio: ... }`.

**Error:**
```
error TS2322: Type 'Promise<{ audio: {...}; }>' is not assignable to type 'Promise<{ clip: VideoClip; }>'.
  Property 'clip' is missing in type '{ audio: {...}; }' but required in type '{ clip: VideoClip; }'.
```

**Why:** the mapped type `{ [K in NodeKind]: NodeHandler<K> }` gives each kind its own
input and output, so `videoGenerate` must return `NodeOutput<"videoGenerate">`.

**Lesson:** one table (`NodeIOTable`) drives every handler signature, so a handler cannot
return another node's output.

---

## 4. Wrong import name (accidental)

**Error:**
```
error TS2724: '"./nodes"' has no exported member named 'TypeHandlers'. Did you mean 'TypedHandlers'?
```

**Why:** a name was misspelled (`TypeHandlers` vs `TypedHandlers`) after a rename.

**Lesson:** renames surface as import errors with a "Did you mean" suggestion, which is a
quick way to find every use of the old name.

---

## 5. Registry accepted a handler from another node's table

**Change:** `registerNode("videoGenerate", async () => ({ audio: ... }))` in
`packages/engine/tests/type/registry.test.ts`, marked `@ts-expect-error`.

**Error:**
```
error TS2322: Type 'Promise<{ audio: { id: string; sceneIndex: number; url: string; durationSeconds: number; }; }>' is not assignable to type 'Promise<{ clip: VideoClip; }>'.
  Property 'clip' is missing in type '{ audio: {...}; }' but required in type '{ clip: VideoClip; }'.
```

**Why:** `registerNode<K extends NodeKind>(kind: K, handler: NodeHandler<K>)` infers one `K`
from *both* arguments. The first argument fixes `K = "videoGenerate"`, so the second must be
`NodeHandler<"videoGenerate">`, whose output is `{ clip: VideoClip }`. The value supplied is
`voiceGenerate`'s output shape.

**Lesson:** a single type parameter used twice is what pairs a key with its handler. Had the
signature been `kind: NodeKind, handler: NodeHandler<NodeKind>`, this call would have compiled.

---

## 6. Registry rejected an unknown kind

**Change:** `registerNode("nope", async () => ({}))`, marked `@ts-expect-error`.

**Error:**
```
error TS2345: Argument of type '"nope"' is not assignable to parameter of type 'keyof NodeIOTable'.
```

**Why:** `K extends NodeKind` and `NodeKind` is `keyof NodeIOTable`, so only the five catalog
literals are legal. The message prints the constraint's expanded form, which is why it names
`keyof NodeIOTable` rather than the `NodeKind` alias.

**Lesson:** the constraint is checked at the call site, so an unknown kind can never reach the
store. Note `NodeDef["type"]` from `WorkflowSchema` also includes `"manualTrigger"`, which is
*not* a `NodeKind` — a caller holding a node straight from a workflow must narrow before calling
`getHandler`.

---

## How cases 5-6 are enforced

Both calls sit in a never-called `compileTimeOnly()` function in
`packages/engine/tests/type/registry.test.ts`, each preceded by `@ts-expect-error`. If one ever
starts compiling, the build fails:

```
error TS2578: Unused '@ts-expect-error' directive.
```

That turns "must not compile" into an assertion the build enforces, rather than a comment that
can rot. Kept out of a test body so a wrong registration never touches the shared store at run
time.

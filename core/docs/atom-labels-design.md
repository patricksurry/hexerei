# Inline Atom Labels (`ATOM[Label]`)

Status: approved (implementation spec supplied by the user, 2026-12-26)

## Goal

Let one feature name each of its atoms individually, so that

```yaml
- at: "1804[Smolensk] 1907[Roslavl] 2109[Bryansk]"
  terrain: city
```

replaces three near-identical city features, and `... fill 1621[Pripet Marshes]` pins a
region's name to a chosen hex.

## Syntax

Any hex, edge or vertex atom may be followed *immediately* (no whitespace) by `[Text]`:
`1804[Smolensk]`, `2405/S[Oka]`, `2405.NE[Bridge]`, `1804[Smolensk] - 2203[Vyazma]`.

- The text runs to the first `]`; it may contain spaces and punctuation (including `-`, `,`
  and `~`) and is trimmed. It may not contain `[` or `]`.
- Errors: empty label (`[]`, `[  ]`), unclosed `[`, stray `]`, nested `[`, and a label that
  does not directly follow an atom (`0101 [A]`, `fill[A]`, `3n[A]`, `[A]` alone).
- Labels are metadata: they never change `items`, `path`, `segments` or `segmentExits`.
- A label given in `exclude` mode is ignored; a label whose atom is later excluded is dropped.
  If the same atom is labeled twice, the last label wins.
- A label on the terminal edge of an edge-terminated hex path is kept, keyed by the edge ID.

## Core API (`@hexmap/core`)

- `HexPathResult.atomLabels?: Record<string, string>` — canonical atom ID → label. Omitted
  when no atom is labeled, so existing results are unchanged.
- `HexPath.serialize(segments, type, segmentExits?, { atomLabels }?)` writes `ATOM[Text]` on
  the first occurrence of each labeled atom (including exit edges). Labels for atoms absent
  from `segments` are not written — which is how a removed atom loses its label.

Implementation: the tokenizer lifts every `[...]` out of the source before whitespace
splitting (so labels may contain spaces and connector characters), then reattaches each label
to the token it ended, as a list index-aligned with the tokens.

## Downstream

- **Canvas**: `FeatureItem.atomLabels` copied from the resolve result (omitted when empty).
- **Renderer** (`buildRenderGraph`):
  - *Point features*: each point's label is `atomLabels[locationId]`, falling back to the
    feature `label` on the first location (the existing "label once" rule).
  - *Area regions*: atom labels on hexes inside the region join its `labels`, and the first
    such hex's center becomes `labelAnchor`.
  - *Label-only features* (no terrain): each labeled atom becomes a map label centered on the
    atom (hex center, hexside midpoint or vertex); the feature `label` keeps its old behavior.
- **Editor** (`editFeatureAt`): passes `atomLabels` through `serialize`, so clicks keep the
  labels of untouched atoms and drop that of a removed atom.

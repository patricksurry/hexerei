## Data Model

### Document Envelope

The top-level structure of a HexMap document.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `hexmap` | string | YES | Format version. MUST be `"1.0"` for this spec. |
| `metadata` | object | no | Descriptive metadata (see [Metadata](#metadata) below). |
| `layout` | object | YES | Grid geometry and coordinates (see [Layout Geometry](#layout-geometry) below). |
| `terrain` | object | no | Terrain type definitions (see [Terrain Vocabulary](#terrain-vocabulary) below). |
| `features` | array | no | Map content (see [Features](#features) below). |
| `extensions` | object | no | Reserved for extensions. |

### Metadata

The `metadata` object carries descriptive information about the map.
All fields are OPTIONAL.

<{{snippets/metadata.yaml}}

| Field | Type | Description |
|-------|------|-------------|
| `id` | string | Machine-readable identifier. SHOULD be lowercase with hyphens. |
| `version` | string | Version of this map definition (for errata, revisions). |
| `title` | string | Human-readable name. |
| `description` | string | Longer description. |
| `designer` | string | Map or game designer. |
| `publisher` | string | Publisher name. |
| `date` | string | Publication date or year. |
| `source` | object | Provenance information. |

The `version` field tracks revisions of the map data itself (not the
format version, which is in the top-level `hexmap` field). Use semantic
versioning or simple incrementing numbers.

Implementations MUST preserve unrecognized fields in `metadata` and pass
them through unchanged.

### Layout Geometry

The `layout` object defines the hex layout's visual arrangement and logical extent.
It is REQUIRED.

<{{snippets/layout.yaml}}

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `orientation` | string | YES | The grid orientation and stagger parity. |
| `all` | string | YES | HexPath defining the valid hexes in the map. |
| `label` | string | no | Label pattern (e.g., `"XXYY"`). Default: `"auto"`. |
| `origin` | string | no | Visual corner where numbers start. Default: `"top-left"`. |
| `georeference` | object | no | Geographic scale and anchoring. See below. |

#### layout.all (The Map Extent)

The `all` field defines the map's physical extent using the HexPath DSL. 
This mandatory field determines which hexes exist in the coordinate space.
Any hex not included in this collection is considered "off-map" and cannot
contain features.

The identifier **`@all`** (see [Default values and the @all identifier](#default-values-and-the-all-identifier) below) always resolves to this full collection of hexes.

Implementations MUST calculate the logical bounding box of the map by
analyzing the set of hexes defined here. 

For standard rectangular maps, the boundary is defined by the four corner
hexes and the fill operator (`!`):
*   `"0101 1001 1010 0110 !"` (10x10 rectangle)

For irregular maps (e.g., staggering offsets on the bottom edge), 
the default tie-breaking rule can be flipped to control which hexes
are included, or the author can define more intermediate hexes explicitly:
*   `"A1 A10 >N K10 K1 !"` (opposite stagger on bottom edge)

#### orientation

The orientation name describes the position of the **origin hex** (top-left
corner of the map) relative to its immediate neighbor in the stagger
direction. For flat-top grids the stagger is column-wise; for pointy-top
grids it is row-wise.

```
flat-down (Odd-Q):             flat-up (Even-Q):

      [2,1]     [4,1]          [1,1]     [3,1]     [5,1]
[1,1]     [3,1]     [5,1]            [2,1]     [4,1]
      [2,2]     [4,2]          [1,2]     [3,2]     [5,2]
[1,2]     [3,2]     [5,2]            [2,2]     [4,2]

origin [1,1] is BELOW [2,1]    origin [1,1] is ABOVE [2,1]


pointy-right (Odd-R):          pointy-left (Even-R):

[1,1] [2,1] [3,1]                 [1,1] [2,1] [3,1]
   [1,2] [2,2] [3,2]           [1,2] [2,2] [3,2]
[1,3] [2,3] [3,3]                 [1,3] [2,3] [3,3]
   [1,4] [2,4] [3,4]           [1,4] [2,4] [3,4]

origin [1,1] shifted RIGHT     origin [1,1] shifted LEFT
  relative to [1,2]              relative to [1,2]
```

| Orientation | Hex top | Stagger | Red Blob equiv. |
|-------------|---------|---------|-----------------|
| `flat-down`    | Flat    | Odd columns down  | Odd-Q  |
| `flat-up`      | Flat    | Odd columns up    | Even-Q |
| `pointy-right` | Pointy  | Odd rows right    | Odd-R  |
| `pointy-left`  | Pointy  | Odd rows left     | Even-R |

"Odd" columns/rows are those whose numeric index is odd. The orientation
also determines the base sign of the path bias for HexPath shortest paths
(see Section 7).

#### georeference (geographic anchoring and scale)

The optional `georeference` object provides physical scale and anchors the hex
layout to real-world geography.

| Field | Type | Description |
|-------|------|-------------|
| `scale` | number | Meters across a hex (center to center of opposite edges). |
| `anchor` | object | `{ lat: number, lng: number }` of a reference hex center. |
| `anchor_hex` | string | Which hex the anchor refers to. Default: first hex. |
| `bearing` | number | The clockwise angle between 'up/top' on the map and real-world North. Default: 0. |
| `projection` | string | Map projection identifier. Default: `"mercator"`. |

Only `scale` is needed for maps that specify physical size without geographic
positioning. The full combination of anchor, scale, bearing, and projection
defines the hex-to-geography mapping for real-world overlay.

### Coordinate Systems

The HexMap format uses two coordinate representations:

1. **User coordinates** (strings): Human-readable labels like `"0304"` or
   `"C4"`. These appear in the file as hex identifiers in features, edges,
   paths, etc. They MUST be unique within a map.

2. **Cube coordinates** (q, r, s integers): The canonical mathematical
   representation where q + r + s = 0. Implementations SHOULD use cube
   coordinates internally for hex math (distance, neighbors, rings, line
   drawing). Cube coordinates do not appear in the file.

The mapping between user coordinates and cube coordinates is determined
by the layout geometry (`orientation`, `label`, `origin`).

#### User coordinate labeling

The `label` and `origin` fields define how human-readable coordinates
map to numeric layout indices.

**Label patterns** use `X` for column digits, `Y` for row digits, and
`A` for column letters. The number of repeated characters indicates
zero-padded width. Any other characters are literal punctuation.

| Pattern | Example | Description |
|---------|---------|-------------|
| `XXYY` | `"0304"` | 2-digit column + 2-digit row (most common). |
| `XXXYY` | `"00304"` | 3-digit column + 2-digit row. |
| `AYY` | `"C04"` | Letter column + 2-digit row. |
| `AY` | `"C4"` | Letter column + unpadded row. |
| `(X,Y)` | `"(3,4)"` | Parenthesized, comma-separated. |
| `XX.YY` | `"03.04"` | Dot-separated. |
| `auto` | — | **(Default)** Inferred from the first coordinate in `layout.all`. |

Note that `auto` mode must resolve `XXYY` as column/row (i.e., X, Y), but with ambiguous coordinates, it is RECOMMENDED to specify an explicit label pattern.

The numbers parsed from the labels are used as **literal numeric indices** 
for the geometric conversions in [Section 7 (Hex Geometry Reference)](#hex-geometry-reference). There is no implicit 
translation; if a map uses labels `1010` through `2020`, the internal 
column and row indices for those hexes are `10` through `20`.

**Origin** specifies the visual corner where coordinate numbering begins:

| Value | Column numbers increase | Row numbers increase |
|-------|------------------------|---------------------|
| `"top-left"` (default) | left to right | top to bottom |
| `"bottom-left"` | left to right | bottom to top |
| `"top-right"` | right to left | top to bottom |
| `"bottom-right"` | right to left | bottom to top |

Most wargames use `"top-left"` (XXYY with 01,01 in the upper-left).

### Terrain Vocabulary

The `terrain` object defines all terrain types used on this map, organized
by the geometry they apply to: hexes, edges, or vertices.

<{{snippets/terrain.yaml}}

#### Terrain type definition object

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `name` | string | no | Human-readable display name. |
| `kind` | string | no | The kind of spatial entity: `"area"`, `"path"` or `"point"` (see below). Default: `"area"`. |
| `modifier` | boolean | no | If `true`, this terrain stacks on top of other terrain instead of replacing the earlier terrain of the same kind (see below). Default: `false` for `area`, `true` for `path` and `point`. |
| `path` | boolean | no | **Deprecated**; equivalent to `kind: path`. Readers SHOULD also accept the legacy `properties: { path: true }`. |
| `onesided` | boolean | no | Edge types only. Feature is asymmetric (e.g., cliff). |
| `style` | object | no | Display hints (color, pattern, etc). |
| `properties` | object | no | Arbitrary game-specific metadata. |

#### Terrain kinds

The `kind` says *what kind of spatial entity* a terrain is; how it is drawn
is up to the renderer.

| Kind | Meaning | Examples |
|------|---------|----------|
| `area` | Fills the hex and merges with the same terrain in neighboring hexes. | `clear`, `forest`, `swamp`, `water`, `mountain`, `fortification` |
| `path` | Connects consecutive hexes of a feature as a linear route. | `road`, `railroad`, a river traced hex by hex |
| `point` | A point of interest located within a hex. | `city`, `major_city`, `oil_field`, `german_setup` |

```yaml
terrain:
  hex:
    forest: { name: Woods }                       # kind: area, modifier: false
    fortification: { modifier: true }             # an area overlaid on the base terrain
    railroad: { kind: path }                      # modifier: true by default
    oil_field: { kind: point }                    # modifier: true by default
```

#### Modifier semantics

Features apply in order. Within each kind (`area`, `path`, `point`):

- A terrain with `modifier: false` is **mutually exclusive within its kind**:
  it replaces the earlier `modifier: false` terrain of the same kind in that
  hex (last one wins), without removing terrain of other kinds or any
  stacked modifiers.
- A terrain with `modifier: true` **stacks** alongside everything else.

So a hex can hold one base area (`clear`, then `forest` replacing it), a
`fortification` area overlay, a `railroad`, and both a `city` and a
`german_setup` badge. With the defaults, authors rarely need to write
`modifier` at all.


#### Default values and the @all identifier

The HexMap format applies a minimal default state to the map extent:
no terrain, 0 elevation, and no tags or properties.

The reserved identifier **`@all`** always resolves to the full collection
of hexes defined in `layout.all`. 

To set global defaults (e.g., "the whole map is clear terrain"), designers 
should use a **Base Feature** as the first entry in the `features` list:

```yaml
features:
  # Base Layer: everything is clear terrain
  - at: "@all"
    terrain: clear
```

### Features

The `features` list is the heart of the document. It is an ordered list
of feature entries, each associating a **Geometry Collection** (a set of
hexes, edges, or vertices) with terrain and properties.

Each feature entry MUST specify a **Selector** (defining the geometry)
and MAY specify **Attributes** (properties to apply).

#### Geometry Selector

A feature defines its target geometry using the `at` key. The value is a
**HexPath** string (see [HexPath DSL](#hexpath-dsl) in Section 6).

| Key | Collection Type | Description |
|-----|-----------------|-------------|
| `at` | `Collection` | Set of hexes, edges, or vertices. |

The geometry type (Hex, Edge, or Vertex) is inferred from the first absolute
atom in the HexPath string. All atoms in a single expression MUST resolve
to the same type. Any subtraction or complex set logic is handled within the
HexPath string using the `+` and `-` operators (see [Connectivity and Operators](#connectivity--operators) in Section 6).

#### Feature attributes

All attribute fields are OPTIONAL.

| Field | Type | Description |
|-------|------|-------------|
| `terrain` | string | One or more space-separated terrain types. |
| `side` | string | For edge features: `"left"`, `"right"`, `"both"`, `"in"`, or `"out"`. |
| `elevation` | integer | Elevation level. |
| `label` | string | Display name or label text. |
| `id` | string | Unique identifier for this feature (for cross-referencing). |
| `tags` | string | One or more space-separated semantic tags (e.g., `"victory supply"`). |
| `properties` | object | Arbitrary key-value data. |

#### Feature ordering and precedence

Features are applied in document order. When multiple features affect
the same hex, edge, or vertex, **later entries override earlier ones**
for scalar attributes (`elevation`, `label`). 

For **terrain** and **tags** (space-separated strings), the engine calculates
the effective value by concatenating later strings with earlier ones. 
For terrain, the last defined "base" type in the final string determines the
primary rendering and mechanics.

Object attributes (`properties`) are merged with later keys overriding.

This enables a layered authoring style: set broad defaults first, then
override specific areas:

```yaml
features:
  # Base terrain: everything is forest (reference to layout.all)
  - at: "@all"
    terrain: forest

  # Override: a forest clearing
  - at: "0403"
    terrain: clear
    label: "Waldstadt"
```

#### Hex features

```yaml
features:
  - id: moscow
    at: "0507"
    terrain: major_city
    label: "Moscow"
    elevation: 1
    tags: "victory"
    properties:
      victory_points: 3

  - at: "0302, 0303, 0402" # Three specific hexes
    terrain: "forest"
```

#### Edge features

Edges are referenced using the HexPath notation `hex/direction` or `hex@hour`. 
For path-like features, the `-` operator defines a connected sequence.

```yaml
features:
  - at: "0304/N - 0304/NE - 0404/N" # A path of three edges
    terrain: river

  - at: "0503/SE"
    terrain: cliff
    side: left    # Relative to the edge viewed clockwise from 0503
```

The `side` attribute is used for asymmetric features (`onesided: true` in 
terrain definition). For single edges, `left` and `right` are relative to the 
edge viewed in a **clockwise direction** from the hex it is addressed from. 
For paths of edges, `left` and `right` use the **right-hand rule** relative 
to the direction of travel along the path. `in` and `out` are used for 
closed loops (Regions).

#### Vertex features

Vertices are referenced using the HexPath notation `hex.direction` or `hex@hour`:

```yaml
features:
  - at: "0503.NE"
    terrain: tower
```

#### Regions

A region is simply a feature with an `id` and an `at` collection. Other
features can refer to this region by ID using the `@` prefix in a HexPath.

```yaml
features:
  - id: soviet-fortifications
    at: "0805 - 1105" # Path from 0805 to 1105
    tags: "fortified"
    label: "Soviet Fortification Line"

  - id: german-entry-west
    at: "0101 + 0105" # Two hexes (top-left and bottom-left of entry)
    tags: "entry"
    label: "German Entry Area"
```

#### Recommended tags

Tags are freeform strings. The following are RECOMMENDED for conventional
use:

| Tag | Meaning |
|-----|---------|
| `victory` | Victory hex / objective. |
| `fortified` | Fortification or prepared defense. |
| `supply` | Supply source. |
| `entry` | Map entry hex for reinforcements. |
| `exit` | Map exit hex. |

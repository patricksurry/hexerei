# New map from a scan

**Status:** Notes, agreed in outline. To be designed after
[label CSS](../../renderer/docs/label-css-design.md).

1. **New from Image…** shows the scan. Click the top-left hex and give its label, then the bottom-right.
2. The labels give the numbering, scale and position. The grid is drawn over the scan.
3. Flat or pointy is the choice that leaves the scan least rotated: the wrong one is 5-10° off. The
   stagger is a best guess, corrected by picking from four small pictures, since the wrong one is only
   about 1° off on a large map, and no different if both hexes are in columns of the same parity.

To settle in the design:

- **Edges.** The two hexes say how the grid lies, not where it ends. Even on a rectangular map the
  zigzag may be in or out on two edges, and the clicked hexes may not be the outermost. So each edge
  needs a way to take in or leave out a row, column or half row after the grid is drawn.
- **Irregular maps.** Some, such as Arnhem, have corners cut off, unplayable or hidden. Hexes need to be
  added to and removed from `layout.all` by clicking.
- **`origin`.** Maps numbered from the bottom or the right need it. The format has it; the code ignores
  it. Which corner it is follows from whether the labels grow rightward and downward.

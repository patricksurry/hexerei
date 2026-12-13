- [ ] check RFC re sided - five values seems bad: the RFC defines side as having 5 values: "left", "right", "both", "in", "out"

- [ ] map creation/modification issues
  - Lossless HexPath ↔ cube coord round-trip (future standalone exercise)       
  - Rewriting at expressions when label format changes on existing map
  - Label formats beyond XXYY, XX.YY, AYY  
  - cleaner way to specify @all rectangle, e.g. X*Y~ ?

- [ ] rfc/docs/plans/2026-03-22-review.md
    - terrain type modifier bool vs enum
    - feature   side?: 'both' | 'in' | 'out' | 'left' | 'right';  // Edge features only

- [ ] verify README/docs for each module

- [ ] phase 3/4 of sandtable visual identity

- [ ] renderer (svg) is currently orphaned/rusty

- [ ] review package structure and naming hexmap vs hexerei?

- [x] set up airbnb eslint config with 'prettier', automated typing checks?


- [x] rfc folder cleanup - switch to Makefile: 
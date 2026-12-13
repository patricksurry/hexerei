
Terrain feedback

- [ ] clear terrain color should be offwhite

- [ ] road hex type in the palette should have path=true

- [ ] 'path' should be a checkbox in the terrain type editor

- [ ] path-like terrain types should show in hex terrain palette as a path in an empty hex
      (non-modifier path-type should have a filled background)

- [ ] non-path modifier terrain type should render as a colored badge (dot?) in a empty hex
     so we can see terrain beneath.  maybe badge location should be configurable so we could have 
     more than one modifier, e.g. town + setup

- [ ] 'add terrain' should enter edit mode automatically after creating the new type

- [ ] general rule: edit widgets (like terrain) should have labels left aligned, then edit fields left aligned

- [ ] hex color field in color chip should be editable (or click chip for color palette as now)


General UX feedback

- [ ] shortcut/command palette menu has transparent background, hard to read.

- [ ] 'export yaml' should just be save, we don't need json option here. 

- [ ] 'save' should prompt for name if haven't set 'New Map'

- [ ] bottom bar shows pos as p/q/r but not helpful except for debugging.  instead show current selected geometry in normal hexpath notation?

- [ ] zoom percentage in bottom bar should be clickable with standard zoom levels; also need a 'home' button to reset zoom/translate

- [ ] maybe 'New Map' (title) in bottom bar should be editable


Feature editing:

(think through the use case of removing a hex that was incorrectly added to a feature)

- [ ] clicking a hex that's part of the feature selects the whole path, not clear which individual hex you're on. 
  fixing bottom coordinate would help, maybe highlighting first matching atom in hexpath? 

- [ ] if i select an existing feature and edit hexpath in top bar, pressing enter creates a new feature rather than editing the existing one.   I assumed it was like editing the 'at' field (which is almost impossible since it overflows after a few values)

- [ ] 'DuplicateDelete' in the feature inspector looks like a weird label rather than two buttons which I guess it is.  feels like we're missing a standard UI pattern, are we doing inconsistent one-off ux all over??

- [ ] while defining a feature, clicking the same hex multiple times keeps adding duplicates to hexpath.  hexpath singletons should be unique (don't re-add if already present). the same hex atom can occur multiple times as part of segments, e.g. closed loop has same atom at start/end

- [ ] re the delete use case, would be handy to have a modifier click that removes a singleton.


Defer:

- [ ] first col/row is not part of the RFC.  need to brainstorm how @all vs row x col + first should actually work,
and how it interacts with orientation.  is orientation w.r.t. odd/even cube coords?  or wrt min(row/col) inferred from @all?  how should we do rectangle shortcut?   also first col/row interaction with orientation is slightly odd


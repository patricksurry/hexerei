import { Menu, MenuItem } from './menu';

/** Commands that change the map's YAML as a whole. */
export function EditMenu(props: {
  /** False while the YAML does not make a map. */
  editable: boolean;
  onSimplifyPaths: () => void;
}) {
  return (
    <Menu label="Edit">
      <MenuItem
        label="Simplify Paths"
        disabled={!props.editable}
        onSelect={props.onSimplifyPaths}
      />
    </Menu>
  );
}

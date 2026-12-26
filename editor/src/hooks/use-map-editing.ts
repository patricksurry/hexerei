import type { MapModel } from '@hexmap/canvas';
import type { GeometryType } from '@hexmap/core';
import type { Point, RenderGraph } from '@hexmap/renderer';
import { useMemo, useState } from 'react';
import { atLineOfFeature, type FeatureLineRange, featureAtLine } from '../lib/diagnostics';
import { atomAtPoint, featureGeometry, type MapPick, pickAt } from '../lib/map-geometry';
import {
  type AtomEditMode,
  appendFeatureStub,
  applyEdit,
  atomText,
  editFeatureAt,
  geometryOfPath,
  hexPathFor,
} from '../lib/yaml-mutations';

const GEOMETRY_NAMES: Record<GeometryType, string> = {
  hex: 'Hex',
  edge: 'Hexside',
  vertex: 'Vertex',
};

export interface MapEditingInput {
  yaml: string;
  setYaml: (yaml: string) => void;
  /** The last map that loaded, which may lag behind the YAML. */
  model: MapModel | null;
  graph: RenderGraph | null;
  featureLineRanges: FeatureLineRange[];
  setMessage: (message: string | undefined) => void;
}

/**
 * The selected feature and the map's direct manipulation of it: plain clicks select (cycling
 * through the features at the same spot), Cmd/Ctrl-click adds or toggles an atom or starts a new
 * feature, Shift-click extends a path, Alt-click removes. All edits go through the YAML.
 */
export function useMapEditing(input: MapEditingInput) {
  const { yaml, setYaml, model, graph, featureLineRanges, setMessage } = input;
  const [cursorLine, setCursorLine] = useState(1);
  const [jumpTo, setJumpTo] = useState<{ line: number; atEnd?: boolean }>();
  const [hoverPoint, setHoverPoint] = useState<Point>();
  /** Set by Escape or a click on nothing; moving the YAML cursor selects again. */
  const [deselected, setDeselected] = useState(false);
  const [pick, setPick] = useState<MapPick>();
  const hexPath = useMemo(() => model && hexPathFor(model), [model]);
  const selected = deselected ? undefined : featureAtLine(featureLineRanges, cursorLine);

  const clearSelection = () => {
    setDeselected(true);
    setPick(undefined);
  };

  const jumpToFeature = (index: number) => {
    const line = atLineOfFeature(featureLineRanges, index);
    if (line !== undefined) setJumpTo({ line });
  };

  /** Adds a feature at the end of the list and puts the cursor on its blank terrain. */
  const startFeature = (at: string) => {
    const stub = appendFeatureStub(yaml, at);
    setYaml(applyEdit(yaml, stub.edit));
    setPick(undefined);
    setMessage(undefined);
    setJumpTo({ line: stub.terrainLine, atEnd: true });
  };

  const onSelectClick = (world: Point) => {
    if (!(model && graph)) return;
    const next = pickAt(model, graph, world, pick);
    if (!next || next.features.length === 0) {
      clearSelection();
      return;
    }
    setPick(next);
    jumpToFeature(next.features[next.position]);
  };

  /** With no feature selected, Cmd/Ctrl-click starts one at the clicked atom. */
  const onStartClick = (world: Point, mode: AtomEditMode) => {
    if (!(model && graph && hexPath)) return;
    const atom = mode === 'toggle' ? atomAtPoint(model, graph, world) : undefined;
    if (atom) startFeature(atomText(hexPath, atom));
    else if (mode !== 'toggle') setMessage('Select a feature first, or Cmd+click to start one');
  };

  /** Edits the selected feature; clicks snap to its own geometry, once it has one. */
  const onEditClick = (world: Point, mode: AtomEditMode, index: number) => {
    if (!(model && graph && hexPath)) return;
    const atom = atomAtPoint(model, graph, world, featureGeometry(model.features[index]));
    if (!atom) return;
    const result = editFeatureAt(yaml, hexPath, index, atom, mode);
    if (result.ok) setYaml(applyEdit(yaml, result.edit));
    setMessage(result.ok ? undefined : result.reason);
  };

  const hoverAtom =
    hoverPoint && model && graph ? atomAtPoint(model, graph, hoverPoint) : undefined;

  return {
    selected,
    pick,
    jumpTo,
    /** The address of the hex, hexside or vertex under the pointer, e.g. "Hexside 0303/N". */
    hover:
      hoverAtom && hexPath
        ? `${GEOMETRY_NAMES[hoverAtom.geometry]} ${atomText(hexPath, hoverAtom)}`
        : undefined,
    setHoverPoint,
    clearSelection,
    startFeature,
    onCursorLine: (line: number) => {
      setCursorLine(line);
      setDeselected(false);
    },
    onMapClick: (world: Point, mode: AtomEditMode | undefined) => {
      if (!mode) onSelectClick(world);
      else if (selected === undefined) onStartClick(world, mode);
      else onEditClick(world, mode, selected);
    },
    /** Chooses another of the features of the last pick. */
    choose: (position: number) => {
      if (!pick) return;
      setPick({ ...pick, position });
      jumpToFeature(pick.features[position]);
    },
    nameOf: (index: number) => {
      const feature = model?.features[index];
      return feature?.terrain || feature?.label || `feature #${index}`;
    },
    geometryOf: (at: string) => (hexPath ? geometryOfPath(hexPath, at) : undefined),
  };
}

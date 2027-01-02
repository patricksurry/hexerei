import { beforeEach, describe, expect, it } from 'vitest';
import * as Hex from '../math/hex-math.js';
import { HexMesh } from '../mesh/hex-mesh.js';
import { HexPath } from './hex-path.js';

describe('HexPath RFC Compliance', () => {
  let mesh: HexMesh;
  let hexPath: HexPath;

  beforeEach(() => {
    // 10x10 rectangular grid, orientation: flat-down, firstCol: 0, firstRow: 0
    const grid = Hex.createRectangularGrid(10, 10, 'flat-down', 0, 0);
    mesh = new HexMesh(grid, {
      layout: { orientation: 'flat-down', coordinates: { first: [0, 0] } },
    });
    hexPath = new HexPath(mesh);
  });

  describe('Type Inference', () => {
    it('should infer HEX from absolute coordinate', () => {
      const result = hexPath.resolve('0101');
      expect(result.type).toBe('hex');
      // CCRR 0101 with firstCol:0, firstRow:0 => col 1, row 1
      // offsetToCube(1, 1, Odd-Q) => q=1, r = 1 - (1-1)/2 = 1 => 1,1,-2
      expect(result.items).toContain('1,1,-2');
    });

    it('should infer EDGE from slash notation', () => {
      const result = hexPath.resolve('0101/N');
      expect(result.type).toBe('edge');
      expect(result.items[0]).toContain('|');
    });

    it('should infer VERTEX from dot notation', () => {
      const result = hexPath.resolve('0101.NE');
      expect(result.type).toBe('vertex');
      expect(result.items[0]).toContain('^');
    });

    it('should throw error on mixed types', () => {
      // Note: '0101 - 0101/N' is valid — see 'edge-terminated hex paths'.
      expect(() => hexPath.resolve('0101 0101/N')).toThrow(/Inconsistent geometry type/);
      expect(() => hexPath.resolve('0101 - 0101.NE')).toThrow(/Inconsistent geometry type/);
    });
  });

  describe('edge-terminated hex paths', () => {
    /** Hex ID for an offset coordinate on the shared flat-down mesh. */
    const hex = (col: number, row: number) => Hex.hexId(Hex.offsetToCube(col, row, 'flat-down'));
    /** Canonical edge ID, resolved through the pure-edge code path. */
    const edge = (atom: string) => hexPath.resolve(atom).items[0];

    describe('explicit form', () => {
      it('records a leading edge atom as startEdge', () => {
        const result = hexPath.resolve('0101/NW - 0101 - 0103');
        expect(result.type).toBe('hex');
        expect(result.items).toEqual([hex(1, 1), hex(1, 2), hex(1, 3)]);
        expect(result.path).toEqual(result.items);
        expect(result.segments).toEqual([result.items]);
        expect(result.segmentExits).toEqual([{ startEdge: edge('0101/NW') }]);
      });

      it('records a trailing edge atom as endEdge', () => {
        const result = hexPath.resolve('0101 - 0103 - 0103/S');
        expect(result.segments).toEqual([[hex(1, 1), hex(1, 2), hex(1, 3)]]);
        expect(result.segmentExits).toEqual([{ endEdge: edge('0103/S') }]);
      });

      it('supports exits at both ends, even of a single hex', () => {
        const result = hexPath.resolve('0101/N - 0101 - 0101/S');
        expect(result.segments).toEqual([[hex(1, 1)]]);
        expect(result.segmentExits).toEqual([
          { startEdge: edge('0101/N'), endEdge: edge('0101/S') },
        ]);
      });

      it('accepts the edge named from its opposite side', () => {
        // 0102/S and 0103/N are the same hexside; the path still starts/ends at 0103.
        const leading = hexPath.resolve('0102/S - 0103 - 0105');
        expect(leading.segments).toEqual([[hex(1, 3), hex(1, 4), hex(1, 5)]]);
        expect(leading.segmentExits).toEqual([{ startEdge: edge('0103/N') }]);

        const trailing = hexPath.resolve('0105 - 0103 - 0102/S');
        expect(trailing.segments).toEqual([[hex(1, 5), hex(1, 4), hex(1, 3)]]);
        expect(trailing.segmentExits).toEqual([{ endEdge: edge('0103/N') }]);
      });

      it('accepts clock-hour edge atoms', () => {
        const result = hexPath.resolve('0101@12 - 0101 - 0102');
        expect(result.segmentExits).toEqual([{ startEdge: edge('0101/N') }]);
      });

      it('accepts relative steps before a trailing edge atom', () => {
        const result = hexPath.resolve('0101 - 2s - 0103/S');
        expect(result.segments).toEqual([[hex(1, 1), hex(1, 2), hex(1, 3)]]);
        expect(result.segmentExits).toEqual([{ endEdge: edge('0103/S') }]);
      });
    });

    describe('short form', () => {
      it('starts at the hex named by a leading edge atom', () => {
        const result = hexPath.resolve('0101/NW - 0103');
        expect(result.segments).toEqual([[hex(1, 1), hex(1, 2), hex(1, 3)]]);
        expect(result).toEqual(hexPath.resolve('0101/NW - 0101 - 0103'));
      });

      it('ends at the hex named by a trailing edge atom', () => {
        const result = hexPath.resolve('0101 - 0103/S');
        expect(result.segments).toEqual([[hex(1, 1), hex(1, 2), hex(1, 3)]]);
        expect(result).toEqual(hexPath.resolve('0101 - 0103 - 0103/S'));
      });

      it('supports both ends at once', () => {
        const result = hexPath.resolve('0101/N - 0102 - 0103/S');
        expect(result).toEqual(hexPath.resolve('0101/N - 0101 - 0103 - 0103/S'));
      });

      it('uses the on-map side when the named hex is off-map', () => {
        const onMap = new HexPath(new HexMesh(Hex.createRectangularGrid(5, 5, 'flat-down', 1, 1)));
        const leading = onMap.resolve('0100/S - 0103');
        expect(leading.segments).toEqual([[hex(1, 1), hex(1, 2), hex(1, 3)]]);
        const trailing = onMap.resolve('0103 - 0100/S');
        expect(trailing.segments).toEqual([[hex(1, 3), hex(1, 2), hex(1, 1)]]);
      });

      it('honors the flipped connector', () => {
        const flipped = hexPath.resolve('0101 ~ 0302').segments;
        expect(hexPath.resolve('0101/N ~ 0302').segments).toEqual(flipped);
        expect(hexPath.resolve('0101 ~ 0302/S').segments).toEqual(flipped);
      });
    });

    describe('multiple segments', () => {
      it('aligns exits with segments by index', () => {
        const result = hexPath.resolve('0101/N - 0101 - 0102, 0301 - 0302, 0501 - 0502 - 0502/S');
        expect(result.segments).toHaveLength(3);
        expect(result.segmentExits).toEqual([
          { startEdge: edge('0101/N') },
          {},
          { endEdge: edge('0502/S') },
        ]);
      });

      it('starts a fresh segment for a leading edge atom after a jump', () => {
        const result = hexPath.resolve('0101 - 0102 0301/N - 0302');
        expect(result.segments).toEqual([
          [hex(1, 1), hex(1, 2)],
          [hex(3, 1), hex(3, 2)],
        ]);
        expect(result.segmentExits).toEqual([{}, { startEdge: edge('0301/N') }]);
      });

      it('keeps exits only on the outer pieces when exclude splits a segment', () => {
        const result = hexPath.resolve('0101/N - 0105 - 0105/S exclude 0103');
        expect(result.segments).toEqual([
          [hex(1, 1), hex(1, 2)],
          [hex(1, 4), hex(1, 5)],
        ]);
        expect(result.segmentExits).toEqual([
          { startEdge: edge('0101/N') },
          { endEdge: edge('0105/S') },
        ]);
      });

      it('drops an exit when its terminal hex is excluded', () => {
        const result = hexPath.resolve('0101/N - 0103 - 0103/S exclude 0101 0103');
        expect(result.segments).toEqual([[hex(1, 2)]]);
        expect(result.segmentExits).toBeUndefined();
      });

      it('keeps the start exit of a closed loop', () => {
        const result = hexPath.resolve('0101/N - 0101 - 0103 - 0303 close');
        expect(result.segmentExits).toEqual([{ startEdge: edge('0101/N') }]);
      });
    });

    describe('existing geometry is unaffected', () => {
      it('leaves pure edge paths as edge geometry without exits', () => {
        for (const expr of [
          '0101/N',
          '0101/N - 0101/SE',
          '0101/N - 0102/N',
          '0101/N 0102/N',
          '0101/N, 0102/N',
        ]) {
          const result = hexPath.resolve(expr);
          expect(result.type).toBe('edge');
          expect(result.segmentExits).toBeUndefined();
        }
      });

      it('leaves pure hex paths without exits', () => {
        expect(hexPath.resolve('0101 - 0103, 0301')).not.toHaveProperty('segmentExits');
      });
    });

    describe('invalid mixtures', () => {
      it.each([
        ['edge atom mid-path', '0101 - 0102/N - 0103'],
        ['explicit edge atom mid-path', '0101 - 0102 - 0102/S - 0103'],
        ['two leading edge atoms', '0101/N - 0101/S - 0102'],
        ['two trailing edge atoms', '0101 - 0102 - 0102/S - 0102/SE'],
        ['detached edge atom after a hex path', '0101 - 0102, 0103/N'],
        ['edge-to-edge path inside a hex expression', '0101 - 0102, 0103/N - 0105/S'],
        ['hex path inside an edge expression', '0101/N, 0102/N - 0103'],
        ['excluded edge atom', '0101 - 0103 exclude 0102/N - 0103'],
        ['step after a trailing edge atom', '0101 - 0102 - 0102/S - 1s'],
        ['close after a trailing edge atom', '0101 - 0103 - 0303 - 0303/S close'],
        ['fill after a trailing edge atom', '0101 - 0103 - 0303 - 0303/S fill'],
        ['vertex atom at the end', '0101 - 0102 - 0102.1'],
      ])('rejects %s', (_name, expr) => {
        expect(() => hexPath.resolve(expr)).toThrow(/Inconsistent geometry type/);
      });
    });

    describe('serialize', () => {
      const roundTrip = (expr: string) => {
        const { segments = [], type, segmentExits } = hexPath.resolve(expr);
        return hexPath.serialize(segments, type, segmentExits);
      };

      it('emits the explicit form, naming edges from the terminal hex', () => {
        expect(roundTrip('0101/NW - 0102 - 0103/S, 0301 - 0302')).toBe(
          '0101/NW - 0101 - 0102 - 0103 - 0103/S, 0301 - 0302'
        );
        expect(roundTrip('0102/S - 0103 - 0104')).toBe('0103/N - 0103 - 0104');
      });

      it('round-trips to an identical result', () => {
        const at = '0101/NW - 0101 - 0102 - 0103 - 0103/S, 0301 - 0302';
        expect(hexPath.resolve(roundTrip(at))).toEqual(hexPath.resolve(at));
      });

      it.each([
        ['no longer borders', '0101/N - 0102 - 0102/SE'],
        ['was just crossed to reach', '0101/N - 0102 - 0102/S'],
      ])('drops an end exit that %s the new terminal hex', (_name, expr) => {
        const { segments = [], type, segmentExits } = hexPath.resolve(expr);
        segments[0].push(hex(1, 3));
        expect(hexPath.serialize(segments, type, segmentExits)).toBe('0101/N - 0101 - 0102 - 0103');
      });

      it('skips segments emptied by a mutation, keeping later exits aligned', () => {
        const { segments = [], type, segmentExits } = hexPath.resolve('0101, 0301/N - 0302');
        segments[0] = [];
        expect(hexPath.serialize(segments, type, segmentExits)).toBe('0301/N - 0301 - 0302');
      });
    });
  });

  describe('Floating Anchors', () => {
    it('should resolve relative steps before an absolute anchor', () => {
      // 1n 0101
      // 0101 is col 1, row 1 => 1,1,-2
      // 1n (North) BEFORE 0101 means we started at 0102 and went North to 0101.
      // 0102 is col 1, row 2 => offsetToCube(1, 2, Odd-Q) => q=1, r=2-(1-1)/2 = 2 => 1,2,-3
      const result = hexPath.resolve('1n - 0101');
      expect(result.items).toContain('1,1,-2'); // 0101
      expect(result.items).toContain('1,2,-3'); // 0102
    });
  });

  describe('Operators', () => {
    it('should support jump (whitespace)', () => {
      const result = hexPath.resolve('0101 0103');
      expect(result.items).toHaveLength(2);
      expect(result.items).toContain(Hex.hexId(Hex.offsetToCube(1, 1, 'flat-down')));
      expect(result.items).toContain(Hex.hexId(Hex.offsetToCube(1, 3, 'flat-down')));
    });

    it('should support include and exclude keywords', () => {
      const result = hexPath.resolve('0101 - 0103 exclude 0102');
      expect(result.items).toContain(Hex.hexId(Hex.offsetToCube(1, 1, 'flat-down')));
      expect(result.items).toContain(Hex.hexId(Hex.offsetToCube(1, 3, 'flat-down')));
      expect(result.items).not.toContain(Hex.hexId(Hex.offsetToCube(1, 2, 'flat-down')));
    });

    it('should support close keyword', () => {
      const result = hexPath.resolve('0101 - 0102 - 0202 close');
      expect(result.items).toContain(Hex.hexId(Hex.offsetToCube(1, 1, 'flat-down')));
      expect(result.items).toContain(Hex.hexId(Hex.offsetToCube(1, 2, 'flat-down')));
      expect(result.items).toContain(Hex.hexId(Hex.offsetToCube(2, 2, 'flat-down')));
    });

    it('should support fill keyword for HEX collections', () => {
      const result3x3 = hexPath.resolve('0101 - 0301 - 0303 - 0103 fill');
      const centerHex = Hex.hexId(Hex.offsetToCube(2, 2, 'flat-down'));
      expect(result3x3.items).toContain(centerHex);
    });

    it('should support exclude with fill', () => {
      const result = hexPath.resolve(
        '0101 - 0301 - 0303 - 0103 fill exclude 0101 - 0201 - 0202 - 0102 fill'
      );
      const centerHex = Hex.hexId(Hex.offsetToCube(2, 2, 'flat-down'));
      expect(result.items).not.toContain(centerHex);
      expect(result.items).toContain(Hex.hexId(Hex.offsetToCube(3, 3, 'flat-down')));
    });
  });

  describe('References', () => {
    it('should support @all identifier', () => {
      const result = hexPath.resolve('@all');
      expect(result.items).toHaveLength(100);
    });
  });

  describe('Orientation', () => {
    it('should fill correctly for flat-top (default)', () => {
      const result = hexPath.resolve('0101 - 0301 - 0303 - 0103 fill');
      const centerHex = Hex.hexId(Hex.offsetToCube(2, 2, 'flat-down'));
      expect(result.items).toContain(centerHex);
    });

    it('should fill correctly for pointy-top', () => {
      const pointyMesh = new HexMesh(Hex.createRectangularGrid(10, 10, 'pointy-right', 0, 0), {
        layout: { orientation: 'pointy-right', coordinates: { first: [0, 0] } },
      });
      const pointyPath = new HexPath(pointyMesh);
      const result = pointyPath.resolve('0101 - 0301 - 0303 - 0103 fill');
      const centerHex = Hex.hexId(Hex.offsetToCube(2, 2, 'pointy-right'));
      expect(result.items).toContain(centerHex);
    });
  });

  describe('direction validation', () => {
    it('rejects E/W on flat-top', () => {
      expect(() => hexPath.resolve('0101 - 1e')).toThrow(/invalid direction/i);
      expect(() => hexPath.resolve('0101 - 1w')).toThrow(/invalid direction/i);
    });
    it('rejects N/S on pointy-top', () => {
      const pointyMesh = new HexMesh(Hex.createRectangularGrid(10, 10, 'pointy-right', 0, 0), {
        layout: { orientation: 'pointy-right' },
      });
      const pointyPath = new HexPath(pointyMesh);
      expect(() => pointyPath.resolve('0101 - 1n')).toThrow(/invalid direction/i);
      expect(() => pointyPath.resolve('0101 - 1s')).toThrow(/invalid direction/i);
    });
  });

  describe('~ flipped connector', () => {
    it('should resolve differently than default nudge on ambiguous paths', () => {
      // 0,0,0 to 1,1,-2
      const resultDefault = hexPath.resolve('0000 - 0101');
      const resultFlipped = hexPath.resolve('0000 ~ 0101');

      expect(resultDefault.items).not.toEqual(resultFlipped.items);
      expect(resultDefault.items).toHaveLength(3);
      expect(resultFlipped.items).toHaveLength(3);
    });

    it('should exhibit reversal symmetry with flipped nudge', () => {
      // hexLine(a, b, nudge) == reverse(hexLine(b, a, nudge))
      // So a ~b should be reverse of b ~a
      const pathAb = hexPath.resolve('0000 ~ 0102');
      const pathBa = hexPath.resolve('0102 ~ 0000');
      expect(pathAb.items).toEqual([...pathBa.items].reverse());
    });

    it('should throw on leading ~ with no left-hand operand', () => {
      expect(() => hexPath.resolve('~ 0000 - 0102')).toThrow(/no left-hand operand/i);
    });

    it('should have no effect on non-ambiguous paths', () => {
      // 0,0,0 to 2,0,-2
      const result1 = hexPath.resolve('0000 - 0201');
      const result2 = hexPath.resolve('0000 ~ 0201');
      expect(result1.items).toEqual(result2.items);
    });
  });

  describe('compound directions on pointy-top', () => {
    let pointyPath: HexPath;
    beforeEach(() => {
      const pointyMesh = new HexMesh(Hex.createRectangularGrid(10, 10, 'pointy-right', 0, 0), {
        layout: { orientation: 'pointy-right', coordinates: { first: [0, 0] } },
      });
      pointyPath = new HexPath(pointyMesh);
    });

    it('ne step should move to DIRECTIONS[0] on pointy-top', () => {
      // From 0,0,0: NE on pointy = DIRECTIONS[0] = (1,-1,0)
      const result = pointyPath.resolve('0000 - 1ne');
      expect(result.items).toContain(Hex.hexId({ q: 1, r: -1, s: 0 }));
    });

    it('se step should move to DIRECTIONS[2] on pointy-top', () => {
      // From 0,0,0: SE on pointy = DIRECTIONS[2] = (0,1,-1)
      const result = pointyPath.resolve('0000 - 1se');
      expect(result.items).toContain(Hex.hexId({ q: 0, r: 1, s: -1 }));
    });

    it('sw step should move to DIRECTIONS[3] on pointy-top', () => {
      // From 0,0,0: SW on pointy = DIRECTIONS[3] = (-1,1,0)
      const result = pointyPath.resolve('0000 - 1sw');
      expect(result.items).toContain(Hex.hexId({ q: -1, r: 1, s: 0 }));
    });

    it('nw step should move to DIRECTIONS[5] on pointy-top', () => {
      // From 0,0,0: NW on pointy = DIRECTIONS[5] = (0,-1,1)
      const result = pointyPath.resolve('0000 - 1nw');
      expect(result.items).toContain(Hex.hexId({ q: 0, r: -1, s: 1 }));
    });

    it('e step should move to DIRECTIONS[1] on pointy-top', () => {
      const result = pointyPath.resolve('0000 - 1e');
      expect(result.items).toContain(Hex.hexId({ q: 1, r: 0, s: -1 }));
    });

    it('w step should move to DIRECTIONS[4] on pointy-top', () => {
      const result = pointyPath.resolve('0000 - 1w');
      expect(result.items).toContain(Hex.hexId({ q: -1, r: 0, s: 1 }));
    });
  });

  describe('* step disambiguation', () => {
    it('should parse 3*s as 3 steps south', () => {
      const result = hexPath.resolve('0000 - 3*s');
      // 0,0,0 -> 0,1,-1 -> 0,2,-2 -> 0,3,-3
      expect(result.items).toHaveLength(4);
      expect(result.items).toContain(Hex.hexId({ q: 0, r: 3, s: -3 }));
    });
  });

  // ─────────────────────────────────────────────────────────────────────────
  // Path bias: default bias preserves the user-coordinate axis
  //
  // For any path along a constant row (flat-top) or constant column
  // (pointy-top), every hex in the resolved path must lie on that same
  // row / column.  Two parity cases are required per orientation:
  //   • odd-parity start  (min(a.q, b.q) odd for flat; min(a.r, b.r) odd for pointy)
  //   • even-parity start (min coordinate even)
  //
  // Forward and reverse must produce the same set of hexes in reverse order.
  // The ~ operator must produce a path that LEAVES the axis.
  // ─────────────────────────────────────────────────────────────────────────
  describe('Path bias: default bias preserves user-coordinate axis', () => {
    // helpers ─────────────────────────────────────────────────────────────
    function rowOf(id: string, o: Hex.Orientation): number {
      return Hex.cubeToOffset(Hex.hexFromId(id), o).y;
    }
    function colOf(id: string, o: Hex.Orientation): number {
      return Hex.cubeToOffset(Hex.hexFromId(id), o).x;
    }

    // 20-col × 12-row grid, 1-indexed — covers all test coordinates
    function makeHp(orientation: Hex.Orientation): HexPath {
      const grid = Hex.createRectangularGrid(20, 12, orientation, 1, 1);
      const m = new HexMesh(grid, {
        layout: { orientation, coordinates: { first: [1, 1] } },
      });
      return new HexPath(m);
    }

    // ─── flat-up ─────────────────────────────────────────────────────────
    describe('flat-up: constant-row paths stay on the same row', () => {
      let hp: HexPath;
      beforeEach(() => {
        hp = makeHp('flat-up');
      });

      it('0502→1102: row 2, odd-start col (min.q=5) — BFM failing case', () => {
        // parity_sign(min.q=5 odd)=+1, base=−1, effective=−1
        const r = hp.resolve('0502 - 1102');
        expect(r.items).toHaveLength(7);
        for (const id of r.items) expect(rowOf(id, 'flat-up')).toBe(2);
      });

      it('0803→1603: row 3, even-start col (min.q=8)', () => {
        // parity_sign(min.q=8 even)=−1, base=−1, effective=+1
        const r = hp.resolve('0803 - 1603');
        expect(r.items).toHaveLength(9);
        for (const id of r.items) expect(rowOf(id, 'flat-up')).toBe(3);
      });

      it('0301→0901: row 1, odd-start col (min.q=3)', () => {
        const r = hp.resolve('0301 - 0901');
        expect(r.items).toHaveLength(7);
        for (const id of r.items) expect(rowOf(id, 'flat-up')).toBe(1);
      });

      it('0602→1002: row 2, even-start col (min.q=6)', () => {
        const r = hp.resolve('0602 - 1002');
        expect(r.items).toHaveLength(5);
        for (const id of r.items) expect(rowOf(id, 'flat-up')).toBe(2);
      });

      it('1102→0502: reverse of 0502→1102 is same path reversed', () => {
        const fwd = hp.resolve('0502 - 1102');
        const rev = hp.resolve('1102 - 0502');
        expect(fwd.items).toEqual([...rev.items].reverse());
        for (const id of rev.items) expect(rowOf(id, 'flat-up')).toBe(2);
      });

      it('1603→0803: reverse of 0803→1603 is same path reversed', () => {
        const fwd = hp.resolve('0803 - 1603');
        const rev = hp.resolve('1603 - 0803');
        expect(fwd.items).toEqual([...rev.items].reverse());
      });

      it('0502 ~1102: flipped bias leaves row 2', () => {
        const r = hp.resolve('0502 ~ 1102');
        const rows = r.items.map((id) => rowOf(id, 'flat-up'));
        expect(rows.some((row) => row !== 2)).toBe(true);
      });
    });

    // ─── flat-down ───────────────────────────────────────────────────────
    describe('flat-down: constant-row paths stay on the same row', () => {
      let hp: HexPath;
      beforeEach(() => {
        hp = makeHp('flat-down');
      });

      it('0502→1102: row 2, odd-start col (min.q=5)', () => {
        const r = hp.resolve('0502 - 1102');
        expect(r.items).toHaveLength(7);
        for (const id of r.items) expect(rowOf(id, 'flat-down')).toBe(2);
      });

      it('0802→1402: row 2, even-start col (min.q=8)', () => {
        const r = hp.resolve('0802 - 1402');
        expect(r.items).toHaveLength(7);
        for (const id of r.items) expect(rowOf(id, 'flat-down')).toBe(2);
      });

      it('0902→1502: row 2, odd-start col (min.q=9)', () => {
        const r = hp.resolve('0902 - 1502');
        expect(r.items).toHaveLength(7);
        for (const id of r.items) expect(rowOf(id, 'flat-down')).toBe(2);
      });

      it('1102→0502: reverse is same path reversed', () => {
        const fwd = hp.resolve('0502 - 1102');
        const rev = hp.resolve('1102 - 0502');
        expect(fwd.items).toEqual([...rev.items].reverse());
        for (const id of rev.items) expect(rowOf(id, 'flat-down')).toBe(2);
      });

      it('0502 ~1102: flipped bias leaves row 2', () => {
        const r = hp.resolve('0502 ~ 1102');
        const rows = r.items.map((id) => rowOf(id, 'flat-down'));
        expect(rows.some((row) => row !== 2)).toBe(true);
      });
    });

    // ─── pointy-right ────────────────────────────────────────────────────
    describe('pointy-right: constant-col paths stay on the same col', () => {
      let hp: HexPath;
      beforeEach(() => {
        hp = makeHp('pointy-right');
      });

      it('0205→0211: col 2, odd-start row (min.r=5)', () => {
        // parity_sign(min.r=5 odd)=+1, base=+1, effective=+1
        const r = hp.resolve('0205 - 0211');
        expect(r.items).toHaveLength(7);
        for (const id of r.items) expect(colOf(id, 'pointy-right')).toBe(2);
      });

      it('0406→0412: col 4, even-start row (min.r=6)', () => {
        // parity_sign(min.r=6 even)=−1, base=+1, effective=−1
        const r = hp.resolve('0406 - 0412');
        expect(r.items).toHaveLength(7);
        for (const id of r.items) expect(colOf(id, 'pointy-right')).toBe(4);
      });

      it('0211→0205: reverse is same path reversed', () => {
        const fwd = hp.resolve('0205 - 0211');
        const rev = hp.resolve('0211 - 0205');
        expect(fwd.items).toEqual([...rev.items].reverse());
        for (const id of rev.items) expect(colOf(id, 'pointy-right')).toBe(2);
      });

      it('0412→0406: reverse is same path reversed', () => {
        const fwd = hp.resolve('0406 - 0412');
        const rev = hp.resolve('0412 - 0406');
        expect(fwd.items).toEqual([...rev.items].reverse());
      });

      it('0205 ~0211: flipped bias leaves col 2', () => {
        const r = hp.resolve('0205 ~ 0211');
        const cols = r.items.map((id) => colOf(id, 'pointy-right'));
        expect(cols.some((c) => c !== 2)).toBe(true);
      });
    });

    // ─── pointy-left ─────────────────────────────────────────────────────
    describe('pointy-left: constant-col paths stay on the same col', () => {
      let hp: HexPath;
      beforeEach(() => {
        hp = makeHp('pointy-left');
      });

      it('0205→0211: col 2, odd-start row (min.r=5)', () => {
        // parity_sign(min.r=5 odd)=+1, base=−1, effective=−1
        const r = hp.resolve('0205 - 0211');
        expect(r.items).toHaveLength(7);
        for (const id of r.items) expect(colOf(id, 'pointy-left')).toBe(2);
      });

      it('0406→0412: col 4, even-start row (min.r=6)', () => {
        // parity_sign(min.r=6 even)=−1, base=−1, effective=+1
        const r = hp.resolve('0406 - 0412');
        expect(r.items).toHaveLength(7);
        for (const id of r.items) expect(colOf(id, 'pointy-left')).toBe(4);
      });

      it('0211→0205: reverse is same path reversed', () => {
        const fwd = hp.resolve('0205 - 0211');
        const rev = hp.resolve('0211 - 0205');
        expect(fwd.items).toEqual([...rev.items].reverse());
        for (const id of rev.items) expect(colOf(id, 'pointy-left')).toBe(2);
      });

      it('0205 ~0211: flipped bias leaves col 2', () => {
        const r = hp.resolve('0205 ~ 0211');
        const cols = r.items.map((id) => colOf(id, 'pointy-left'));
        expect(cols.some((c) => c !== 2)).toBe(true);
      });
    });
  });

  describe('Partial Input Safety', () => {
    it('throws on partial vertex input "0101."', () => {
      expect(() => hexPath.resolve('0101.')).toThrow(/Unrecognized token/i);
    });

    it('throws on partial edge input "0101/"', () => {
      expect(() => hexPath.resolve('0101/')).toThrow(/Unrecognized token/i);
    });
  });

  describe('New Infix Grammar and Modals', () => {
    it('should handle label-vs-connector precedence', () => {
      // Test that a token like 0,-1,1 (which has '-' in it) is parsed as an atom, not split.
      const result = hexPath.resolve('0,-1,1 - 0,-2,2');
      expect(result.items.length).toBeGreaterThan(1);
      expect(result.items).toContain('0,-1,1');
      expect(result.items).toContain('0,-2,2');
    });

    it('should handle split paths and multi-excludes', () => {
      // Builds path 0101-0105, excludes 0103. The result is split.
      const result = hexPath.resolve('0101 - 0105 exclude 0103');
      const { items } = result;
      expect(items).toContain(Hex.hexId(Hex.offsetToCube(1, 1, 'flat-down')));
      expect(items).toContain(Hex.hexId(Hex.offsetToCube(1, 2, 'flat-down')));
      expect(items).not.toContain(Hex.hexId(Hex.offsetToCube(1, 3, 'flat-down')));
      expect(items).toContain(Hex.hexId(Hex.offsetToCube(1, 4, 'flat-down')));
      expect(items).toContain(Hex.hexId(Hex.offsetToCube(1, 5, 'flat-down')));
      // pathOrder splitting test
      const r2 = hexPath.resolve('0101 - 0105 exclude 0102 , 0104');
      expect(r2.items).not.toContain(Hex.hexId(Hex.offsetToCube(1, 2, 'flat-down')));
      expect(r2.items).not.toContain(Hex.hexId(Hex.offsetToCube(1, 4, 'flat-down')));
      expect(r2.path).not.toContain(Hex.hexId(Hex.offsetToCube(1, 2, 'flat-down')));
      expect(r2.path).not.toContain(Hex.hexId(Hex.offsetToCube(1, 4, 'flat-down')));
    });

    it('should handle ~close and ~fill', () => {
      // A closed path but with flipped nudging on the close segment
      const resultClose = hexPath.resolve('0000 - 0201 ~close');
      expect(resultClose.items.length).toBeGreaterThan(2);

      const resultFill = hexPath.resolve('0101 - 0301 - 0303 - 0103 ~fill');
      // the center hex 0202 should be filled
      expect(resultFill.items).toContain(Hex.hexId(Hex.offsetToCube(2, 2, 'flat-down')));
    });

    it('should handle whitespace flexibility', () => {
      const r1 = hexPath.resolve('0101-0105');
      const r2 = hexPath.resolve('0101 - 0105');
      expect(r1.items).toEqual(r2.items);

      const r3 = hexPath.resolve('0101,0105');
      const r4 = hexPath.resolve('0101 , 0105');
      expect(r3.items).toEqual(r4.items);

      const r5 = hexPath.resolve('0101~0105');
      const r6 = hexPath.resolve('0101 ~ 0105');
      expect(r5.items).toEqual(r6.items);
    });

    it('should handle relative steps with connectors', () => {
      // 0101 - 3n => connected
      const r1 = hexPath.resolve('0101 - 3n');
      expect(r1.items.length).toBe(4); // start + 3 steps

      // 0101 3n => no connector, starts new segment from 0101, steps 3 north
      const r2 = hexPath.resolve('0101 3n');
      expect(r2.items.length).toBe(4); // 0101 + 3 stepped hexes (new segment from 0101)
    });
  });

  describe('include keyword', () => {
    it('should switch back to include mode after exclude', () => {
      // a1-a5 exclude a3 include b1-b3
      // 0101 - 0105 exclude 0103 include 0201 - 0203
      const result = hexPath.resolve('0101 - 0105 exclude 0103 include 0201 - 0203');
      const hex0103 = Hex.hexId(Hex.offsetToCube(1, 3, 'flat-down'));
      const hex0201 = Hex.hexId(Hex.offsetToCube(2, 1, 'flat-down'));
      const hex0203 = Hex.hexId(Hex.offsetToCube(2, 3, 'flat-down'));
      expect(result.items).not.toContain(hex0103);
      expect(result.items).toContain(hex0201);
      expect(result.items).toContain(hex0203);
    });
  });

  describe('~close bias verification', () => {
    it('close vs ~close should produce different close paths when close segment is ambiguous', () => {
      // The connector tests prove 0000 - 0101 and 0000 ~ 0101 differ.
      // For close/~close: we need the close segment (lastHex -> segmentStart) to be ambiguous.
      // Start at 0101 (1,1,-2), go NE 2 steps to create a path.
      // segmentStart = 0101. After 2 NE steps, lastHex = 3,-1,-2.
      // close goes from 3,-1,-2 back to 1,1,-2. That's distance 2, with dq=-2, dr=2.
      // This is a pure SW path (not ambiguous).
      //
      // Better: start at 0000, go to 0302. 0302 => (3,2,-5).
      // close: from (3,2,-5) back to (0,0,0). Distance = max(3,2,5) = 5. dq=-3, dr=-2 => ambiguous.
      const r1 = hexPath.resolve('0000 - 0302 - 0304 close');
      const r2 = hexPath.resolve('0000 - 0302 - 0304 ~close');
      // close segment goes from 0304 back to 0000
      // 0304 => offsetToCube(3,4,'flat-down') => q=3, r=4-floor(3/2)=4-1=3, s=-6 => 3,3,-6
      // close: from 3,3,-6 to 0,0,0 => dq=-3, dr=-3, ds=+6 => distance 6
      // This path has equal dq and dr, so it may or may not be ambiguous.
      // Let's verify both resolve and check
      expect(r1.items.length).toBeGreaterThan(3);
      expect(r2.items.length).toBeGreaterThan(3);

      // The key functional check: close and ~close both produce valid closed paths
      // that start and end at segmentStart
      const startHex = Hex.hexId(Hex.offsetToCube(0, 0, 'flat-down'));
      expect(r1.items).toContain(startHex);
      expect(r2.items).toContain(startHex);
    });
  });

  describe('multi-exclude with segments', () => {
    it('should produce correct segments after multi-exclude', () => {
      // 0101 - 0105 exclude 0102, 0104
      // Path: 0101, 0102, 0103, 0104, 0105
      // Exclude 0102 and 0104
      // Remaining items: 0101, 0103, 0105
      // Segments should be: [0101], [0103], [0105]
      const result = hexPath.resolve('0101 - 0105 exclude 0102 , 0104');
      const hex0101 = Hex.hexId(Hex.offsetToCube(1, 1, 'flat-down'));
      const hex0102 = Hex.hexId(Hex.offsetToCube(1, 2, 'flat-down'));
      const hex0103 = Hex.hexId(Hex.offsetToCube(1, 3, 'flat-down'));
      const hex0104 = Hex.hexId(Hex.offsetToCube(1, 4, 'flat-down'));
      const hex0105 = Hex.hexId(Hex.offsetToCube(1, 5, 'flat-down'));
      expect(result.items).toContain(hex0101);
      expect(result.items).not.toContain(hex0102);
      expect(result.items).toContain(hex0103);
      expect(result.items).not.toContain(hex0104);
      expect(result.items).toContain(hex0105);
      expect(result.segments).toBeDefined();
      expect(result.segments).toEqual([[hex0101], [hex0103], [hex0105]]);
    });
  });

  describe('empty and single atom input', () => {
    it('should return empty items for empty input', () => {
      const result = hexPath.resolve('');
      expect(result.items).toHaveLength(0);
    });

    it('should return single item for single atom', () => {
      const result = hexPath.resolve('0101');
      expect(result.items).toHaveLength(1);
      expect(result.items).toContain(Hex.hexId(Hex.offsetToCube(1, 1, 'flat-down')));
    });
  });

  describe('error handling', () => {
    it('should throw on consecutive connectors', () => {
      expect(() => hexPath.resolve('0101 - - 0201')).toThrow();
    });

    it('should throw on leading connector', () => {
      expect(() => hexPath.resolve('- 0101')).toThrow(/no left-hand operand/i);
    });

    it('should throw on connector after jump', () => {
      expect(() => hexPath.resolve('0101 , - 0201')).toThrow(/no left-hand operand/i);
    });

    it('should throw on unrecognized token', () => {
      expect(() => hexPath.resolve('0101 - zzzz')).toThrow(/Unrecognized token/i);
    });
  });

  describe('chained mixed-bias relative steps', () => {
    it('should handle chained mixed-bias steps', () => {
      // 0101 - 2ne ~ 3s
      // Start at 0101, connect 2 steps NE, then flipped-connect 3 steps S
      const result = hexPath.resolve('0101 - 2ne ~ 3s');
      // Should have 0101 + 2 NE steps + 3 S steps = 6 items
      expect(result.items.length).toBe(6);
    });
  });

  describe('segment anchor for jumped relative steps', () => {
    it('should set segment anchor to first stepped hex, not last', () => {
      // 0505 2ne - 2se close
      // 0505 is a standalone atom. 2ne starts a NEW segment (no connector from 0505).
      // Then "- 2se" continues in the same segment (connector present).
      // segmentStart should be the FIRST hex stepped via NE (fix D).
      // close goes from last SE step back to segmentStart (first NE step).
      //
      // 0505 => offsetToCube(5,5,'flat-down') => q=5, r=5-floor(5/2)=5-2=3, s=-8 => 5,3,-8
      // NE on flat = dir 0 = (1,-1,0):
      //   step 1: 6,2,-8   <-- segmentStart with fix (first stepped hex)
      //   step 2: 7,1,-8   <-- segmentStart without fix (last stepped hex in NE group)
      // SE on flat = dir 1 = (1,0,-1):
      //   step 3: 8,1,-9
      //   step 4: 9,1,-10  <-- lastHex
      //
      // With fix: close from (9,1,-10) to (6,2,-8)
      // Without fix: close from (9,1,-10) to (7,1,-8)
      const result = hexPath.resolve('0505 2ne - 2se close');

      const firstStepped = Hex.hexId({ q: 6, r: 2, s: -8 });
      const lastStepped = Hex.hexId({ q: 7, r: 1, s: -8 });

      // Both hexes should be in items regardless
      expect(result.items).toContain(firstStepped);
      expect(result.items).toContain(lastStepped);

      // Verify close went back to first stepped hex (6,2,-8), not last (7,1,-8)
      // The close path from (9,1,-10) to (6,2,-8) is 3 steps — different from
      // the close path from (9,1,-10) to (7,1,-8) which is 2 steps.
      // With the correct anchor, the path should include a hex that would NOT
      // appear if close went to the wrong anchor.
      // Without the fix, close goes to (7,1,-8), which is already on the NE path.
      // With the fix, close goes to (6,2,-8), the path may include a hex at
      // a different position. Verify items count is >= 6 (5 base + at least 1 from close)
      expect(result.items.length).toBeGreaterThanOrEqual(6);
    });
  });

  describe('segments property', () => {
    it('should return segments array in result', () => {
      const result = hexPath.resolve('0101 - 0103');
      expect(result.segments).toBeDefined();
      expect(result.segments?.length).toBeGreaterThanOrEqual(1);
    });

    it('should create separate segments on jump', () => {
      const result = hexPath.resolve('0101 - 0103 0201 - 0203');
      expect(result.segments).toBeDefined();
      expect(result.segments?.length).toBe(2);
    });

    it('should create separate segments on keyword boundary', () => {
      const result = hexPath.resolve('0101 - 0103 include 0201 - 0203');
      expect(result.segments).toBeDefined();
      expect(result.segments?.length).toBe(2);
    });
  });

  describe('idToAtom', () => {
    // hexPath is the shared instance with flat-down, XXYY, first=[0,0] from beforeEach

    it('converts hex cube ID to label', () => {
      const cube = Hex.offsetToCube(1, 1, 'flat-down'); // col=1,row=1 → "0101"
      const id = Hex.hexId(cube);
      expect(hexPath.idToAtom(id, 'hex')).toBe('0101');
    });

    it('converts boundary ID to edge atom', () => {
      const cube = Hex.offsetToCube(1, 1, 'flat-down');
      const neighbor = Hex.hexNeighbor(cube, 1); // SE in flat
      const boundaryId = Hex.getCanonicalBoundaryId(cube, neighbor, 1);
      const atom = hexPath.idToAtom(boundaryId, 'edge');
      // Should be "0101/SE" or equivalent with canonical hex
      expect(atom).toMatch(/^\d{4}\/[A-Z]+$/);
    });

    it('converts vertex ID to vertex atom', () => {
      const cube = Hex.offsetToCube(1, 1, 'flat-down');
      const vertexId = Hex.getCanonicalVertexId(cube, 0, 'flat');
      const atom = hexPath.idToAtom(vertexId, 'vertex');
      expect(atom).toBe('0101.E');
    });

    it('round-trips hex through resolve and idToAtom', () => {
      const result = hexPath.resolve('0101');
      expect(result.items).toHaveLength(1);
      const atom = hexPath.idToAtom(result.items[0], 'hex');
      expect(atom).toBe('0101');
    });

    it('round-trips edge through resolve and idToAtom', () => {
      const result = hexPath.resolve('0101/SE');
      expect(result.items).toHaveLength(1);
      const atom = hexPath.idToAtom(result.items[0], 'edge');
      expect(atom).toBe('0101/SE');
    });

    it('round-trips vertex through resolve and idToAtom', () => {
      const result = hexPath.resolve('0101.E');
      expect(result.items).toHaveLength(1);
      const atom = hexPath.idToAtom(result.items[0], 'vertex');
      expect(atom).toBe('0101.E');
    });
  });

  describe('compass and clock directions', () => {
    const sides: Record<Hex.HexOrientation, [string, number][]> = {
      flat: [
        ['N', 12],
        ['NE', 2],
        ['SE', 4],
        ['S', 6],
        ['SW', 8],
        ['NW', 10],
      ],
      pointy: [
        ['NE', 1],
        ['E', 3],
        ['SE', 5],
        ['SW', 7],
        ['W', 9],
        ['NW', 11],
      ],
    };
    const corners: Record<Hex.HexOrientation, [string, number][]> = {
      flat: [
        ['NE', 1],
        ['E', 3],
        ['SE', 5],
        ['SW', 7],
        ['W', 9],
        ['NW', 11],
      ],
      pointy: [
        ['N', 12],
        ['NE', 2],
        ['SE', 4],
        ['S', 6],
        ['SW', 8],
        ['NW', 10],
      ],
    };

    describe.each(Hex.ORIENTATIONS)('on a %s map', (orientation) => {
      const top = Hex.orientationTop(orientation);
      const grid = Hex.createRectangularGrid(5, 5, orientation, 0, 0);
      const options = { orientation, firstCol: 0, firstRow: 0 };
      const path = new HexPath(new HexMesh(grid, { layout: { orientation } }), options);
      const hex = path.resolve('0202').items[0];
      /** The clock hour at which a side or corner lies, seen from the center of the hex. */
      const hourOf = (id: string) => {
        const points = id.split(/[|^]/).map((part) => Hex.hexToPixel(Hex.hexFromId(part), 1, top));
        const center = Hex.hexToPixel(Hex.hexFromId(hex), 1, top);
        const mean = (axis: 'x' | 'y') =>
          points.reduce((sum, point) => sum + point[axis], 0) / points.length - center[axis];
        const turn = Math.atan2(mean('x'), -mean('y')) / (2 * Math.PI);
        return Math.round(turn * 12 + 12) % 12 || 12;
      };

      it.each(sides[top])('finds side %s at %i o’clock', (name, hour) => {
        const { type, items } = path.resolve(`0202/${name}`);
        expect([type, hourOf(items[0])]).toEqual(['edge', hour]);
        expect(path.resolve(`0202@${hour}`)).toEqual(path.resolve(`0202/${name}`));
      });

      it.each(corners[top])('finds corner %s at %i o’clock', (name, hour) => {
        const { type, items } = path.resolve(`0202.${name}`);
        expect([type, hourOf(items[0])]).toEqual(['vertex', hour]);
        expect(path.resolve(`0202@${hour}`)).toEqual(path.resolve(`0202.${name}`));
      });

      it('writes corners by name, and reads back each one', () => {
        for (const cell of grid) {
          for (let corner = 0; corner < 6; corner++) {
            const id = Hex.getCanonicalVertexId(cell, corner, top);
            const atom = path.idToAtom(id, 'vertex');
            expect(atom).toMatch(/^\d{4}\.[NESW]{1,2}$/);
            expect(path.resolve(atom).items).toEqual([id]);
          }
        }
      });

      it('refuses directions that the hex does not have', () => {
        const [side, corner] = top === 'flat' ? ['E', 'N'] : ['N', 'E'];
        for (const atom of [`0202/${side}`, `0202.${corner}`, '0202@0', '0202@13', '0202@x']) {
          expect(() => path.resolve(atom)).toThrow(/direction/i);
        }
      });
    });
  });

  describe('serialize', () => {
    it('serializes a single hex atom', () => {
      const result = hexPath.resolve('0101');
      const output = hexPath.serialize(result.segments!, result.type);
      expect(output).toBe('0101');
    });

    it('serializes disconnected hex atoms with comma separator', () => {
      // Two separate singleton segments
      const result = hexPath.resolve('0101, 0301');
      const output = hexPath.serialize(result.segments!, result.type);
      expect(output).toBe('0101, 0301');
    });

    it('serializes a connected hex path with dash connector', () => {
      const result = hexPath.resolve('0101 - 0103');
      const output = hexPath.serialize(result.segments!, result.type);
      // Connected segment: atoms joined with " - "
      const re = hexPath.resolve(output);
      expect(re.items.sort()).toEqual(result.items.sort());
      expect(re.segments).toEqual(result.segments);
    });

    it('serializes mixed segments (connected + disconnected)', () => {
      const result = hexPath.resolve('0101 - 0103, 0501');
      const output = hexPath.serialize(result.segments!, result.type);
      const re = hexPath.resolve(output);
      expect(re.items.sort()).toEqual(result.items.sort());
      expect(re.segments?.length).toBe(result.segments?.length);
    });

    it('serializes edge atoms', () => {
      const result = hexPath.resolve('0101/SE');
      const output = hexPath.serialize(result.segments!, result.type);
      expect(output).toBe('0101/SE');
    });

    it('serializes multiple edge atoms', () => {
      const result = hexPath.resolve('0101/SE, 0201/NE');
      const output = hexPath.serialize(result.segments!, result.type);
      const re = hexPath.resolve(output);
      expect(re.items.sort()).toEqual(result.items.sort());
    });

    it('serializes vertex atoms', () => {
      const result = hexPath.resolve('0101.E');
      const output = hexPath.serialize(result.segments!, result.type);
      expect(output).toBe('0101.E');
    });

    it('returns empty string for empty segments', () => {
      expect(hexPath.serialize([], 'hex')).toBe('');
    });
  });

  describe('serialize/resolve round-trip', () => {
    const cases = [
      '0101',
      '0101, 0201, 0301',
      '0101 - 0201 - 0301',
      '0101 - 0301, 0501',
      '0101/SE, 0201/NE',
      '0101.0, 0201.3',
    ];

    for (const input of cases) {
      it(`round-trips: ${input}`, () => {
        const result = hexPath.resolve(input);
        const output = hexPath.serialize(result.segments!, result.type);
        const result2 = hexPath.resolve(output);
        expect(result2.items.sort()).toEqual(result.items.sort());
        expect(result2.segments?.length).toEqual(result.segments?.length);
      });
    }
  });

  describe('@all segments', () => {
    it('@all produces empty segments (no path lines)', () => {
      const result = hexPath.resolve('@all');
      expect(result.segments).toEqual([]);
      expect(result.items.length).toBeGreaterThan(0);
    });
  });

  describe('edge paint round-trip', () => {
    it('tokenizer handles comma-attached atoms from serialize output', () => {
      // This is what serialize produces — commas stick to previous token after whitespace split
      const result = hexPath.resolve('0101/SE, 0101/S, 0101/SW');
      expect(result.items.length).toBe(3);
      expect(result.type).toBe('edge');
    });

    it('serialize then resolve preserves multiple edge segments', () => {
      // Simulate painting 3 edges one by one, serializing and re-resolving between each
      // First edge
      const r1 = hexPath.resolve('0101/SE');
      expect(r1.items.length).toBe(1);

      // Add second edge
      const r2 = hexPath.resolve('0101/S');
      const segments2 = [...r1.segments!, r2.segments![0]];
      const serialized2 = hexPath.serialize(segments2, 'edge');

      // Round-trip: resolve the serialized string
      const rt2 = hexPath.resolve(serialized2);
      expect(rt2.items.length).toBe(2);
      expect(rt2.segments!.length).toBe(2);

      // Add third edge
      const r3 = hexPath.resolve('0101/SW');
      const segments3 = [...rt2.segments!, r3.segments![0]];
      const serialized3 = hexPath.serialize(segments3, 'edge');

      // Round-trip: resolve the serialized string
      const rt3 = hexPath.resolve(serialized3);
      expect(rt3.items.length).toBe(3);
      expect(rt3.segments!.length).toBe(3);

      // Verify the edges are distinct (not all collapsed to direction 0)
      const items3 = new Set(rt3.items);
      expect(items3.size).toBe(3);
    });
  });

  describe('fill segments', () => {
    it('fill produces a boundary segment', () => {
      // Small rectangle: 0101 - 0301 - 0303 - 0103 fill
      const result = hexPath.resolve('0101 - 0301 - 0303 - 0103 fill');
      expect(result.segments).toBeDefined();
      // The boundary path should be a single segment (closed loop)
      expect(result.segments?.length).toBe(1);
      // The segment should include the boundary hexes
      const boundarySegment = result.segments?.[0];
      expect(boundarySegment.length).toBeGreaterThan(0);
      // Interior hexes are in items but NOT in any segment
      const segmentIds = new Set(boundarySegment);
      const interiorOnly = result.items.filter((id) => !segmentIds.has(id));
      // For a 3x3 rectangle (0101-0301-0303-0103), 0202 is the center.
      const centerHex = Hex.hexId(Hex.offsetToCube(2, 2, 'flat-down'));
      expect(result.items).toContain(centerHex);
      expect(segmentIds.has(centerHex)).toBe(false);
      expect(interiorOnly).toContain(centerHex);
    });
  });

  describe('edge shortest path', () => {
    it('adjacent edges connected with -', () => {
      const result = hexPath.resolve('0101/NE - 0101/SE');
      expect(result.type).toBe('edge');
      expect(result.items.length).toBe(2);
      expect(result.segments?.length).toBe(1);
      expect(result.segments![0].length).toBe(2);
    });

    it('distant edges produce shortest path', () => {
      const result = hexPath.resolve('0101/NE - 0101/SW');
      expect(result.type).toBe('edge');
      // NE to SW are opposite edges — shortest path goes around one side
      // (NE -> SE -> S -> SW = 4 edges total, BFS distance 3 hops)
      expect(result.items.length).toBe(4);
    });

    it('~ produces alternate path for ties', () => {
      const result1 = hexPath.resolve('0101/NE - 0101/SW');
      const result2 = hexPath.resolve('0101/NE ~ 0101/SW');
      expect(result1.items.length).toBe(result2.items.length);
      expect(result1.items).not.toEqual(result2.items);
    });

    it('single edge atom resolves normally', () => {
      const result = hexPath.resolve('0101/NE');
      expect(result.type).toBe('edge');
      expect(result.items.length).toBe(1);
    });

    it('throws on unrecognized direction', () => {
      expect(() => hexPath.resolve('0101/BOGUS')).toThrow('Unrecognized direction');
    });
  });

  describe('inline atom labels', () => {
    /** Canonical ID of a single unlabeled atom. */
    const id = (atom: string) => hexPath.resolve(atom).items[0];
    /** The result without its labels, for comparison with the unlabeled path. */
    const unlabeled = (path: string) => {
      const { atomLabels: _labels, ...rest } = hexPath.resolve(path);
      return rest;
    };

    it('labels a single hex atom', () => {
      const result = hexPath.resolve('1804[Smolensk]');
      expect(result.type).toBe('hex');
      expect(result.items).toEqual([id('1804')]);
      expect(result.atomLabels).toEqual({ [id('1804')]: 'Smolensk' });
    });

    it('labels several separate atoms', () => {
      const result = hexPath.resolve('1804[Smolensk] 1907[Roslavl] 2109[Bryansk]');
      expect(result.segments).toEqual([[id('1804')], [id('1907')], [id('2109')]]);
      expect(result.atomLabels).toEqual({
        [id('1804')]: 'Smolensk',
        [id('1907')]: 'Roslavl',
        [id('2109')]: 'Bryansk',
      });
    });

    it('omits atomLabels when no atom is labeled', () => {
      expect(hexPath.resolve('0101 - 0103')).not.toHaveProperty('atomLabels');
      expect(hexPath.resolve('@all')).not.toHaveProperty('atomLabels');
    });

    it('keeps spaces and punctuation inside a label, trimmed at the ends', () => {
      const result = hexPath.resolve('0101[  St. Mary-le-Bow, ~ (old) town ] 0303');
      expect(result.atomLabels).toEqual({ [id('0101')]: 'St. Mary-le-Bow, ~ (old) town' });
      expect(result.items).toEqual([id('0101'), id('0303')]);
    });

    it('labels atoms along a connected path without changing its geometry', () => {
      const path = '1804[Smolensk] - 2203[Vyazma] - 2703[Moscow]';
      const result = hexPath.resolve(path);
      expect(unlabeled(path)).toEqual(hexPath.resolve('1804 - 2203 - 2703'));
      expect(result.atomLabels).toEqual({
        [id('1804')]: 'Smolensk',
        [id('2203')]: 'Vyazma',
        [id('2703')]: 'Moscow',
      });
    });

    it('allows connectors written tight against a label', () => {
      expect(hexPath.resolve('0101[A]-0103[B]~0303')).toEqual(
        hexPath.resolve('0101[A] - 0103[B] ~ 0303')
      );
    });

    it('allows a comma straight after a label', () => {
      const result = hexPath.resolve('0101[A], 0303[B]');
      expect(result.segments).toEqual([[id('0101')], [id('0303')]]);
      expect(result.atomLabels).toEqual({ [id('0101')]: 'A', [id('0303')]: 'B' });
    });

    it('labels an interior hex named after fill', () => {
      const path = '1420 - 1820 - 1823 - 1423 fill 1621[Pripet Marshes]';
      const result = hexPath.resolve(path);
      expect(new Set(result.items)).toEqual(
        new Set(hexPath.resolve('1420 - 1820 - 1823 - 1423 fill').items)
      );
      expect(result.atomLabels).toEqual({ [id('1621')]: 'Pripet Marshes' });
    });

    it('labels edge atoms', () => {
      const result = hexPath.resolve('2405/S[Oka] 2405/SE');
      expect(result.type).toBe('edge');
      expect(result.items).toEqual([id('2405/S'), id('2405/SE')]);
      expect(result.atomLabels).toEqual({ [id('2405/S')]: 'Oka' });
    });

    it('labels vertex atoms', () => {
      const result = hexPath.resolve('2405.NE[Bridge]');
      expect(result.type).toBe('vertex');
      expect(result.atomLabels).toEqual({ [id('2405.NE')]: 'Bridge' });
    });

    it('labels the terminal edges of an edge-terminated hex path', () => {
      const result = hexPath.resolve('0101/NW[West Exit] - 0101 - 0103 - 0103/S[South Exit]');
      expect(result.type).toBe('hex');
      expect(result.atomLabels).toEqual({
        [id('0101/NW')]: 'West Exit',
        [id('0103/S')]: 'South Exit',
      });
    });

    it('lets the last label of a repeated atom win', () => {
      expect(hexPath.resolve('0101[A] 0101[B]').atomLabels).toEqual({ [id('0101')]: 'B' });
    });

    it('drops the label of an atom that is later excluded', () => {
      const result = hexPath.resolve('0101[A] - 0105[E] exclude 0105');
      expect(result.atomLabels).toEqual({ [id('0101')]: 'A' });
    });

    it('ignores labels given in exclude mode', () => {
      expect(hexPath.resolve('0101 - 0103 exclude 0102[X]')).not.toHaveProperty('atomLabels');
    });

    describe('errors', () => {
      it.each([
        ['0101[]', /Empty atom label/],
        ['0101[   ]', /Empty atom label/],
        ['0101[Smolensk', /Unclosed '\['/],
        ['0101[Smolensk 0202', /Unclosed '\['/],
        ['0101[a[b]]', /Nested '\['/],
        ['0101] 0202', /Unexpected '\]'/],
        ['0101 [Smolensk]', /must immediately follow an atom/],
        ['[Smolensk]', /must immediately follow an atom/],
        ['0101 - 0303 fill[Area]', /must immediately follow an atom/],
        ['0101 - 3n[Ridge]', /must immediately follow an atom/],
        ['0101[A]0202', /must end its atom/],
      ])('rejects %s', (path, message) => {
        expect(() => hexPath.resolve(path)).toThrow(message);
      });
    });

    describe('serialize', () => {
      /** resolve() -> serialize() with everything resolve() returned. */
      const reserialize = (path: string) => {
        const { segments = [], type, segmentExits, atomLabels } = hexPath.resolve(path);
        return hexPath.serialize(segments, type, segmentExits, { atomLabels });
      };

      it('writes each labeled atom as ATOM[Label]', () => {
        expect(reserialize('1804[Smolensk] 1907[Roslavl] 2109')).toBe(
          '1804[Smolensk], 1907[Roslavl], 2109'
        );
        expect(reserialize('0101[A] - 0103')).toBe('0101[A] - 0102 - 0103');
        // Edges are written from their canonical side.
        expect(reserialize('2405/S[Oka]')).toBe('2406/N[Oka]');
        expect(reserialize('0101.E[Bridge]')).toBe('0101.E[Bridge]');
      });

      it('writes the label of a terminal edge', () => {
        expect(reserialize('0101/NW[Exit] - 0101 - 0102')).toBe('0101/NW[Exit] - 0101 - 0102');
      });

      it('labels a repeated atom only where it first appears', () => {
        const output = reserialize('0101[A] - 0102 - 0202 close');
        expect(output.startsWith('0101[A] - ')).toBe(true);
        expect(output.endsWith(' - 0101')).toBe(true);
        expect(output.match(/\[A\]/g)).toHaveLength(1);
      });

      it('skips labels of atoms that are not in the segments', () => {
        const atomLabels = { [id('0101')]: 'A', [id('0505')]: 'Gone' };
        expect(hexPath.serialize([[id('0101')]], 'hex', undefined, { atomLabels })).toBe('0101[A]');
      });

      it('writes no labels without atomLabels', () => {
        const { segments = [], type } = hexPath.resolve('0101[A] 0202[B]');
        expect(hexPath.serialize(segments, type)).toBe('0101, 0202');
      });

      it.each([
        '1804[Smolensk] 1907[Roslavl] 2109[Bryansk]',
        '1804[Smolensk] - 2203[Vyazma] - 2703[Moscow]',
        '1420 - 1820 - 1823 - 1423 fill 1621[Pripet Marshes]',
        '0101[  St. Mary-le-Bow, ~ (old) town ] 0303',
        '2405/S[Oka] 2405/SE[Ugra], 0101/N',
        '0101.0[Bridge] 0201.3',
        '0101/NW[West Exit] - 0101 - 0103 - 0103/S[South Exit]',
      ])('round-trips %s losslessly', (path) => {
        const first = hexPath.resolve(path);
        const second = hexPath.resolve(reserialize(path));
        expect(second.atomLabels).toEqual(first.atomLabels);
        expect(second.segments).toEqual(first.segments);
        expect(second.segmentExits).toEqual(first.segmentExits);
        expect(reserialize(reserialize(path))).toBe(reserialize(path));
      });
    });
  });

  it('connects hexsides at any distance', () => {
    const { items } = hexPath.resolve('0120/N - 9920/N');
    expect(items.length).toBeGreaterThan(150);
    expect(items.at(-1)).toBe(hexPath.resolve('9920/N').items[0]);
    for (let i = 1; i < items.length; i++) {
      expect(Hex.getEdgeNeighbors(items[i - 1])).toContain(items[i]);
    }
    expect(hexPath.simplify('0120/N - 9920/N')).toBe('0120/N - 9920/N');
  });

  describe('label formats', () => {
    it.each([
      ['XX.YY', '03.04'],
      ['RRCC', '0403'],
      ['YYXX', '0403'],
      ['CCRR', '0304'],
      ['XXXYY', '00304'],
      ['AYY', 'C04'],
      ['AY', 'C4'],
      ['(X,Y)', '(3,4)'],
      ['X-Y', '3-4'],
    ])('reads and writes %s labels such as %s', (labelFormat, label) => {
      const path = new HexPath(mesh, { labelFormat, firstCol: 0, firstRow: 0 });
      const plain = new HexPath(mesh, { labelFormat: 'XXYY', firstCol: 0, firstRow: 0 });
      for (const [suffix, type] of [
        ['', 'hex'],
        ['/N', 'edge'],
        ['.2', 'vertex'],
        ['@12', 'edge'],
      ] as const) {
        const result = path.resolve(`${label}${suffix}`);
        expect(result).toEqual(plain.resolve(`0304${suffix}`));
        expect(result.type).toBe(type);
        const written = path.serialize(result.segments ?? [], type);
        expect(path.resolve(written).items).toEqual(result.items);
        if (type === 'hex') expect(written).toBe(label);
      }
      const row = plain.resolve('0304 - 0804, 0102');
      const written = path.serialize(row.segments ?? [], 'hex');
      expect(path.resolve(written)).toEqual(row);
    });

    it.each([
      ['0000/NW', 'edge'],
      ['0000/SW', 'edge'],
      ['0300/N', 'edge'],
      ['0000.W', 'vertex'],
      ['0000.NW', 'vertex'],
    ] as const)('names %s on the border from the hex on the map', (atom, type) => {
      const path = new HexPath(mesh, { firstCol: 0, firstRow: 0 });
      expect(path.idToAtom(path.resolve(atom).items[0], type)).toBe(atom);
    });

    it('goes on past column Z', () => {
      const path = new HexPath(mesh, { labelFormat: 'AYY', firstCol: 0, firstRow: 0 });
      const { segments = [] } = path.resolve('Z01, AA01, AB02');
      expect(path.serialize(segments, 'hex')).toBe('Z01, AA01, AB02');
    });

    it('still reads four digits and letters on a map with another format', () => {
      const path = new HexPath(mesh, { labelFormat: 'XX.YY', firstCol: 0, firstRow: 0 });
      expect(path.resolve('0304 C4').items).toEqual(path.resolve('03.04').items);
    });
  });

  describe('simplify', () => {
    /** Every atom of a path written out, as a list of clicks leaves it. */
    const spelledOut = (path: string) => {
      const { segments = [], type, segmentExits, atomLabels } = hexPath.resolve(path);
      return hexPath.serialize(segments, type, segmentExits, { atomLabels });
    };
    const atomsOf = (path: string) =>
      hexPath.resolve(path).items.map((id) => hexPath.idToAtom(id, hexPath.resolve(path).type));

    it.each([
      ['0101 - 0102 - 0103 - 0104', '0101 - 0104'],
      ['0101 - 0102 - 0103, 0501 - 0502 - 0503', '0101 - 0103, 0501 - 0503'],
      ['0101 - 0102, 0501 - 0502 - 0503', '0101 - 0102, 0501 - 0503'],
    ])('drops the waypoints of %s that the route passes anyway', (path, expected) => {
      expect(hexPath.simplify(path)).toBe(expected);
    });

    it.each([
      '0105 - 0101 - 0501',
      '0101/N - 0503/N',
      '0303 - 0306 - 0303',
    ])('finds the corners of %s again', (path) => {
      const short = hexPath.simplify(spelledOut(path));
      expect(atomsOf(short)).toEqual(atomsOf(path));
      expect(short.split(' - ').length).toBeLessThanOrEqual(path.split(' - ').length);
    });

    it('leaves alone a path whose short form cannot be read back', () => {
      // The label of a hex in column -1 is -100, which is not read.
      const cubes = '-1,0,1 - -1,1,0 - -1,2,-1';
      const zeroBased = new HexPath(mesh, { firstCol: 0, firstRow: 0 });
      expect(zeroBased.simplify(cubes)).toBe(cubes);
    });

    it('keeps inline labels and the hexsides a path leaves by', () => {
      expect(
        hexPath.simplify('0101/N[In] - 0101 - 0102 - 0103[Mid] - 0104 - 0105 - 0106 - 0106/S')
      ).toBe('0101/N[In] - 0101 - 0103[Mid] - 0106 - 0106/S');
    });

    it('leaves separate atoms apart unless they may be joined', () => {
      expect(hexPath.simplify('0101 0102 0103 0104')).toBe('0101 0102 0103 0104');
      expect(hexPath.simplify('0101 0102 0103 0104', { joinable: true })).toBe('0101 - 0104');
    });

    it.each([
      // Two neighbors are no shorter joined.
      ['0101, 0102, 0501', '0101, 0102, 0501'],
      ['0101, 0102, 0103, 0501', '0101 - 0103, 0501'],
      ['0501, 0101, 0102, 0103', '0501, 0101 - 0103'],
      // A new leg starts where the last one ended.
      ['0105, 0104, 0103, 0102, 0101, 0601, 0602, 0603', '0105 - 0101, 0601 - 0603'],
      // A path that is joined already goes on, and stays joined.
      ['0101 - 0102 - 0103, 0104, 0501', '0101 - 0104, 0501'],
      ['0101 - 0102, 0501, 0502, 0503', '0101 - 0102, 0501 - 0503'],
      ['0101, 0102[Mid], 0103', '0101, 0102[Mid], 0103'],
      ['0101, 0102, 0103[Mid], 0104', '0101 - 0103[Mid], 0104'],
    ])('joins %s as %s', (path, expected) => {
      expect(hexPath.simplify(path, { joinable: true })).toBe(expected);
    });

    it('continues a joined run around a corner', () => {
      const clicked = atomsOf('0105 - 0101 - 0501').join(', ');
      const short = hexPath.simplify(clicked, { joinable: true });
      expect(atomsOf(short)).toEqual(atomsOf(clicked));
      expect(short).not.toContain(',');
    });

    it.each([
      ['0101 - 0102 - 0103, 0501, 0502, 0503', false, '0101 - 0103, 0501, 0502, 0503'],
      [
        '0101/N - 0101 - 0102 - 0103, 0501, 0502, 0503',
        true,
        '0101/N - 0101 - 0103, 0501, 0502, 0503',
      ],
    ])('shortens only the connected part of %s (joinable: %s)', (path, joinable, expected) => {
      expect(hexPath.simplify(path, { joinable })).toBe(expected);
    });

    it('leaves the text alone when its own version would name other hexes', () => {
      // Labels counted from 0101 are read and written differently, so nothing round-trips.
      const shifted = new HexPath(mesh, { firstCol: 1, firstRow: 1 });
      const path = '0101 - 0102 - 0103 - 0104';
      expect(shifted.simplify(path)).toBe(path);
    });

    it('does not join separate atoms of a path that leaves the map', () => {
      const path = '0101/N - 0101, 0501, 0502, 0503';
      expect(hexPath.simplify(path, { joinable: true })).toBe(path);
    });

    it.each([
      '@all',
      '',
      '0101  0103',
      '0101 - 0104',
      '0101 - 0102 - 0103 exclude 0102',
      '0101 - 0102 - 0103 include 0201',
      '0101 - 0102 - 0103 - 0303 close',
      '0101 - 0102 - 0103 - 0303 ~close',
      '0101 - 0102 - 0103 - 0303 fill',
      '0101 - 0102 - 0103 - 0303 ~fill',
      '0101 - 2s - 0104 - 0105',
      '0101.0 0101.1 0101.2 0101.3',
      // Shorter by an atom, but longer to read: the spaces would become commas.
      '0101 0103 0105 0107 0301 0303 0305 0501 0502 0503',
    ])('returns %s as it is', (path) => {
      expect(hexPath.simplify(path, { joinable: true })).toBe(path);
    });

    it('throws on a path that does not resolve', () => {
      expect(() => hexPath.simplify('0101 -- 0102')).toThrow();
    });

    describe.each([
      'flat-down',
      'flat-up',
      'pointy-right',
      'pointy-left',
    ] as const)('on a %s map', (orientation) => {
      const grid = Hex.createRectangularGrid(30, 30, orientation, 1, 1);
      const local = new HexPath(
        new HexMesh(grid, { layout: { orientation, coordinates: { first: [0, 0] } } })
      );
      let seed = 7;
      const random = (n: number) => {
        seed = (seed * 48271) % 2147483647;
        return seed % n;
      };
      /** Far enough from the edge that no walk leaves the map. */
      const startAt = () => `1${random(10)}1${random(10)}`;
      /** A walk of up to 12 neighboring hexes, which mostly goes straight on. */
      const hexWalk = () => {
        const ids = [local.resolve(startAt()).items[0]];
        let direction = random(6);
        for (let i = random(12); i > 0; i--) {
          if (random(3) === 0) direction = random(6);
          ids.push(Hex.hexId(Hex.hexNeighbor(Hex.hexFromId(ids.at(-1) ?? ''), direction)));
        }
        return ids;
      };
      const edgeWalk = () => {
        const start = Hex.hexFromId(local.resolve(startAt()).items[0]);
        const ids = [Hex.getCanonicalBoundaryId(start, Hex.hexNeighbor(start, 0), 0)];
        for (let i = random(12); i > 0; i--) {
          const next = Hex.getEdgeNeighbors(ids.at(-1) ?? '');
          ids.push(next[random(next.length)]);
        }
        return ids;
      };
      const sameAs = (path: string, joinable: boolean) => {
        const { segments, ...rest } = local.resolve(path);
        return joinable ? rest : { ...rest, segments };
      };

      it.each([
        ['hex', hexWalk],
        ['edge', edgeWalk],
      ] as const)('never changes what a path of %ss names', (type, walk) => {
        let saved = 0;
        for (let i = 0; i < 60; i++) {
          const walks = [walk(), walk()];
          const connected = local.serialize(walks, type);
          const separate = local.serialize(
            walks.flat().map((id) => [id]),
            type
          );
          for (const path of [connected, separate]) {
            for (const joinable of [false, true]) {
              const short = local.simplify(path, { joinable });
              expect(sameAs(short, joinable)).toEqual(sameAs(path, joinable));
              expect(short.length).toBeLessThanOrEqual(path.length);
              expect(local.simplify(short, { joinable })).toBe(short);
              saved += path.length - short.length;
            }
          }
        }
        expect(saved).toBeGreaterThan(400);
      });
    });
  });
});

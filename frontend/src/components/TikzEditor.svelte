<script lang="ts">
  import { flushSync, onMount } from 'svelte';
  import {
    alignShapes,
    anchorPoint,
    connections,
    deleteShapes,
    defaultRoute,
    insertWaypoint,
    linkGeometry,
    moveRouteHandle,
    translateRoute,
    resolveLink,
    shapeSize,
    type Anchor,
    type Direction,
    type ArrowTip,
    type LineStyle,
    type Shape,
    type Stroke,
    type Link,
    type LinkRoute,
    type RoutingMode,
  } from '../lib/tikz-assets';

  type Point = { x: number; y: number };
  type Tool = 'select' | 'pan' | 'rect' | 'circle' | 'diamond' | 'text' | 'connect';
  type Snapshot = { items: Shape[]; arrows: boolean; stroke: Stroke };
  type Corner = 'nw' | 'ne' | 'sw' | 'se';
  type Drag =
    | { kind: 'move'; origin: Point; initial: Point[]; before: Snapshot; anchor: number }
    | { kind: 'resize'; index: number; opposite: Point; corner: Corner; before: Snapshot }
    | { kind: 'route'; edge: number; index: number; before: Snapshot }
    | { kind: 'pan'; client: Point; start: Point }
    | { kind: 'select'; start: Point; end: Point; prior: number[] }
    | { kind: 'connect'; from: number; anchor: Anchor; start: Point; end: Point };
  let {
    items = $bindable(),
    arrows = $bindable(),
    stroke = $bindable(),
  }: { items: Shape[]; arrows: boolean; stroke: Stroke } = $props();
  let tool = $state<Tool>('select');
  let selected = $state<number[]>([]);
  let edgeIndex = $state(-1);
  let links = $derived(arrows ? connections(items.length, stroke.links) : []);
  let node = $derived(
    selected.length === 1 && selected[0] !== undefined ? items[selected[0]] : undefined,
  );
  let edge = $derived(links[edgeIndex]);
  let edgeStyle = $derived(edge ? resolveLink(edge, stroke) : undefined);
  let pendingFrom = $state<{ index: number; anchor: Anchor } | undefined>();
  let undoStack = $state<Snapshot[]>([]);
  let redoStack = $state<Snapshot[]>([]);
  let zoom = $state(1);
  let pan = $state<Point>({ x: 0, y: 0 });
  let snap = $state(true);
  let board: SVGSVGElement;
  let labelField = $state<HTMLInputElement>();
  let drag = $state<Drag | undefined>();
  let guide = $state<{ x?: number; y?: number }>({});
  const W = 560;
  let H = $state(310);
  onMount(() => {
    const observer = new ResizeObserver(() => {
      const { width, height } = board.getBoundingClientRect();
      if (width > 0 && height > 0) H = Math.max(40, (W * height) / width);
    });
    observer.observe(board);
    return () => observer.disconnect();
  });
  const tools: { id: Tool; label: string; icon: string; shortcut: string }[] = [
    { id: 'select', label: 'Sélectionner', icon: 'M5 3l14 11-7 1-3 6-4-18z', shortcut: 'V' },
    {
      id: 'pan',
      label: 'Déplacer le canevas',
      icon: 'M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3',
      shortcut: 'H',
    },
    { id: 'rect', label: 'Rectangle', icon: 'M3 5h18v14H3z', shortcut: 'R' },
    { id: 'circle', label: 'Cercle', icon: 'M12 3a9 9 0 1 0 .01 0Z', shortcut: 'C' },
    { id: 'diamond', label: 'Losange', icon: 'M12 2 22 12 12 22 2 12z', shortcut: 'D' },
    { id: 'text', label: 'Texte', icon: 'M4 5h16M12 5v14M8 19h8', shortcut: 'T' },
    { id: 'connect', label: 'Connecteur', icon: 'M3 12h18m-7-7 7 7-7 7', shortcut: 'L' },
  ];
  const routeTools: { id: RoutingMode; label: string; icon: string }[] = [
    { id: 'straight', label: 'Tracé droit', icon: 'M3 18 21 6' },
    { id: 'polyline', label: 'Tracé à segments libres', icon: 'M3 18 9 6 15 15 21 6' },
    { id: 'orthogonal', label: 'Tracé coudé à 90°', icon: 'M3 18h9V6h9' },
    { id: 'curve', label: 'Tracé courbe de Bézier', icon: 'M3 18C21 18 3 6 21 6' },
  ];
  const directionTools: { id: Direction; label: string; icon: string }[] = [
    { id: '-', label: 'Ligne sans flèche', icon: 'M3 12h18' },
    { id: '->', label: 'Flèche directe', icon: 'M3 12h18m-6-6 6 6-6 6' },
    { id: '<-', label: 'Flèche inverse', icon: 'M21 12H3m6-6-6 6 6 6' },
    { id: '<->', label: 'Flèche double', icon: 'M3 12h18m-6-6 6 6-6 6M9 6l-6 6 6 6' },
  ];
  const tipTools: { id: ArrowTip; label: string; icon: string }[] = [
    { id: 'default', label: 'Pointe standard', icon: 'M12 7 21 12 12 17Z' },
    { id: 'latex', label: 'Pointe Latex', icon: 'M11 5 21 12 11 19 13 12Z' },
    { id: 'stealth', label: 'Pointe Stealth', icon: 'M9 6 21 12 9 18 14 12Z' },
  ];
  const anchorNames: Anchor[] = ['auto', 'north', 'east', 'south', 'west'];
  const anchorLabel: Record<Anchor, string> = {
    auto: 'Automatique',
    north: 'Haut',
    east: 'Droite',
    south: 'Bas',
    west: 'Gauche',
  };
  const cornerLabels: Record<Corner, string> = {
    nw: 'haut gauche',
    ne: 'haut droite',
    sw: 'bas gauche',
    se: 'bas droite',
  };
  const corners: Corner[] = ['nw', 'ne', 'sw', 'se'];
  const fills = ['none', '#FFFFFF', '#DDE6FF', '#D9EFFC', '#D8F5E7', '#FAF2DC', '#FBE0E0'];
  const styles: LineStyle[] = ['solid', 'dashed', 'dotted', 'dash dot'];
  const styleLabel: Record<LineStyle, string> = {
    solid: 'Continu',
    dashed: 'Tirets',
    dotted: 'Pointillés',
    'dash dot': 'Tiret-point',
  };
  const dashArray: Record<LineStyle, string | undefined> = {
    solid: undefined,
    dashed: '6 4',
    dotted: '1 4',
    'dash dot': '6 3 1 3',
  };
  const shapes: Shape['type'][] = ['rect', 'circle', 'diamond', 'text'];
  const shapeLabel: Record<Shape['type'], string> = {
    rect: 'Rectangle',
    circle: 'Cercle',
    diamond: 'Losange',
    text: 'Texte',
  };
  const round = (n: number) => Math.round(n * 1000) / 1000;
  const bounded = (n: number) => round(Math.min(39900, Math.max(-39900, n)));
  const snapValue = (n: number) => (snap ? Math.round(n / 10) * 10 : round(n));
  const displayCm = (n: number) => round(n / 40);
  const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
  function required<T>(value: T | undefined): T {
    if (value === undefined) throw Error('Élément de dessin introuvable.');
    return value;
  }
  function snapshot(): Snapshot {
    return clone({ items, arrows, stroke });
  }
  function remember(before: Snapshot) {
    if (JSON.stringify(before) === JSON.stringify(snapshot())) return;
    undoStack = [...undoStack.slice(-99), before];
    redoStack = [];
  }
  function transact(action: () => void) {
    const before = snapshot();
    flushSync(action);
    remember(before);
  }
  function restore(value: Snapshot) {
    items = clone(value.items);
    arrows = value.arrows;
    stroke = clone(value.stroke);
    selected = selected.filter((i) => i < value.items.length);
    edgeIndex = -1;
    pendingFrom = undefined;
  }
  function undo() {
    if (!undoStack.length) return;
    const previous = required(undoStack[undoStack.length - 1]);
    redoStack = [...redoStack.slice(-99), snapshot()];
    undoStack = undoStack.slice(0, -1);
    restore(previous);
  }
  function redo() {
    if (!redoStack.length) return;
    const next = required(redoStack[redoStack.length - 1]);
    undoStack = [...undoStack.slice(-99), snapshot()];
    redoStack = redoStack.slice(0, -1);
    restore(next);
  }
  function chooseTool(next: Tool) {
    tool = next;
    pendingFrom = undefined;
  }
  function point(e: { clientX: number; clientY: number }): Point {
    const matrix = board.getScreenCTM();
    if (!matrix) return { x: 0, y: 0 };
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse());
    return { x: p.x, y: p.y };
  }
  function setLinks(next: Link[]) {
    stroke = { ...stroke, links: next };
    arrows = true;
  }
  function selectNode(index: number, additive = false) {
    edgeIndex = -1;
    if (additive)
      selected = selected.includes(index)
        ? selected.filter((i) => i !== index)
        : [...selected, index];
    else selected = [index];
  }
  function addNode(kind: Shape['type'], p: Point) {
    if (items.length >= 500) return;
    transact(() => {
      const oldLinks = clone(links);
      setLinks(oldLinks);
      const index = items.length;
      const text = String.fromCharCode(65 + (index % 26));
      const width = kind === 'circle' ? 50 : kind === 'diamond' ? 94 : 96;
      const height = kind === 'circle' ? width : kind === 'diamond' ? 70 : 44;
      items = [
        ...items,
        {
          type: kind,
          text,
          x: bounded(snapValue(p.x)),
          y: bounded(snapValue(p.y)),
          width,
          height,
          ...(kind === 'rect' && { rounded: true }),
        },
      ];
      selectNode(index);
    });
  }
  function updateNode(patch: Partial<Shape>) {
    if (selected.length !== 1 || !node) return;
    const i = required(selected[0]);
    transact(() => {
      items = items.map((item, j) => (j === i ? { ...item, ...patch } : item));
    });
  }
  function updateDimension(axis: 'width' | 'height', value: number) {
    if (!node || !Number.isFinite(value)) return;
    const dim = round(Math.max(8, Math.min(40000, value * 40)));
    const size = shapeSize(node);
    updateNode(node.type === 'circle' ? { width: dim, height: dim } : { ...size, [axis]: dim });
  }
  function updatePosition(axis: 'x' | 'y', value: number) {
    if (Number.isFinite(value)) updateNode({ [axis]: bounded(value * 40) });
  }
  function updateEdge(patch: Partial<Link>) {
    if (!edge) return;
    transact(() =>
      setLinks(links.map((link, i) => (i === edgeIndex ? { ...link, ...patch } : link))),
    );
  }
  function setRoute(route: LinkRoute | undefined) {
    if (!edge) return;
    transact(() =>
      setLinks(
        links.map((l, i) => {
          if (i !== edgeIndex) return l;
          const next = { ...l };
          if (route) next.route = route;
          else delete next.route;
          return next;
        }),
      ),
    );
  }
  function routingMode(mode: RoutingMode) {
    if (!edge || (edge.route?.type ?? 'straight') === mode) return;
    chooseTool('select');
    setRoute(defaultRoute(mode, required(items[edge.from]), required(items[edge.to]), edge));
  }
  function setRouteAxis(axis: 'x' | 'y') {
    if (!edge || edge.route?.type !== 'orthogonal') return;
    const handle = required(
      linkGeometry(required(items[edge.from]), required(items[edge.to]), edge).handles[0],
    );
    setRoute({ type: 'orthogonal', axis, position: bounded(handle[axis]) });
  }
  function editHandle(index: number, coordinate: 'x' | 'y', cmValue: number) {
    if (!edge?.route || !Number.isFinite(cmValue)) return;
    const handle = required(
      linkGeometry(required(items[edge.from]), required(items[edge.to]), edge).handles[index],
    );
    setRoute(
      moveRouteHandle(edge.route, index, { ...handle, [coordinate]: bounded(cmValue * 40) }),
    );
  }
  function addWaypointAt(p?: Point) {
    if (!edge) return;
    const a = required(items[edge.from]),
      b = required(items[edge.to]);
    const g = linkGeometry(a, b, edge);
    setRoute(insertWaypoint(a, b, edge, p ?? g.labelAt));
  }
  function removeWaypoint(index: number) {
    if (edge?.route?.type !== 'polyline') return;
    const points = edge.route.points.filter((_, i) => i !== index);
    setRoute(points.length ? { type: 'polyline', points } : undefined);
  }
  function beginRouteHandle(e: PointerEvent, index: number) {
    e.stopPropagation();
    e.preventDefault();
    if (e.button !== 0 || !edge?.route) return;
    board.focus();
    drag = { kind: 'route', edge: edgeIndex, index, before: snapshot() };
    board.setPointerCapture(e.pointerId);
  }
  function handleKey(e: KeyboardEvent, index: number, handle: Point) {
    if (!edge?.route) return;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
      e.preventDefault();
      e.stopPropagation();
      const step = e.shiftKey ? 10 : 1;
      const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
      const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
      setRoute(moveRouteHandle(edge.route, index, { x: handle.x + dx, y: handle.y + dy }));
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      e.stopPropagation();
      removeWaypoint(index);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      e.stopPropagation();
    }
  }
  function removeSelected() {
    if (!selected.length && edgeIndex < 0) return;
    transact(() => {
      if (edgeIndex >= 0) setLinks(links.filter((_, i) => i !== edgeIndex));
      else {
        const updated = deleteShapes(items, links, selected);
        items = updated.items;
        setLinks(updated.links);
      }
      selected = [];
      edgeIndex = -1;
      pendingFrom = undefined;
    });
  }
  function duplicate() {
    if (!selected.length || items.length + selected.length > 500) return;
    transact(() => {
      const before = items.length;
      const map = new Map(selected.map((old, i) => [old, before + i]));
      const copy = selected.map((i) => ({
        ...required(items[i]),
        x: bounded(required(items[i]).x + 20),
        y: bounded(required(items[i]).y + 20),
      }));
      const copyLinks = links
        .filter((l) => map.has(l.from) && map.has(l.to))
        .map((l) => ({
          ...l,
          from: required(map.get(l.from)),
          to: required(map.get(l.to)),
          ...(l.route && { route: translateRoute(l.route, 20, 20) }),
        }));
      setLinks([...links, ...copyLinks]);
      items = [...items, ...copy];
      selected = Array.from({ length: copy.length }, (_, i) => before + i);
    });
  }
  function align(mode: Parameters<typeof alignShapes>[2]) {
    transact(() => {
      items = alignShapes(items, selected, mode);
    });
  }
  function changeZoom(next: number) {
    const value = Math.max(0.25, Math.min(4, next));
    const center = { x: pan.x + W / zoom / 2, y: pan.y + H / zoom / 2 };
    pan = { x: center.x - W / value / 2, y: center.y - H / value / 2 };
    zoom = value;
  }
  function fit() {
    if (!items.length) {
      zoom = 1;
      pan = { x: 0, y: 0 };
      return;
    }
    const handles = links.flatMap(
      (l) => linkGeometry(required(items[l.from]), required(items[l.to]), l).handles,
    );
    const left = Math.min(
      ...items.map((it) => it.x - shapeSize(it).width / 2),
      ...handles.map((p) => p.x),
    );
    const right = Math.max(
      ...items.map((it) => it.x + shapeSize(it).width / 2),
      ...handles.map((p) => p.x),
    );
    const top = Math.min(
      ...items.map((it) => it.y - shapeSize(it).height / 2),
      ...handles.map((p) => p.y),
    );
    const bottom = Math.max(
      ...items.map((it) => it.y + shapeSize(it).height / 2),
      ...handles.map((p) => p.y),
    );
    zoom = Math.max(0.25, Math.min(4, W / (right - left + 80), H / (bottom - top + 80)));
    pan = { x: (left + right - W / zoom) / 2, y: (top + bottom - H / zoom) / 2 };
  }
  function beginBackground(e: PointerEvent) {
    if (e.button !== 0 && e.button !== 1) return;
    if (e.button === 1) e.preventDefault();
    board.focus();
    const p = point(e);
    if (tool === 'pan' || e.button === 1) {
      drag = { kind: 'pan', client: { x: e.clientX, y: e.clientY }, start: { ...pan } };
    } else if (tool === 'select') {
      const prior = e.shiftKey || e.ctrlKey || e.metaKey ? [...selected] : [];
      selected = prior;
      edgeIndex = -1;
      drag = { kind: 'select', start: p, end: p, prior };
    } else if (tool === 'connect') {
      pendingFrom = undefined;
      selected = [];
      edgeIndex = -1;
      return;
    } else {
      addNode(tool, p);
      return;
    }
    board.setPointerCapture(e.pointerId);
  }
  function beginConnection(e: PointerEvent, index: number, anchor: Anchor = 'auto') {
    e.stopPropagation();
    e.preventDefault();
    if (e.button !== 0) return;
    if (pendingFrom && pendingFrom.index !== index) {
      connect(pendingFrom.index, index, pendingFrom.anchor, anchor);
      pendingFrom = undefined;
      return;
    }
    if (pendingFrom?.index === index) pendingFrom = undefined;
    const p = point(e);
    drag = { kind: 'connect', from: index, anchor, start: p, end: p };
    selectNode(index);
    board.setPointerCapture(e.pointerId);
  }
  function beginNode(e: PointerEvent, index: number) {
    if (tool === 'connect') {
      beginConnection(e, index);
      return;
    }
    if (tool === 'pan' || e.button === 1) {
      e.stopPropagation();
      beginBackground(e);
      return;
    }
    e.stopPropagation();
    if (e.button !== 0) return;
    if (tool !== 'select') {
      chooseTool('select');
    }
    board.focus();
    const additive = e.shiftKey || e.ctrlKey || e.metaKey;
    if (additive || !selected.includes(index)) selectNode(index, additive);
    if (!selected.includes(index)) return;
    drag = {
      kind: 'move',
      origin: point(e),
      initial: items.map(({ x, y }) => ({ x, y })),
      before: snapshot(),
      anchor: index,
    };
    board.setPointerCapture(e.pointerId);
  }
  function beginResize(e: PointerEvent, index: number, corner: Corner) {
    e.stopPropagation();
    e.preventDefault();
    if (e.button !== 0) return;
    const it = required(items[index]);
    const size = shapeSize(it);
    selectNode(index);
    drag = {
      kind: 'resize',
      index,
      corner,
      opposite: {
        x: it.x + ((corner.endsWith('w') ? 1 : -1) * size.width) / 2,
        y: it.y + ((corner.startsWith('n') ? 1 : -1) * size.height) / 2,
      },
      before: snapshot(),
    };
    board.setPointerCapture(e.pointerId);
  }
  function movePointer(e: PointerEvent) {
    if (!drag) return;
    const p = point(e),
      d = drag;
    if (d.kind === 'pan') {
      const scale = board.getScreenCTM()?.a ?? 1;
      pan = {
        x: d.start.x - (e.clientX - d.client.x) / scale,
        y: d.start.y - (e.clientY - d.client.y) / scale,
      };
    } else if (d.kind === 'select' || d.kind === 'connect') {
      d.end = p;
    } else if (d.kind === 'route') {
      const current = links[d.edge];
      if (!current?.route) return;
      const next = moveRouteHandle(current.route, d.index, {
        x: snapValue(p.x),
        y: snapValue(p.y),
      });
      setLinks(links.map((l, i) => (i === d.edge ? { ...l, route: next } : l)));
    } else if (d.kind === 'move') {
      const start = required(d.initial[d.anchor]);
      let x = snapValue(start.x + p.x - d.origin.x),
        y = snapValue(start.y + p.y - d.origin.y);
      guide = {};
      if (snap) {
        const other = items.filter((_, i) => !selected.includes(i));
        const gx = other.find((it) => Math.abs(it.x - x) <= 5 / zoom);
        const gy = other.find((it) => Math.abs(it.y - y) <= 5 / zoom);
        if (gx) {
          x = gx.x;
          guide.x = x;
        }
        if (gy) {
          y = gy.y;
          guide.y = y;
        }
      }
      const dx = x - start.x,
        dy = y - start.y;
      items = items.map((it, i) =>
        selected.includes(i)
          ? {
              ...it,
              x: bounded(required(d.initial[i]).x + dx),
              y: bounded(required(d.initial[i]).y + dy),
            }
          : it,
      );
      // A group move translates its internal routes along with the objects.
      const previous = connections(d.before.items.length, d.before.stroke.links);
      if (
        d.before.arrows &&
        previous.some((l) => l.route && selected.includes(l.from) && selected.includes(l.to))
      ) {
        setLinks(
          previous.map((l) =>
            l.route && selected.includes(l.from) && selected.includes(l.to)
              ? { ...l, route: translateRoute(l.route, dx, dy) }
              : l,
          ),
        );
      }
    } else {
      const shape = required(items[d.index]);
      const sx = d.corner.endsWith('w') ? -1 : 1,
        sy = d.corner.startsWith('n') ? -1 : 1;
      let width = Math.max(12, Math.min(40000, sx * (snapValue(p.x) - d.opposite.x)));
      let height = Math.max(12, Math.min(40000, sy * (snapValue(p.y) - d.opposite.y)));
      if (shape.type === 'circle' || e.shiftKey) width = height = Math.max(width, height);
      items = items.map((it, i) =>
        i === d.index
          ? {
              ...it,
              width: round(width),
              height: round(height),
              x: bounded(d.opposite.x + (sx * width) / 2),
              y: bounded(d.opposite.y + (sy * height) / 2),
            }
          : it,
      );
    }
  }
  function nearestTarget(p: Point, exclude: number): { index: number; anchor: Anchor } | undefined {
    for (let i = items.length - 1; i >= 0; i--) {
      if (i === exclude) continue;
      const it = required(items[i]),
        size = shapeSize(it);
      for (const a of anchorNames.slice(1)) {
        const end = anchorPoint(it, p, a);
        if (Math.hypot(p.x - end.x, p.y - end.y) < 9 / zoom) return { index: i, anchor: a };
      }
      if (Math.abs(it.x - p.x) <= size.width / 2 && Math.abs(it.y - p.y) <= size.height / 2)
        return { index: i, anchor: 'auto' };
    }
    return undefined;
  }
  function connect(
    from: number,
    to: number,
    fromAnchor: Anchor = 'auto',
    toAnchor: Anchor = 'auto',
  ) {
    if (from === to || links.length >= 2000) return;
    const duplicate = links.findIndex(
      (l) =>
        l.from === from &&
        l.to === to &&
        (l.fromAnchor ?? 'auto') === fromAnchor &&
        (l.toAnchor ?? 'auto') === toAnchor,
    );
    if (duplicate >= 0) {
      selected = [];
      edgeIndex = duplicate;
      return;
    }
    transact(() => {
      const next = [...links, { from, to, fromAnchor, toAnchor }];
      selected = [];
      edgeIndex = next.length - 1;
      setLinks(next);
    });
  }
  function finishPointer(e: PointerEvent) {
    if (!drag) return;
    const d = drag;
    if (d.kind === 'move' || d.kind === 'resize' || d.kind === 'route') {
      flushSync();
      remember(d.before);
    } else if (d.kind === 'select') {
      const left = Math.min(d.start.x, d.end.x),
        right = Math.max(d.start.x, d.end.x);
      const top = Math.min(d.start.y, d.end.y),
        bottom = Math.max(d.start.y, d.end.y);
      if (right - left > 2 || bottom - top > 2)
        selected = [
          ...new Set([
            ...d.prior,
            ...items
              .map((it, i) => {
                const size = shapeSize(it);
                return it.x + size.width / 2 >= left &&
                  it.x - size.width / 2 <= right &&
                  it.y + size.height / 2 >= top &&
                  it.y - size.height / 2 <= bottom
                  ? i
                  : -1;
              })
              .filter((i) => i >= 0),
          ]),
        ];
    } else if (d.kind === 'connect') {
      const p = point(e),
        target = nearestTarget(p, d.from);
      if (target) {
        connect(d.from, target.index, d.anchor, target.anchor);
        pendingFrom = undefined;
      } else if (Math.hypot(d.start.x - p.x, d.start.y - p.y) < 6 / zoom)
        pendingFrom = { index: d.from, anchor: d.anchor };
    }
    drag = undefined;
    guide = {};
    if (board.hasPointerCapture(e.pointerId)) board.releasePointerCapture(e.pointerId);
  }
  function cancelPointer() {
    if (drag?.kind === 'move' || drag?.kind === 'resize' || drag?.kind === 'route')
      restore(drag.before);
    drag = undefined;
    guide = {};
  }
  function selectEdge(index: number) {
    selected = [];
    edgeIndex = index;
    chooseTool('select');
  }
  function nodeKey(e: KeyboardEvent, i: number) {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.stopPropagation();
    e.preventDefault();
    if (tool === 'connect') {
      if (pendingFrom && pendingFrom.index !== i) {
        connect(pendingFrom.index, i, pendingFrom.anchor);
        pendingFrom = undefined;
      } else {
        pendingFrom = { index: i, anchor: 'auto' };
        selectNode(i);
      }
    } else selectNode(i, e.shiftKey || e.ctrlKey || e.metaKey);
  }
  function keyboard(e: KeyboardEvent) {
    if (
      e.target instanceof HTMLInputElement ||
      e.target instanceof HTMLTextAreaElement ||
      e.target instanceof HTMLSelectElement
    )
      return;
    const modifier = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();
    if (modifier && key === 'z') {
      e.preventDefault();
      e.stopPropagation();
      if (e.shiftKey) redo();
      else undo();
      return;
    }
    if (modifier && key === 'y') {
      e.preventDefault();
      e.stopPropagation();
      redo();
      return;
    }
    if (modifier && key === 'a') {
      e.preventDefault();
      selected = items.map((_, i) => i);
      edgeIndex = -1;
      return;
    }
    if (modifier && key === 'd') {
      e.preventDefault();
      duplicate();
      return;
    }
    if (e.key === 'Escape') {
      if (pendingFrom || tool !== 'select' || selected.length || edgeIndex >= 0) {
        e.stopPropagation();
        chooseTool('select');
        selected = [];
        edgeIndex = -1;
      }
      return;
    }
    if ((e.key === 'Delete' || e.key === 'Backspace') && (selected.length || edgeIndex >= 0)) {
      e.preventDefault();
      removeSelected();
      return;
    }
    if (selected.length && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
      e.preventDefault();
      const step = e.shiftKey ? 10 : 1;
      const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
      const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
      transact(() => {
        items = items.map((it, i) =>
          selected.includes(i) ? { ...it, x: bounded(it.x + dx), y: bounded(it.y + dy) } : it,
        );
        if (links.some((l) => l.route && selected.includes(l.from) && selected.includes(l.to)))
          setLinks(
            links.map((l) =>
              l.route && selected.includes(l.from) && selected.includes(l.to)
                ? { ...l, route: translateRoute(l.route, dx, dy) }
                : l,
            ),
          );
      });
      return;
    }
    if (!modifier && !e.altKey) {
      const pressed = tools.find((t) => t.shortcut.toLowerCase() === key);
      if (pressed) {
        e.preventDefault();
        chooseTool(pressed.id);
      }
    }
    if (e.target === board && e.key === 'Enter' && shapes.includes(tool as Shape['type'])) {
      e.preventDefault();
      addNode(tool as Shape['type'], { x: pan.x + W / zoom / 2, y: pan.y + H / zoom / 2 });
    }
  }
  function cornerPoint(it: Shape, corner: Corner) {
    const { width, height } = shapeSize(it);
    return {
      x: it.x + ((corner.endsWith('w') ? -1 : 1) * width) / 2,
      y: it.y + ((corner.startsWith('n') ? -1 : 1) * height) / 2,
    };
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions (Delegates editor shortcuts to keyboard-operable descendant controls.) -->
<section class="tikz-workshop" aria-label="Éditeur de dessin TikZ" onkeydown={keyboard}>
  <div class="toolbar" aria-label="Outils de dessin">
    <div class="group">
      <button
        title="Annuler (Ctrl+Z)"
        aria-label="Annuler"
        disabled={!undoStack.length}
        onclick={undo}
      >
        ↶
      </button>
      <button
        title="Rétablir (Ctrl+Y)"
        aria-label="Rétablir"
        disabled={!redoStack.length}
        onclick={redo}
      >
        ↷
      </button>
      <button
        title="Dupliquer la sélection (Ctrl+D)"
        aria-label="Dupliquer la sélection"
        disabled={!selected.length}
        onclick={duplicate}
      >
        ⧉
      </button>
      <button
        title="Supprimer la sélection"
        aria-label="Supprimer la sélection"
        disabled={!selected.length && edgeIndex < 0}
        onclick={removeSelected}
      >
        ×
      </button>
    </div>
    {#if edge && edgeStyle}
      <div class="group edge-tools" role="group" aria-label="Type de tracé">
        {#each routeTools as item (item.id)}
          <button
            title={item.label}
            aria-label={item.label}
            aria-pressed={(edge.route?.type ?? 'straight') === item.id}
            onclick={() => routingMode(item.id)}
          >
            <svg
              aria-hidden="true"
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.7"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <path d={item.icon} />
            </svg>
          </button>
        {/each}
      </div>
      <div class="group edge-tools" role="group" aria-label="Sens de la flèche">
        {#each directionTools as item (item.id)}
          <button
            title={item.label}
            aria-label={item.label}
            aria-pressed={edgeStyle.direction === item.id}
            onclick={() => updateEdge({ direction: item.id })}
          >
            <svg
              aria-hidden="true"
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.7"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <path d={item.icon} />
            </svg>
          </button>
        {/each}
      </div>
      <div class="group edge-tools" role="group" aria-label="Type de flèche">
        {#each tipTools as item (item.id)}
          <button
            title={item.label}
            aria-label={item.label}
            aria-pressed={edgeStyle.tip === item.id}
            onclick={() => updateEdge({ tip: item.id })}
          >
            <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
              <path
                d="M3 12h12"
                fill="none"
                stroke="currentColor"
                stroke-width="1.7"
                stroke-linecap="round"
              />
              <path d={item.icon} />
            </svg>
          </button>
        {/each}
      </div>
    {:else}
      <div class="group">
        <button
          aria-label="Aligner à gauche"
          title="Aligner à gauche"
          disabled={selected.length < 2}
          onclick={() => align('left')}
        >
          ⇤
        </button>
        <button
          aria-label="Aligner en colonne"
          title="Aligner en colonne"
          disabled={selected.length < 2}
          onclick={() => align('center')}
        >
          │
        </button>
        <button
          aria-label="Aligner à droite"
          title="Aligner à droite"
          disabled={selected.length < 2}
          onclick={() => align('right')}
        >
          ⇥
        </button>
        <button
          aria-label="Aligner en haut"
          title="Aligner en haut"
          disabled={selected.length < 2}
          onclick={() => align('top')}
        >
          ↟
        </button>
        <button
          aria-label="Aligner en ligne"
          title="Aligner en ligne"
          disabled={selected.length < 2}
          onclick={() => align('middle')}
        >
          ─
        </button>
        <button
          aria-label="Aligner en bas"
          title="Aligner en bas"
          disabled={selected.length < 2}
          onclick={() => align('bottom')}
        >
          ↡
        </button>
        <button
          aria-label="Distribuer horizontalement"
          title="Distribuer horizontalement"
          disabled={selected.length < 3}
          onclick={() => align('distribute-x')}
        >
          ↔
        </button>
        <button
          aria-label="Distribuer verticalement"
          title="Distribuer verticalement"
          disabled={selected.length < 3}
          onclick={() => align('distribute-y')}
        >
          ↕
        </button>
      </div>
    {/if}
    <div class="group zoomtools">
      <button
        aria-label="Grille magnétique"
        title="Grille et guides magnétiques"
        aria-pressed={snap}
        onclick={() => (snap = !snap)}
      >
        ▦
      </button>
      <button
        aria-label="Réduire le zoom"
        title="Réduire le zoom"
        onclick={() => changeZoom(zoom / 1.25)}
      >
        −
      </button>
      <output aria-label="Niveau de zoom">{Math.round(zoom * 100)} %</output>
      <button
        aria-label="Agrandir le zoom"
        title="Agrandir le zoom"
        onclick={() => changeZoom(zoom * 1.25)}
      >
        +
      </button>
      <button title="Ajuster à la vue" aria-label="Ajuster à la vue" onclick={fit}>⊡</button>
    </div>
  </div>
  <div class="work-area">
    <div class="canvas-wrap">
      <div class="toolrail" aria-label="Palette d'outils">
        {#each tools as item (item.id)}
          <button
            title={item.label + ' (' + item.shortcut + ')'}
            aria-label={item.label}
            aria-pressed={tool === item.id}
            onclick={() => chooseTool(item.id)}
          >
            <svg
              aria-hidden="true"
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.7"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <path d={item.icon} />
            </svg>
          </button>
        {/each}
      </div>
      <div class="canvas-shell">
        <!-- svelte-ignore a11y_no_noninteractive_tabindex (Keyboard-operable SVG canvas with its own application role.) -->
        <svg
          class="canvas"
          class:pan-mode={tool === 'pan'}
          class:placing={tool !== 'select' && tool !== 'pan'}
          data-testid="tikz-canvas"
          aria-label="Canevas TikZ"
          role="application"
          tabindex="0"
          bind:this={board}
          viewBox={`${pan.x} ${pan.y} ${W / zoom} ${H / zoom}`}
          onpointerdown={beginBackground}
          onpointermove={movePointer}
          onpointerup={finishPointer}
          onpointercancel={cancelPointer}
          onlostpointercapture={cancelPointer}
        >
          <defs>
            <pattern id="tikz-grid" width="10" height="10" patternUnits="userSpaceOnUse">
              <circle cx="0" cy="0" r="0.65" fill="#c8cedb" />
            </pattern>
            {#each links as link, i (i)}
              {@const s = resolveLink(link, stroke)}
              <marker
                id={`tikz-tip-${i}`}
                viewBox="0 0 10 10"
                markerWidth="5"
                markerHeight="5"
                refX="9"
                refY="5"
                orient="auto-start-reverse"
              >
                <path
                  d={s.tip === 'stealth'
                    ? 'M0,1 L10,5 L0,9 L3,5Z'
                    : s.tip === 'latex'
                      ? 'M0,0 L10,5 L0,10 L2,5Z'
                      : 'M0,1 L10,5 L0,9Z'}
                  fill={s.color}
                />
              </marker>
            {/each}
          </defs>
          <rect x={pan.x} y={pan.y} width={W / zoom} height={H / zoom} fill="#fcfdff" />
          {#if snap}<rect
              x={pan.x}
              y={pan.y}
              width={W / zoom}
              height={H / zoom}
              fill="url(#tikz-grid)"
              pointer-events="none"
            />{/if}
          {#if !items.length}<text
              x={pan.x + W / zoom / 2}
              y={pan.y + H / zoom / 2}
              text-anchor="middle"
              fill="#6f7b91"
              font-size={12 / zoom}
              pointer-events="none"
            >
              Choisissez une forme pour commencer
            </text>{/if}
          {#each links as link, i (i)}
            {@const a = required(items[link.from])}
            {@const b = required(items[link.to])}
            {@const geometry = linkGeometry(a, b, link)}
            {@const s = resolveLink(link, stroke)}
            <g
              role="button"
              tabindex="0"
              aria-label={`Connecteur ${link.from + 1} vers ${link.to + 1}`}
              aria-pressed={edgeIndex === i}
              class="edge"
              onpointerdown={(e) => {
                if (tool === 'pan' || e.button === 1) return;
                e.stopPropagation();
                selectEdge(i);
              }}
              onkeydown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  e.stopPropagation();
                  selectEdge(i);
                }
              }}
              ondblclick={(e) => {
                e.stopPropagation();
                if (tool !== 'pan' && (!link.route || link.route.type === 'polyline')) {
                  selectEdge(i);
                  flushSync();
                  addWaypointAt(point(e));
                }
              }}
            >
              <path d={geometry.path} fill="none" stroke="transparent" stroke-width={12 / zoom} />
              {#if edgeIndex === i}<path
                  d={geometry.path}
                  fill="none"
                  stroke="#a9b4ff"
                  stroke-width={s.weight * 1.5 + 5 / zoom}
                  pointer-events="none"
                />{/if}
              <path
                d={geometry.path}
                fill="none"
                stroke={s.color}
                stroke-width={s.weight * 1.4}
                stroke-dasharray={dashArray[s.lineStyle]}
                marker-start={s.direction.includes('<') ? `url(#tikz-tip-${i})` : undefined}
                marker-end={s.direction.includes('>') ? `url(#tikz-tip-${i})` : undefined}
                pointer-events="none"
              />
              {#if link.label}<text
                  x={geometry.labelAt.x}
                  y={geometry.labelAt.y + (link.labelSide === 'below' ? 13 : -7)}
                  text-anchor="middle"
                  font-size="10"
                  fill="#1e293b"
                  paint-order="stroke"
                  stroke="#fcfdff"
                  stroke-width="2"
                >
                  {link.label}
                </text>{/if}
            </g>
          {/each}
          {#each items as it, i (i)}
            {@const size = shapeSize(it)}
            {@const fill =
              it.type === 'text' || it.fill === 'none' ? 'transparent' : (it.fill ?? '#ffffff')}
            {@const strokeColor = it.type === 'text' ? 'none' : (it.border ?? '#344661')}
            {@const lineWidth = (it.weight ?? 0.8) * 1.4}
            <g
              role="button"
              tabindex="0"
              aria-label={`Forme ${i + 1} ${it.text}`}
              aria-pressed={selected.includes(i)}
              class="shape"
              onpointerdown={(e) => beginNode(e, i)}
              onkeydown={(e) => nodeKey(e, i)}
              ondblclick={() => {
                selectNode(i);
                labelField?.focus();
              }}
            >
              {#if it.type === 'circle'}
                <circle
                  cx={it.x}
                  cy={it.y}
                  r={size.width / 2}
                  {fill}
                  stroke={strokeColor}
                  stroke-width={lineWidth}
                  stroke-dasharray={dashArray[it.lineStyle ?? 'solid']}
                />
              {:else if it.type === 'diamond'}
                <polygon
                  points={`${it.x},${it.y - size.height / 2} ${it.x + size.width / 2},${it.y} ${it.x},${it.y + size.height / 2} ${it.x - size.width / 2},${it.y}`}
                  {fill}
                  stroke={strokeColor}
                  stroke-width={lineWidth}
                  stroke-dasharray={dashArray[it.lineStyle ?? 'solid']}
                />
              {:else}
                <rect
                  x={it.x - size.width / 2}
                  y={it.y - size.height / 2}
                  width={size.width}
                  height={size.height}
                  rx={it.rounded ? 6 : 0}
                  {fill}
                  stroke={strokeColor}
                  stroke-width={lineWidth}
                  stroke-dasharray={dashArray[it.lineStyle ?? 'solid']}
                />
              {/if}
              <text
                x={it.x}
                y={it.y}
                text-anchor="middle"
                dominant-baseline="middle"
                font-size="12"
                fill="#1e293b"
                pointer-events="none"
              >
                {it.text.length > Math.max(5, Math.floor(size.width / 5.7))
                  ? it.text.slice(0, Math.max(4, Math.floor(size.width / 5.7) - 1)) + '…'
                  : it.text}
              </text>
              {#if selected.includes(i) || pendingFrom?.index === i}
                <rect
                  x={it.x - size.width / 2 - 3 / zoom}
                  y={it.y - size.height / 2 - 3 / zoom}
                  width={size.width + 6 / zoom}
                  height={size.height + 6 / zoom}
                  fill="none"
                  stroke="#5568de"
                  stroke-width={1.2 / zoom}
                  pointer-events="none"
                />
              {/if}
            </g>
            {#if selected.length === 1 && selected[0] === i && tool === 'select'}
              {#each corners as corner (corner)}
                {@const p = cornerPoint(it, corner)}
                <rect
                  x={p.x - 3 / zoom}
                  y={p.y - 3 / zoom}
                  width={6 / zoom}
                  height={6 / zoom}
                  fill="#ffffff"
                  stroke="#5568de"
                  stroke-width={1.2 / zoom}
                  class="resize-handle"
                  class:diagonal={corner === 'nw' || corner === 'se'}
                  role="button"
                  tabindex="0"
                  aria-label={`Redimensionner ${cornerLabels[corner]}`}
                  onpointerdown={(e) => beginResize(e, i, corner)}
                  onkeydown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      e.stopPropagation();
                      updateDimension('width', displayCm(size.width) + 0.25);
                    }
                  }}
                />
              {/each}
            {/if}
            {#if tool === 'connect'}
              {#each anchorNames.slice(1) as a (a)}
                {@const p = anchorPoint(it, it, a)}
                <circle
                  cx={p.x}
                  cy={p.y}
                  r={4 / zoom}
                  fill="#fff"
                  stroke="#5568de"
                  stroke-width={1.4 / zoom}
                  class="anchor"
                  role="button"
                  tabindex="0"
                  aria-label={`Ancrage ${anchorLabel[a]} forme ${i + 1}`}
                  onpointerdown={(e) => beginConnection(e, i, a)}
                  onkeydown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.stopPropagation();
                      e.preventDefault();
                      if (pendingFrom && pendingFrom.index !== i) {
                        connect(pendingFrom.index, i, pendingFrom.anchor, a);
                        pendingFrom = undefined;
                      } else {
                        pendingFrom = { index: i, anchor: a };
                        selectNode(i);
                      }
                    }
                  }}
                />
              {/each}
            {/if}
          {/each}
          {#if edge?.route && tool === 'select'}
            {@const g = linkGeometry(required(items[edge.from]), required(items[edge.to]), edge)}
            {#if edge.route.type === 'curve'}
              {#each [[g.start, required(g.handles[0])], [g.end, required(g.handles[1])]] as pair, i (i)}
                <line
                  x1={required(pair[0]).x}
                  y1={required(pair[0]).y}
                  x2={required(pair[1]).x}
                  y2={required(pair[1]).y}
                  stroke="#5568de"
                  stroke-width={1 / zoom}
                  stroke-dasharray="3 3"
                  pointer-events="none"
                />
              {/each}
            {/if}
            {#each g.handles as handle, i (i)}
              <circle
                cx={handle.x}
                cy={handle.y}
                r={5 / zoom}
                fill="#fff"
                stroke="#5568de"
                stroke-width={1.8 / zoom}
                class="route-handle"
                role="button"
                tabindex="0"
                aria-label={edge.route.type === 'orthogonal'
                  ? 'Déplacer le coude'
                  : edge.route.type === 'curve'
                    ? 'Poignée de courbe ' + (i + 1)
                    : 'Point du tracé ' + (i + 1)}
                onpointerdown={(e) => beginRouteHandle(e, i)}
                onkeydown={(e) => handleKey(e, i, handle)}
              />
            {/each}
          {/if}
          {#if drag?.kind === 'select'}
            <rect
              x={Math.min(drag.start.x, drag.end.x)}
              y={Math.min(drag.start.y, drag.end.y)}
              width={Math.abs(drag.start.x - drag.end.x)}
              height={Math.abs(drag.start.y - drag.end.y)}
              fill="#5568de"
              fill-opacity="0.11"
              stroke="#5568de"
              stroke-width={1 / zoom}
              pointer-events="none"
            />
          {:else if drag?.kind === 'connect'}
            {@const start = anchorPoint(required(items[drag.from]), drag.end, drag.anchor)}
            <line
              x1={start.x}
              y1={start.y}
              x2={drag.end.x}
              y2={drag.end.y}
              stroke="#5568de"
              stroke-width={1.5 / zoom}
              stroke-dasharray="5 3"
              pointer-events="none"
            />
          {/if}
          {#if guide.x !== undefined}<line
              x1={guide.x}
              x2={guide.x}
              y1={pan.y}
              y2={pan.y + H / zoom}
              stroke="#5568de"
              stroke-dasharray="4 3"
              stroke-width={1 / zoom}
              pointer-events="none"
            />{/if}
          {#if guide.y !== undefined}<line
              y1={guide.y}
              y2={guide.y}
              x1={pan.x}
              x2={pan.x + W / zoom}
              stroke="#5568de"
              stroke-dasharray="4 3"
              stroke-width={1 / zoom}
              pointer-events="none"
            />{/if}
        </svg>
        <div class="canvas-status" role="status">
          <span>
            {items.length} objet{items.length === 1 ? '' : 's'} · {links.length} lien{links.length ===
            1
              ? ''
              : 's'}
          </span>
          <span>
            {tool === 'connect'
              ? pendingFrom
                ? 'Choisissez la destination'
                : 'Reliez deux objets'
              : tool === 'select'
                ? 'Maj + clic : multi-sélection'
                : tool === 'pan'
                  ? 'Glissez pour déplacer la vue'
                  : 'Cliquez pour placer la forme'}
          </span>
        </div>
      </div>
    </div>
    <aside class="inspector" aria-label="Propriétés du dessin">
      <div class="inspector-heading">
        <strong>Propriétés</strong><span>{edge ? 'Connecteur' : 'Objet'}</span>
      </div>
      {#if node}
        {@const size = shapeSize(node)}
        <div class="inspector-fields">
          <label>
            Texte <input
              bind:this={labelField}
              maxlength="1000"
              value={node.text}
              onchange={(e) => updateNode({ text: e.currentTarget.value })}
            />
          </label>
          <label>
            Forme <select
              aria-label="Forme"
              value={node.type}
              onchange={(e) => {
                const type = e.currentTarget.value as Shape['type'];
                updateNode({
                  type,
                  ...(type === 'circle' && { height: size.width, width: size.width }),
                });
              }}
            >
              {#each shapes as kind (kind)}<option value={kind}>{shapeLabel[kind]}</option>{/each}
            </select>
          </label>
          <label class="inline">
            <input
              type="checkbox"
              checked={node.rounded ?? false}
              disabled={node.type !== 'rect'}
              onchange={(e) => updateNode({ rounded: e.currentTarget.checked })}
            /> Coins arrondis
          </label>
          <h4>Position</h4>
          <div class="pair">
            <label>
              X (cm) <input
                type="number"
                step="0.25"
                value={displayCm(node.x)}
                onchange={(e) => updatePosition('x', e.currentTarget.valueAsNumber)}
              />
            </label>
            <label>
              Y (cm) <input
                type="number"
                step="0.25"
                value={displayCm(-node.y)}
                onchange={(e) => updatePosition('y', -e.currentTarget.valueAsNumber)}
              />
            </label>
          </div>
          <h4>Taille</h4>
          <div class="pair">
            <label>
              Largeur (cm) <input
                type="number"
                min="0.2"
                step="0.25"
                value={displayCm(size.width)}
                onchange={(e) => updateDimension('width', e.currentTarget.valueAsNumber)}
              />
            </label>
            <label>
              Hauteur (cm) <input
                type="number"
                min="0.2"
                step="0.25"
                value={displayCm(size.height)}
                onchange={(e) => updateDimension('height', e.currentTarget.valueAsNumber)}
              />
            </label>
          </div>
          {#if node.type !== 'text'}
            <h4>Remplissage</h4>
            <div class="swatches">
              {#each fills as fill (fill)}<button
                  aria-label={fill === 'none' ? 'Aucun remplissage' : `Remplissage ${fill}`}
                  title={fill === 'none' ? 'Aucun remplissage' : fill}
                  aria-pressed={(node.fill ?? '#FFFFFF') === fill}
                  style:background={fill === 'none'
                    ? 'linear-gradient(135deg,#fff 47%,#d35050 48%,#d35050 52%,#fff 53%)'
                    : fill}
                  onclick={() => updateNode({ fill })}
                ></button>{/each}
              <label class="color-field" title="Couleur de remplissage personnalisée">
                <span class="sr-only">Couleur de remplissage</span><input
                  type="color"
                  value={node.fill && node.fill !== 'none' ? node.fill : '#ffffff'}
                  onchange={(e) => updateNode({ fill: e.currentTarget.value })}
                />
              </label>
            </div>
            <label>
              Contour <input
                type="color"
                value={node.border ?? '#344661'}
                onchange={(e) => updateNode({ border: e.currentTarget.value })}
              />
            </label>
            <label>
              Épaisseur du trait <input
                type="number"
                min="0.2"
                max="20"
                step="0.2"
                value={node.weight ?? 0.8}
                onchange={(e) => {
                  if (Number.isFinite(e.currentTarget.valueAsNumber))
                    updateNode({
                      weight: Math.min(20, Math.max(0.2, e.currentTarget.valueAsNumber)),
                    });
                }}
              />
            </label>
            <label>
              Style du trait <select
                aria-label="Style du trait"
                value={node.lineStyle ?? 'solid'}
                onchange={(e) => updateNode({ lineStyle: e.currentTarget.value as LineStyle })}
              >
                {#each styles as s (s)}<option value={s}>{styleLabel[s]}</option>{/each}
              </select>
            </label>
          {/if}
        </div>
      {:else if edge && edgeStyle}
        <div class="inspector-fields">
          <small>Forme {edge.from + 1} → forme {edge.to + 1}</small>
          {#if edge.route}
            <details class="route-details">
              <summary>
                Points du tracé <span>
                  {edge.route.type === 'orthogonal' ? 1 : edge.route.points.length}
                </span>
              </summary>
              <div class="route-fields">
                {#if edge.route?.type === 'orthogonal'}
                  <label>
                    Direction du coude <select
                      aria-label="Direction du coude"
                      value={edge.route.axis}
                      onchange={(e) => setRouteAxis(e.currentTarget.value as 'x' | 'y')}
                    >
                      <option value="x">Segment central vertical</option>
                      <option value="y">Segment central horizontal</option>
                    </select>
                  </label>
                  <label>
                    {edge.route.axis === 'x' ? 'X' : 'Y'} du coude (cm)
                    <input
                      type="number"
                      aria-label="Position du coude (cm)"
                      step="0.25"
                      value={displayCm(edge.route.position * (edge.route.axis === 'y' ? -1 : 1))}
                      onchange={(e) => {
                        if (
                          edge?.route?.type === 'orthogonal' &&
                          Number.isFinite(e.currentTarget.valueAsNumber)
                        )
                          setRoute({
                            ...edge.route,
                            position: bounded(
                              e.currentTarget.valueAsNumber *
                                40 *
                                (edge.route.axis === 'y' ? -1 : 1),
                            ),
                          });
                      }}
                    />
                  </label>
                {:else if edge.route && (edge.route.type === 'polyline' || edge.route.type === 'curve')}
                  {#each edge.route.points as handle, i (i)}
                    <div class="route-point">
                      <strong>{edge.route.type === 'curve' ? 'Poignée ' : 'Point '}{i + 1}</strong>
                      {#if edge.route.type === 'polyline'}<button
                          class="remove-point"
                          aria-label={'Supprimer le point ' + (i + 1)}
                          title={'Supprimer le point ' + (i + 1)}
                          onclick={() => removeWaypoint(i)}
                        >
                          ×
                        </button>{/if}
                      <div class="pair">
                        <label>
                          X (cm)<input
                            aria-label={'X du point ' + (i + 1) + ' (cm)'}
                            type="number"
                            step="0.25"
                            value={displayCm(handle.x)}
                            onchange={(e) => editHandle(i, 'x', e.currentTarget.valueAsNumber)}
                          />
                        </label>
                        <label>
                          Y (cm)<input
                            aria-label={'Y du point ' + (i + 1) + ' (cm)'}
                            type="number"
                            step="0.25"
                            value={displayCm(-handle.y)}
                            onchange={(e) => editHandle(i, 'y', -e.currentTarget.valueAsNumber)}
                          />
                        </label>
                      </div>
                    </div>
                  {/each}
                  {#if edge.route.type === 'polyline'}<button
                      aria-label="Ajouter un point au tracé"
                      disabled={edge.route.points.length >= 32}
                      onclick={() => addWaypointAt()}
                    >
                      ＋ Ajouter un point
                    </button>{/if}
                {/if}
              </div>
            </details>
          {/if}
          <h4>Libellé</h4>
          <label>
            Libellé <input
              maxlength="1000"
              value={edge.label ?? ''}
              onchange={(e) => updateEdge({ label: e.currentTarget.value })}
            />
          </label>
          <label>
            Position du libellé <select
              aria-label="Position du libellé"
              value={edge.labelSide ?? 'above'}
              onchange={(e) =>
                updateEdge({ labelSide: e.currentTarget.value as 'above' | 'below' })}
            >
              <option value="above">Au-dessus</option><option value="below">Au-dessous</option>
            </select>
          </label>
          <h4>Style du trait</h4>
          <label>
            Épaisseur du trait <input
              type="number"
              step="0.2"
              min="0.2"
              max="20"
              value={edgeStyle.weight}
              onchange={(e) => {
                if (Number.isFinite(e.currentTarget.valueAsNumber))
                  updateEdge({
                    weight: Math.min(20, Math.max(0.2, e.currentTarget.valueAsNumber)),
                  });
              }}
            />
          </label>
          <label>
            Style du trait <select
              aria-label="Style du trait"
              value={edgeStyle.lineStyle}
              onchange={(e) => updateEdge({ lineStyle: e.currentTarget.value as LineStyle })}
            >
              {#each styles as s (s)}<option value={s}>{styleLabel[s]}</option>{/each}
            </select>
          </label>
          <label>
            Couleur du lien <input
              type="color"
              value={edgeStyle.color}
              onchange={(e) => updateEdge({ color: e.currentTarget.value })}
            />
          </label>
          <h4>Points d’ancrage</h4>
          <label>
            Ancrage départ <select
              aria-label="Ancrage départ"
              value={edge.fromAnchor ?? 'auto'}
              onchange={(e) => updateEdge({ fromAnchor: e.currentTarget.value as Anchor })}
            >
              {#each anchorNames as a (a)}<option value={a}>{anchorLabel[a]}</option>{/each}
            </select>
          </label>
          <label>
            Ancrage arrivée <select
              aria-label="Ancrage arrivée"
              value={edge.toAnchor ?? 'auto'}
              onchange={(e) => updateEdge({ toAnchor: e.currentTarget.value as Anchor })}
            >
              {#each anchorNames as a (a)}<option value={a}>{anchorLabel[a]}</option>{/each}
            </select>
          </label>
        </div>
      {:else if selected.length > 1}
        <div class="help">
          <strong>{selected.length} objets sélectionnés</strong>
        </div>
      {:else}
        <div class="help">
          <strong>Aucune sélection</strong>
          <p>Sélectionnez un objet ou un connecteur.</p>
        </div>
      {/if}
    </aside>
  </div>
</section>

<style>
  .tikz-workshop {
    display: grid;
    gap: 10px;
    min-width: 0;
  }
  button {
    min-width: 32px;
    min-height: 32px;
    padding: 4px 8px;
    font-size: 16px;
    line-height: 1;
  }
  button[aria-pressed='true'] {
    background: var(--accent);
    color: var(--paper);
  }
  button:focus-visible,
  .canvas:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }
  .toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
    border-bottom: 1px solid var(--line);
    padding-bottom: 8px;
  }
  .group {
    display: flex;
    flex-wrap: wrap;
    gap: 3px;
    align-items: center;
    padding-right: 10px;
    border-right: 1px solid var(--line);
  }
  .group:last-child {
    border: 0;
    padding-right: 0;
  }
  .edge-tools button {
    display: grid;
    place-items: center;
    padding: 0;
  }
  .zoomtools output {
    min-width: 46px;
    font-size: 12px;
    text-align: center;
  }
  .work-area {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 232px;
    align-items: start;
    gap: 10px;
    min-width: 0;
  }
  .canvas-wrap {
    display: grid;
    grid-template-columns: 36px minmax(0, 1fr);
    align-items: start;
    gap: 7px;
    min-width: 0;
  }
  .toolrail {
    display: flex;
    flex-direction: column;
    gap: 5px;
  }
  .toolrail button {
    padding: 0;
    height: 34px;
    display: grid;
    place-items: center;
    font-size: 20px;
  }
  .canvas-shell {
    min-width: 0;
    display: flex;
    flex-direction: column;
    background: var(--soft);
    border: 1px solid var(--line);
    border-radius: 6px;
    overflow: hidden;
  }
  .canvas {
    width: 100%;
    min-height: 260px;
    aspect-ratio: 560/310;
    flex: none;
    display: block;
    background: #fcfdff;
    touch-action: none;
    user-select: none;
    cursor: default;
  }
  .canvas.placing {
    cursor: crosshair;
  }
  .canvas.pan-mode {
    cursor: grab;
  }
  .canvas.pan-mode:active {
    cursor: grabbing;
  }
  .shape {
    cursor: move;
  }
  .edge {
    cursor: pointer;
  }
  .shape:focus-visible,
  .edge:focus-visible,
  .resize-handle:focus-visible,
  .anchor:focus-visible {
    outline: 1px solid #5568de;
  }
  .anchor {
    cursor: crosshair;
  }
  .route-handle {
    cursor: move;
  }
  .route-handle:focus-visible {
    outline: 2px solid #5568de;
  }
  .route-details {
    grid-column: 1 / -1;
    border: 1px solid var(--line);
    border-radius: 4px;
    min-width: 0;
  }
  .route-details summary {
    cursor: pointer;
    padding: 7px;
    font-weight: 600;
    font-size: 12px;
  }
  .route-details summary span {
    float: right;
    font-weight: normal;
    font-variant-numeric: tabular-nums;
  }
  .route-fields {
    display: grid;
    gap: 8px;
    padding: 7px;
    border-top: 1px solid var(--line);
  }
  .route-fields > button {
    font-size: 12px;
  }
  .route-point {
    display: grid;
    grid-template-columns: 1fr auto;
    align-items: center;
    gap: 5px;
    border: 1px solid var(--line);
    border-radius: 4px;
    padding: 6px;
  }
  .route-point .pair {
    grid-column: 1/-1;
  }
  .remove-point {
    min-width: 22px;
    min-height: 22px;
    padding: 2px;
  }
  .resize-handle {
    cursor: nesw-resize;
  }
  .resize-handle.diagonal {
    cursor: nwse-resize;
  }
  .canvas-status {
    display: flex;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
    padding: 7px 8px;
    font-size: 11px;
    border-top: 1px solid var(--line);
    min-height: 28px;
  }
  .inspector {
    min-width: 0;
    border: 1px solid var(--line);
    border-radius: 6px;
    background: var(--soft);
  }
  .inspector-heading {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 6px;
    padding: 10px;
    border-bottom: 1px solid var(--line);
    font-size: 13px;
  }
  .inspector-heading span {
    font-size: 11px;
    border: 1px solid var(--line);
    padding: 3px 5px;
    border-radius: 4px;
  }
  .inspector-fields {
    display: grid;
    gap: 9px;
    padding: 10px;
    align-content: start;
    font-size: 12px;
  }
  .inspector-fields label {
    display: grid;
    gap: 3px;
    min-width: 0;
  }
  .inspector-fields label.inline {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .inspector-fields input:not([type='checkbox']),
  .inspector-fields select {
    width: 100%;
    min-width: 0;
    padding: 5px;
    box-sizing: border-box;
    font-size: 12px;
  }
  .inspector-fields input[type='color'] {
    padding: 2px;
    height: 28px;
  }
  .inspector-fields h4 {
    font-size: 12px;
    margin: 2px 0 0;
  }
  .pair {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 6px;
  }
  .swatches {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    align-items: center;
  }
  .swatches button {
    min-width: 21px;
    min-height: 21px;
    width: 21px;
    height: 21px;
    padding: 0;
    border-radius: 4px;
    border: 1px solid #8b96a7;
  }
  .swatches button[aria-pressed='true'] {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }
  .swatches .color-field {
    width: 21px;
  }
  .swatches .color-field input {
    height: 21px;
    padding: 0;
  }
  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    white-space: nowrap;
  }
  .help {
    padding: 12px;
    font-size: 12px;
    line-height: 1.5;
    opacity: 0.85;
  }
  @media (max-width: 750px) {
    .work-area {
      grid-template-columns: 1fr;
    }
    .inspector-fields {
      grid-template-columns: repeat(auto-fit, minmax(130px, 1fr));
    }
    .inspector-fields h4 {
      grid-column: 1/-1;
    }
    .canvas {
      min-height: 240px;
    }
  }
</style>

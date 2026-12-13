<script lang="ts">
  import Icon from './Icon.svelte';
  import { connections, type Shape, type Stroke } from '../lib/assets';
  let {
    items = $bindable(),
    arrows = $bindable(),
    stroke = $bindable(),
  }: { items: Shape[]; arrows: boolean; stroke: Stroke } = $props();
  let selected = $state(0),
    moving = $state(false),
    kind = $state<Shape['type']>('rect');
  let node = $derived(items[selected]);
  let links = $derived(connections(items.length, stroke.links));
  function toggleLink(target: number) {
    const edges = links.filter((e) => !(e.from === selected && e.to === target));
    if (edges.length === links.length) edges.push({ from: selected, to: target });
    stroke.links = edges;
  }
  function duplicate() {
    if (!node) return;
    items.push({
      ...node,
      x: node.x > 320 ? node.x - 50 : node.x + 50,
      y: node.y > 130 ? node.y - 30 : node.y + 30,
    });
    selected = items.length - 1;
  }
  function align(axis: 'x' | 'y') {
    if (!node) return;
    const value = node[axis];
    for (const item of items) item[axis] = value;
  }
  let board: HTMLDivElement;
  let drag: { id: number; x: number; y: number } | undefined;
  function point(e: MouseEvent) {
    const box = board.getBoundingClientRect();
    return {
      x: (400 * (e.clientX - box.left)) / box.width,
      y: (180 * (e.clientY - box.top)) / box.height,
    };
  }
  function clamp(n: number, max: number) {
    return Math.max(0, Math.min(max, Math.round(n)));
  }
  function place(e: MouseEvent) {
    const { x, y } = e.detail ? point(e) : { x: 200, y: 90 };
    const pos = { x: clamp(x, 400), y: clamp(y, 180) };
    if (moving && node) {
      Object.assign(node, pos);
      return;
    }
    selected = items.length;
    items.push({ type: kind, text: String.fromCharCode(65 + (selected % 26)), size: 40, ...pos });
  }
  function end(a: Shape, b: Shape) {
    const dx = b.x - a.x,
      dy = b.y - a.y;
    const k = Math.min(
      0.5,
      (a.size ?? 40) /
        2 /
        Math.max(
          0.01,
          a.type === 'circle' ? Math.hypot(dx, dy) : Math.max(Math.abs(dx), Math.abs(dy) / 0.6),
        ),
    );
    return { x: a.x + dx * k, y: a.y + dy * k };
  }
</script>

<div class="tools">
  <button
    aria-pressed={!moving && kind === 'rect'}
    onclick={() => {
      kind = 'rect';
      moving = false;
    }}
  >
    <Icon name="rect" /> Rectangle
  </button>
  <button
    aria-pressed={!moving && kind === 'circle'}
    onclick={() => {
      kind = 'circle';
      moving = false;
    }}
  >
    <Icon name="circle" /> Cercle
  </button>
  <button
    aria-pressed={moving}
    disabled={!items.length}
    onclick={() => {
      moving = true;
    }}
  >
    <Icon name="move" /> Déplacer une forme
  </button>
  <button
    title="Dupliquer la forme"
    aria-label="Dupliquer la forme"
    disabled={!node}
    onclick={duplicate}
  >
    <Icon name="copy" />
  </button>
  <button
    disabled={items.length < 2}
    title="Aligner toutes les formes sur la hauteur de la sélection"
    onclick={() => align('y')}
  >
    Aligner en ligne
  </button>
  <button
    disabled={items.length < 2}
    title="Aligner toutes les formes sur la colonne de la sélection"
    onclick={() => align('x')}
  >
    En colonne
  </button>
  <button
    disabled={!node}
    onclick={() => {
      if (stroke.links)
        stroke.links = links
          .filter((e) => e.from !== selected && e.to !== selected)
          .map(({ from, to }) => ({
            from: from > selected ? from - 1 : from,
            to: to > selected ? to - 1 : to,
          }));
      items.splice(selected, 1);
      selected = Math.max(0, selected - 1);
      if (!items.length) moving = false;
    }}
  >
    <Icon name="trash" /> Supprimer
  </button>
</div>
<div class="layout">
  <div>
    <div class="board" bind:this={board}>
      <button
        class="surface"
        onclick={place}
        aria-label="Placer une forme (Entrée pour placer au centre)"
      ></button>
      <svg viewBox="0 0 400 180" aria-hidden="true">
        <defs>
          <marker
            id="tip"
            viewBox="0 0 10 10"
            markerWidth="6"
            markerHeight="6"
            refX="10"
            refY="5"
            orient="auto-start-reverse"
          >
            <path d="M0 0 L10 5 L0 10Z" fill="#344661" />
          </marker>
        </defs>
        {#if arrows}{#each links as edge, i (i)}
            {@const a = items[edge.from] as Shape}
            {@const b = items[edge.to] as Shape}
            {@const start = end(a, b)}
            {@const finish = end(b, a)}
            <line
              x1={start.x}
              y1={start.y}
              x2={finish.x}
              y2={finish.y}
              stroke="#344661"
              stroke-width={stroke.weight * 1.4}
              stroke-dasharray={stroke.dashed ? '5 3' : undefined}
              marker-start={stroke.direction.includes('<') ? 'url(#tip)' : undefined}
              marker-end={stroke.direction.includes('>') ? 'url(#tip)' : undefined}
            />
          {/each}{/if}
      </svg>
      {#each items as it, i (i)}
        <button
          class="node"
          aria-label={'Forme ' + (i + 1) + ' ' + it.text}
          aria-pressed={selected === i}
          class:round={it.type === 'circle'}
          style:left={it.x / 4 + '%'}
          style:top={it.y / 1.8 + '%'}
          style:width={(it.size ?? 40) / 4 + '%'}
          style:aspect-ratio={it.type === 'circle' ? '1' : '5/3'}
          onclick={() => (selected = i)}
          onpointerdown={(e) => {
            selected = i;
            const p = point(e);
            drag = { id: e.pointerId, x: p.x - it.x, y: p.y - it.y };
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onpointermove={(e) => {
            if (drag?.id !== e.pointerId || selected !== i) return;
            const p = point(e);
            it.x = clamp(p.x - drag.x, 400);
            it.y = clamp(p.y - drag.y, 180);
          }}
          onlostpointercapture={() => (drag = undefined)}
        >
          {it.text}
        </button>
      {/each}
    </div>
    <small> Cliquez pour placer une forme. Faites-la glisser pour la déplacer. </small>
  </div>
  <aside>
    {#if node}
      <strong>Forme {selected + 1}</strong>
      <label>Texte <input bind:value={node.text} /></label>
      <label>
        Forme<select bind:value={node.type}>
          <option value="rect">Rectangle</option><option value="circle">Cercle</option>
        </select>
      </label>
      <label>
        Taille<input
          type="range"
          min="20"
          max="100"
          value={node.size ?? 40}
          oninput={(e) => {
            if (node) node.size = e.currentTarget.valueAsNumber;
          }}
        />
      </label>
      <div class="coords">
        {#each ['x', 'y'] as axis (axis)}
          {@const key = axis as 'x' | 'y'}
          <label>
            {axis.toUpperCase()}<input
              type="number"
              min="0"
              max={key === 'x' ? 400 : 180}
              value={node[key]}
              onchange={(e) => {
                if (node) node[key] = clamp(Number(e.currentTarget.value), key === 'x' ? 400 : 180);
              }}
            />
          </label>
        {/each}
      </div>
    {/if}
    <label><input type="checkbox" bind:checked={arrows} /> Relier les formes</label>
    {#if arrows}
      {#if items.length > 1}
        <label>
          Liens<select
            value={stroke.links ? 'manual' : 'auto'}
            onchange={(e) => {
              if (e.currentTarget.value === 'auto') delete stroke.links;
              else stroke.links = [];
            }}
          >
            <option value="auto">En chaîne</option><option value="manual">Libres</option>
          </select>
        </label>
        {#if stroke.links}
          <div class="targets">
            <strong>Depuis la forme {selected + 1}</strong>
            {#each items as target, j (j)}{#if j !== selected}
                <label>
                  <input
                    type="checkbox"
                    checked={links.some((e) => e.from === selected && e.to === j)}
                    onchange={() => toggleLink(j)}
                  />{j + 1} · {target.text}
                </label>
              {/if}{/each}
          </div>
        {/if}{/if}
      <label>
        Sens<select bind:value={stroke.direction}>
          <option value="->">→ Direct</option><option value="<-">← Inverse</option><option
            value="<->"
          >
            ↔ Double
          </option><option value="-">— Ligne</option>
        </select>
      </label>
      <label>
        Trait {stroke.weight} pt<input
          type="range"
          min="0.4"
          max="2.4"
          step="0.2"
          bind:value={stroke.weight}
        />
      </label>
      <label><input type="checkbox" bind:checked={stroke.dashed} /> Pointillés</label>
    {/if}
  </aside>
</div>

<style>
  .targets {
    max-height: 110px;
    overflow: auto;
    overflow-wrap: anywhere;
    padding: 6px;
    border: 1px solid var(--line);
    border-radius: 8px;
  }
  .tools {
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
  }
  .tools button[aria-pressed='true'] {
    background: var(--accent);
    color: var(--paper);
  }
  .layout {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 210px;
    gap: 16px;
  }
  .board {
    position: relative;
    aspect-ratio: 400/180;
    margin-bottom: 12px;
    overflow: hidden;
    border-radius: 9px;
    container-type: inline-size;
  }
  .surface,
  svg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    padding: 0;
  }
  .surface,
  .surface:hover {
    background: radial-gradient(#c6ccdb 1px, transparent 1px) 0 0/16px 16px #f7f8fc;
    cursor: crosshair;
  }
  svg {
    pointer-events: none;
  }
  .node,
  .node:hover {
    position: absolute;
    transform: translate(-50%, -50%);
    touch-action: none;
    background: white;
    border: 1.5px solid #344661;
    color: #1c2540;
    font-size: 2.5cqw;
    min-height: 0;
    display: block;
    padding: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    cursor: grab;
    border-radius: 6px;
  }
  .node.round {
    border-radius: 50%;
  }
  .node[aria-pressed='true'] {
    outline: 2px solid #526dea;
    outline-offset: 2px;
  }
  aside {
    background: var(--soft);
    border-radius: 9px;
    padding: 12px;
    display: grid;
    gap: 9px;
    align-content: start;
    font-size: 13px;
  }
  .coords label {
    flex: 1;
  }
  aside label,
  .coords {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }
  aside input:not([type='checkbox']),
  aside select {
    min-width: 0;
    width: 0;
    flex: 1;
    padding: 5px;
  }
  @media (max-width: 720px) {
    .layout {
      grid-template-columns: 1fr;
    }
    aside {
      grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
    }
  }
</style>

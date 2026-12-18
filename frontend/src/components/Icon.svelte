<script lang="ts">
  const paths = {
    filter: 'M3 4h18l-7 8v6l-4 2v-8Z',
    file: 'M5 2h9l5 5v15H5zM14 2v6h5M9 12h6M9 16h4',
    folderPlus: 'M2 6q0-2 2-2h5l3 3h8q2 0 2 2v9q0 2-2 2H4q-2 0-2-2ZM12 10v7m-3.5-3.5h7',
    upload: 'M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4M12 16V3m-6 6 6-6 6 6',
    download: 'M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3M12 3v13m-6-6 6 6 6-6',
    plus: 'M5 12h14M12 5v14',
    minus: 'M5 12h14',
    close: 'M6 6l12 12M18 6 6 18',
    down: 'M6 9l6 6 6-6',
    up: 'M6 15l6-6 6 6',
    open: 'M5 19 19 5M6 5h13v13',
    play: 'M6 3l14 9-14 9Z',
    stop: 'M5 5h14v14H5Z',
    folder: 'M2 6q0-2 2-2h5l3 3h8q2 0 2 2v9q0 2-2 2H4q-2 0-2-2ZM2 10h20',
    grid: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
    list: 'M3 5h1m4 0h13M3 12h1m4 0h13M3 19h1m4 0h13',
    table: 'M3 4h18v16H3zM3 9h18M3 14h18M9 9v11M15 9v11',
    draw: 'M3 3h7v7H3zM7 10v7h6M17 13a4 4 0 1 0 .01 0Z',
    image: 'M3 3h18v18H3zM3 17l5-5 4 4 4-5 5 5M8 7a1 1 0 1 0 .01 0',
    math: 'M19 7V4H5l8 8-8 8h14v-3',
    settings:
      'M3 7h4m5 0h9M3 17h10m5 0h3M7 7a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0M13 17a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0',
    trash: 'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
    copy: 'M8 8h13v13H8zM15 5V3H3v12h2',
    rect: 'M3 5h18v14H3Z',
    circle: 'M12 3a9 9 0 1 0 .01 0Z',
    move: 'M12 2v20M2 12h20M9 5l3-3 3 3M9 19l3 3 3-3M5 9l-3 3 3 3M19 9l3 3-3 3',
    transpose: 'M3 6h15l-4-4M18 6l-4 4M6 11v10m-4-4 4 4 4-4M14 14h7v7h-7Z',
    bold: 'M6 4h7a4 4 0 0 1 0 8H6zm0 8h9a4 4 0 0 1 0 8H6z',
    italic: 'M10 4h9M5 20h9M15 4 9 20',
  };
  let { name }: { name: keyof typeof paths } = $props();
</script>

<svg
  class="action-icon"
  width="18"
  height="18"
  viewBox="0 0 24 24"
  fill="none"
  stroke="currentColor"
  stroke-width="1.85"
  stroke-linecap="round"
  stroke-linejoin="round"
  aria-hidden="true"
>
  <path d={paths[name]} />
</svg>

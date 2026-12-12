<script lang="ts">
  import { onMount } from 'svelte';
  import { EditorView, basicSetup } from 'codemirror';
  import { StreamLanguage } from '@codemirror/language';
  import { stex } from '@codemirror/legacy-modes/mode/stex';
  import * as Y from 'yjs';
  import { yCollab } from 'y-codemirror.next';
  let host: HTMLDivElement,
    status = $state('Connexion…');
  onMount(() => {
    const ws = new WebSocket('ws://' + location.host + '/session/' + location.hash.slice(9));
    const doc = new Y.Doc(),
      source = doc.getText('source');
    let view: EditorView | undefined;
    ws.binaryType = 'arraybuffer';
    ws.onmessage = (e) => {
      Y.applyUpdate(doc, new Uint8Array(e.data), ws);
      if (!view)
        view = new EditorView({
          parent: host,
          doc: source.toString(),
          extensions: [
            basicSetup,
            StreamLanguage.define(stex),
            EditorView.lineWrapping,
            yCollab(source, null),
          ],
        });
      status = 'Connecté';
    };
    doc.on('update', (data: Uint8Array, origin: unknown) => {
      if (origin !== ws && ws.readyState === WebSocket.OPEN) ws.send(new Uint8Array(data));
    });
    ws.onclose = () => {
      status = 'Session interrompue. Copiez vos modifications avant de rouvrir le lien.';
    };
    return () => {
      ws.close();
      view?.destroy();
      doc.destroy();
    };
  });
</script>

<main>
  <h1>LaTeXed · Rédaction partagée</h1>
  <p role="status">{status}</p>
  <div bind:this={host} class="shared"></div>
</main>

<style>
  main {
    max-width: 64rem;
    margin: 2rem auto;
    padding: 1rem;
  }
  .shared {
    border: 1px solid var(--rule);
    background: var(--paper);
  }
</style>

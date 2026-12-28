<script lang="ts">
  import Icon from './Icon.svelte';
  import { tick } from 'svelte';

  type Topic = 'editor' | 'table' | 'tikz';
  let { initial = 'editor' }: { initial?: Topic } = $props();
  let topic = $state<Topic>('editor');
  let expanded = $state(false);
  let dialog: HTMLDialogElement;
  let trigger: HTMLButtonElement;
  let reading: HTMLElement;
  const topics: { id: Topic; label: string; icon: 'file' | 'table' | 'draw'; subtitle: string }[] =
    [
      {
        id: 'editor',
        label: 'Éditeur LaTeX',
        icon: 'file',
        subtitle: 'Projet, source et compilation',
      },
      {
        id: 'table',
        label: 'Tableaux',
        icon: 'table',
        subtitle: 'Cellules, bordures et insertion',
      },
      { id: 'tikz', label: 'TikZ', icon: 'draw', subtitle: 'Formes, flèches et raccourcis' },
    ];
  const shots = import.meta.glob('../assets/help/*.webp', {
    eager: true,
    query: '?url',
    import: 'default',
  }) as Record<string, string>;
  const shot = $derived(shots['../assets/help/' + topic + '.webp']);
  async function select(next: Topic, focus = false) {
    topic = next;
    expanded = false;
    await tick();
    reading?.scrollTo({ top: 0 });
    if (focus) dialog.querySelector<HTMLButtonElement>('#help-tab-' + next)?.focus();
  }
  function open() {
    void select(initial, true);
    dialog.showModal();
  }
  function navigation(event: KeyboardEvent) {
    const keys = ['ArrowDown', 'ArrowUp', 'ArrowRight', 'ArrowLeft', 'Home', 'End'];
    if (!keys.includes(event.key)) return;
    event.preventDefault();
    const i = topics.findIndex((t) => t.id === topic);
    const index =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? topics.length - 1
          : (i + (['ArrowDown', 'ArrowRight'].includes(event.key) ? 1 : -1) + topics.length) %
            topics.length;
    void select(topics[index]?.id ?? 'editor', true);
  }
</script>

<button
  bind:this={trigger}
  class="help-trigger"
  title="Documentation et raccourcis"
  aria-label="Aide"
  aria-haspopup="dialog"
  onclick={open}
>
  ?
</button>

{#snippet screenshot(alt: string, caption: string)}
  {#if shot}
    <figure>
      <div class="shot-scroll" class:enlarged={expanded}>
        <img src={shot} {alt} />
      </div>
      <figcaption>
        <span>{caption}</span>
        <button aria-expanded={expanded} onclick={() => (expanded = !expanded)}>
          {expanded ? 'Réduire la capture' : 'Agrandir la capture'}
        </button>
      </figcaption>
    </figure>
  {/if}
{/snippet}

<dialog
  bind:this={dialog}
  class="help-center"
  aria-labelledby="help-title"
  onclose={() => trigger?.focus()}
>
  <div class="documentation">
    <header class="help-header">
      <div class="document-tab">
        <span class="question-mark">?</span> <strong id="help-title">Documentation</strong>
      </div>
      <button
        type="button"
        class="return-button"
        aria-label="Fermer la documentation"
        onclick={() => dialog.close()}
      >
        <Icon name="close" />
      </button>
    </header>
    <div class="docs-layout">
      <nav aria-label="Rubriques d’aide" class="docs-nav">
        <p>GUIDE RAPIDE</p>
        <div
          role="tablist"
          aria-label="Documentation"
          aria-orientation="vertical"
          tabindex="-1"
          onkeydown={navigation}
        >
          {#each topics as item (item.id)}
            <button
              role="tab"
              id={'help-tab-' + item.id}
              aria-controls="help-reading"
              aria-selected={topic === item.id}
              tabindex={topic === item.id ? 0 : -1}
              onclick={() => select(item.id)}
            >
              <Icon name={item.icon} />
              <span><strong>{item.label}</strong><small>{item.subtitle}</small></span>
            </button>
          {/each}
        </div>
        <div class="nav-footer">Disponible hors ligne<br />Échap pour revenir au travail.</div>
      </nav>
      <div
        class="docs-reading"
        bind:this={reading}
        id="help-reading"
        role="tabpanel"
        aria-labelledby={'help-tab-' + topic}
        tabindex="0"
      >
        {#if topic === 'editor'}
          <p class="eyebrow">01 / L’ESSENTIEL</p>
          <h1>Écrire et compiler un document</h1>
          <p class="intro">
            Gérez vos fichiers à gauche, votre source LaTeX au centre et le résultat PDF à droite.
          </p>
          {@render screenshot(
            'Éditeur LaTeX : fichiers, code source et aperçu PDF',
            'Exemple de projet dans LaTeXed Studio.',
          )}
          <h2>Premiers pas</h2>
          <ol>
            <li>
              Ouvrez <strong>Fichier → Nouveau projet</strong> ou importez vos sources. Choisissez le
              document maître dans les réglages, si nécessaire.
            </li>
            <li>
              Ouvrez un fichier <code>.tex</code>. Tapez <kbd>\</kbd> pour obtenir des suggestions ;
              <kbd>↑</kbd>/<kbd>↓</kbd> sélectionnent, <kbd>Tab</kbd> valide et <kbd>Échap</kbd> ferme
              la liste.
            </li>
            <li>
              Cliquez sur <strong>Compiler</strong> (<kbd>Ctrl</kbd>+<kbd>Entrée</kbd> par défaut).
              Parcourez le PDF ; utilisez le volet <strong>Lint logs</strong> pour diagnostiquer une erreur.
            </li>
            <li>
              Utilisez <strong>Code</strong> → Créer un tableau / Dessiner en TikZ pour ouvrir les ateliers.
            </li>
          </ol>
          <h2>À connaître</h2>
          <dl class="shortcuts">
            <dt>Fichiers</dt>
            <dd>
              Importez les ressources et utilisez les suggestions de chemins dans les commandes
              LaTeX.
            </dd>
            <dt>Redimensionnement</dt>
            <dd>
              Glissez le séparateur source/PDF ; double-cliquez pour retrouver la taille initiale.
            </dd>
            <dt>Erreur de compilation</dt>
            <dd>
              Consultez le diagnostic et corrigez la source avant de relancer. L’ancien PDF peut
              rester affiché.
            </dd>
          </dl>
        {:else if topic === 'table'}
          <p class="eyebrow">02 / TABLEAUX</p>
          <h1>Construire un tableau scientifique</h1>
          <p class="intro">
            Saisissez, collez ou importez vos données, puis ajustez les cellules et les bordures
            visuellement.
          </p>
          {@render screenshot(
            'Atelier Tableau avec grille, sélecteur graphique de bordures et aperçu',
            'La grille d’édition et les styles de bordure.',
          )}
          <h2>Sélection et mise en forme</h2>
          <ol>
            <li>
              Cliquez sur une cellule, un numéro de ligne ou une lettre de colonne. Glissez, ou
              faites <kbd>Maj</kbd>+clic pour étendre la plage du même type (cellules, lignes ou
              colonnes).
            </li>
            <li>
              Collez un bloc depuis Excel/Sheets avec <kbd>Ctrl</kbd>+<kbd>V</kbd>, ou utilisez
              l’import CSV/TSV. Les boutons du haut permettent d’ajouter, déplacer, fusionner ou
              séparer les cellules.
            </li>
            <li>
              Sélectionnez les cellules en bleu, puis cliquez sur <strong>Bordures</strong> pour appliquer
              le dernier style. Utilisez la flèche voisine pour en choisir un autre. La portée est déduite
              de la sélection ; le dernier style appliqué gagne à chaque intersection. Les traits fins
              de la grille servent de guides, les traits renforcés sont exportés.
            </li>
            <li>
              Sélectionnez une cellule, une ligne ou une ou plusieurs colonnes, puis utilisez les
              boutons d’alignement en haut. Le panneau de droite contient les propriétés générales :
              largeur, retour à la ligne automatique, en-tête, légende et étiquette. Si le tableau
              déborde de la page, essayez la largeur du texte et le retour à la ligne. Booktabs est
              un style global ; les bordures locales le remplacent par des traits classiques.
            </li>
          </ol>
          <h2>Raccourcis de la grille</h2>
          <dl class="shortcuts">
            <dt><kbd>Tab</kbd> / <kbd>Entrée</kbd> / flèches</dt>
            <dd>Changer de cellule.</dd>
            <dt><kbd>Maj</kbd> + flèches</dt>
            <dd>Étendre la sélection hors édition.</dd>
            <dt><kbd>F2</kbd></dt>
            <dd>Passer en édition de la cellule.</dd>
            <dt><kbd>Alt</kbd> + <kbd>Entrée</kbd></dt>
            <dd>Insérer un saut de ligne.</dd>
            <dt><kbd>Ctrl</kbd> + <kbd>Z</kbd> / <kbd>Y</kbd></dt>
            <dd>Annuler / rétablir.</dd>
          </dl>
        {:else}
          <p class="eyebrow">03 / TIKZ</p>
          <h1>Dessiner et relier des formes</h1>
          <p class="intro">
            Créez un schéma vectoriel éditable sans écrire manuellement chaque coordonnée.
          </p>
          {@render screenshot(
            'Atelier TikZ avec formes, connecteur sélectionné et barre d’outils de flèches',
            'Une flèche sélectionnée : les outils de tracé sont dans la barre du haut.',
          )}
          <h2>Formes et connecteurs</h2>
          <ol>
            <li>
              Choisissez un outil à gauche et cliquez sur le canevas. Sélectionnez une forme pour
              éditer son texte, ses couleurs, ses dimensions et sa position.
            </li>
            <li>
              <kbd>Maj</kbd>+clic (ou <kbd>Ctrl</kbd>+clic) sélectionne plusieurs formes. Glissez un
              rectangle de sélection sur le fond, ou faites <kbd>Ctrl</kbd>+<kbd>A</kbd>. Utilisez
              les icônes d’alignement et de distribution en haut.
            </li>
            <li>
              Avec <strong>Connecteur</strong> (<kbd>L</kbd>), cliquez sur la forme de départ puis
              d’arrivée, ou glissez depuis un ancrage vers un autre. La liaison suit les formes.
            </li>
            <li>
              Sélectionnez une flèche. En haut, choisissez un tracé droit, à segments libres, coudé
              ou courbe ; choisissez son sens et sa pointe. Faites glisser les poignées du tracé. En
              mode segments libres, double-cliquez sur le tracé pour ajouter un point intermédiaire
              ; <strong>Points du tracé</strong> permet de consulter ou modifier les coordonnées et supprimer
              les points.
            </li>
          </ol>
          <h2>Raccourcis du canevas</h2>
          <dl class="shortcuts">
            <dt><kbd>V</kbd> / <kbd>H</kbd></dt>
            <dd>Sélection / déplacement de la vue.</dd>
            <dt><kbd>R</kbd> <kbd>C</kbd> <kbd>D</kbd> <kbd>T</kbd> <kbd>L</kbd></dt>
            <dd>Rectangle, cercle, losange, texte, connecteur.</dd>
            <dt><kbd>Ctrl</kbd> + <kbd>D</kbd> / <kbd>Suppr</kbd></dt>
            <dd>Dupliquer / supprimer la sélection.</dd>
            <dt>Flèches / <kbd>Maj</kbd> + flèches</dt>
            <dd>Déplacer la sélection par petits / grands pas.</dd>
            <dt><kbd>Ctrl</kbd> + <kbd>Z</kbd> / <kbd>Y</kbd></dt>
            <dd>Annuler / rétablir.</dd>
          </dl>
        {/if}
        {#if topic !== 'editor'}
          <section class="common">
            <h2>Compiler, enregistrer et réutiliser</h2>
            <ol>
              <li>
                Donnez un nom unique dans le champ <strong>Nom</strong>. Utilisez
                <strong>Enregistrer</strong>
                pour mettre à jour le modèle, ou <strong>Enregistrer sous</strong> pour créer une copie.
                Le nom doit comporter des lettres, chiffres, tirets ou underscores.
              </li>
              <li>
                Cliquez sur <strong>Compiler l’aperçu</strong> : le PDF est compilé séparément du
                document maître. <strong>Code LaTeX</strong> affiche le code généré ;
                <strong>Diagnostics</strong> expose les erreurs de compilation.
              </li>
              <li>
                Glissez la poignée au-dessus du code pour ajuster sa hauteur, ou réduisez le
                panneau. Le bouton <strong>Insérer dans…</strong> ajoute la référence et les dépendances
                nécessaires dans le document cible après enregistrement.
              </li>
              <li>
                Pour modifier un élément déjà créé, ouvrez son fichier <code>
                  {topic === 'table' ? '.tab.json' : '.tikz.json'}
                </code>
                dans l’explorateur. Le fichier <code>.tex</code> est sa source générée. Si vous l’avez
                modifié manuellement, enregistrez une copie pour ne pas écraser ce travail.
              </li>
            </ol>
            <p class="save-tip">
              <strong>Avant de quitter :</strong> le dialogue propose d’enregistrer, de continuer l’édition
              ou de quitter sans enregistrer. Une sauvegarde qui échoue ne ferme pas l’atelier.
            </p>
          </section>
        {/if}
        <footer>LaTeXed Studio · Guide local</footer>
      </div>
    </div>
  </div>
</dialog>

<style>
  .help-trigger {
    font-weight: 750;
    width: 34px;
    min-width: 34px;
    padding: 3px;
    font-size: 17px;
  }
  .help-center {
    width: min(1100px, 96vw);
    height: min(820px, 94vh);
    max-width: 96vw;
    max-height: 94vh;
    border: 1px solid var(--line);
    padding: 0;
    border-radius: 10px;
    overflow: hidden;
    color: var(--ink);
    background: var(--paper);
    box-shadow: 0 14px 55px #0007;
  }
  .help-center::backdrop {
    background: #0007;
  }
  .documentation {
    height: 100%;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  .help-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    background: var(--soft);
    border-bottom: 1px solid var(--line);
    padding: 8px 14px 0;
  }
  .document-tab {
    display: flex;
    gap: 8px;
    align-items: center;
    background: var(--paper);
    border: 1px solid var(--line);
    border-bottom: 2px solid var(--accent);
    border-radius: 7px 7px 0 0;
    padding: 8px 18px;
  }
  .question-mark {
    display: inline-grid;
    place-items: center;
    border: 1px solid var(--accent);
    color: var(--accent);
    border-radius: 50%;
    width: 20px;
    height: 20px;
  }
  .return-button {
    padding: 5px 8px;
    border: 0;
    align-self: center;
    background: transparent;
  }
  .docs-layout {
    display: grid;
    grid-template-columns: 228px minmax(0, 1fr);
    min-height: 0;
    flex: 1;
  }
  .docs-nav {
    background: var(--soft);
    border-inline-end: 1px solid var(--line);
    padding: 20px 12px;
    display: flex;
    flex-direction: column;
    min-height: 0;
  }
  .docs-nav > p,
  .eyebrow {
    color: var(--muted);
    font-size: 11px;
    font-weight: 750;
    letter-spacing: 0.08em;
    margin-bottom: 13px;
  }
  .docs-nav [role='tablist'] {
    display: grid;
    gap: 5px;
  }
  .docs-nav button {
    display: flex;
    gap: 10px;
    align-items: center;
    padding: 10px;
    text-align: start;
    background: transparent;
    border: 1px solid transparent;
    transition: none;
  }
  .docs-nav button[aria-selected='true'] {
    background: var(--selected);
    border-color: var(--line);
    border-inline-start: 3px solid var(--accent);
    color: var(--accent);
  }
  .docs-nav small {
    display: block;
    font-size: 11px;
    color: var(--muted);
    margin-top: 2px;
  }
  .nav-footer {
    margin-top: auto;
    padding: 14px 4px 0;
    color: var(--muted);
    font-size: 12px;
  }
  .docs-reading {
    min-width: 0;
    overflow: auto;
    padding: clamp(18px, 4vw, 36px);
  }
  .docs-reading h1 {
    font-size: clamp(23px, 3vw, 31px);
    line-height: 1.2;
    margin-bottom: 12px;
    letter-spacing: -0.025em;
    text-align: start;
    white-space: normal;
    padding: 0;
    overflow: visible;
  }
  .docs-reading h2 {
    font-size: 17px;
    margin: 23px 0 8px;
  }
  .intro {
    color: var(--muted);
    font-size: 15px;
    margin-bottom: 14px;
  }
  figure {
    margin: 18px 0 22px;
  }
  .shot-scroll {
    overflow: auto;
  }
  .shot-scroll.enlarged img {
    width: 1440px;
    max-width: none;
  }
  figure img {
    display: block;
    width: 100%;
    height: auto;
    border: 1px solid var(--line);
    border-radius: 7px;
  }
  figcaption {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    color: var(--muted);
    font-size: 12px;
    margin-top: 7px;
  }
  ol {
    margin: 0;
    padding-inline-start: 24px;
  }
  li {
    padding: 4px 0;
  }
  kbd,
  code {
    font-family: ui-monospace, Consolas, monospace;
    font-size: 12px;
  }
  kbd {
    background: var(--soft);
    border: 1px solid var(--line);
    border-radius: 4px;
    padding: 1px 4px;
    white-space: nowrap;
  }
  .shortcuts {
    display: grid;
    grid-template-columns: minmax(100px, 0.85fr) minmax(0, 1.4fr);
    margin: 12px 0;
    border: 1px solid var(--line);
    border-radius: 7px;
    overflow: hidden;
  }
  dt,
  dd {
    padding: 9px 12px;
    border-bottom: 1px solid var(--line);
    margin: 0;
  }
  dt {
    background: var(--soft);
    font-weight: 600;
  }
  dd {
    color: var(--muted);
  }
  .shortcuts dt:nth-last-child(2),
  .shortcuts dd:last-child {
    border-bottom: 0;
  }
  .save-tip {
    margin-top: 12px;
    border-inline-start: 3px solid var(--accent);
    padding: 8px 12px;
    background: var(--soft);
  }
  .common {
    border-top: 1px solid var(--line);
    margin-top: 26px;
  }
  .docs-reading footer {
    border-top: 1px solid var(--line);
    padding-top: 12px;
    margin-top: 28px;
    font-size: 12px;
    color: var(--muted);
  }
  @media (max-width: 650px) {
    .docs-layout {
      grid-template-columns: minmax(0, 1fr);
      grid-template-rows: auto minmax(0, 1fr);
    }
    .docs-nav {
      padding: 8px;
      border-inline-end: 0;
      border-bottom: 1px solid var(--line);
    }
    .docs-nav > p,
    .docs-nav small,
    .nav-footer {
      display: none;
    }
    .docs-nav [role='tablist'] {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
    .docs-nav button {
      padding: 6px;
      justify-content: center;
    }
    .docs-reading {
      padding: 16px;
    }
  }
</style>

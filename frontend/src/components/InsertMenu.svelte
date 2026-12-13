<script lang="ts">
  let { insert }: { insert: (value: string) => void } = $props();
  type Group = { name: string; math?: boolean; items: [string, string][] };
  const groups: Group[] = [
    {
      name: 'Texte et typographie',
      items: [
        ['Gras', '\\textbf{§}'],
        ['Italique', '\\textit{§}'],
        ['Souligné', '\\underline{§}'],
        ['Emphase', '\\emph{§}'],
        ['Petites capitales', '\\textsc{§}'],
        ['Chasse fixe', '\\texttt{§}'],
        ['Note de bas de page', '\\footnote{§}'],
        ['Citation longue', '\\begin{quote}\n§\n\\end{quote}'],
      ],
    },
    {
      name: 'Structure et titres',
      items: [
        ['Section', '\\section{§}'],
        ['Sous-section', '\\subsection{§}'],
        ['Sous-sous-section', '\\subsubsection{§}'],
        ['Section sans numéro', '\\section*{§}'],
        ['Paragraphe', '\\paragraph{§}'],
        ['Table des matières', '\\tableofcontents'],
        ['Nouveau fichier lié', '\\input{§}'],
      ],
    },
    {
      name: 'Listes et mise en page',
      items: [
        ['Liste à puces', '\\begin{itemize}\n  \\item §\n\\end{itemize}'],
        ['Liste numérotée', '\\begin{enumerate}\n  \\item §\n\\end{enumerate}'],
        ['Description', '\\begin{description}\n  \\item[Terme] §\n\\end{description}'],
        ['Élément', '\\item §'],
        ['Centrer', '\\begin{center}\n§\n\\end{center}'],
        ['Saut de page', '\\newpage\n'],
        ['Espace vertical', '\\vspace{1em}'],
        ['Saut de ligne', '\\\\\n'],
      ],
    },
    {
      name: 'Équations',
      items: [
        ['En ligne', '\\(§\\)'],
        ['Centrée', '\\[\n§\n\\]'],
        ['Numérotée', '\\begin{equation}\n§\n\\end{equation}'],
      ],
    },
    {
      name: 'Normes et délimiteurs',
      math: true,
      items: [
        ['Norme', '\\left\\|§\\right\\|'],
        ['Norme euclidienne', '\\left\\|§\\right\\|_2'],
        ['Norme infinie', '\\left\\|§\\right\\|_{\\infty}'],
        ['Valeur absolue', '\\left|§\\right|'],
        ['Produit scalaire', '\\left\\langle §,y\\right\\rangle'],
        ['Parenthèses', '\\left(§\\right)'],
        ['Crochets', '\\left[§\\right]'],
        ['Ensemble', '\\left\\{§\\right\\}'],
      ],
    },
    {
      name: 'Calcul et opérateurs',
      math: true,
      items: [
        ['Fraction', '\\frac{§}{b}'],
        ['Racine', '\\sqrt{§}'],
        ['Puissance', '{§}^{2}'],
        ['Indice', '{§}_{i}'],
        ['Vecteur', '\\vec{§}'],
        ['Somme', '\\sum_{i=1}^{n} §'],
        ['Produit', '\\prod_{i=1}^{n} §'],
        ['Intégrale', '\\int_a^b §\\,dx'],
        ['Limite', '\\lim_{x\\to 0} §'],
        ['Dérivée', '\\frac{d§}{dx}'],
        ['Matrice', '\\left(\\begin{array}{cc}§ & b \\\\ c & d\\end{array}\\right)'],
      ],
    },
    {
      name: 'Symboles et relations',
      math: true,
      items: [
        ['∞ Infini', '\\infty'],
        ['± Plus ou moins', '\\pm'],
        ['× Produit', '\\times'],
        ['≠ Différent', '\\neq'],
        ['≈ Approximation', '\\approx'],
        ['≤ Inférieur ou égal', '\\leq'],
        ['≥ Supérieur ou égal', '\\geq'],
        ['∈ Appartenance', '\\in'],
        ['∉ Non-appartenance', '\\notin'],
        ['⊆ Inclusion', '\\subseteq'],
        ['∪ Union', '\\cup'],
        ['∩ Intersection', '\\cap'],
        ['∀ Pour tout', '\\forall'],
        ['∃ Il existe', '\\exists'],
        ['→ Flèche', '\\rightarrow'],
        ['⇒ Implication', '\\Rightarrow'],
        ['⇔ Équivalence', '\\Leftrightarrow'],
      ],
    },
    {
      name: 'Lettres grecques',
      math: true,
      items: [
        ['α', '\\alpha'],
        ['β', '\\beta'],
        ['γ', '\\gamma'],
        ['Δ', '\\Delta'],
        ['ε', '\\epsilon'],
        ['θ', '\\theta'],
        ['λ', '\\lambda'],
        ['μ', '\\mu'],
        ['π', '\\pi'],
        ['σ', '\\sigma'],
        ['φ', '\\phi'],
        ['Ω', '\\Omega'],
      ],
    },
    {
      name: 'Références et bibliographie',
      items: [
        ['Étiquette', '\\label{§}'],
        ['Référence', '\\ref{§}'],
        ['Page', '\\pageref{§}'],
        ['Citation', '\\cite{§}'],
        ['Bibliographie', '\\bibliographystyle{plain}\n\\bibliography{§}'],
      ],
    },
  ];
  let query = $state(''),
    raw = $state(false);
  const normalize = (s: string) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
  const term = $derived(normalize(query.trim()));
</script>

<input
  type="search"
  placeholder="Rechercher une commande…"
  aria-label="Rechercher une commande"
  bind:value={query}
/>
<label><input type="checkbox" bind:checked={raw} /> Déjà en mode mathématique</label>
{#each groups as group (group.name)}
  {@const matches = group.items.filter((item) =>
    normalize([group.name, ...item].join(' ')).includes(term),
  )}
  {#if matches.length}
    <details open={!!term}>
      <summary>{group.name}<small>{matches.length}</small></summary>
      {#each matches as [name, cmd] (name)}
        <button
          title={cmd.replace('§', '')}
          onclick={() => insert(group.math && !raw ? '\\(' + cmd + '\\)' : cmd)}
        >
          {name}<code>{cmd.split(/[{\s]/)[0]}</code>
        </button>
      {/each}
    </details>
  {/if}
{/each}

<style>
  input[type='search'] {
    width: 100%;
    margin: 6px 0;
    padding: 10px;
    border-radius: 9px;
  }
  label {
    font-size: 12px;
    color: var(--muted);
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 6px 0 10px;
  }
  details {
    border-top: 1px solid var(--line);
    min-width: 0;
  }
  summary {
    cursor: pointer;
    padding: 10px 6px;
    font-weight: 550;
    font-size: 13px;
  }
  small {
    float: right;
    color: var(--muted);
  }
  details[open] summary {
    color: var(--accent);
  }
  details button {
    display: flex;
    width: 100%;
    align-items: center;
    font-size: 13px;
  }
  code {
    margin-left: auto;
    color: var(--muted);
    max-width: 45%;
    text-overflow: ellipsis;
    overflow: hidden;
    white-space: nowrap;
    font-size: 12px;
  }
</style>

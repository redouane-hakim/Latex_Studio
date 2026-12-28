# Historique des versions

## 1.1.0 — nouvelle version mineure

Nouvelles fonctionnalités compatibles avec les projets existants de la série 1.x.

### Autocomplétion
- Suggestions locales et contextuelles des commandes LaTeX, y compris les macros du projet et des fichiers importés.
- Historique de fréquence et de récence conservé localement, sans service IA externe.
- Complétion des chemins de figures, tableaux et dessins TikZ ; validation des suggestions au clavier.

### Atelier Tableaux
- Sélection de cellules, lignes, colonnes ou tableau, navigation clavier, import CSV/TSV et collage depuis un tableur.
- Réorganisation, fusion/scission, annulation/rétablissement, largeur et retour à la ligne, styles, légende et étiquette.
- Bordures par sélection : priorité au dernier changement, code LaTeX compact, alignement via la barre d'outils.

### Atelier TikZ
- Canevas zoomable, grille magnétique, formes et texte, sélection multiple, redimensionnement, alignement et distribution.
- Connecteurs ancrés et configurables : droits, courbes, orthogonaux ou avec points intermédiaires.
- Propriétés des objets et des connecteurs conservées dans l'inspecteur.

### Interface, fiabilité et compilation
- Aperçu PDF compilé isolément et ajusté au contenu, panneaux indépendants, code redimensionnable et repliable.
- Enregistrement et insertion séparés, protection des brouillons, conflits de nom ou modifications externes signalés, alertes critiques clairement visibles.
- Aide intégrée hors ligne avec captures et raccourcis ; contrôles des ateliers simplifiés.
- Cache hors ligne étendu aux dépendances des ateliers et tests de régression de la géométrie des bordures.

### Compatibilité
- Les modèles Tableaux/TikZ v1 émis par les versions précédentes restent lisibles ; les anciennes sources LaTeX/TikZ sont conservées.
- Les fonctionnalités avancées utilisent les nouveaux modèles v2. Leur édition graphique avec un ancien Studio n'est pas garantie ; prévoir une copie du projet avant de rétrograder. Les fichiers LaTeX générés restent accessibles.
- Pas de changement incompatible volontaire de l'API du projet ou de la CLI. Les formats externes non pris en charge ne sont pas réécrits automatiquement.
- Les tags existants restent inchangés. Publication Windows uniquement après le build et le test indépendant de l'installateur.

## 1.0.1
- Corrections de l'application Desktop et de l'installation.
- Workflow Windows manuel séparant la construction, les tests sur un environnement propre et la publication.

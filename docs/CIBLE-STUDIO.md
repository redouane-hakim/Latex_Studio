# Cible produit et critères de validation

**Objectif immédiat.** Permettre à une personne sur Windows de passer d’un dossier extrait à un document modifiable puis à un PDF, sans construire l’application. Prism sert de référence pour le travail sur un projet scientifique, avec les sources, les références, les diagnostics et le résultat accessibles dans le même espace.

**Statut : version à évaluer par l’utilisateur.** Les demandes de révision de l’interface et de la compilation priment sur le plan initial.

| Parcours | Comportement de cette révision |
|---|---|
| Reprendre un travail | Accueil des projets avec recherche, liste et grille. Import isolé et numéroté d’une source, ouverture explicite d’un dossier et import ZIP. |
| Rédiger | Menus Fichier et Code, arborescence repliable, plan, onglets, recherche sous le code et volets alternés sur petit écran. |
| Insérer une ressource | Téléversement dans l’explorateur avec choix du chemin. Menu Code pour les images, formules et structures prédéfinies. |
| Dessiner ou construire un tableau | Ateliers séparés. Enregistrement et réouverture des modèles depuis l’explorateur. |
| Régler un projet | Apparence, disposition, moteur et politique de téléchargement associés au dossier. Le document maître contrôle la compilation de ses chapitres. |
| Corriger une erreur | Carte dans le volet PDF et saut avec surlignage à la ligne du fichier si le diagnostic la fournit. |
| Obtenir un PDF | Cache de paquets élargi, essai hors ligne puis récupération autorisée à la demande. Dernier PDF conservé en cas d’échec. |

Les diagnostics disposent d’un onglet **Lint logs** dans le volet d’aperçu. Les sorties ChkTeX, Harper et compilation y sont sélectionnables. Les polices Latin Modern sont fournies avec le studio. La largeur des volets est ajustable sur grand écran.

## Spécificités conservées du plan LaTeXed

L’édition arabe, le PDF avec Amiri, les modules de tableaux et de dessins TikZ, l’éditeur d’équations, les sauvegardes locales, les outils Git, les instantanés et la CLI restent dans le projet. Les extensions avancées ont été déplacées dans le menu des outils pour dégager la surface d’écriture. Les limites détaillées des modules historiques sont consignées dans PHASES.md.

Le moteur du kit est Tectonic, avec un cache initial construit à partir des besoins du premier document. Le bouton de préparation reprend le principe d’une distribution LaTeX capable de récupérer à la demande les fichiers nécessaires. Il charge les fichiers disponibles dans le bundle Tectonic. Les classes privées et figures du projet doivent être fournies par leur auteur.

## Décisions laissées à la phase suivante

Après validation des parcours locaux, préciser les rôles propriétaire, éditeur et lecteur, le partage entre machines, les besoins d’authentification et de récupération de compte, la conservation et la restauration des données et le modèle d’hébergement. Le choix de la base centrale, du fournisseur de calcul pour LaTeX et d’un éventuel fournisseur IA dépend de ces décisions. Aucun service distant de gestion de comptes n’est requis par cette édition.

## Vérifications et limites

Le parcours portable a été exercé avec un vrai navigateur, de vrais fichiers et Tectonic sous Linux. La compilation du premier article avec un profil utilisateur isolé et des proxys inaccessibles a aussi été vérifiée. Les tests du frontend couvrent notamment les modèles de ressources et la lecture PDF. Le test unitaire de l’assistant simule l’API Ollama. La qualité des réponses dépend du modèle installé par l’utilisateur. Le kit Windows inclut les exécutables x64 de Node.js et Tectonic. Une recette sur Windows natif reste nécessaire, en particulier pour le double-clic, l’ouverture automatique du navigateur et le dialogue de fichiers Windows.

## Références

- [OpenAI, présentation de Prism](https://openai.com/index/introducing-prism/)
- [OpenAI, travail sur un projet et diagnostic des erreurs dans Prism](https://help.openai.com/en/articles/20001050-troubleshooting-prism)
- [Tectonic, options de compilation et mode cache](https://tectonic-typesetting.github.io/book/latest/v2cli/compile.html)
- [Ollama, API de conversation](https://docs.ollama.com/api/chat)

- [Overleaf, organisation de l’éditeur et de la visionneuse](https://docs.overleaf.com/navigating-in-the-editor/working-with-the-pdf-viewer/editor-and-pdf-layout-and-sizing)
- [Overleaf, lecture des erreurs de compilation](https://docs.overleaf.com/troubleshooting-and-support/fixing-latex-errors)
- [Visual Studio Code, navigation dans les diagnostics](https://code.visualstudio.com/docs/editing/editingevolved)

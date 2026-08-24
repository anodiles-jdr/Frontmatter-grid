# Changelog

Toutes les évolutions notables de **Frontmatter Grid**.
Le format suit [Keep a Changelog](https://keepachangelog.com/fr/1.0.0/)
et le versionnage [SemVer](https://semver.org/lang/fr/).

## [0.3.0] - 2026-08-24
### Ajouté
- **Undo / Redo** dans la grille : boutons ↶/↷ + raccourcis `Ctrl+Z` /
  `Ctrl+Y` (et `Ctrl+Shift+Z`), historique jusqu'à 200 pas, cohérent avec
  l'autosave.
- **Coloration conditionnelle** pilotée par un fichier `.frontmatter-grid.json`
  à la racine du dossier : règles `column / operator / value → background,
  color` ciblant la cellule ou la ligne entière. Opérateurs : `equals`,
  `notEquals`, `contains`, `empty`, `notEmpty`, `gt`, `lt`, `regex`.
- **Watcher de fichiers** : rechargement auto quand un `.md` ou le fichier de
  config change hors de la grille, avec garde anti-conflit (les écritures de la
  grille n'entraînent pas de rechargement en boucle ; édition en cours préservée).

### Note
- Le fichier de config est rechargé à chaud (modification prise en compte
  immédiatement).

## [0.2.0] - 2026-08-24
### Ajouté
- **Autosave** (case à cocher dans la barre d'outils, active par défaut) :
  enregistrement automatique débouncé (~800 ms) après édition.
- **Autocomplétion par colonne** : chaque cellule suggère les valeurs déjà
  saisies dans la même colonne (listes éclatées en tags individuels ; les
  éditions en cours alimentent aussi les suggestions).
- Navigation clavier enrichie : `Entrée`/`Alt+↓` descend, `Alt+↑` monte,
  `Échap` annule la cellule en cours.

### Changé
- Les cellules éditables sont désormais des `<input>` (autocomplétion native).

### Supprimé
- Bouton **＋ Colonne** (non fonctionnel : `window.prompt` est bloqué dans les
  webviews VS Code). L'ajout de colonne reviendra via une vraie UI.

## [0.1.1] - 2026-08-24
### Ajouté
- Réglage **`frontmatterGrid.arrayStyle`** (`block` par défaut, ou `flow`) pour
  choisir l'écriture des listes YAML : multi-lignes (`- item`) ou inline
  (`[a, b, c]`).

### Note
- L'ancienne conversion inline → block n'était pas un bug mais la normalisation
  par défaut de js-yaml ; elle est désormais configurable.

## [0.1.0] - 2026-08-24
### Ajouté
- **Tri par colonne** (asc / desc / annulé au 3e clic), tri numérique intelligent.
- **Filtres par colonne** (barre 🔍 sous chaque en-tête), combinables.
- **Recherche globale** dans la barre d'outils.
- Bouton **✕ Filtres** pour réinitialiser tri et filtres.
- Tri/filtres tenant compte des cellules éditées mais non enregistrées.

## [0.0.1] - 2026-08-24
### Ajouté
- Grille éditable façon Excel : 1 ligne = 1 fichier, 1 colonne = 1 propriété.
- Écriture round-trip du front matter YAML via `gray-matter` (corps préservé).
- Typage automatique des valeurs (liste / booléen / nombre / suppression de clé).
- Ouverture d'un fichier par clic sur la colonne *File*.
- Ajout de colonne (propriété) à la volée.

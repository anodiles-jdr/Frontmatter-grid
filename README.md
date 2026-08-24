# Frontmatter Grid

> Éditez le **front matter YAML de plusieurs fichiers Markdown** dans une
> **grille façon Excel** — une ligne par fichier, une colonne par propriété.
> Écriture round-trip propre : **le corps Markdown n'est jamais modifié.**

```
File        | Creator | Tag      | published | priority | tags
aaa.md      | Florent | jeu      | true      | 2        | aventure, coop
bbb.md      | Corinne | travail  | false     | 1        | urgent
ccc.md      | Florent | perso    | true      | 10       |
```

---

## ✨ Fonctionnalités

### 📊 Grille & édition
- **Vue tabulaire multi-fichiers** : 1 ligne = 1 `.md`, 1 colonne = 1 propriété
  de front matter (scan récursif du dossier, `node_modules` exclu).
- **Édition façon Excel** : clique une cellule et tape directement.
- **Typage automatique** à l'écriture (voir tableau plus bas) : listes,
  booléens, nombres, suppression de clé.
- **Écriture round-trip** via `gray-matter` — corps Markdown **préservé**.
- **Ouverture rapide** : clic sur le nom de fichier (colonne *File*) pour ouvrir
  la note à côté.

### ⌨️ Navigation clavier
- `Entrée` ou `Alt+↓` : descendre d'une ligne · `Alt+↑` : monter.
- `Tab` / `Shift+Tab` : cellule suivante / précédente.
- `Échap` : annuler la saisie de la cellule courante.
- `Ctrl+Z` / `Ctrl+Y` (ou `Ctrl+Shift+Z`) : annuler / rétablir.

### ↕️ Tri & filtres (0 appel disque — tout en mémoire)
- **Tri par colonne** : clic sur l'en-tête (asc ▲ → desc ▼ → annulé au 3e clic).
  Tri **numérique intelligent** (`2` avant `10`), sinon alphabétique. Marche
  aussi sur la colonne *File*.
- **Filtre par colonne** : barre 🔍 sous chaque en-tête, combinables (ET).
- **Recherche globale** : filtre sur toutes les colonnes + le nom de fichier.
- **✕ Filtres** : réinitialise tri et filtres. Statut `N/Total affiché(s)`.

### 💾 Enregistrement
- **Autosave** (case à cocher, active par défaut) : écriture automatique
  débouncée (~800 ms) après édition.
- **Enregistrement manuel** (💾) quand l'autosave est décoché.

### ↶ Undo / Redo
- Historique des modifications de cellules (jusqu'à 200 pas).
- Boutons **↶ Annuler / ↷ Rétablir** + raccourcis clavier.
- Cohérent avec l'autosave (une annulation ré-enregistre la valeur restaurée).

### 🔤 Autocomplétion
- Chaque cellule suggère les **valeurs déjà saisies dans la même colonne**.
- Les listes (`a, b`) sont **éclatées** : chaque tag est suggéré individuellement.
- Dynamique : tes saisies en cours alimentent aussitôt les suggestions.

### 🎨 Coloration conditionnelle (fichier de config)
- Colore **cellules** ou **lignes** selon des règles lues dans un fichier
  `.frontmatter-grid.json` à la racine du dossier ouvert.
- Idéal pour le suivi de statut (ex. `published=false` → ligne rouge).
- Voir la section [Fichier de configuration](#-fichier-de-configuration).

### 🔄 Watcher de fichiers
- Recharge automatiquement la grille quand un `.md` **ou** le fichier de config
  change **hors** de la grille (édition manuelle, Git, autre outil).
- **Anti-conflit** : les écritures faites par la grille elle-même n'entraînent
  pas de rechargement en boucle ; si une édition est en cours, tu es prévenu
  sans perdre ta saisie.

### 🧾 Style des listes YAML (réglage)
- `frontmatterGrid.arrayStyle` : `block` (défaut) ou `flow`.

---

## 🧩 Fichier de configuration

Crée un fichier **`.frontmatter-grid.json`** à la racine du dossier que tu ouvres
dans la grille. Il est **rechargé à chaud** (watcher).

```jsonc
{
  "arrayStyle": "block",          // "block" | "flow" (optionnel)
  "rules": [
    {
      "column": "published",      // propriété testée
      "operator": "equals",
      "value": "false",
      "background": "rgba(244,67,54,0.18)",
      "target": "row"             // colore toute la ligne
    },
    {
      "column": "priority",
      "operator": "gt",
      "value": 5,
      "background": "rgba(233,30,99,0.25)",
      "color": "#ffffff",
      "target": "cell"            // colore seulement la cellule (défaut)
    }
  ]
}
```

### Opérateurs disponibles

| Opérateur | Effet | `value` attendu |
|---|---|---|
| `equals` / `notEquals` | égalité (insensible à la casse) | texte |
| `contains` | sous-chaîne | texte |
| `empty` / `notEmpty` | cellule vide / non vide | — |
| `gt` / `lt` | comparaison **numérique** | nombre |
| `regex` | expression régulière (insensible à la casse) | motif |

### Propriétés d'une règle

| Clé | Rôle |
|---|---|
| `column` | **(requis)** propriété testée |
| `operator` | **(requis)** voir tableau ci-dessus |
| `value` | valeur de référence (selon l'opérateur) |
| `background` | couleur de fond CSS (hex, rgb, rgba, nom) |
| `color` | couleur du texte CSS |
| `target` | `cell` (défaut) ou `row` |

> Les règles sont appliquées dans l'ordre ; les dernières l'emportent en cas de
> chevauchement. Les règles invalides sont ignorées silencieusement.

---

## 🏗️ Architecture (thin platform layer)

| Fichier | Rôle | Dépend de VS Code ? |
|---|---|---|
| `src/frontmatterCore.ts` | **Cœur métier** : parse, typage, round-trip YAML, évaluation des règles, validation de config | ❌ Non (juste `gray-matter`) |
| `src/extension.ts` | **Plateforme** : commande, scan, webview, config, watcher, disque | ✅ Oui |
| `media/main.js` + `style.css` | **UI webview** : grille, tri, filtres, undo/redo, couleurs | (iframe sandbox) |

> Le cœur étant isolé de l'hôte, il pourrait un jour être réutilisé derrière une
> couche « platform » Obsidian sans réécriture.

---

## 🚀 Installation / lancement (dev)

```bash
npm install
npm run esbuild      # bundle dist/extension.js  (ou: npm run esbuild:watch)
```

Ouvre le dossier dans VS Code et appuie sur **F5** (« Lancer l'extension »).
Une 2e fenêtre *Extension Development Host* s'ouvre — c'est là que tu testes.

### Utilisation
1. Fenêtre de test : `Fichier → Ouvrir un dossier` → `sample-notes`.
2. **Clic droit sur le dossier** → **« Frontmatter Grid: Ouvrir la grille… »**
   (ou palette `Ctrl+Shift+P`).
3. Édite, trie, filtre, colore, annule/rétablis — l'autosave écrit pour toi.

---

## 📦 Packager / publier

```bash
npx @vscode/vsce package     # → frontmatter-grid-x.y.z.vsix
code --install-extension frontmatter-grid-x.y.z.vsix   # install locale
```

Publication Marketplace : `vsce publish` (publisher + PAT Azure DevOps requis).
Publication Open VSX : `ovsx publish`.

---

## 🔤 Typage automatique des valeurs

| Ancienne valeur | Saisie | Écrit en YAML |
|---|---|---|
| liste `[a, b]` | `x, y, z` | liste `[x, y, z]` |
| booléen | `true` / `false` | booléen |
| nombre | `42` | nombre |
| (cellule vidée) | *(vide)* | clé supprimée |
| autre | texte | chaîne |

---

## ⚠️ Limites connues

- Pas encore de création de fichier (« Ajouter une ligne ») ni de colonne.
- Pas encore de sélection multi-cellules / collage bloc.
- Un seul panneau à la fois.

## 🗺️ Roadmap

- Sélection multi-cellules + collage bloc type Excel.
- Édition de listes en « chips » (tags cliquables).
- Ajout de ligne / colonne via une vraie UI.
- Éditeur visuel de règles de coloration.

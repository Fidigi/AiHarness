# Extensions AiHarness — CLI

## Sommaire

- [Emplacements](#emplacements)
- [Sélecteurs configurés](#sélecteurs-configurés)
- [Exemple](#exemple)
- [API disponible](#api-disponible)
  - [Hooks transformants et annulables](#hooks-transformants-et-annulables)
  - [Appels automatiques d'outils](#appels-automatiques-doutils)
- [Gestion des packages](#gestion-des-packages)
- [Commandes de gestion](#commandes-de-gestion)
- [Limites actuelles](#limites-actuelles)

## Emplacements

Le CLI découvre automatiquement :

- `<répertoire-agent>/extensions/*` (`~/.ai-harness` par défaut), avec les suffixes JavaScript/TypeScript pris en charge
- `<projet>/.ai-harness/extensions/*`, après approbation du projet
- les sous-dossiers contenant un index pris en charge (priorité ci-dessous)

Un module peut aussi être chargé explicitement :

```bash
ai-harness --extension ./extensions/example.mjs
```

Plusieurs chemins peuvent être fournis avec plusieurs options `--extension`, ou avec `AI_HARNESS_EXTENSIONS` séparé par le séparateur de chemins du système.

Les entrées TypeScript (`.ts`, `.mts`, `.cts`, `.tsx`) sont désormais exécutées directement par le transpileur Core ; les déclarations (`.d.ts`, `.d.mts`, `.d.cts`) ne sont jamais exécutées. Un package installé peut aussi déclarer des extensions, skills, prompts et thèmes JSON via `aiHarness` uniquement. Les extensions, skills et prompts actifs rejoignent le démarrage CLI et RPC depuis le même catalogue Core que le serveur Web ; un thème de package sélectionné rejoint le démarrage CLI interactif.

La suppression de découverte Markdown est indépendante : `--no-skills` / `-ns` et `--no-prompt-templates` / `-np` ignorent les candidats automatiques/réglages/packages, pas les sélections explicites répétables `--skill` / `--prompt-template`. Confiance et fichiers stables restent contrôlés ; le rechargement interactif conserve ce choix et relit les contenus explicites. Les hôtes Core/SDK utilisent les options additives `discoverSkills` / `discoverPrompts` ; les anciennes `disableSkills` / `disablePrompts` refusent toujours tout chargement. Voir la [politique de ressources SDK](./session-sdk.md#ressources-markdown-contextualisées).

La découverte des thèmes terminaux est partagée dans Core via `discoverThemeSources` et les entrées readonly `ThemeSourceSelector`. Elle ne lit que les métadonnées, avec bornes, ordre et confiance ; `ThemeManager` admet séparément les contenus de palette. Le CLI compose racines automatiques, fichiers de paquets et sélecteurs `themes` relatifs au dossier déclarant, globalement puis pour le projet de confiance, avant les demandes littérales `--theme-source`. `--no-themes` ignore l’admission automatique, conserve les sources/sélections directes et n’affecte pas les extensions. Les deux nouveaux noms de drapeaux sont réservés. Le rechargement interactif actualise le catalogue ; cela n’ajoute ni CSS Web ni API de palette terminale au RPC. Le [contrat des thèmes](../../ai/topics/cli/themes.md) détaille sélecteurs, bornes, provenance et preuves depuis les paquets réellement installés.

Les options booléennes/chaînes contribuées sont réanalysées avec leur arité réellement enregistrée. Les suppositions du bootstrap peuvent masquer les diagnostics d’erreur du démarrage, jamais enregistrer des credentials d’exécution. Une séquence `--api-key valeur` après le premier prompt positionnel reste du texte, pas une autorité d’expurgation ; une vraie clé antérieure et les credentials d’environnement/résolus restent masqués, formes brutes et encodées comprises. Cela couvre print/JSON/RPC et les deux modes terminaux, rechargement inclus, sans nouveau privilège ni nouvelle syntaxe d’option.

## Sélecteurs configurés

Le tableau `extensions` des `settings.json` global et projet approuvé s’applique aux fichiers réellement découverts **avant les imports**. Les sélecteurs globaux précèdent ceux du projet ; les chemins relatifs partent du dossier du fichier de réglages, pas du cwd du shell. Ce dossier reste une identité littérale, même si son nom contient des crochets ou d’autres caractères de glob. Les candidats automatiques, explicites et issus des packages actifs sont tous soumis à ces sélecteurs :

```json
{
  "extensions": [
    "extra/**/*.mjs",
    "!extensions/**/disabled.mjs",
    "!extra/**/experimental*.mjs",
    "+extra/stable/experimental-approved.mjs",
    "-extra/retired"
  ]
}
```

- Un chemin sans préfixe ajoute un fichier ou les entrées ordinaires d’un dossier peu profond ; un glob sans préfixe développe les entrées JavaScript/TypeScript prises en charge selon les motifs de chemins Node.
- `+chemin` ajoute un fichier/dossier exact ; les caractères de glob restent littéraux.
- `-chemin` retire le fichier exact ou les fichiers découverts sous ce dossier ; `!glob` retire les correspondances.
- L’ordre compte : un ajout ultérieur peut rétablir un retrait. Les fichiers sont dédupliqués et importés par ordre de chemin absolu. `--extension`, les chemins d’environnement et `paths` de Core restent littéraux, sans interprétation shell/glob.
- La confiance reste obligatoire pour les sélecteurs et fichiers projet, y compris un `+` exact et un motif dont la racine contient le cwd non approuvé. Aucun sélecteur ne contourne les contrôles de fichiers stables ni n’accorde la confiance. Les commutateurs virtuels `builtin:` utilisent la politique de capacités ci-dessous, distincte des chemins de fichiers.

Une génération admet au plus 200 chemins de découverte ordinaires et 200 sélecteurs (32 Kio UTF-8 par chaîne, ou pour le motif et sa base cumulés dans une entrée à portée explicite). Avec des sélecteurs non vides, les candidats ne peuvent dépasser 1 000 fichiers à aucune étape, même si des exclusions ultérieures réduiraient ce nombre. Un scan glob autorise 1 000 entrées par dossier, 10 000 visites d’entrées cumulées, 256 visites de dossiers et huit niveaux descendants ; les motifs répétés consomment le même budget global. Un glob non récursif ne descend pas dans les sous-arbres sans rapport. Un dépassement refuse toute la génération candidate plutôt que d’importer un préfixe tronqué. Les chemins facultatifs absents sont ignorés. Les modules liés, à liens physiques multiples ou trop volumineux restent refusés (5 Mio maximum) ; les fichiers de déclarations restent exclus.

Core exporte l’option additive `ExtensionModuleLoaderOptions.selectors` : tableau readonly de `ExtensionModuleSelector` ou callback synchrone/asynchrone qui le fournit, réévalué à chaque découverte/reload. Une entrée est une chaîne relative au cwd du chargeur, ou `{ pattern, baseDir }` avec un dossier de base absolu et littéral. Seul le motif est interprété comme glob ; les couches CLI et l’expansion du dossier personnel conservent cette distinction. L’hôte conserve la responsabilité de la confiance et du contexte via `isProjectTrusted` et `cwd`. Le démarrage CLI, print/JSON/RPC et le reload interactif transmettent les réglages ordonnés et résolus par couche à cette implémentation commune ; cette fonctionnalité CLI ne change pas la configuration du Server. Un échec de découverte conserve les enregistrements gérés précédents ; un remplacement réussi préserve les propriétaires indépendants. Les effets Node et imports de dépendances exécutés ne sont **ni sandboxés ni annulés** : un module admis peut importer lui-même une entrée exclue comme dépendance.

## Exécution TypeScript

```ts
import type { ExtensionAPI } from '@ai-harness/core';
export default function review(api: ExtensionAPI) {
  api.registerCommand('review', { description: 'Revue', handler: () => 'Prêt' });
}
```

Chargez ce fichier avec `ai-harness -e ./review.ts`, ou utilisez la découverte utilisateur/projet/réglages/environnement/packages. Core évalue les octets du descripteur déjà admis via `jiti` épinglé, en conservant limites, contrôles de liens/confiance et enregistrements transactionnels. La racine exacte `@ai-harness/core` désigne le véritable espace public de l’hôte, y compris lors d’imports tardifs hors installation. Imports relatifs/sans suffixe, enums, propriétés de paramètres, exports CommonJS et JSX classique sont pris en charge ; JSX exige toujours la fabrique/bibliothèque de l’auteur et n’ajoute aucune surface React ou navigateur.

Il n’y a ni vérification statique des types, ni chargement implicite des alias `tsconfig`. Le graphe de dépendances transformées est privé à chaque entrée et renouvelé au reload ; les dépendances natives conservent le cache Node. Les caches disque/globaux du transpileur sont désactivés. Une évaluation invalide produit un diagnostic fixe sans recopier le code ; les enregistrements précédents du même workspace survivent. Dépendances et effets Node admis ne sont **ni sandboxés ni annulés**.

Priorité des index enfants : `.mjs`, `.js`, `.cjs`, puis `.ts`, `.mts`, `.cts`, `.tsx`. Évitez de découvrir simultanément source et version compilée d’une même extension : des chemins distincts restent des candidats distincts. Les manifestes des packages installés passent par le service de packages. Les manifestes de dossiers non installés suivent désormais les règles littérales ci-dessous. JavaScript natif reçoit la même identité de racine Core publique. Les demandes d’entrées littérales disposent aussi des règles main/suffixe bornées ci-dessous.

## Imports Core en JavaScript natif

Les modules natifs `.js`, `.mjs` et `.cjs` peuvent aussi importer/require la racine exacte `@ai-harness/core` hors installation. Imports statiques, tardifs, de dépendances et pendant le nettoyage attendu utilisent le véritable espace de l’hôte, pas une autre copie de Core. Aucun alias de sous-chemin privé ni de package CLI/Server/bibliothèque UI n’est ajouté. JavaScript conserve la détection de format et les caches Node ; modifier un helper sur disque ne renouvelle pas une dépendance native déjà en cache lors de `/reload`.

Core possède un hook de résolution contextuel et un adaptateur `Module.prototype.require` limité aux appelants possédés : le cache CommonJS par dossier peut sinon contourner les hooks. Aucune entrée du cache natif n’est supprimée/remplacée. Les imports ordinaires étrangers conservent leur installation ; adaptateurs virtuels préexistants et wrappers étrangers plus récents sont préservés. Les références d’import survivent jusqu’à l’enregistrement/refus du candidat ; celles des fabriques actives survivent au nettoyage utilisateur et sont restaurées au rollback. Les modules natifs partagés conservent leurs exports/effets. Le contexte d’alias n’est **ni** une sandbox **ni** un mécanisme de révocation.

Limites explicites : 1 000 URL par graphe, 32 Kio par URL, 10 000 contextes actifs et 20 000 associations de propriétaires. Les seules URL conservées pour les dépendances en cache Node sont limitées à 10 000 parents, 20 000 arêtes et 16 Mio par processus ; le parcours CommonJS en cache autorise 1 000 nœuds/enfants par nœud. Un dépassement produit `Extension module resolution exceeds its limits.` ; redémarrer le processus libère les métadonnées conservées. Le dernier propriétaire retire son hook/adaptateur sans écraser un wrapper plus récent.

## Manifestes de dossiers

Un sous-dossier découvert ou un dossier explicite/réglages/environnement peut sélectionner ses entrées sans installation de package :

```json
{ "aiHarness": { "extensions": ["src/review.ts", "src/other.mjs"] } }
```

Seul `aiHarness.extensions` sélectionne les entrées du dossier. Déplacez les déclarations de ressources provenant d’un autre espace de noms du manifeste sous `aiHarness` ; les autres espaces de noms sont ignorés. Sans champ extensions, la découverte ordinaire reste active ; une liste vide désactive les entrées du dossier. Une liste déclarée remplace la découverte automatique des index/fichiers voisins. Les sélecteurs des réglages s’appliquent ensuite.

Il s’agit de **chemins relatifs exacts**, pas de globs ni d’opérateurs de sélection ; crochets et autres métacaractères restent littéraux, et les séparateurs antislash sont normalisés. Un dossier de module déclaré résout un `main` de `package.json` confiné avant son index ; sans `main`, la priorité historique des index JavaScript demeure. Ni manifestes de ressources imbriqués ni mappings de dossier exports-only ne sont réinterprétés. Les déclarations/fichiers réguliers non exécutables sont ignorés comme déclarations directes ; entrées déclarées non résolues/dangereuses et cibles main non exécutables font échouer la génération, sans repli vers les voisins. Les globs de ressources des packages installés conservent leur sémantique distincte.

Les métadonnées passent par des descripteurs stables après admission de confiance : 256 Kio et 100 chemins par manifeste, 32 Kio par chaîne ; limites partagées par découverte : 200 lectures de manifestes, 4 Mio et 1 000 visites de chemins déclarés, travail répété inclus. Chemins absolus/hors dossier/autoréférents, UTF-8/JSON invalides ou changement d’identité produisent un diagnostic sans code source. `/reload` renouvelle la sélection ; des métadonnées invalides conservent les enregistrements précédents du même workspace. Ces contrôles d’entrée ne sandboxent pas les imports privilégiés et n’annulent pas leurs effets.

## Demandes de modules littérales

Pour une demande de fichier **absent** explicite/environnement/sélecteur littéral ou déclaré, l’absence de suffixe essaie `.mjs`, `.js`, `.cjs`, `.ts`, `.mts`, `.cts`, puis `.tsx`. Seuls les suffixes de sortie `.js` → `.ts`, `.mjs` → `.mts`, `.cjs` → `.cts`, `.jsx` → `.tsx` sont associés. Le fichier exact existant prime ; un fichier sûr non exécutable/de déclaration ne redirige pas vers un voisin. Les fichiers physiques `.jsx` ne sont pas des entrées exécutables. Exemple : `ai-harness -e ./review.js` peut admettre `review.ts` si `review.js` est absent. Exclusions et déduplication portent sur le **fichier réellement admis**, pas sur l’alias absent demandé.

La déclaration `{"aiHarness":{"extensions":["module"]}}` peut viser `module/package.json` contenant `{"main":"src/review.js"}`, avec `module/src/review.ts` comme source. Main est littéral, confiné à son dossier, lu par descripteur sous les budgets de métadonnées existants et limité à huit indirections. Des métadonnées main invalides, liées, hors dossier ou autoréférentes refusent la génération au lieu de choisir un index. Les tableaux extensions imbriqués ne deviennent pas des sélecteurs de ressources dans ce rôle de cible de module.

Un dossier de découverte ordinaire sans déclaration de ressources conserve la découverte peu profonde/par index : son main n’est **pas** un sélecteur automatique. Les dossiers CLI/RPC/Server automatiques conservent leur intention de dossier, comme les séparateurs finaux explicites (`-e ./review.ts/` ne charge pas un fichier). `extensions/` absent n’active jamais son voisin `extensions.ts`. Les globs de packages installés restent des filtres de fichiers réels distincts. La résolution partage 10 000 sondages candidats par découverte et limite le chemin résolu à 32 Kio ; tentatives absentes/répétées incluses. Une résolution requise dangereuse/hors limite produit `Extension manifest is invalid or exceeds its limits.`, sans import partiel ni perte de la génération précédente.

## Commutateurs intégrés facultatifs

Les identifiants CLI/RPC facultatifs sont `builtin:mcp`, `builtin:codemode` et `builtin:tool-search`. Dans les `extensions` globales, les exclusions `!glob` précèdent les ajouts exacts `+builtin:nom`, puis les retraits exacts `-builtin:nom`. Le dernier modificateur correspondant du projet approuvé prime sur la politique globale. Un identifiant sans préfixe ne rétablit pas une exclusion. Un `-e builtin:nom` explicite reste prioritaire ; un identifiant exact inconnu est refusé sans recopier sa valeur. Limites : 200 entrées par liste et 32 Kio par chaîne.

`--no-extensions` (`-ne`) supprime la découverte **exécutable** automatique globale/projet, les sélecteurs de réglages, l’environnement et les packages actifs, ainsi que ces capacités facultatives. Les fichiers/dossiers et identifiants intégrés explicitement demandés par `-e` restent actifs, avec les mêmes contrôles de confiance et de stabilité. Placez les options de découverte avant les options contribuées. Exemple : `ai-harness --no-extensions -e builtin:mcp -e ./review.mjs`.

Les outils workspace, skills/prompts/thèmes, providers et opérations MCP explicites restent indépendants. Ce n’est ni un mode hors ligne, ni une suppression de tous les outils, ni une sandbox. Codemode conserve ses réglages d’activation/sélection ; désactiver le `tool_search` hébergé n’efface pas les activations antérieures encore autorisées et ne désactive pas un remplacement tiers. `/reload` actualise la politique interactive et ferme les connexions MCP désactivées avant de poursuivre ; la réactivation attend un prochain prompt pour connecter. RPC exige un redémarrage. Le rollback des modules ne rétablit pas la politique de réglages séparée ; les effets externes déjà admis ne sont pas annulables.

Core expose `resolveBuiltinExtensionPolicy`, `BUILTIN_EXTENSION_NAMES` gelé, `BuiltinExtensionPolicy` readonly, les options additives `ExtensionModuleLoaderOptions.includeEnvironmentPaths` et `CreateAgentToolLoadoutOptions.toolSearchEnabled`, ainsi que `McpSessionHost.setEnabled(boolean)` réutilisable. La politique n’importe aucun module et n’accorde aucune confiance. La composition des réglages Server/Web ne change pas.

## Exemple

```js
export default function exampleExtension(api) {
  api.registerCommand('hello', {
    description: 'Afficher un message',
    usage: '/hello [nom]',
    handler: async (args, ctx) => {
      const message = `Bonjour ${args || 'monde'}`;
      ctx.notify(message, 'success');
      return message;
    },
  });

  api.registerTool({
    name: 'sum',
    description: 'Additionner deux nombres',
    parameters: {
      type: 'object',
      properties: {
        a: { type: 'number' },
        b: { type: 'number' },
      },
      required: ['a', 'b'],
    },
    execute: ({ a, b }) => ({
      content: String(a + b),
      details: { a, b },
    }),
  });

  api.registerUI({
    name: 'example-status',
    placement: 'status',
    render: ({ provider }) => `Provider actif : ${provider || 'inconnu'}`,
  });

  api.before('before:agent', data => ({
    input: data.input.trim(),
  }));

  api.before('before:tool', data => {
    if (data.tool === 'sum' && Number(data.input?.a) < 0) {
      return { cancel: true, reason: 'Les nombres négatifs sont interdits.' };
    }
  });

  const unsubscribe = api.on('session:create', event => {
    api.events.emit('example:session-created', event);
  });

  return () => unsubscribe();
}
```

## API disponible

Le [contrat natif extensions/SDK v1](../../ai/topics/extensions/native-extension-contract.md) décrit les imports/événements/résultats/UI par hôte, l’adaptation des packages/ressources et les contrats non pris en charge. `on`/`before` refuse les noms inconnus ; une API capturée d’une génération déchargée refuse les enregistrements tardifs. L’import public est `@ai-harness/core`, sans alias privé/TUI.

Chaque factory reçoit `api.version`. La version `1` est aussi exportée sous le nom `AI_HARNESS_EXTENSION_API_VERSION` par `@ai-harness/core` ; une extension doit refuser une version majeure non prise en charge avant d’enregistrer son comportement.

- `version` : version majeure courante du contrat d’extension propre à AiHarness.
- `registerCommand(name, definition)` : ajoute une commande `/name`.
- `registerTool(definition)` : ajoute un outil exécutable. Les outils sont listés par `/tools` et peuvent être testés avec `/tool <nom> <json>`.
- `registerProvider(type, definition)` : ajoute une factory de provider sélectionnable avec `/provider <type>`.
- `registerUI(component)` : ajoute un panneau texte à l'interface CLI plein écran. Le composant reçoit notamment `currentSessionId` et `provider`.
- `on(event, handler)` : écoute un événement lifecycle et retourne une fonction de désabonnement.
- `before(event, handler)` : transforme ou annule une opération avant son exécution.
- `events` : bus d'événements pour la communication entre extensions.

Les événements actuels couvrent les sessions, messages, compactage, appels agent/provider/tool, `system:ready` et `system:shutdown`.

### Confirmation et sélection dans le terminal

Sur de vrais TTY ordinaires/plein écran, les contextes de commande et d’outil fournissent `requestInteraction` pour `confirm` et `select`. Exemple : `const answer = await context.requestInteraction?.({ kind: 'confirm', title: 'Continuer ?' });`. Une absence ou `answer.cancelled` ne vaut jamais approbation. La confirmation sélectionne Non par défaut ; flèches et Entrée choisissent, `y`/`n` répondent directement. Une sélection retourne la valeur exacte de l’option, pas son libellé.

Escape annule le dialogue courant ; Ctrl+C annule les dialogues en attente et interrompt l’opération ; Ctrl+D quitte et annule le travail en attente. Brouillon, caret et historique d’annulation sont restaurés ; le collage encadré ne peut répondre ni soumettre de commande. Les handles acceptent `update`/`close` ; une mise à jour conserve l’ordre et l’échéance initiale. Annulation appelant, fin d’opération, fermeture et reload exécutable validé retirent les requêtes ; un callback lié conservé ne peut les rouvrir. Le texte reste inerte et expurgé. Bornes : 16 dialogues, 100 options, 16 384 octets UTF-8 par chaîne, 128 000 octets par dialogue et 512 000 octets cumulés. Les formulaires custom retournent toujours une annulation. Print/JSON ne fournissent aucun callback d’interaction ; RPC conserve son contrat séparé. Aucun composant TUI exécutable libre n’est ajouté.

### Saisie texte et édition multiligne dans le terminal

`requestInteraction({kind:'input',title:'Nom',placeholder:'Indication'})` valide une valeur simple avec Entrée ; les sauts de ligne/tabulations collés deviennent des espaces. `requestInteraction({kind:'editor',title:'Revue',output:'Texte initial'})` ouvre un brouillon multiligne isolé : Entrée ajoute une ligne, Ctrl+S valide. Les chaînes vides sont autorisées. Les deux prennent en charge déplacements par graphème/mot, Home/End, suppression, Ctrl+U, Ctrl+Z/Alt+Z et collage borné. Le texte n’est pas exécuté comme commande et le collage ne soumet jamais. L’éditeur montre au plus trois lignes bornées autour du caret, sans éditeur externe ou exécutable.

Chaque brouillon texte est limité à 16 384 octets UTF-8, séparément des métadonnées. Un ajout trop volumineux est refusé intégralement avec un message fixe ; annuler/rétablir conserve les bornes de 100 états/1 Mio par pile. Une mise à jour du même type conserve brouillon et historique, sans remplacer le texte par le nouveau préremplissage ; un changement de type crée un nouveau brouillon. Valeurs affichées et retournées sont expurgées par le redactor. Ce ne sont pas des champs de mot de passe. Escape/Stop/délais/fermeture conservent le cycle décrit ci-dessus, et la fermeture restaure l’éditeur de conversation sans y importer le texte ni l’historique du dialogue.

### État de session, contexte et générations

Les commandes et outils reçoivent le véritable `context.sessionManager` et l’identifiant courant. Capturez cet identifiant avant tout `await`. Utilisez les opérations existantes pour les messages, la navigation, le compactage et les copies ; l’hôte conserve l’admission au premier plan. N’ajoutez pas un autre moteur de conversation et ne naviguez pas pendant une opération provider/outil active.

- `appendCustomEntry(id, customType, data?)` ajoute du JSON propre privé (durable si la persistance est activée), jamais fourni au modèle. Le nom exact du type est une convention, pas une propriété ou une isolation d’extension. Le JSON refuse accesseurs, objets exotiques, cycles et tableaux creux ; limites : profondeur 32, 65 536 nœuds et 1 MiB, type de 256 octets UTF-8 maximum.
- `appendCustomMessage(id, customType, content, {display?,details?})` ajoute son contenu au contexte modèle même avec `display:false` ; les détails en restent exclus. Ce n’est ni un coffre à secrets, ni un renderer UI arbitraire.
- `await getActiveBranchEntries(id)` rend un chemin parent-d’abord copié, avec l’état privé antérieur au compactage. Filtrez votre type exact et prenez sa dernière entrée pour restaurer l’état. La lecture exclut les branches abandonnées, ignore la provenance source des résumés, retient la dernière projection ajoutée par identifiant et refuse une ascendance incomplète. L’historique brut inclut les branches abandonnées ; le contexte modèle exclut volontairement les données privées : aucun ne remplace ce chemin.
- Les forks liés conservent l’ascendance personnalisée sélectionnée et ses identifiants ; les clones indépendants remappent les identifiants internes. Les deux réutilisent la copie bornée Core (1 024 entrées custom/résumé/compactage supplémentaires maximum), conservent l’état privé requis et refusent les commandes ancêtres encore actives. Les identifiants arbitraires dans les payloads ne sont pas réécrits.
- Au démarrage, `--fork` par ID/préfixe/fichier réutilise ce moteur Core ; copier les seuls messages modèle perdrait l’état privé. Une source native externe est lue une fois par `JsonlSessionStore.getSessionSnapshot(id)`, sur fichier stable borné, sans réécriture ni insertion de la session source dans le manager cible. Ses entrées sont l’historique brut, pas l’état actif. Au niveau inférieur, le quatrième argument de `forkSession` capture les propriétés propres `{sourceStore?,id?,cwd?,workspaceId?,signal?}` avant l’attente ; accesseurs, clés inconnues, valeurs invalides et autorité de store cible périmée sont refusés. Un workspace explicitement undefined efface l’héritage. La priorité existante de no-session reste inchangée ; aucune méthode de façade ni transaction CAS n’est ajoutée. L’admission annulable ordonnée est décrite séparément ci-dessous.

```js
api.registerCommand('remember', {
  description: 'Enregistrer une note privée',
  handler: async (text, context) => {
    const id = context.currentSessionId;
    if (!id) return 'Aucune session active.';
    await context.sessionManager.appendCustomEntry(id, 'example:note', { text });
    const path = await context.sessionManager.getActiveBranchEntries(id);
    const latest = path.filter(e => e.type === 'custom' && e.customType === 'example:note').at(-1);
    return latest ? 'Note privée enregistrée.' : 'Aucune note sur cette branche.';
  },
});
```

Attendez la fin des écritures avant d’annoncer leur succès. Les lectures se sérialisent avec les mutations du manager et refusent un remplacement de store/feuille pendant l’attente ; elles ne constituent ni une transaction CAS interprocessus, ni une opération lecture-modification-écriture atomique. Le schéma reste JSONL v2, indépendamment de Core API majeure2 et de l’API d’extension majeure1. La façade haut niveau n’ajoute aucune mutation personnalisée ni méthode de chemin actif ; voir le [SDK de session](./session-sdk.md).

L’état durable survit aux redémarrages et générations exécutables ; celui de `--no-session` non. `/reload` remplace les factories interactives et leurs variables locales, pas le journal : relisez le chemin sélectionné plutôt que de confondre fermeture et persistance. Un candidat invalide dans le même workspace conserve/restaure la factory précédente, pas les effets Node arbitraires. Les générations exécutables RPC restent celles du démarrage : une édition disque ou `reload_context_settings` ne les recharge pas ; redémarrez explicitement. Hooks de cycle de vie, disposers complets, renderers personnalisés et sandbox restent des contrats distincts.

### Hooks transformants et annulables

Les hooks transformants comprennent :

- `before:agent` reçoit `{ sessionId, provider, input }` ;
- `before:provider` reçoit `{ provider, model, messages, options }` ;
- `before:tool` reçoit `{ tool, input, context }`.

Les handlers sont exécutés dans leur ordre d'enregistrement. Ils peuvent retourner un objet partiel pour transformer les données suivantes, `false` pour annuler, ou `{ cancel: true, reason?: string }` pour annuler avec une raison. Une exception interrompt l'opération et identifie l'extension fautive. Les hooks sont automatiquement désabonnés lors du déchargement.

Pour modifier une option provider sans supprimer les autres, conservez explicitement l'objet existant :

```js
api.before('before:provider', data => ({
  options: { ...data.options, temperature: 0.2 },
}));
```

### Hooks actionnables de sortie et de fin

La boucle commune CLI/JSON/RPC/SDK/Web accepte `before:message` retournant `{content}`, `before:tool:result` retournant un `{result}` public externe, puis `before:turn:end` / `before:agent:settle` retournant `{continuation:{type,content}}`. Dernière continuation définie retenue ; null l’efface. Ces noms natifs ne sont pas des alias de `turn_end`/`agent_before_settle`. Les transformations de contexte restent dans `before:provider`.

```ts
api.before('before:agent:settle', event => event.round === 0
  ? { continuation: { type: 'review:check', content: 'Vérifier la réponse une fois.' } }
  : undefined);
```

Les continuations ajoutent des messages personnalisés natifs visibles au modèle, sans faux messages utilisateur, sous le même budget de tours et signal d’annulation. Les sorties publiques sont copiées, les callbacks ordonnés et l’autorité hôte conservée. `before:tool:result` accepte un résultat partiel incluant des `details` JSON bornés et une `usage` normalisée ; les champs omis sont conservés, mais remplacer le contenu efface le contenu structuré périmé sauf remplacement explicite. Les détails sont persistés dans `metadata.details` ; la consommation d’outil remplacée est comptée une fois, indépendamment de `details.usage`. Une exception ou une sortie invalide de ce hook émet un diagnostic `tool:error` sans données sensibles et laisse poursuivre les callbacks avec le dernier résultat valide. Veto explicite et annulation arrêtent toujours la chaîne ; les autres hooks conservent leur validation fermée. Ces champs n’accordent aucune autorité sur le store ou l’activation d’outils. Annuler/décharger retire l’autorité tardive, sans tuer Node ni annuler une écriture admise. Le texte déjà diffusé peut précéder son remplacement final : utilisez le redactor pour les secrets. Le contrat lié précise les bornes et UI non prises en charge par hôte.

### Hooks ordonnés de branche et résumé

`before:session:branch` est uniquement annulable : `{sourceSessionId,operation,entryId?,position,externalSource,signal}` gelé décrit fork/clone/branch-before sans données privées du journal. Undefined continue ; false ou `{cancel:true,reason?}` propre oppose un veto. Clés inconnues, accesseurs, transformations et résultats invalides échouent fermés ; raison bornée à 4 096 octets UTF-8/sans NUL, non divulguée par les adaptateurs du manager. Les observateurs ordinaires du cycle de vie restent concurrents et isolent leurs erreurs.

`before:session:summary` ne s’exécute que pour un résumé de navigation explicitement demandé. IDs source/départ/cible, transcript modèle, budgets et signal possédé gelés n’accordent aucune réécriture. Retournez undefined, une annulation ou `{summary,provider?,model?,usage?}` copié/validé. Dernière sortie définie retenue ; veto ultérieur prioritaire ; callback de secours seulement sans override. État/détails privés exclus, contenu custom `display:false` toujours visible au modèle. Les hooks globaux reçoivent le signal de génération possédé ; le callback historique conserve le signal exact de l’appelant.

Enregistrement/retrait/déchargement/reliaison/shutdown retire le travail non admis avant le nettoyage attendu, même si un callback ignore son signal. Bornes :128 hooks Core/type,256 admissions en attente ; registre128 managers,256 références/manager et256 callbacks/type. `attachSessionBranchHooks(manager)` prête une référence indépendante ; le SDK ne déplace/supprime jamais la liaison d’un autre hôte. Les écritures durables admises finissent, sans rollback/CAS. CLI/RPC conservent le refus non destructif quand occupés, files/sélection sur veto et dialogues jusqu’à publication ; Server autorise toujours les copies de cibles persistées pendant le run source. Aucune méthode de façade/store n’est ajoutée. Voir la [propriété des branches](../../ai/topics/sessions/persistence-flows.md#fork-versus-clone).

### Appels automatiques d'outils

Les schémas des outils passent automatiquement par le contrat provider partagé ; les adaptateurs OpenAI/Azure, Anthropic, Gemini/Vertex, Bedrock et locaux compatibles les traduisent lorsque le modèle autorise les appels d’outils. Quand le modèle demande un outil, le CLI persiste le tool call, exécute l'outil, persiste son résultat (erreurs comprises), puis reprend l'appel modèle. La boucle est limitée à huit tours consécutifs pour éviter les appels infinis. Une interruption `Escape` ou `Ctrl+C` annule la requête provider et propage le signal à l'outil actif.

## Gestion des packages

L’état et la politique des sources résident dans `@ai-harness/core` ; le CLI et le Web ne maintiennent pas deux installateurs. `ai-harness package --help` décrit toutes les options :

```bash
ai-harness package install npm:@scope/review-kit@^2 --global
ai-harness package install ./review-kit --project --approve
ai-harness package configure @scope/review-kit --extensions='extensions/*.mjs,!extensions/unsafe.mjs'
ai-harness package list --json
ai-harness package check @scope/review-kit
ai-harness package update @scope/review-kit
ai-harness package remove @scope/review-kit
```

Les sources `npm:`, `git:` HTTPS restreintes et les chemins locaux explicites sont acceptés. `--extensions`, `--skills`, `--prompts` et `--themes` ne peuvent que restreindre les ressources du manifeste ; une valeur vide désactive le type et `--reset` rétablit les valeurs par défaut. Installer, configurer, activer, mettre à jour ou charger un package projet exige la confiance du projet ; sa désactivation et sa suppression restent disponibles pour un nettoyage sûr. Un package exécute du code Node de confiance sans sandbox : contrôlez sa source avant installation.

Dans le Web, les contrôles **Enable all** et **Disable all** des groupes Project/Global délèguent un unique lot borné à Core. Core conserve les filtres de ressources, valide les changements permis par une seule écriture atomique, rapporte les refus de confiance ou packages absents entrée par entrée, puis signale les changements exécutables qui exigent le reload séparé des ressources.

## Commandes de gestion

```text
/extensions   Liste les extensions et leurs capacités
/tools        Liste les outils enregistrés
/tool         Exécute manuellement un outil
/reload       Prépare et remplace atomiquement la génération gérée par le CLI
```

Le déchargement retire automatiquement les commandes, outils, providers, panneaux UI et listeners appartenant à l'extension. Une fonction de cleanup retournée par la factory est également appelée.

## Limites actuelles

- Le CLI et le serveur Web chargent des générations d’extensions séparées : `/reload` recharge uniquement le processus CLI, tandis que l’API Web possède ses propres routes de reload.
- Les panneaux CLI enregistrés avec `registerUI` sont textuels et visibles uniquement en mode plein écran ; le serveur restitue séparément ses widgets texte et interactions déclaratives.
- Les modules exécutables sont du code Node de confiance exécuté dans le processus hôte, sans sandbox de sécurité.
- Les règles de compatibilité publique et de probes golden sont décrites dans la [politique des contrats publics AiHarness](./public-contract-policy.md).

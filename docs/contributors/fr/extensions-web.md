# Extensions AiHarness — Pont UI Web et interactions déclaratives

## Sommaire

- [Vue d'ensemble](#vue-densemble)
- [Choisir le point d’entrée natif](#choisir-le-point-dentrée-natif)
- [Cartes et onglets Web personnalisés](#cartes-et-onglets-web-personnalisés)
- [Chargement et reload atomique](#chargement-et-reload-atomique)
- [Widgets, notices et requêtes interactives](#widgets-notices-et-requêtes-interactives)
  - [Types d'interactions](#types-dinteractions)
  - [Cycle de vie](#cycle-de-vie)
  - [Chargement du formulaire optionnel et focus](#chargement-du-formulaire-optionnel-et-focus)
  - [Contrat de la file du runtime détaché](#contrat-de-la-file-du-runtime-détaché)
- [Sécurité et limites du chargeur](#sécurité-et-limites-du-chargeur)
- [Administration via Settings](#administration-via-settings)

## Vue d'ensemble

Les extensions Web s’exécutent dans le processus Node du serveur. Le navigateur reçoit des métadonnées nettoyées, des requêtes déclaratives et des données d’affichage inertes. Seul un module navigateur explicitement déclaré par un paquet installé peut s’exécuter dans l’adaptateur Web isolé ; le code serveur de l’extension n’est pas servi. Pour les extensions exécutables du CLI, consultez [extensions-cli.md](./extensions-cli.md).

## Choisir le point d’entrée natif

Exportez par défaut une factory qui reçoit l’`ExtensionAPI` native. En TypeScript, importez `ExtensionFactory` depuis la racine publique `@ai-harness/core`. Un paquet peut lister ses points d’entrée relatifs dans `package.json` sous `aiHarness.extensions`. Installez-le dans la portée voulue, puis rechargez explicitement les ressources de la session Web ciblée. Les ressources exécutables d’un projet nécessitent toujours une approbation enregistrée. Une entrée au catalogue ne garantit pas que la génération exécutable a été chargée.

Choisissez le point d’entrée selon l’effet voulu, sans porter les objets Pi ni les modules navigateur de Pi Web :

| Effet recherché | Point d’entrée et limite de l’hôte |
|---|---|
| Commande slash ou action d’outil | `api.registerCommand` pour une commande slash native ; `api.registerTool` pour un outil exposé selon la politique de l’hôte. Aucun des deux ne déclare un gestionnaire d’événement navigateur. |
| Dialogue, statut ou widget | `context.requestInteraction` ouvre un formulaire Web pendant un run actif ; `context.notify` publie une notice. `api.registerUI` alimente les emplacements texte admis : le Web reçoit les widgets d’en-tête et de statut d’un run, pas le pied de page ni le titre du terminal. Le TTY a ses propres dialogues ; le `context.ui` optionnel du RPC est un adaptateur distinct. |
| Présentation d’un message ou d’un outil | Utilisez `api.registerMarkdownRenderer` pour le Markdown d’affichage, `api.registerMessageRenderer` pour un type de message personnalisé visible, ou `api.registerToolRenderer` pour l’appel, la progression ou le résultat d’un outil précis. Ces [hooks natifs](../../ai/topics/extensions/command-and-presentation.md#correlated-tool-presentation) s’exécutent dans Node : le Web reçoit un rendu inerte, sans modifier l’historique ni l’entrée du modèle. `api.registerToolOutputView`, réservé au terminal, ne pilote pas le Web. |
| Interface interactive personnalisée | Si l’hôte fournit `context.requestTerminalComponent`, utilisez un composant natif `render`/`handleInput`. Un vrai TTY l’affiche dans le terminal ; le serveur l’exécute sans TTY et le Web affiche la trame filtrée dans un **dialogue bloquant**. Un paquet installé peut ajouter un rendu Web isolé pour une carte d’outil dans le fil ou une commande flottante. Pour un onglet non bloquant, utilisez `context.openWebPanel` dans une commande enregistrée. |

- **Questionnaire d’outil :** dans `execute`, vérifiez la présence de `context.requestInteraction`, attendez une requête `kind: 'custom'` avec le signal de l’outil et traitez l’annulation séparément de la réponse. L’[exemple de questionnaire installé](../../../e2e/conversation-live.spec.ts) (`packaged_review`) renvoie les valeurs exactes à l’appel d’outil d’origine. Prévoyez un résultat d’outil standard si l’hôte ne fournit pas l’interaction.
- **Commande avec état :** dans le gestionnaire de commande, vérifiez la présence de `context.requestTerminalComponent` et attendez le résultat du composant. Conservez l’état dans la fermeture de la factory, appelez `requestRender` quand une saisie le modifie et `complete` pour renvoyer une valeur. L’[exemple de commande installée](../../../e2e/interaction-live-boundary.spec.ts) (`component-proof`) le montre sur une conversation enregistrée au repos, sans démarrer de run modèle. Rouvrir la vue Web peut restaurer une trame encore active ; cela ne recrée pas un composant retiré.

Consultez la [matrice des hôtes natifs](../../ai/topics/extensions/native-extension-contract.md#imports-results-and-ui-by-host) pour les limites CLI/Print/JSON/RPC/Web/SDK et le [contrat des composants terminaux](../../ai/topics/extensions/terminal-components.md#headless-serverweb-adapter) pour la saisie, l’annulation et la portée. Le SDK peut répondre à un questionnaire d’outil via un adaptateur runtime explicite ; il ne possède ni moteur de rendu Web ni moteur de rendu terminal intégré.

## Cartes et onglets Web personnalisés

Dans un outil ou une commande d’un paquet installé, passez `{ title, web: { entry: 'card.mjs' } }` à `context.requestTerminalComponent`. Gardez `render` et `handleInput` pour le TTY et le rendu de secours. Ajoutez `renderWeb()` pour publier un état JSON borné et `handleWebMessage(value)` pour valider l’intention Web. Utilisez `requestRender` et `complete` comme pour un composant natif. Dans une commande, `await context.openWebPanel?.(factory, options)` ouvre un onglet et indique s’il a été admis, sans attendre sa fermeture ni bloquer la conversation.

L’[exemple de panneau typé](../../../e2e/fixtures/extension-panel-author.mts) n’importe que `@ai-harness/core` et partage une factory entre le rendu natif de secours et le panneau Web. Livrez `card.mjs` comme fichier autonome à côté du point d’entrée de l’extension, pas comme un autre point d’entrée dans `aiHarness.extensions`. Il exporte `mount({ render })`, qui renvoie `update(state, theme)` et éventuellement `input(action, value)` (synchrone). La valeur JSON renvoyée par `input` est transmise au composant natif.

Utilisez `tag`, `children`, `text`, `label`, `value`, `disabled`, `action` et `layout: 'row' | 'grid'` pour composer le rendu. Les champs et boutons déclenchent des événements nommés. Le module pilote son propre état et son rendu, sans accès direct au DOM, au stockage, aux identifiants, au réseau ni au HTML de l’hôte. Ne transmettez aucun secret dans l’état Web. Après rechargement, seul le composant serveur encore en vie peut être réaffiché. Voir l’[exemple installé complet](../../../e2e/conversation-live.spec.ts) (`web_review`, `web-float`, `web-panel`).

## Chargement et reload atomique

Les extensions proviennent de trois sources :

1. répertoire global `~/.ai-harness/extensions/` ;
2. répertoire projet `<projet>/.ai-harness/extensions/` (uniquement dans un workspace approuvé) ;
3. packages/plugins actifs installés via npm, Git ou chemin local.

Le serveur construit une **génération** atomique : il découvre toutes les extensions actives, les importe via le loader borné (`ExtensionModuleLoader`), puis remplace la génération précédente en une seule opération. En cas d'erreur dans le même workspace, l'ancienne génération reste active et aucun handler de la candidate partielle n'est engagé.

Le reload serveur est déclenchable depuis :
- la page **Settings → Plugins and packages** ;
- `POST /api/agent/reload` avec `cwd`/`projectId` dans le corps ;
- `POST /api/plugins/reload` avec `sessionId` dans le corps pour résoudre un workspace spécifique.

La commande CLI `/reload` rafraîchit les réglages/ressources pris en charge dans le processus CLI ; elle ne notifie pas le serveur Web. RPC et Web ont des [portées de rechargement distinctes](../../users/fr/operations.md).

Un changement de workspace invalide immédiatement les handlers de l'ancien projet et retire ses ressources avant de restaurer celles du nouveau.

## Widgets, notices et requêtes interactives

### Types d'interactions

Une extension peut publier :

| Type | Description |
|---|---|
| **Widget texte** | Affichage statique dans un panneau repliable (ex : statut provider) |
| **Notice** | Message non bloquant dans le centre de statuts global (`StatusCenter`) |
| **Interaction `confirm`** | Dialogue avec boutons Oui/Non piégé au clavier |
| **Interaction `input`** | Champ texte avec validation et retour structuré |
| **Interaction `select`** | Menu déroulant avec options prédéfinies |
| **Interaction `editor`** | Zone de saisie multi-ligne pour des instructions plus longues |
| **Interaction `custom`** | Formulaire déclaratif : champs texte, sélection, case à cocher et boutons |

### Cycle de vie

```text
1. Extension active → AgentRuntime publie un événement `extension.ui`
2. Le serveur stocke la demande dans le snapshot du run actif
3. L'événement est diffusé au navigateur par SSE
4. ChatView affiche un chargement/une erreur locale, puis charge le formulaire déclaratif et son CSS
5. L'utilisateur répond ou annule (`POST /api/agent/sessions/:sessionId/interactions/:requestId`)
6. Le serveur revalide la réponse structurée avant de résoudre l'extension
7. Si l'onglet n'est pas visible, une notification Web Push catégorie "attention" est envoyée
```

**Règles importantes :**
- Une interaction nécessite **toujours un run actif**. Sans run, elle est ignorée.
- Les formulaires `custom` restent déclaratifs : jamais de HTML arbitraire ni d'accès DOM direct.
- La réponse structurée est revalidée par `AgentRuntime` avant résolution.
- Le formulaire monté possède son focus trap et la gestion ordinaire d’Escape ; le retour respecte la vue courante, le focus plus récent et les autres dialogues au lieu de toujours restaurer le contrôle précédent.

Les nouvelles notices de commandes d’extension publiées via l’API de session omettent `runId` lorsque le run courant de la session est `completed`, `failed` ou `stopped` ; tant que ce run est actif, la corrélation est conservée. Un callback `notify` lié au run et capturé dans le contexte d’un outil conserve son `runId` initial, même s’il est appelé après la fin de ce run. Ce contrat de corrélation des événements ne garantit ni leur présentation dans le navigateur ni une nouvelle admission d’interaction.

Les métadonnées du titre de session ne définissent pas la durée de vie de l’abonnement SSE de ChatView : une actualisation du titre canonique ne doit ni retirer le flux ni perdre une notice valide. Les notifications existantes d’attention/de fin/d’échec lisent, lors de leur émission, le dernier titre canonique déjà présent dans le store navigateur pour la session abonnée, avec `AiHarness` comme repli si le titre est absent ou vide. Le remplacement de session/cwd et le démontage de la vue annulent toujours le transport possédé ; cela n’ajoute ni epochs SSE pour l’adresse complète ni livraison complète de la file/des notifications d’attention côté navigateur.

### Chargement du formulaire optionnel et focus

`ExtensionInteractionBoundary.tsx` reste eager ; seule une demande unique en attente importe `ExtensionInteractionDialog.tsx` et sa feuille de style. Le chargement/l’erreur reste non modal et traduit, avec Fermer/Annuler disponibles, tandis que le composeur et Stop restent utilisables. Les imports échoués restent en cache même après réouverture. **Recharger et réessayer** recharge la page : copiez d’abord le texte non envoyé.

Le remplacement de la demande/du schéma ou de la vue abandonne le transport de réponse et empêche une publication navigateur périmée ; il n’annule pas une réponse déjà acceptée par Server. Le tuple de vue comprend l’ID/cwd du workspace, la session, le run et tous les champs d’identité de route. Les contrôles compatibles de même ID/type conservent leur brouillon et leur composition connectée. Les contrôles modifiés/supprimés sont réinitialisés. Enter/Escape pendant l’IME ou avec le code clavier historique 229 restent de l’édition native, sans validation/annulation du formulaire ; un Enter ordinaire après la composition peut envoyer une seule réponse.

Le focus initial est admis avant la fin de l’import puis revérifié à la première frame du renderer. Un focus plus récent (même suivi d’un blur), un autre dialogue ou la même demande réaffichée dans une route de remplacement refusent cette admission. Le retour exige une vue courante, une cible de repli inchangée et disponible, sans focus/dialogue plus récent. Un pointeur coarse évite le focus éditable non sollicité, mais un retour gardé au composeur reste possible après une édition manuelle dans le formulaire ; un focus externe efface cette intention d’édition.

`extension-interaction-dialog.test.ts` protège les champs, le texte inerte, CSS/transport/copie et la projection du brouillon. `e2e/interaction-single-asset-load.spec.ts`, en preview de production, teste les vrais JS/CSS retardés/refusés, le rechargement et les gardes focus/IME/durée de vie. `e2e/interaction-live-boundary.spec.ts` prouve séparément la validation réelle extension/HTTP et réponse/annulation via le provider mock. L’émulation tactile Chromium ne certifie pas Android/iOS/Safari physiques.

### Contrat de la file du runtime détaché

Le runtime détaché Core/Server prend en charge plusieurs demandes en attente. Le client Web présente la tête ordonnée et le compteur, avec notifications tenant compte de la restauration et gardes locales contre les réponses/découvertes périmées. Le formulaire avance sans restitution intermédiaire du focus. Ces gardes ne prouvent pas le règlement de Stop côté backend, les transactions générales de fork retardé ni le comportement sur appareils physiques.

- `requestInteraction(request)` renvoie une Promise que l’on peut attendre. Le runtime détaché fournit aussi un `id` en lecture seule et les contrôles `update(replacement)` et `close()` ; les autres adaptateurs peuvent les omettre. Conservez le handle retourné : connaître un ID ne confère aucun droit de modification ou de fermeture.
- `update` remplace entièrement l’affichage et le schéma sans changer l’ID, l’ordre d’admission, la date de création, l’AbortSignal ou l’échéance initiale. Les champs d’affichage omis disparaissent. La réponse suivante est validée contre le dernier schéma.
- Réponse, fermeture, abandon et expiration résolvent la Promise une seule fois. Les contrôles périmés ou déjà résolus renvoient `false`. Sans run actif, le résultat est `{cancelled: true}`.
- Par run : 16 demandes en attente, 128 000 octets JSON UTF-8 par demande normalisée et 512 000 octets cumulés. Une admission ou modification dépassant ces bornes lève `409 EXTENSION_INTERACTION_QUEUE_FULL` sans remplacer l’état précédent. La normalisation conserve les limites existantes des champs/chaînes et le masquage des secrets.
- Le délai facultatif doit être fini, positif ou nul, et ne pas dépasser 2 147 483 647 ms ; sinon `400 INVALID_EXTENSION_INTERACTION_TIMEOUT`. Signaux et délais ne sont jamais sérialisés dans les snapshots de reconnexion.
- `extensionRequests` contient la file complète dans l’ordre d’admission ; `extensionRequest` reste le premier élément. Les événements ne transportent que la demande modifiée ou l’ID fermé. Réponse/annulation HTTP reste liée aux IDs session/demande ; une réponse périmée, étrangère ou répétée retourne 404.
- Stop, fin du run, engagement réussi d’une génération exécutable/d’outils et nettoyage de sécurité après échec d’un changement de workspace annulent les demandes et révoquent les anciens callbacks. Lectures passives et candidates échouées dans le même workspace conservent la génération. Server capture les callbacks des commandes avant les attentes session/trust.

Ces demandes sont en mémoire, sans durabilité après crash ni parité UI concurrente CLI/RPC. Le registre existant des runs terminés n’est pas nouvellement borné. L’accusé de réception de Stop ne vaut pas règlement durable : la comptabilité des outils interrompus est encore persistée avant le rejeu terminal.

## Progression générique : contrat courant

L’adaptateur Web détaché courant présente la progression v1 bornée émise par l’hôte, avec restauration à la reconnexion, assets optionnels différés et sortie inerte. `e2e/tool-progress.spec.ts` constitue une configuration entière de 24 cas, admise indépendamment dans la couverture navigateur courante à neuf configurations. Cela n’ajoute ni progression active durable après crash ni comptabilité par règlement réel. Consultez les [réponses/progressions](../../users/fr/web-replies.md) et les [décisions d’architecture](./architecture-decisions.md) pour les responsabilités et limites courantes.

### Checkpoint historique de développement — pas l’acceptance courante

Les observations WIP suivantes restent conservées comme historique. Les échecs initiaux restent échoués ; des configurations entières passées ultérieures ne les effacent ni ne les diagnostiquent. L’ancien constat de non-qualification navigateur décrit ce checkpoint, pas le produit courant.

`ToolProgressBoundary`, `ToolProgressCard` et `tool-progress-state.ts` conservent un adaptateur navigateur en cours de développement pour la progression v1 émise par le runtime. Texte/détails restent inertes et bornés ; la progression personnalisée ne remplace pas la carte spécialisée code-mode et n’acquiert aucune autorité sur l’invocation, l’usage ou le store.

Cette livraison **n’est pas qualifiée côté navigateur**. Compilation/build/lint Docker et les 1 917 tests unitaires plus cinq tests Node passent. Le fichier complet `e2e/tool-progress.spec.ts`, avec une vraie extension, compte 13 échecs/un succès en développement et 14 échecs en preview compilée, avec `node --no-maglev` explicite, un worker et aucun retry. Affichage terminal/rechargement, rattrapage après readiness, assets différés et captures proposées restent à résoudre. Les 24 PNG de progression sont des attentes de test provisoires, pas des références produit validées. Aucun snapshot ni assertion n’a été assoupli ; ce checkpoint WIP ne clôt aucun critère d’audit.

## Sécurité et limites du chargeur

Le chargeur d'extensions applique les garde-fous de découverte suivants, mais n'isole pas le code chargé dans une sandbox :

| Limite | Valeur |
|---|---|
| Taille maximale d'un module | 5 MiB |
| Liens symboliques | Refusés systématiquement |
| Code HTML/DOM injecté | Interdit (widgets = texte uniquement) |
| Accès `dangerouslySetInnerHTML` | Jamais utilisé pour les widgets/interactions |

Les ressources projet restent masquées et inactives tant que le workspace n'est pas explicitement approuvé via `/trust`. Tout module activé reste néanmoins du code Node de confiance exécuté dans le processus serveur.

## Administration via Settings

La page **Settings → Plugins and packages** permet d'administrer :

1. L'inventaire des extensions par package (nom, version, état) ;
2. L'activation/désactivation de chaque package sans désinstaller ;
3. Le reload atomique des ressources lié à une session spécifique ;
4. Les diagnostics en cas d'échec de chargement.

Sous authentification, les mutations exigent la capacité administrateur `packages`. Le catalogue transmis au navigateur ne contient que des métadonnées nettoyées : ni code, ni instructions, ni credentials.

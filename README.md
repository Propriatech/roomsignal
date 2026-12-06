# RoomSignal

Suivi du ménage pour les hôtels, sur téléphone et ordinateur. Logiciel libre (licence MIT).

La direction prépare la liste des chambres du jour, chaque employé voit les siennes dans l'ordre et les termine
d'un geste, la contrôleuse note ou renvoie, et tout le monde voit l'avancement en direct. Pensé pour les petits
et moyens hôtels qui suivent encore le ménage sur papier ou par messages.

## Trois rôles

| Rôle | Ce qu'il fait |
|---|---|
| **Employé** (téléphone) | voit ses chambres du jour, départs d'abord ; « Terminé », « Client présent », « Signaler » un problème avec photo |
| **Contrôleuse** (téléphone ou ordinateur) | voit les chambres terminées, note de 1 à 3 étoiles avec un commentaire, ou renvoie avec un motif |
| **Direction** (ordinateur ou téléphone) | prépare la journée (aujourd'hui, demain ou une autre date), suit l'avancement, change les priorités, consulte l'historique, gère chambres, types, personnes et codes |

Connexion par un code personnel à 6 chiffres, sans adresse e-mail. Installable sur l'écran d'accueil du
téléphone, sans passer par un magasin d'applications.

**Alertes sur le téléphone, même verrouillé** : chambre à reprendre, priorité changée, liste du jour ou de demain
envoyée, signalement, employé qui a terminé. Chacun les active d'un geste dans l'application (iPhone : iOS 16.4 ou
plus récent, depuis l'icône de l'écran d'accueil ; Android : Chrome). Elles sont facultatives : sans elles, les
notifications arrivent dans la cloche de l'application.

**La veille au soir** : la direction peut envoyer la liste de demain ; chaque employé est prévenu et la consulte,
sans pouvoir rien cocher avant le jour même.

## Ce que ça coûte, ce qu'il faut

- **0 € par mois** pour un hôtel : offres gratuites de Supabase (base de données) et de Cloudflare (site).
  Aucun abonnement, aucun compte Apple ou Google de développeur.
- **Une installation par hôtel**, qui lui appartient : son adresse web, sa base, ses codes. Rien n'est partagé
  avec un autre hôtel, ni avec l'auteur du logiciel.
- **Une heure environ** pour installer, en suivant [INSTALLATION.md](INSTALLATION.md). Il faut être à l'aise avec
  un terminal (copier des commandes, coller un fichier SQL) ; aucune ligne de code à écrire.
- Ensuite, tout se règle dans l'application : chambres, types de chambre, personnes et codes.

**Vous n'êtes pas à l'aise avec un terminal ?** L'installation peut être faite pour vous :
[propriatech.io](https://propriatech.io).

**Vous voulez une version à votre main ?** RoomSignal peut être personnalisé pour votre hôtel et votre façon de
travailler : vos étapes de contrôle, vos motifs, vos écrans, le branchement à votre logiciel de réservation,
d'autres langues. Même adresse : [propriatech.io](https://propriatech.io).

## Captures

| Employé : ses chambres | Employé : signaler | Contrôle |
|---|---|---|
| ![Liste de l'employé](docs/captures/01-employe.png) | ![Signaler un problème avec photo](docs/captures/02-employe-signaler.png) | ![Contrôle](docs/captures/03-controle.png) |

**Direction : suivi du ménage**
![Suivi](docs/captures/04-direction-suivi.png)

**Direction : préparer la journée**
![Préparer la journée](docs/captures/05-direction-preparer.png)

**Direction : historique** (installation neuve : il se remplit dès le lendemain)
![Historique](docs/captures/06-direction-historique.png)

Faux hôtel d'essai : 9 chambres sans étage, types Dortoir et Privée, données fictives.

## Ce qu'il y a dans le dépôt

| Chemin | Contenu |
|---|---|
| `src/` | le site (Next.js, exporté en fichiers statiques) |
| `supabase/migrations/` | la base, migration par migration (tables, règles d'accès, fonctions SQL, stockage) |
| `supabase/installation.sql` | **toutes** les migrations en un seul fichier à coller dans Supabase ; relançable (généré, ne pas modifier) |
| `supabase/desinstallation.sql` | retire tout ce que `installation.sql` crée (repartir de zéro), et rien d'autre |
| `supabase/functions/` | les trois fonctions Edge : `connexion` (code → session), `personnes` (créer, changer un code, désactiver, premier compte) et `pousser` (alertes sur le téléphone) |
| `public/` | icônes, fichier d'arrière-plan des alertes (`sw.js`), en-têtes de sécurité pour Cloudflare Pages (`_headers`) |
| `n8n/` | le workflow de réveil hebdomadaire de la base, et sa notice |
| `tests/` | essais unitaires (`tests/unite`) et essais des règles contre une vraie base (`tests/regles`) |
| `scripts/` | assemblage de `installation.sql`, données de démonstration, icônes |
| `INSTALLATION.md` | **le guide d'installation pour un hôtel**, pas à pas |
| `SECURITE.md` | le modèle de sécurité, comment il est vérifié, et les limites connues |

## Installer pour un hôtel

En bref : vous récupérez ce code, vous créez **deux comptes gratuits à votre nom**, et vous y déposez chacun
sa partie.

| Où | Ce que vous y faites | Ce que vous obtenez |
|---|---|---|
| **Supabase** (supabase.com) | créer un projet, coller le fichier SQL du dépôt, déployer les fonctions | la base de données de votre hôtel, à vous seul |
| **Cloudflare** (cloudflare.com, rubrique Pages) | déposer le site construit à partir de ce code | l'adresse en `https` de votre application, par exemple `https://roomsignal-mon-hotel.pages.dev` |
| **Sur chaque téléphone** | ouvrir cette adresse, l'ajouter à l'écran d'accueil | l'icône RoomSignal, comme une application |

Rien d'autre n'est nécessaire : pas de serveur à louer, pas de magasin d'applications. Vos codes de connexion
sont créés par vous, dans l'application, une fois l'installation faite.

Le détail est dans [INSTALLATION.md](INSTALLATION.md), pas à pas :

1. créer un projet Supabase (offre gratuite) ;
2. coller un seul fichier SQL, `supabase/installation.sql`, qui crée toute la base ;
3. déployer les fonctions et leur secret ;
4. construire le site et le publier (Cloudflare Pages, ou tout hébergeur de fichiers statiques) ;
5. créer le compte de la direction, puis saisir chambres et personnes dans l'application ;
6. facultatif : les alertes sur le téléphone verrouillé (étape 9 du guide).

Chaque étape dit ce que vous devez voir à la fin, et quoi faire si ce n'est pas le cas.

**Où tout cela vit** : ce dépôt GitHub ne contient que le code. Il n'héberge ni site ni données. Le site d'un
hôtel est chez son hébergeur (Cloudflare Pages), ses données dans son projet Supabase. Ce dépôt ne contient
aucune clé, aucun code de connexion, aucune donnée d'hôtel : chaque installation crée les siens.

Sécurité (modèle, vérifications, limites connues acceptées) : [SECURITE.md](SECURITE.md).

## Développer

**⚠ Les essais des règles et les scripts de démonstration EFFACENT la base Supabase qu'ils visent.
Ne les pointez jamais vers le projet d'un hôtel : utilisez un projet d'essai dédié.**

Prérequis : Node.js 20.9 ou plus, Supabase CLI.

```sh
npm ci
cp .env.example .env.local   # remplir les deux variables NEXT_PUBLIC_*
npm run dev                  # http://localhost:3000
npm run build                # export statique dans out/
npm run test:unite           # essais unitaires, sans réseau
```

**Essais des règles** (`npm test`, ou `npx vitest run tests/regles/<fichier>`) et **démonstration**
(`npm run demo:semer` puis `npm run demo:historique`) tournent contre un projet Supabase d'essai.
Leurs réglages (voir `.env.example` : `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`,
`SUPABASE_PROJECT_REF`, `CODE_SECRET`, `ESSAIS_PROJECT_REF`) sont lus dans un fichier hors de Git, cherché dans cet ordre :
1. la variable **`ROOMSIGNAL_ENV`** (chemin absolu d'un fichier `.env`), par exemple
   `ROOMSIGNAL_ENV=/chemin/vers/essais.env npm test` ;
2. sinon **`./.env.essais`** à la racine du dépôt (ignoré par Git) ;
3. sinon le chemin écrit dans **`./.roomsignal-local`** (fichier local facultatif, ignoré par Git, une ligne :
   le chemin du fichier de réglages sur votre poste).

Les scripts de démonstration y écrivent aussi les codes de démonstration (`DEMO_CODE_*`), sans jamais les afficher.

Deux garde-fous, communs aux essais et aux scripts (`scripts/garde-essais.mjs`) :
- **le projet** : refus si `ESSAIS_PROJECT_REF` est vide, diffère de `SUPABASE_PROJECT_REF` ou n'apparaît pas
  dans `SUPABASE_URL` ;
- **la base** : refus, avant d'effacer quoi que ce soit, si elle contient des personnes et que `reglages.nom_hotel`
  ne vaut ni « Hôtel d’essai » ni « Hôtel de démonstration » (les noms que posent les essais et la démonstration ;
  une installation d'hôtel n'en a pas, l'application n'ayant pas d'écran pour ce champ). Une base vide est acceptée.

Le projet d'essai reçoit les migrations par `supabase db push`, les fonctions par
`supabase functions deploy connexion personnes --use-api` (et `pousser --no-verify-jwt`, voir l'étape 9 du guide)
et le secret par `supabase secrets set --env-file …`.

Après toute nouvelle migration : `npm run installation:assembler`, et committer `supabase/installation.sql`
(l'assembleur vérifie aussi que `supabase/desinstallation.sql` sait retirer ce qu'elle crée).

## Architecture en onze lignes

1. Le site est un export statique Next.js (React, TypeScript, Tailwind) : aucun serveur à faire tourner.
2. Chaque hôtel a son propre projet Supabase : base Postgres, comptes, temps réel, stockage des photos.
3. Le navigateur ne connaît que l'adresse du projet et sa clé publique.
4. Sans session, la clé publique ne donne accès à rien : chaque table a des règles RLS par rôle.
5. Le navigateur n'écrit jamais directement dans une table : chaque action est une fonction SQL qui vérifie le rôle.
6. La connexion par code passe par la fonction Edge `connexion`, qui seule connaît le secret des empreintes.
7. Elle bloque après 5 essais par appareil, 30 par réseau et 300 au total en 15 minutes ; revers : quiconque atteint le site peut bloquer toutes les nouvelles connexions 15 minutes (les appareils connectés continuent).
8. La gestion des personnes passe par la fonction Edge `personnes` (réservée à la direction).
9. Les écrans se mettent à jour en temps réel (Supabase Realtime), avec les mêmes règles de lecture.
10. Les photos vont dans un espace privé, lues par des liens temporaires ; un workflow n8n garde la base éveillée.
11. Chaque notification créée dans la base part aussi, par la fonction Edge `pousser`, vers les téléphones qui l'ont demandé (Web Push, message chiffré pour le téléphone visé).

## Licence

MIT, voir [LICENSE](LICENSE). © 2026 Martin Drieu — PROPRIA.

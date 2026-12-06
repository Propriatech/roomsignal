# Installer RoomSignal pour un hôtel

Ce guide se suit sans assistant. Comptez environ une heure pour un premier hôtel, puis une demi-heure.
Une installation = **un hôtel** : son projet Supabase, son site, ses codes. Rien n'est partagé entre deux hôtels.

Dans ce guide, `<ref>` désigne la **référence** du projet Supabase de l'hôtel : la suite de 20 lettres
dans son adresse `https://<ref>.supabase.co`. Les commandes se tapent dans un terminal, dans le dossier
`roomsignal` du dépôt.

## Avant de commencer

**Sur votre ordinateur (celui de l'installateur)**
- **Git** : `git --version` doit répondre.
- **Node.js 20.9 ou plus récent** (Node 22 ou 24 conseillé) : `node --version`.
- **Supabase CLI** : `supabase --version` (installation : https://supabase.com/docs/guides/cli,
  par exemple `brew install supabase/tap/supabase` sur Mac). Puis `supabase login`.
- Un compte **Cloudflare** (gratuit) pour mettre le site en ligne, ou tout autre hébergeur de fichiers statiques.
- Le dépôt : `git clone <adresse du dépôt> roomsignal && cd roomsignal && npm ci`.

**À l'hôtel** : rien à installer. Un navigateur récent sur chaque téléphone, tablette ou ordinateur.

**À préparer avec l'hôtel** : le nom de l'hôtel, la liste des chambres (numéros, étage s'il y en a, type),
les prénoms des personnes et leur rôle (employé, contrôleuse, direction).

**À garder dans un gestionnaire de mots de passe**, une fiche par hôtel : la référence du projet,
la clé publique, le secret `CODE_SECRET` (étape 3), l'adresse du site.

---

## 1. Créer le projet Supabase de l'hôtel

Le projet doit appartenir à **l'hôtel** : un compte Supabase créé avec une adresse e-mail de l'hôtel.
Raisons : l'hôtel possède ses données ; et l'offre gratuite n'autorise que **2 projets actifs par compte**,
un installateur ne pourrait donc pas héberger plus de deux hôtels sur son propre compte.

1. Avec la personne de l'hôtel : https://supabase.com → **Start your project** → créer le compte
   (adresse de l'hôtel). Le mot de passe reste à l'hôtel.
2. Pour travailler depuis votre compte : dans l'organisation de l'hôtel, **Organization settings → Team →
   Invite member**, inviter votre adresse comme *Administrator*. Sinon, faites les étapes 1 à 3 avec la
   personne de l'hôtel connectée sur votre ordinateur.
3. **New project** : nom `roomsignal` (ou le nom de l'hôtel), un mot de passe de base de données
   fort (généré par Supabase, à garder dans la fiche), région **Central EU (Frankfurt)** ou
   la plus proche de l'hôtel, offre **Free**.
4. Attendre que le projet soit prêt (1 à 3 minutes).

**Ce que vous devez voir** : le tableau de bord du projet, sans bandeau « Setting up project ».
Notez la référence `<ref>` (Project Settings → General → *Project ID*).

**Si ça échoue** : « limit of 2 active free projects » → le compte a déjà deux projets actifs ;
en mettre un en pause ou utiliser un autre compte (celui de l'hôtel).

> **Bon à savoir sur l'offre gratuite** (vérifié le 2 décembre 2026) : un projet est **mis en pause après
> 7 jours** de faible activité ; il se rétablit depuis le tableau de bord pendant **1 an**. D'où le
> workflow de réveil (étape 8). Limites : 500 Mo de base, 1 Go de fichiers (environ 3 000 photos
> réduites), 500 000 appels de fonctions par mois.

> **Ne changez pas ces réglages de Supabase Auth** (*Authentication → Sign In / Providers* et *Rate Limits*) :
> le fournisseur **Email** doit rester activé (la connexion par code s'appuie sur lui, sans jamais envoyer d'e-mail) ;
> la limite de vérifications par adresse IP est **partagée par tout le Wi-Fi de l'hôtel** (tous les appareils ont la
> même adresse) : ne pas la baisser ; la durée du jeton de connexion reste à **1 heure** (valeur par défaut).

## 2. Installer la base : `supabase/installation.sql`

1. Dans Supabase : **SQL Editor → New query**.
2. Ouvrir le fichier `supabase/installation.sql` du dépôt, **tout** copier, coller dans l'éditeur.
3. **Run**. Si l'éditeur demande une confirmation (opération « destructive ») : le fichier supprime une
   ancienne table vide de la toute première version et remplace des règles par leur version à jour ; confirmer.

**Ce que vous devez voir** : « Success. No rows returned ». Dans **Table Editor**, schéma `public` :
`reglages`, `types_chambre`, `chambres`, `personnes`, `menages`… ; dans **Storage**, un espace
`signalements` marqué *Private*.

**Si ça échoue** : le message commence par « RoomSignal : » et dit quoi faire (par exemple : projet pas
encore prêt). Corriger, puis **relancer tout le fichier** : il est fait pour être relancé, sans erreur
et sans rien dupliquer.

Le fichier pose à la première installation des valeurs de départ, modifiables ensuite dans Réglages :
fuseau horaire **Europe/Zurich**, motifs de signalement (Ampoule, Linge manquant, Fuite, Chauffage, Objet oublié,
Minibar, Dégât), commentaires de contrôle courants, et cinq types de chambre
(**Simple, Double, Famille, Suite, Appartement**). Une relance ne recrée pas un type que l'hôtel a supprimé.

> Le fuseau horaire et les listes de motifs n'ont pas encore d'écran : pour un hôtel hors du fuseau
> de Zurich, dans le SQL Editor :
> `update public.reglages set fuseau = 'Europe/Paris';` (nom IANA du fuseau).

## 3. Déployer les deux fonctions et leur secret

Les deux fonctions (`connexion` et `personnes`) gardent le secret qui sert à vérifier les codes à 6 chiffres.
Ce secret n'est **jamais** dans le site.

1. Générer un secret neuf, **propre à cet hôtel** (ne jamais réutiliser celui d'un autre hôtel), dans un
   fichier temporaire lisible par vous seul, pour qu'il ne passe ni par l'écran ni par l'historique du terminal.
   `mktemp` crée un fichier au nom imprévisible, lisible par vous seul ; le `umask 077` ne vaut que dans les
   parenthèses (un sous-shell) et ne reste donc pas actif dans votre terminal :
   ```sh
   SECRET_FICHIER=$( (umask 077; mktemp) )
   printf 'CODE_SECRET=%s\n' "$(openssl rand -hex 32)" > "$SECRET_FICHIER"
   echo "$SECRET_FICHIER"
   ```
   Ouvrir le fichier dont le chemin s'affiche et recopier la valeur dans la fiche de l'hôtel, **dans le gestionnaire
   de mots de passe de l'hôtel** (ou le vôtre, si l'hôtel vous confie la maintenance).
2. Dans **le même terminal** (la variable `SECRET_FICHIER` n'existe que là), le donner aux fonctions
   (remplacer `<ref>`), puis effacer le fichier :
   ```sh
   supabase secrets set --env-file "$SECRET_FICHIER" --project-ref <ref>
   rm "$SECRET_FICHIER"
   ```
   Éviter `supabase secrets set CODE_SECRET=<secret>` : le secret resterait dans l'historique du terminal.
   S'il faut l'utiliser, commencer la ligne par une espace (ligne gardée hors de l'historique par bash avec
   `HISTCONTROL=ignorespace`, par zsh avec `setopt HIST_IGNORE_SPACE`), puis fermer le terminal.
3. Déployer les deux fonctions :
   ```sh
   supabase functions deploy connexion personnes --project-ref <ref> --use-api
   ```

**Ce que vous devez voir** : `supabase functions list --project-ref <ref>` montre `connexion` et
`personnes` en `ACTIVE`, et `supabase secrets list --project-ref <ref>` montre `CODE_SECRET`.
Vérification de bout en bout, avec la clé publique **anon** (Supabase → *Project Settings → API Keys* →
onglet *Legacy API keys*, ligne `anon` ; détail à l'étape 4, point 1) :
```sh
curl -s -X POST https://<ref>.supabase.co/functions/v1/personnes \
  -H "apikey: <cle_anon>" -H "Authorization: Bearer <cle_anon>" \
  -H "Content-Type: application/json" -d '{"action":"etat"}'
```
doit répondre `{"premier_compte_possible":true}`.

**Si ça échoue** :
- `Cannot find project ref` / `Unauthorized` : `supabase login` avec un compte membre de l'organisation de l'hôtel.
- `{"erreur":"serveur"}` à la vérification : le secret n'est pas posé (étape 2), ou la base pas installée (étape 2 du guide).

**Le secret perdu de votre côté ?** Rien ne casse : Supabase le garde et les fonctions continuent de marcher.
Vous en aurez seulement besoin pour réparer un code de direction oublié (voir « Codes oubliés »).
**Ne changez jamais le secret d'un hôtel en service** : tous les codes, celui de la direction compris,
deviendraient faux d'un coup et devraient tous être refaits (voir « Codes oubliés », dernier cas).

## 4. Construire le site et le mettre en ligne (Cloudflare Pages)

Le site est un ensemble de fichiers statiques. Il contient l'adresse du projet et sa clé **publique**,
rien d'autre.

1. Récupérer dans Supabase, **Project Settings → API Keys** :
   - l'adresse du projet : `https://<ref>.supabase.co` (Project Settings → Data API, *Project URL*) ;
   - la clé **anon** : onglet **Legacy API keys**, ligne `anon` `public` (elle commence par `eyJ`).
     L'application a besoin de cette clé-là (les fonctions vérifient un jeton signé, voir « Si ça échoue »).
2. Dans le dossier `roomsignal`, créer le fichier `.env.local` (il n'est jamais envoyé sur Git) :
   ```sh
   NEXT_PUBLIC_SUPABASE_URL=https://<ref>.supabase.co
   NEXT_PUBLIC_SUPABASE_ANON_KEY=<cle_anon>
   ```
   Attention : ce fichier vise UN hôtel. Pour l'hôtel suivant, le remplacer (ou garder un fichier par hôtel
   hors du dépôt et le recopier avant chaque construction).
3. Construire :
   ```sh
   npm run build
   ```
   Le site est dans le dossier `out/`.
4. Vérifier sur votre ordinateur avant de publier : `npx serve out -l 3000`, ouvrir http://localhost:3000.
   L'écran « Premier compte » doit s'afficher. **Créez maintenant le compte de la direction** (étape 5), depuis
   cette adresse locale, avec la personne de la direction ou par téléphone avec elle, **avant** de publier.
   Pourquoi : tant qu'aucun compte n'existe, quiconque trouve l'adresse du site peut créer le seul compte direction ;
   or les adresses `*.pages.dev` apparaissent en quelques minutes dans des journaux publics (ceux des certificats
   HTTPS). Le site local parle à la même base que le site publié : le compte créé ici est le bon.
   Arrêter avec Ctrl+C.
5. Mettre en ligne sur Cloudflare Pages (https://dash.cloudflare.com, rubrique *Workers & Pages*, créer une
   application de type **Pages**). Les libellés des boutons de Cloudflare changent souvent ; ce qu'il faut remplir :
   - **Sans Git** (le plus simple) : choisir l'envoi direct de fichiers (*direct upload*), donner un nom de projet
     (par exemple `roomsignal-hotel-des-alpes`, il devient l'adresse `https://roomsignal-hotel-des-alpes.pages.dev`),
     puis déposer le **contenu** du dossier `out/` (pas le dossier lui-même) et déployer.
   - **Avec Git** (le site se reconstruit à chaque mise à jour du dépôt) : relier le dépôt, puis
     commande de construction `npx next build`, dossier de sortie `out`,
     variables d'environnement `NEXT_PUBLIC_SUPABASE_URL` et `NEXT_PUBLIC_SUPABASE_ANON_KEY`
     (et `NODE_VERSION` = `22` si la construction se plaint de la version de Node).
6. Domaine personnalisé (facultatif) : dans le projet Pages, section des domaines personnalisés
   (par exemple `menage.hotel-des-alpes.ch`). Sinon l'adresse `https://<projet>.pages.dev` convient.

> Non vérifié lors de l'essai d'installation : la mise en ligne réelle sur Cloudflare (seul le site construit et
> servi localement depuis `out/` a été essayé, avec succès). Les deux variantes ci-dessus suivent la recette
> habituelle d'un site statique Next.js sur Cloudflare Pages.

N'importe quel hébergeur de fichiers statiques convient aussi (Netlify, Vercel, un serveur web) :
il suffit de publier le contenu de `out/`. Le site doit être servi en **HTTPS** (obligatoire pour l'installer
sur l'écran d'accueil et pour l'appareil photo).

**Ce que vous devez voir** : à l'adresse du site, l'écran de connexion (le compte direction existe déjà).
Si vous n'avez pas pu créer le compte à l'étape 4.4, faites l'étape 5 **immédiatement** après la publication.

**Si ça échoue** :
- « Réglages manquants » à l'ouverture : les deux variables n'étaient pas là au moment du `npm run build` ;
  corriger `.env.local`, reconstruire, republier.
- L'écran reste sur une erreur, et la console du navigateur (F12) montre `401 Invalid JWT` sur
  `/functions/v1/…` : la clé utilisée n'est pas la clé *legacy anon*. Si le projet n'a plus de clé legacy
  (`sb_publishable_…` seulement), redéployer les fonctions avec
  `supabase functions deploy connexion personnes --project-ref <ref> --use-api --no-verify-jwt`
  (elles font leurs propres vérifications) et utiliser la clé publiable.

## 5. Créer le compte de la direction

À faire **avant la mise en ligne**, depuis le site servi en local (étape 4, point 4), ou au plus tard
**immédiatement après** la publication (voir la raison à l'étape 4, point 4).

1. Ouvrir l'adresse locale (ou celle du site), de préférence avec la personne de la direction.
2. Écran **Premier compte** : prénom, code à 6 chiffres choisi par la personne (pas `123456` ni `000000`), le même code une seconde fois → **Créer le compte**.

**Ce que vous devez voir** : l'espace Direction (onglets Suivi, Préparer la journée, Historique, Réglages).
Cet écran ne réapparaîtra plus jamais : dès qu'une personne existe, il est fermé (vérifié par la base).

**Si ça échoue** : « Un compte existe déjà : connectez-vous avec votre code. » → le premier compte a déjà été créé ; se connecter avec son code.

**Si personne de l'hôtel ne l'a créé** (l'écran « Premier compte » a disparu sans vous) : quelqu'un d'autre a pris
le compte direction. Ne rien saisir dans cette installation, et :
- le plus sûr : **désinstaller puis réinstaller la base** (section « Désinstaller », premier cas, points 1 à 4), ce qui
  efface aussi tout ce que cette personne aurait pu créer (chambres, personnes, codes) ;
- si vous êtes certain qu'elle n'a rien créé d'autre (une seule personne, aucune chambre ajoutée) : dans le SQL Editor,
  `delete from public.personnes;`, puis *Authentication → Users* : supprimer le compte en `…@roomsignal.invalid`.
  L'écran « Premier compte » réapparaît ; créez alors le compte tout de suite.

## 6. Saisir l'hôtel dans Réglages

Onglet **Réglages** de la direction.

1. **Types de chambre** : ajouter d'abord ceux de l'hôtel (pour pouvoir les choisir en créant les chambres).
   Supprimer ensuite les types de départ qui ne servent pas : suppression immédiate, sans confirmation.
   Un type encore utilisé (« Ce type est utilisé par des chambres : changez-les d'abord ») : changer le type
   de ces chambres depuis leur ligne, puis supprimer.
2. **Ajouter des chambres** (par série) : combien de chambres, premier numéro, étage (facultatif),
   type. Exemple : 12 chambres à partir de 101, étage 1, type Double. Un hôtel sans étages : laisser l'étage vide,
   les chambres apparaissent alors en un seul groupe. Recommencer pour chaque série.
3. **Personnes et codes** : prénom et rôle (employé, contrôleuse, direction). RoomSignal génère un code
   à 6 chiffres, **affiché une seule fois** : le noter sur un papier remis à la personne, ou le lui dire.
   Il n'est ensuite plus lisible par personne (la base n'en garde qu'une empreinte). Appuyer sur
   « J'ai noté le code » une fois le code remis : l'encadré disparaît.

**Ce que vous devez voir** : les chambres groupées par étage (ou un seul groupe), la liste des personnes avec leur rôle.

**Si ça échoue** : « Ces chambres existent déjà » → la série entière existe ; les numéros déjà pris d'une série sont ignorés, les autres créés (l'aperçu l'annonce avant de valider).

## 7. Mettre l'icône sur chaque appareil

Sur chaque appareil, ouvrir l'adresse du site, puis :
- **Ordinateur, Chrome ou Edge** : icône **Installer** dans la barre d'adresse (ou menu ⋮ → *Installer RoomSignal*).
- **Android, Chrome** : menu ⋮ → **Installer l'application** (ou *Ajouter à l'écran d'accueil*).
- **iPhone ou iPad, Safari** : bouton **Partager** → **Sur l'écran d'accueil** → *Ajouter*.

Puis se connecter une fois avec le code de la personne : l'appareil reste connecté.

**Ce que vous devez voir** : l'icône RoomSignal sur l'écran d'accueil ; elle ouvre l'application en plein écran.

**Si ça échoue** : pas d'option « Installer » → le site n'est pas en HTTPS, ou le navigateur n'est pas Chrome/Edge/Safari.

## 8. Réveil hebdomadaire de la base (n8n)

Pour que Supabase ne mette pas la base en pause pendant une fermeture de l'hôtel, un seul workflow n8n
appelle chaque lundi la base de chaque hôtel. Marche à suivre : [`n8n/LISEZMOI.md`](n8n/LISEZMOI.md)
(la première fois : créer la table `RoomSignal hôtels` et importer `n8n/reveil-base.json` ; pour chaque hôtel :
**ajouter une ligne** à la table avec son nom, son adresse et sa clé publique, puis tester).

Sans n8n : n'importe quel planificateur qui envoie chaque semaine la requête `curl` de l'étape 3 convient.
Si la base a quand même été mise en pause : Supabase → le projet → **Restore project** (quelques minutes).

---

## 9. Alertes sur le téléphone verrouillé (facultatif)

Sans cette étape, l'application marche normalement : les notifications arrivent dans la cloche, application ouverte.
Avec elle, chaque notification s'affiche aussi sur le téléphone **verrouillé** de son destinataire (standard
Web Push : aucun compte Apple ou Google, aucun coût). Le site doit être en `https`.

1. Créer la paire de clés d'envoi de CET hôtel (une fois ; elle s'appelle « VAPID ») :
   ```sh
   VAPID_FICHIER="$(mktemp)" && npx --yes web-push@3.6.7 generate-vapid-keys --json > "$VAPID_FICHIER" && echo "$VAPID_FICHIER"
   ```
   Le fichier contient `publicKey` et `privateKey`. La clé privée est un secret : la ranger dans le gestionnaire
   de mots de passe de l'hôtel. La clé publique, elle, sera visible dans le site.
2. Donner les trois secrets aux fonctions (remplacer `<ref>`, les deux clés et l'adresse du site) :
   ```sh
    supabase secrets set VAPID_PUBLIC_KEY=<publicKey> VAPID_PRIVATE_KEY=<privateKey> VAPID_SUBJECT=https://<adresse du site> --project-ref <ref>
   ```
   (La ligne commence par une espace pour rester hors de l'historique du terminal, voir l'étape 3.)
   `VAPID_SUBJECT` dit aux services d'Apple et de Google qui envoie : l'adresse du site en `https://`, ou
   `mailto:` suivi de l'adresse de la personne à prévenir en cas de problème. Puis `rm "$VAPID_FICHIER"`.
3. Déployer la fonction d'envoi. Elle n'est appelée que par la base, qui s'identifie par un jeton tiré au hasard
   à l'installation : d'où `--no-verify-jwt`.
   ```sh
   supabase functions deploy pousser --project-ref <ref> --use-api --no-verify-jwt
   ```
4. Dire à la base où se trouve cette fonction : dans l'éditeur SQL de Supabase (remplacer `<ref>`) :
   ```sql
   select prive.regler_push('https://<ref>.supabase.co/functions/v1/pousser');
   ```
   Pour couper tous les envois plus tard : `select prive.regler_push(null);`
5. Ajouter la clé **publique** au fichier `.env.local` du site, puis reconstruire et republier (étape 4) :
   ```sh
   NEXT_PUBLIC_VAPID_PUBLIC_KEY=<publicKey>
   ```
6. Sur chaque téléphone, la personne ouvre la cloche et touche **« Activer les alertes »**, puis accepte.
   - **iPhone et iPad** : seulement depuis l'icône de l'écran d'accueil (étape 7), iOS 16.4 ou plus récent. Dans
     Safari, la cloche explique comment ajouter l'icône.
   - **Android** : dans Chrome, avec ou sans icône.

**Ce que vous devez voir** : la cloche affiche « Alertes activées sur cet appareil ». Verrouillez le téléphone,
puis, depuis un autre appareil, renvoyez une chambre à cette personne (contrôle) : l'alerte s'affiche sur l'écran
verrouillé en quelques secondes.

**Si rien n'arrive** : dans l'éditeur SQL, `select status_code, content from net._http_response order by id desc limit 5;`
montre les dernières réponses de la fonction : `{"envoyes":1,…}` = parti ; `503` = secrets absents (point 2) ;
aucune ligne = adresse non réglée (point 4), ou envoi trop ancien (la base ne garde ces réponses que quelques heures).

**À savoir**
- Se déconnecter retire le téléphone de la liste d'envoi ; changer le code d'une personne ou la désactiver retire
  tous ses téléphones (téléphone perdu : changer le code suffit). Sur un téléphone partagé, les alertes suivent la
  personne connectée.
- Le son et la vibration dépendent des réglages du téléphone (mode silencieux, Concentration), pas de l'application.
- Le texte de l'alerte se lit sur l'écran verrouillé : c'est le même texte court que dans la cloche.
- Changer la paire de clés oblige chaque personne à rouvrir l'application une fois (l'abonnement se refait seul).

## Mettre à jour une installation

**Sauvegardez d'abord** (voir « Sauvegardes »). **Essayez d'abord la mise à jour sur un projet d'essai**, puis
seulement sur celui de l'hôtel.

1. `git pull` puis `npm ci` dans le dossier `roomsignal`.
2. Relancer **tout** `supabase/installation.sql` dans le SQL Editor de l'hôtel (étape 2). Ce qui a été prouvé :
   relancé trois fois de suite sur une base d'essai remplie, il n'a rien changé (mêmes objets, mêmes droits,
   mêmes lignes de départ) et n'a pas touché aux données. Une future version qui modifierait des tables pourrait
   demander plus : lire ses notes de version avant. Les cinq types de chambre de départ ne sont
   posés que si la table des types est vide : une relance ne recrée pas un type que l'hôtel a supprimé
   (c'est la seule retouche que `scripts/assembler-installation.mjs` applique aux migrations, à la migration 0001).
3. Redéployer les fonctions (étape 3, point 3 seulement ; **ne pas** changer le secret).
   Si les alertes sont installées (étape 9) : redéployer aussi `pousser` (étape 9, point 3 seulement).
4. Reconstruire et republier le site (étape 4, points 2 à 5 ; avec Git, Cloudflare reconstruit seul).

## Sauvegardes

- **Ce qu'on sait** : sur l'offre gratuite, Supabase ne propose pas de sauvegarde à restaurer soi-même
  (les sauvegardes téléchargeables et la restauration à un instant donné sont présentées comme des options
  des offres payantes). Ce que Supabase garde de son côté pour un projet gratuit n'est pas garanti : ne pas compter dessus.
- **Ce qui a été vérifié** : rien de ce paragraphe n'a été essayé lors de l'essai d'installation. À vérifier par
  l'installateur sur le tableau de bord de l'hôtel : rubrique *Database → Backups*.
- **Sauvegarde manuelle des données** par la CLI : `supabase db dump --data-only -f sauvegarde.sql` existe
  (CLI 2.95), mais seulement pour le projet *lié* au dossier (`--linked`) ou avec `--db-url` et la chaîne de
  connexion de la base (Supabase → *Connect*, avec le mot de passe de la base gardé dans la fiche de l'hôtel).
  Cette voie n'a pas été essayée sur un projet d'hôtel ; la tester une fois avant d'en dépendre.
- Les **photos** ne sont pas dans la base : Supabase → *Storage* → `signalements` pour les télécharger.
- Rythme conseillé : une fois par mois, et avant chaque mise à jour.

## Codes oubliés, départs

- **Quelqu'un a oublié son code** : la direction → Réglages → la personne → **Changer le code**. Un nouveau code
  s'affiche une fois ; l'ancien ne marche plus et la personne est déconnectée de ses appareils.
- **Quelqu'un quitte l'hôtel** : Réglages → **Désactiver**. Son code ne marche plus, ses appareils sont déconnectés,
  son nom reste dans l'historique.
- **La direction a oublié son propre code** : une autre personne de direction le change. S'il n'y a qu'une
  direction, l'installateur le répare dans le SQL Editor avec le secret de l'hôtel (étape 3) :
  ```sql
  update public.personnes
  set code_empreinte = encode(extensions.hmac('NOUVEAU_CODE', 'CODE_SECRET_DE_L_HOTEL', 'sha256'), 'hex')
  where role = 'direction' and active and prenom = 'Prénom';
  ```
  (`NOUVEAU_CODE` : 6 chiffres. Remplacer ensuite le contenu de l'éditeur : ne pas laisser le secret dans
  l'historique des requêtes enregistrées.)
- **Le secret a été changé** (à éviter) : tous les codes sont faux. Réparer le code d'une direction avec la requête
  ci-dessus et le **nouveau** secret, puis cette direction refait tous les autres codes dans Réglages.

## Sécurité : ce qu'il faut savoir

- **La clé publique** (dans le site) est faite pour être vue. Sans connexion, elle ne donne accès à rien : toutes les
  tables sont protégées par des règles dans la base (RLS), testées automatiquement. La clé `service_role` et
  `CODE_SECRET` ne quittent jamais Supabase ; ne jamais les mettre dans le site, dans n8n ou dans le dépôt.
- **Connexion par code** : le code n'est jamais stocké, seulement une empreinte calculée avec le secret.
  Après des essais ratés, la connexion est bloquée 15 minutes : **5 essais par appareil, 30 par réseau
  (adresse internet), 300 au total** pour tout l'hôtel. Les appareils déjà connectés ne sont pas touchés.
  **Revers de la limite globale** : n'importe qui pouvant atteindre l'adresse du site peut, en envoyant
  300 mauvais codes, bloquer **toutes les nouvelles connexions** de l'hôtel pendant 15 minutes, personnel compris.
  Les appareils déjà connectés continuent de marcher. Le remède est d'attendre 15 minutes (le blocage se lève seul) ;
  c'est une raison de plus pour garder chaque appareil connecté plutôt que de se reconnecter chaque jour.
- **Photos** : rangées dans un espace privé, lisibles seulement par la contrôleuse, la direction et l'employé qui
  les a prises, par des liens temporaires. Personne ne peut supprimer une photo depuis l'application ; pour en
  retirer une (photo d'une personne par erreur, par exemple) : Supabase → Storage → signalements.
  Une photo envoyée sans que le signalement aboutisse (réseau coupé au mauvais moment) reste dans l'espace sans
  être rattachée à rien ; c'est rare et sans danger, elle se supprime au même endroit.
  Les envois sont limités par l'espace de stockage (type déclaré JPEG, 2 Mo au plus, chemin imposé), mais leur
  **contenu n'est pas inspecté** (ni antivirus, ni vérification que c'est vraiment une image) ; l'application ne
  les affiche jamais autrement que comme des images.
- **Premier compte** : tant qu'aucun compte n'existe, quiconque trouve l'adresse du site peut créer le compte
  direction. Le créer avant la mise en ligne (étape 4, point 4) ; sinon, voir « Si personne de l'hôtel ne l'a créé » (étape 5).
- **Pas de mode hors ligne** : sans réseau, l'application l'affiche et attend ; rien n'est enregistré sur le téléphone.
- Modèle de sécurité complet et limites connues : [`SECURITE.md`](SECURITE.md).

## Limites de ce prototype

- Français seulement.
- Un seul hôtel par installation (c'est voulu).
- Pas de notifications push : les alertes s'affichent quand l'application est ouverte.
- Pas de lien avec le logiciel de réservation de l'hôtel (prévu plus tard, par n8n).
- Fuseau horaire et listes de motifs : pas encore d'écran (voir étape 2).

## Désinstaller

**Retirer RoomSignal d'un projet Supabase en gardant le projet** (par exemple pour repartir de zéro) :
1. Supabase → *Storage* → seau `signalements` → le supprimer (Supabase interdit de supprimer un seau ou des
   fichiers par SQL ; tant que le seau existe, le fichier suivant s'arrête sans rien retirer).
2. SQL Editor : coller et lancer tout `supabase/desinstallation.sql`. Il retire tout ce que `installation.sql` a créé
   (tables et données, règles, fonctions, types, temps réel, schéma `prive`) et rien d'autre, puis vérifie qu'il ne reste rien.
   **L'historique et les photos sont perdus définitivement** (sauf sauvegarde faite avant).
3. *Authentication → Users* : supprimer les comptes en `…@roomsignal.invalid` (comptes techniques des personnes).
   (Avec la clé de service, l'API d'administration de Supabase Auth permet de le faire par script.)
4. Relancer `installation.sql` pour une installation neuve : l'écran « Premier compte » réapparaît.

**Tout arrêter pour un hôtel** :
1. Supabase → le projet → *Project Settings → General* → supprimer le projet (efface base, comptes et photos : sauvegarder avant si besoin).
2. Cloudflare → le projet Pages → le supprimer ; retirer le domaine personnalisé s'il y en a un.
3. n8n : dans la table `RoomSignal hôtels`, supprimer la ligne de l'hôtel (ou passer `actif` à false).
4. Sur les appareils : supprimer l'icône.

## Avec Claude Code

Un assistant comme Claude Code, ouvert dans le dossier `roomsignal`, peut faire pour vous :
- vérifier les prérequis et construire le site (`npm ci`, `npm run build`) ;
- déployer les fonctions et vérifier qu'elles répondent (étape 3), si la CLI Supabase est connectée ;
- relancer `installation.sql` et vérifier la base ;
- reconstruire `installation.sql` après une évolution (`npm run installation:assembler`) ;
- préparer la série de chambres à saisir, relire ce guide pour un cas particulier, écrire la requête de réparation d'un code.

Ce qui reste à faire **à la main** : créer le compte Supabase de l'hôtel et accepter ses conditions ; générer le secret et
le coller dans la commande `supabase secrets set` (ne le donnez pas à l'assistant) ; créer le compte direction avec la
personne de l'hôtel, avant la mise en ligne ; créer le compte Cloudflare et le projet Pages ; remettre les codes aux personnes ; ajouter la
ligne de l'hôtel dans la table n8n.

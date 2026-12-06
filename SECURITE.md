# Sécurité de RoomSignal

Ce que fait l'application pour protéger les données d'un hôtel, comment c'est vérifié, et les limites connues,
acceptées en connaissance de cause. Pour installer : [INSTALLATION.md](INSTALLATION.md), section « Sécurité ».

## Le modèle en bref

- **Une installation par hôtel** : son propre projet Supabase, son site, son secret. Rien n'est partagé entre hôtels.
- **Le site ne contient que l'adresse du projet et sa clé publique.** La clé `service_role` et le secret des codes
  (`CODE_SECRET`) restent dans Supabase ; ils ne sont ni dans le site, ni dans le dépôt, ni dans n8n.
- **Lecture** : chaque table a des règles de lecture dans la base (RLS). Un employé ne lit que ses chambres du jour (et celles de demain, une fois la
  journée de demain envoyée, sans pouvoir y agir), ses signalements et ses notifications ; la contrôleuse et la direction lisent la journée ; la direction seule lit
  le journal d'activité, l'historique et la préparation. Sans connexion, la clé publique ne donne accès à rien.
- **Écriture** : le navigateur n'écrit jamais directement dans une table. Toute écriture passe par une fonction SQL
  (`security definer`, `search_path` vide) qui identifie la personne connectée, vérifie son rôle, la ligne visée et
  le jour de l'hôtel, puis refuse (erreur `42501` pour un droit, `P0001` avec une phrase en français pour une règle
  métier). Les droits d'exécution sont retirés à `anon` et à `public`.
- **Connexion par code à 6 chiffres** : la base ne garde qu'une empreinte (HMAC avec le secret de l'hôtel). Deux
  fonctions Edge (`connexion`, `personnes`) vérifient les codes et gèrent les personnes. Blocage 15 minutes après
  5 essais ratés par appareil, 30 par adresse IP, 300 pour tout l'hôtel. Les codes trop simples sont refusés.
- **Session** : un code changé ou une personne désactivée coupe ses sessions (les règles de la base ne
  reconnaissent plus le compte). Le site vérifie toujours avant de déconnecter : une panne de réseau ne déconnecte
  jamais un appareil. Un jeton expiré est renouvelé, puis l'action est rejouée une seule fois (elle avait été refusée
  avant d'être exécutée).
- **Photos** : espace de stockage privé, JPEG de 2 Mo au plus, chemin imposé (jour / chambre / nom aléatoire) ;
  seul un employé dépose, pour une chambre qu'il a aujourd'hui ; affichage par liens signés d'une heure, jamais gardés
  dans l'adresse de la page ni dans le stockage du navigateur. Personne ne remplace ni ne supprime une photo depuis
  l'application.
- **Alertes sur le téléphone verrouillé** (facultatif, Web Push) : chaque téléphone qui accepte les alertes est
  rangé dans une table fermée au navigateur (aucune règle de lecture, aucun droit). Une personne n'enregistre et ne
  retire que son propre téléphone, par deux fonctions SQL ; l'adresse d'envoi doit être celle d'un service de
  notifications connu (Apple, Google, Mozilla, Microsoft), vérifiée dans la base puis de nouveau dans la fonction :
  le serveur n'écrit jamais vers une adresse choisie par un utilisateur. La fonction Edge `pousser` n'est appelée
  que par la base, qui s'identifie par un jeton tiré au hasard à l'installation et gardé dans le schéma privé ;
  sans ce jeton, elle n'envoie rien et n'apprend rien. Les destinataires sont choisis par le même prédicat que la
  cloche. Le message est chiffré pour le téléphone visé (les services d'Apple et de Google ne le lisent pas). La
  clé privée d'envoi reste dans les secrets de Supabase. Se déconnecter retire le téléphone ; changer le code d'une
  personne ou la désactiver retire tous ses téléphones (cas du téléphone perdu) ; un téléphone qui ne
  répond plus est retiré automatiquement.
- **Délais** : aucune requête n'attend plus de 15 secondes (60 secondes pour une photo) ; au-delà, l'écran dit
  « Pas de connexion » et les boutons se réactivent.

## Comment c'est vérifié

- **Essais des règles** (`tests/regles/`) : chaque fonction SQL et chaque règle de lecture est essayée contre une
  vraie base Supabase d'essai, pour chaque rôle, sans session, avec une personne désactivée, avec des saisies
  inattendues et des appels simultanés ; l'état complet de la base est comparé avant et après chaque refus.
- **Essais unitaires** (`tests/unite/`) : traduction des erreurs, délais, renouvellement du jeton, files d'attente,
  décisions de connexion, garde-fous des scripts.
- **Revues de code** à chaque étape de construction, puis une revue de toute la branche.
- **Conseils de sécurité de Supabase** (*Advisors*) lus sur le projet d'essai.

Vérifié à la main le 2026-12-04 : une alerte reçue sur un iPhone verrouillé, avec le son, depuis l'icône de l'écran
d'accueil. Ce qui n'est **pas** vérifié par le dépôt : un essai sur Android, une mise en ligne réelle, un vrai
passage de minuit à l'hôtel, un lecteur d'écran réel, un test d'intrusion externe.

## Limites connues (risques acceptés)

| Limite | Pourquoi elle est acceptée |
|---|---|
| Le plafond global de 300 essais ratés en 15 minutes permet à n'importe qui de **bloquer les nouvelles connexions** de l'hôtel pendant 15 minutes. | Les appareils déjà connectés continuent de marcher, et le blocage se lève seul. Piste : un CAPTCHA au-delà du seuil. |
| 30 essais ratés par adresse IP = **tout l'hôtel** derrière le même Wi-Fi. | Seuil choisi pour un hôtel ; les appareils restent connectés d'un jour à l'autre. |
| Un jeton déjà émis reste valable jusqu'à **1 heure** après un changement de code ou une désactivation. | Les règles de la base refusent tout pendant ce temps ; seule la connexion temps réel reste ouverte (elle ne reçoit plus rien d'utile). |
| Les événements de **suppression** du temps réel ne sont pas filtrés par les règles de lecture. | Ils ne portent que des clés (`menages.id`, `notifications.id`, `preparation(jour, chambre_id)`, `activite.id`), pas de contenu ; ils servent à déclencher une relecture. |
| Le **contenu des photos** n'est pas inspecté. | Type déclaré, taille et chemin sont imposés ; les photos ne sont jamais affichées autrement qu'en `<img>`, servies depuis l'adresse de Supabase. |
| Pas de **quota** de dépôts de photos ; `signaler` ne vérifie pas que la photo existe ni qu'elle appartient à l'appelant ; une photo envoyée sans signalement reste orpheline ; personne ne peut supprimer une photo depuis l'application. | Seuls des employés connectés déposent, pour leurs chambres du jour ; la suppression se fait dans Supabase (*Storage*). |
| Le **texte d'une alerte s'affiche sur l'écran verrouillé** du téléphone. | C'est le texte court de la cloche (numéro de chambre, motif de reprise) ; chacun active les alertes lui-même et peut masquer les aperçus dans les réglages de son téléphone. |
| Sur un **téléphone partagé**, les alertes suivent la personne connectée. | Chacun se déconnecte en rendant le téléphone, ce qui le retire de la liste d'envoi ; un code changé ou une désactivation retire aussi les téléphones de la personne. |
| La **livraison d'une alerte n'est pas garantie** (pas de réseau, mode Concentration, réglages du téléphone), et la fonction d'envoi ne réessaie pas. | La cloche de l'application reste la référence ; l'alerte est un raccourci. |
| Après un **délai dépassé** (15 secondes), l'action a pu aboutir côté serveur : recommencer peut créer un signalement ou une personne **en double**. | Les autres actions sont sans effet si on les rejoue ; un doublon se voit et se corrige à la main. |
| L'**identifiant d'appareil** qui sert au blocage par appareil est fourni par le navigateur : il se change à volonté. | Les plafonds par adresse IP et pour tout l'hôtel ne dépendent pas de lui. |
| Le refus « code déjà pris » révèle à la direction qu'un code est utilisé par quelqu'un. | Seule la direction change les codes ; elle peut de toute façon les changer tous. |
| L'action `etat` de la fonction `personnes` dit, sans connexion, si l'hôtel est installé (compte direction créé). | Nécessaire pour afficher l'écran « Premier compte » ; ne révèle rien d'autre. |
| Tant qu'aucun compte n'existe, **quiconque trouve l'adresse du site peut créer le compte direction**. | Le guide fait créer ce compte avant la mise en ligne, et dit quoi faire si cela arrive. |
| La direction lit toutes les notifications en base (la cloche n'affiche que les siennes). | La direction voit déjà toute la journée. |
| Les essais et les scripts de démonstration effacent la base visée ; leur garde-fou repose sur des variables déclarées par l'utilisateur et sur le nom d'hôtel posé par les essais. | Aucun écran ne permet de saisir ce nom. Ne jamais les pointer vers le projet d'un hôtel. |

## Signaler un problème de sécurité

Ne pas ouvrir de ticket public : écrire directement au mainteneur du dépôt.

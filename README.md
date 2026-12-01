# Contrathèque — copie exacte de la maquette 66

Plateforme de gestion des contrats de la Direction Juridique & Assurances — Les Domaines Agricoles.

L'application **est** la maquette « maquette_66 — Modèles de contrat » (version du 21/10/2026, avec la page « Assistant IA » de Mr.SOUSSI) : même écran, même style, mêmes boutons,
mêmes comportements, au pixel près. Elle y ajoute ce qu'une maquette ne peut pas faire :

- **les données sont enregistrées et partagées** entre tous les postes (un contrat envoyé par un utilisateur arrive
  chez Mr.SOUSSI avec sa notification et son son, sa réponse revient de la même façon) ;
- **l'IA est réelle** (Google Gemini par défaut, ou le fournisseur choisi par l'administrateur) ;
- **chacun se connecte avec son compte** et garde son propre espace de travail.

## Démarrer

Double-cliquez sur **`Lancer Contratheque - maquette 66.bat`** (dossier « Gestion Du Contrat »), ou :

```bash
pip install -r serveur/requirements.txt
python serveur/main.py
```

L'application s'ouvre sur <http://localhost:8091>. Pour les autres postes du réseau : mettez `HOTE=0.0.0.0` dans
`serveur/.env`, autorisez le port 8091 dans le pare-feu Windows, puis ouvrez `http://<adresse-IP-de-ce-PC>:8091`.

## Comptes

Sur l'écran de connexion de la maquette, choisissez votre compte puis « Se connecter avec Microsoft »
(Microsoft 365 n'est pas raccordé : aucun mot de passe n'est demandé).

Les comptes sont **ceux de l'Administration** : rôle, domaine et accès (contrats juridiques, d'assurance, ou les deux).
Un utilisateur créé par Mr.SOUSSI ou l'administrateur (« Ajouter un utilisateur » puis « Enregistrer les accès »)
apparaît aussitôt sur l'écran de connexion de tous les postes ; un accès retiré le fait disparaître.

| Compte (au départ) | Rôle |
|---|---|
| H. Ouazzani · Y. Amrani · K. Bennani | Utilisateur (Agadir Bio · Mnasra · Agrimed Jorf 1) |
| Mr.SOUSSI · N. Idrissi | Juriste validateur |
| R. Sbai · A. El Fassi | Administrateur — Direction Juridique / Direction Assurance |

## Enchaînement (document « Enchaînement de la Contrathèque »)

| Étape | Ce que fait l'application |
|---|---|
| 0 · Connexion et accès | le compte fixe le rôle et le domaine ; un utilisateur ne voit, dans Créer contrat et le Référentiel, que les types des familles ouvertes (juridique / assurance) ; « Enregistrer les accès » s'applique immédiatement |
| 1 · Demande | trois parcours ; les valeurs saisies remplacent celles du modèle partout ; « Enregistrer dans le référentiel » garde un **Brouillon** dans Mes demandes, avec **Reprendre** ; « Envoyer à la Direction Juridique » crée la référence et passe à **En cours** |
| 2 · Réception | le contrat arrive dans À traiter (compteur, notification, son) ; lecture du contrat complet dans « Voir le contrat complet » ; discussion écrite et vocale |
| 3 · Décision | Valider · Modifier puis valider · Renvoyer à corriger · Refuser ; chaque décision est horodatée, notifiée et recopiée dans Contrats traités |
| 4 · Retour utilisateur | Mes contrats → Mes demandes (filtre par état, compteurs) ; corriger et renvoyer ; Visualiser puis **Enregistrer** → Contrats validés ; transfert entre collègues |
| 5 · Signature | dépôt du fichier signé (utilisateur ou Mr.SOUSSI), uniquement pour un contrat de **Contrats validés** (plus de nouvelle référence saisie à la main) → état **Signé et cacheté**, version officielle ; le contrat quitte alors « Contrats validés » pour « Contrats signés » |
| 6 · Suivi | Échéancier : **Décider** sur chaque échéance → **Reconduit** ou **Renégocié** crée une nouvelle demande préremplie chez le responsable (retour à l'étape 1), **Résilié** trace la date ; rappels par notification et par **e-mail** ; Pilotage et dossier de renouvellement |

Les sept états : Brouillon · En cours · À corriger · Refusé · Validé · Enregistré · Signé et cacheté
(puis Reconduit, Renégocié ou Résilié à l'échéance).

**Alertes par e-mail** : renseignez le serveur d'envoi dans `serveur/.env` (`SMTP_HOTE`, `SMTP_PORT`,
`SMTP_UTILISATEUR`, `SMTP_MOT_DE_PASSE`). Chaque alerte part une seule fois à chaque personne, à l'adresse de
l'annuaire ; sans cette configuration, les alertes restent dans la cloche de l'application.

La session est propre à chaque onglet : on peut ouvrir H. Ouazzani et Mr.SOUSSI côte à côte.
Les rôles sont séparés : le sélecteur « Utilisateur / Mr.SOUSSI / Admin » et « Page de … » de la maquette (raccourci de
démonstration) n'apparaissent plus ; chacun ne voit que la page de son compte. Pour changer de compte : bouton de
sortie en bas de la barre latérale.
À la connexion, un utilisateur ouvre « Mes contrats », un juriste « À traiter » et un administrateur « Administration ».

## Intelligence artificielle

| Dans la maquette | Ce que fait l'application |
|---|---|
| Créer contrat → Rédiger depuis un modèle → **Régénérer le contrat** | l'IA adapte les articles du modèle type aux informations du formulaire (tiers, sites, durée, montant, informations propres au type, besoin) ; toutes les informations saisies sont aussi reprises dans le contrat généré et son export ; badge « Adapté par l'IA » ; les articles modifiés partent avec le contrat |
| Blancs non renseignés dans le modèle | les champs spécifiques connus sont remplis avec les valeurs du formulaire. Les blancs sans valeur fournie restent indiqués entre crochets dans le contrat ; aucun encadré ne demande de les compléter et ils ne bloquent pas l'envoi à la Direction Juridique. L'IA n'invente pas de chiffres : un chiffre absent des données (ex. un prix tiré du montant global) est remplacé par le blanc d'origine. Le préambule nomme Les Domaines Agricoles « le Souscripteur » seulement face à un assureur |
| Créer contrat → **Créer contrat à partir d’un partenaire** → Analyser | le document déposé (Word ou PDF, même scanné avec Gemini) est lu sur le serveur et comparé par l'IA aux clauses du modèle type : écarts critiques, points d'attention, contre-rédactions |
| Rédaction de contrat guidée → **Lancer l’analyse** | l'IA rédige les articles que la bibliothèque ne couvre pas, à partir du besoin décrit |
| **Envoyer à la Direction Juridique** | l'IA établit la fiche de validation reçue par Mr.SOUSSI (points critiques, à confirmer, conformes) |
| Contrat **corrigé et renvoyé** par l'utilisateur | l'IA refait la fiche de Mr.SOUSSI : ce qui a été corrigé, si la demande est satisfaite, ce qui a changé sans être demandé |
| Validation article par article → **Demander une variante** | l'IA propose une autre rédaction de l'article en cours (« Réécrire à la main » ouvre l'article en modification) |
| **Assistant** | toutes les réponses (questions écrites et questions proposées) rédigées par l'IA à partir des données réelles |
| Page **Assistant IA** de Mr.SOUSSI (et Administration) → **fournisseur et clé API** | Gemini, Claude (Anthropic), OpenAI, Mistral, Azure OpenAI ou serveur interne (Ollama) ; « Tester la connexion » fait un vrai appel ; « Enregistrer et activer » vaut pour tous les utilisateurs |

Pendant chaque traitement, l'IA « réfléchit » à l'écran : un panneau couvre la zone concernée (étapes en cours, temps
écoulé) et la réponse n'apparaît qu'une fois rédigée ; l'envoi à la Direction Juridique reste bloqué tant que le contrat n'est pas
prêt. Chez Mr.SOUSSI, la carte du contrat indique « l'IA analyse le contrat » jusqu'à l'arrivée de la fiche (la fiche
provisoire reste consultable). Si l'IA ne répond pas, la fiche de la maquette s'affiche.

La clé reste sur le serveur (`serveur/.env` pour Gemini, `serveur/donnees/ia.json` pour celle saisie par
l'administrateur) ; le navigateur n'en voit que la fin. Chaque résultat de l'IA est enregistré : les autres postes et
les rechargements le retrouvent tel quel, sans redemander à l'IA.

> Offre gratuite de Google : quotas limités, et les contenus envoyés peuvent servir à améliorer les produits Google.
> Pour de vrais contrats confidentiels, activez la facturation (même clé) ou choisissez un fournisseur sous contrat.

## Modèles de contrat (Mr.SOUSSI)

Chaque ligne d'un type **sans fichier Word** n'a qu'un bouton : **« Télécharger modèle contrat »**. Mr.SOUSSI choisit
le fichier Word (.doc ou .docx) sur son ordinateur ; il est envoyé et **gardé dans l'application**
(`serveur/donnees/fichiers/`). Le carré « Déposer un modèle Word » en haut de la page fait la même chose.

Le fichier est lu sur le serveur et découpé en articles d'après ses titres « Article n » (sans titres reconnaissables,
l'IA fait le découpage). Ces articles **remplacent** ceux du type pour tous les postes : c'est sur eux que les
utilisateurs rédigent dans « Créer contrat → Rédiger depuis un modèle ».

Une ligne **avec fichier** indique qui l'a déposé et quand, et propose **« Voir contrat »** (le contenu du fichier) et
**« Supprimer le fichier »** (confirmation au second clic). Aucun fichier ne se télécharge vers l'ordinateur depuis
cette page. Après suppression, le type revient aux clauses du Référentiel jusqu'au dépôt d'un autre fichier.

## Contrats validés → Contrats signés

Seul un contrat de **Contrats validés** peut être signé et cacheté (plus de référence saisie à la main). Chez
l'utilisateur, « Contrats signés » est une simple liste de ses contrats validés : « Ajouter le fichier signé » sur
chacun (le PDF du contrat validé, à imprimer, signer et cacheter, est dans « Contrats validés »), puis « Voir »,
« Télécharger » ou « Remplacer » une fois déposé. Le contrat reste aussi dans « Contrats validés » (état « Signé et cacheté ») ; dans le Pilotage, « Validés » compte tous les contrats validés, signés compris.

Colonnes de date et heure : « Validé le » dans Contrats validés, « Signé le » dans Contrats signés. Mr.SOUSSI peut
**supprimer** un contrat de l'une ou l'autre liste (« Supprimer », confirmation au second clic) : il disparaît des deux
listes sur tous les postes, passe à l'état « Supprimé », et l'utilisateur reçoit une notification.

## Tableau de bord (Pilotage)

Un tableau de bord calculé en direct à partir des contrats de l'application :
contrats, en attente, validés, actifs, signés et cachetés, **incomplets** (mentions `[ … ]` non remplies), montant total
et moyen, échéances à 30 jours ; circuit des contrats par état, répartition par type, demandes reçues par mois et liste
« À surveiller ». Filtres : période, type, pôle, état.

- **Mr.SOUSSI et l'administrateur** : tous les contrats de l'organisation, dans l'onglet **Analyses** du Pilotage.
  L'onglet **Tableau de bord** garde les chiffres clés et les actions urgentes ; leurs graphiques de démonstration sont masqués.
- **Un utilisateur** n'a pas de tableau de bord.

Tout se met à jour en direct, y compris pour une action faite sur un autre poste : validation, refus, renvoi,
enregistrement, dépôt du contrat signé (depuis une ligne ou par le formulaire « Ajouter », même avec une nouvelle
référence), décision d'échéance (une échéance décidée sort des Actions urgentes, des échéances, des alertes et des
primes à échéance), nouvel envoi, nouvel utilisateur. Le délai moyen de validation compte aussi chaque contrat reçu dans
« À traiter » auquel Mr.SOUSSI a répondu. Dans l'Échéancier, un contrat validé s'ouvre chez l'utilisateur dans « Mes contrats → Mes demandes », filtre
« Validé » (ou « Contrats validés » s'il l'a déjà enregistré) ; chez Mr.SOUSSI dans « Contrats traités » (ou son onglet
« Contrats validés » une fois le contrat enregistré par l'utilisateur).

Les montants viennent des demandes reçues par Mr.SOUSSI ; les anciens contrats du référentiel n'en ont pas.
L'onglet « Dossier de renouvellement » (primes d'assurance de démonstration) a été retiré du Pilotage.

## Vider les contrats (refaire les tests)

Un événement « Vider les contrats », enregistré dans le journal, retire tous les contrats existants (démonstration et
essais, en cours ou traités) de toutes les pages et de tous les postes : À traiter, Mes contrats (brouillons et
transferts compris), Contrats traités, validés et signés, Référentiel des contrats, Échéancier, Pilotage. Les modèles
Word, les clauses, les comptes et les réglages sont gardés ; les contrats créés ensuite s'affichent normalement. Il a
été appliqué le 22/10/2026 (journal sauvegardé avant dans `serveur/donnees/journal-avant-vidage-contrats-…`).

## Comment les données sont gardées

La maquette garde tout son état dans la page. L'application enregistre donc chaque geste (clic, saisie, fichier
déposé, message vocal, résultat de l'IA) dans un journal sur le serveur (`serveur/donnees/journal.jsonl`) ;
à l'ouverture, chaque navigateur rejoue ce journal, puis reçoit en direct les gestes des autres postes.
Les fichiers déposés sont dans `serveur/donnees/fichiers/`. **Sauvegardez régulièrement le dossier `serveur/donnees/`.**

- Repartir des données de la maquette : `python serveur/main.py --reinitialiser` (l'ancien journal est gardé dans
  `serveur/donnees/sauvegarde-…`).
- Chargement : environ 2 s pour quelques centaines de gestes ; il s'allonge avec l'historique.

## Mettre à jour la maquette

Quand une nouvelle version de la maquette est prête :

```bash
python outils/construire.py "chemin/vers/la-nouvelle-maquette.html"
```

Le fichier est repris tel quel dans `maquette/maquette.html` et `index.html` est reconstruit. Les quelques points
d'accès ajoutés au code (voir `outils/construire.py`) sont vérifiés : un message le signale si l'un d'eux a disparu.
Après un changement important de la maquette, repartez des données (`--reinitialiser`).

## Structure

```
index.html            la maquette + 3 lignes qui chargent le pont (construit par outils/construire.py)
maquette/             la maquette d'origine, intacte
pont/avant.js         horloge, minuteries et hasard maîtrisés (rejeu identique), effets neutralisés au rejeu
pont/pont.js          connexion, enregistrement des gestes, rejeu, réception en direct, espace de chacun
pont/ia.js            l'IA branchée sur les écrans de la maquette
pont/pilotage.js      tableau de bord dynamique (Pilotage, Mes contrats)
pont/enchainement.js  les règles du document d'enchaînement (accès, brouillon, signé et cacheté, décisions d'échéance…)
pont/pont.css         écran de choix du compte, chargement, sortie
serveur/main.py       serveur web, journal, fichiers, IA (Gemini et repli automatique entre modèles)
serveur/fournisseurs.py  Claude, OpenAI, Mistral, Azure OpenAI, serveur interne
serveur/documents.py  lecture des documents Word et PDF déposés
serveur/journal.py    journal partagé et fichiers
serveur/courriels.py  alertes d'échéance par e-mail
exemples/             un contrat Word et une contre-proposition PDF pour essayer
```

## Limites

- Microsoft 365 n'est pas raccordé (choix du compte sans mot de passe).
- Les contenus que la maquette affiche comme données de démonstration (contrats, échéances, pilotage) restent ceux de
  la maquette ; ce que vous faites s'y ajoute.
- Deux personnes qui agissent au même instant sur le même contrat : la page de l'une se recharge d'elle-même pour
  suivre l'ordre du journal.

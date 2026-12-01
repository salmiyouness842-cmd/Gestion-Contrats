# Déployer la Contrathèque sur Azure

Architecture retenue : **1 Web App** (Linux, Python) + **1 Azure SQL Database**.
La Web App sert à la fois les écrans (`index.html`, `pont/`) et le serveur (`/api/...`) : pas besoin d'une deuxième Web App.
Pour un environnement de test, ajouter un *emplacement* (slot) « recette » sur la même Web App, relié à une base `Contratheque_Test`.

> ⚠️ Limites actuelles (à connaître avant la mise en ligne)
> - **Une seule instance** de la Web App : l'application garde son journal dans un fichier (`/home/donnees/journal.jsonl`). Ne pas activer la mise à l'échelle automatique ni monter le nombre d'instances au-dessus de 1.
> - **Lecture du journal** : tout utilisateur qui a un rôle reçoit le journal complet (c'est ainsi que la page se reconstruit). Les écrans ne lui montrent que ce que son rôle permet, mais quelqu'un de technique pourrait lire le journal brut. Cela disparaîtra quand les écrans liront la base SQL.

---

## 0. Ce qui a été préparé dans le code

| Fichier | Changement |
|---|---|
| `serveur/chemins.py` (nouveau) | Dossier des données réglable : `DOSSIER_DONNEES` (Azure : `/home/donnees`, permanent). |
| `serveur/main.py` | Sur Azure (détecté par `WEBSITE_SITE_NAME`) : écoute sur `0.0.0.0`, port fourni par Azure, pas d'ouverture de navigateur. En local : rien ne change. |
| `serveur/base_sql.py` | `SQL_AUTH=windows` (local, par défaut) / `managee` (identité managée Azure, sans mot de passe) / `sql` (compte SQL). `--creer` ne crée que les tables sur Azure. |
| `requirements.txt` (racine + `serveur/`) | Ajout de `pyodbc`. Celui de la racine est lu par Azure. |
| `serveur/identite.py` (nouveau) | Connexion Microsoft : lit le compte connecté, vérifie le groupe AD (`ACCES_GROUPES`), garde les comptes et leurs rôles (`/home/donnees/comptes.json`). |
| `serveur/main.py`, `serveur/droits.py` | Chaque demande est refusée hors du groupe ; le rôle vient du compte connecté (plus de celui que déclare la page) ; un utilisateur ne peut agir qu'en son nom. `/api/moi`, `/api/comptes`. |
| `pont/pont.js`, `pont/acces.js` (nouveau), `index.html` | Connexion automatique avec le compte Microsoft (plus de liste de comptes) ; Administration : colonne « e-mail Microsoft », personnes « En attente de rôle ». |
| `outils/paquet_azure.py` (nouveau) | Fabrique `azure/contratheque-app.zip` (code sans `.env`, `.venv`, données) et `azure/donnees.zip` (journal + fichiers déposés). |

> 🔒 `azure/donnees.zip` contient tous les contrats et peut contenir la clé IA (`ia.json`) : ne pas l'envoyer par e-mail, le supprimer après l'étape 5.

---

## 1. Préparer les paquets (sur le PC)

```powershell
cd "C:\Users\dell\Desktop\GDC\contratheque-app"
python outils\paquet_azure.py
```
Refaire cette commande juste avant la bascule, **serveur local arrêté**, pour avoir les données à jour.

## 2. Créer les ressources Azure

Avec Azure CLI (`az login` d'abord). Remplacer les noms en majuscules (le nom de la Web App et du serveur SQL doivent être uniques dans Azure).

```powershell
$RG="rg-contratheque"; $LIEU="francecentral"; $APP="NOM-WEBAPP"; $SQL="NOM-SERVEUR-SQL"
az group create -n $RG -l $LIEU
az appservice plan create -g $RG -n plan-contratheque --is-linux --sku B1
az webapp create -g $RG -p plan-contratheque -n $APP --runtime "PYTHON:3.12"
az webapp identity assign -g $RG -n $APP
```

Base de données (l'administrateur Entra = vous, pour pouvoir donner l'accès à la Web App) :
```powershell
$MOI = az ad signed-in-user show --query id -o tsv
$MAIL = az ad signed-in-user show --query userPrincipalName -o tsv
az sql server create -g $RG -n $SQL -l $LIEU --enable-ad-only-auth --external-admin-principal-type User --external-admin-name $MAIL --external-admin-sid $MOI
az sql db create -g $RG -s $SQL -n Contratheque --collation French_CI_AS --edition Basic
az sql server firewall-rule create -g $RG -s $SQL -n AzureServices --start-ip-address 0.0.0.0 --end-ip-address 0.0.0.0
```
(Pour vous connecter depuis SSMS, ajoutez aussi votre adresse IP : portail → serveur SQL → Mise en réseau.)

## 3. Donner l'accès de la Web App à la base

Dans SSMS : serveur `NOM-SERVEUR-SQL.database.windows.net`, authentification **Microsoft Entra MFA**, base `Contratheque`, puis :
```sql
CREATE USER [NOM-WEBAPP] FROM EXTERNAL PROVIDER;
ALTER ROLE db_datareader ADD MEMBER [NOM-WEBAPP];
ALTER ROLE db_datawriter ADD MEMBER [NOM-WEBAPP];
ALTER ROLE db_ddladmin  ADD MEMBER [NOM-WEBAPP];   -- pour « base_sql.py --creer »
```

**Reprendre les données de la base actuelle** (recommandé) : dans SSMS sur `DESKTOP-NHGH22N`, clic droit sur `Contratheque` → *Tâches* → *Exporter l'application de la couche Données* (`.bacpac`), puis sur le serveur Azure : clic droit *Bases de données* → *Importer une application de la couche Données*. Dans ce cas, créer la base par l'import (supprimer d'abord la base vide de l'étape 2) puis refaire l'étape 3.

## 4. Réglages de la Web App

```powershell
az webapp config appsettings set -g $RG -n $APP --settings `
  SCM_DO_BUILD_DURING_DEPLOYMENT=true `
  DOSSIER_DONNEES=/home/donnees `
  WEBSITES_ENABLE_APP_SERVICE_STORAGE=true `
  GEMINI_API_KEY="VOTRE_CLE" `
  SQL_AUTH=managee `
  SQL_SERVEUR="$SQL.database.windows.net" `
  SQL_BASE=Contratheque `
  SQL_PILOTE="ODBC Driver 18 for SQL Server" `
  ACCES_GROUPES="ID-DU-GROUPE-AD" `
  ADMINS="prenom.nom@domaines.co.ma"
az webapp config set -g $RG -n $APP --startup-file "python serveur/main.py --sans-navigateur" --always-on true
```
Facultatif : `SMTP_HOTE`, `SMTP_PORT`, `SMTP_UTILISATEUR`, `SMTP_MOT_DE_PASSE` pour les alertes par e-mail ; `GEMINI_MODELES` si vous l'aviez changé dans `.env`.
Mieux encore pour la clé Gemini : la ranger dans un Key Vault et mettre `GEMINI_API_KEY=@Microsoft.KeyVault(SecretUri=...)`.

## 5. Déployer le code et les données

```powershell
az webapp deploy -g $RG -n $APP --src-path azure\contratheque-app.zip --type zip
```
Azure installe lui-même les modules de `requirements.txt` (2–5 min).

Données (une seule fois) : portail → Web App → *Outils avancés* (Kudu) → *SSH*, puis déposer `donnees.zip` via *Debug console* dans `/home/donnees`, et dans la console SSH :
```bash
cd /home/donnees && python -m zipfile -e donnees.zip . && rm donnees.zip
odbcinst -q -d                                  # doit lister « ODBC Driver 18 for SQL Server »
cd /home/site/wwwroot && python serveur/base_sql.py --creer   # tables manquantes + nombre de lignes
```
Puis redémarrer la Web App : `az webapp restart -g $RG -n $APP`.

## 6. Connexion Microsoft et groupe AD (obligatoire avant d'ouvrir aux utilisateurs)

**a. Activer l'authentification**
Portail → Web App → **Authentification** → *Ajouter un fournisseur d'identité* → **Microsoft** → *Créer un nouvel enregistrement d'application* → *Locataire actuel – locataire unique* → *Exiger une authentification* → *Redirection HTTP 302*.
Vérifier aussi : *Configuration* → *HTTPS uniquement* = Activé.
Sans cette étape, l'application refuse tout le monde (« Connexion requise ») : elle ne fait confiance à l'identité que si l'authentification d'App Service est active.

**b. Réserver l'application au groupe AD** (deux verrous)
1. Entra ID → *Applications d'entreprise* → l'application créée à l'étape a → *Propriétés* → **Affectation requise = Oui** ; puis *Utilisateurs et groupes* → *Ajouter* → le groupe AD. Les personnes hors groupe sont refusées par Microsoft avant même d'arriver.
2. Entra ID → *Inscriptions d'applications* → la même application → *Configuration du jeton* → *Ajouter une revendication de groupe* → **Groupes affectés à l'application** (ID de groupe). Le serveur vérifie alors lui-même `ACCES_GROUPES` (étape 4). « Groupes affectés à l'application » évite le cas des comptes membres de plus de 200 groupes, pour lesquels Microsoft n'envoie pas la liste.

Mettre l'**ID d'objet** du groupe dans `ACCES_GROUPES` (plusieurs groupes : séparés par des virgules).

**c. Premiers comptes et rôles**
- `ADMINS` (étape 4) : la ou les adresses des administrateurs. Ils ont le rôle Administrateur dès leur première connexion et ne peuvent pas être retirés depuis l'écran (pour ne jamais perdre l'accès).
- Une personne du groupe qui se connecte pour la première fois voit « En attente de rôle ». Elle apparaît aussitôt dans **Administration → Utilisateurs et accès** avec l'étiquette *En attente de rôle* : l'administrateur (ou Mr.SOUSSI) lui choisit un rôle (Utilisateur, Juriste validateur, Administrateur), ses domaines et ses accès.
- **Utilisateurs déjà créés dans l'application** (H. Ouazzani, Youness Salmi…) : ils restent dans la liste. Saisir leur adresse dans la case *e-mail Microsoft* de leur ligne : à leur connexion ils retrouvent leur nom, leur rôle et leurs contrats. Si la personne s'est déjà connectée (ligne « en attente »), saisir son adresse sur son ancienne ligne suffit : la ligne en attente disparaît.
- *Nouvel utilisateur* : le formulaire a une case *Compte Microsoft (e-mail)*.
- Pour retirer quelqu'un : le sortir du groupe AD (il ne peut plus entrer) et/ou supprimer sa ligne.
- Mr.SOUSSI : son compte doit avoir le rôle *Juriste validateur*. Pour garder l'affichage « Mr.SOUSSI », créer sa ligne avec le nom `Mr.SOUSSI` et son adresse.

Les rôles sont gardés dans `/home/donnees/comptes.json` (avec les données, donc dans les sauvegardes).

**Essai en local** (sans Azure) : dans `serveur/.env`, `AUTH_MICROSOFT=1`, `ACCES_GROUPES=essai`, `ADMINS=vous@domaines.co.ma`, `AUTH_TEST_UTILISATEUR=vous@domaines.co.ma|Votre Nom|essai` (à retirer ensuite : sans ces lignes, l'écran de choix de compte habituel revient).

## 7. Vérifier

- `https://NOM-WEBAPP.azurewebsites.net` → page de connexion Microsoft, puis l'application (le premier chargement rejoue le journal : ~1 min).
- `https://NOM-WEBAPP.azurewebsites.net/api/base/etat` → nombre de lignes par table.
- Journaux : `az webapp log tail -g $RG -n $APP`.

## Mettre à jour plus tard

Code : `python outils\paquet_azure.py` puis l'étape 5 (première commande seulement). Les données de `/home/donnees` ne sont pas touchées par un redéploiement.
Sauvegarde : Azure SQL est sauvegardé automatiquement ; pour `/home`, activer *Sauvegardes* sur la Web App (offre Standard ou plus) ou copier régulièrement `/home/donnees`.

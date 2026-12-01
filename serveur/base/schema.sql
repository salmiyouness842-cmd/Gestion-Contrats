-- ============================================================
--  Contrathèque — schéma de la base SQL Server « Contratheque »
--  Appliqué par serveur/base_sql.py (python serveur/base_sql.py --creer).
--  Chaque table n'est créée que si elle n'existe pas : le script peut
--  être relancé sans rien effacer.
-- ============================================================

-- 1. Personnes et accès ---------------------------------------
IF OBJECT_ID('dbo.Utilisateurs') IS NULL
CREATE TABLE dbo.Utilisateurs (
    Id              INT IDENTITY(1,1) PRIMARY KEY,
    Nom             NVARCHAR(100) NOT NULL UNIQUE,          -- « H. Ouazzani », « Mr.SOUSSI »
    Role            NVARCHAR(10)  NOT NULL CHECK (Role IN (N'util', N'jur', N'adm')),
    Domaine         NVARCHAR(100) NULL,                     -- « Agadir Bio »
    AccesJuridique  BIT NOT NULL DEFAULT 1,
    AccesAssurance  BIT NOT NULL DEFAULT 0,
    Email           NVARCHAR(200) NULL,
    Actif           BIT NOT NULL DEFAULT 1,
    CreeLe          DATETIME2(0) NOT NULL DEFAULT SYSDATETIME()
);

-- 2. Référentiels ---------------------------------------------
IF OBJECT_ID('dbo.Poles') IS NULL
CREATE TABLE dbo.Poles (
    Id   INT IDENTITY(1,1) PRIMARY KEY,
    Nom  NVARCHAR(150) NOT NULL UNIQUE                      -- « Production végétale »
);

IF OBJECT_ID('dbo.TypesContrat') IS NULL
CREATE TABLE dbo.TypesContrat (
    Id         INT IDENTITY(1,1) PRIMARY KEY,
    Numero     INT NOT NULL UNIQUE,                         -- position dans la maquette (window.__CT[i])
    Nom        NVARCHAR(200) NOT NULL,                      -- « Transport de personnel »
    Famille    NVARCHAR(150) NULL,
    PoleId     INT NULL REFERENCES dbo.Poles(Id),
    Domaine    NVARCHAR(10) NOT NULL DEFAULT N'jur' CHECK (Domaine IN (N'jur', N'ass')),
    RolePartie NVARCHAR(150) NULL,                          -- « le Transporteur »
    Tiers      NVARCHAR(300) NULL,
    TiersLong  NVARCHAR(MAX) NULL,
    Site       NVARCHAR(300) NULL,
    Duree      NVARCHAR(300) NULL,
    Montant    NVARCHAR(300) NULL,
    Annexes    NVARCHAR(MAX) NULL,
    Options    NVARCHAR(MAX) NULL,                          -- JSON [["libellé", coché], …]
    Actif      BIT NOT NULL DEFAULT 1
);

IF OBJECT_ID('dbo.ClausesModele') IS NULL
CREATE TABLE dbo.ClausesModele (
    Id          INT IDENTITY(1,1) PRIMARY KEY,
    TypeId      INT NOT NULL REFERENCES dbo.TypesContrat(Id),
    Ordre       INT NOT NULL,
    Titre       NVARCHAR(300) NOT NULL,                     -- « Prix et facturation »
    Texte       NVARCHAR(MAX) NOT NULL,
    Source      NVARCHAR(100) NULL,                         -- « lib v1.0 »
    ModifiePar  NVARCHAR(100) NULL,
    ModifieLe   DATETIME2(0) NULL,
    CONSTRAINT UQ_ClausesModele UNIQUE (TypeId, Ordre)
);

IF OBJECT_ID('dbo.Referentiels') IS NULL
CREATE TABLE dbo.Referentiels (                            -- écran « Référentiels » : tiers, sites, centres de coût, familles
    Id         INT IDENTITY(1,1) PRIMARY KEY,
    Categorie  NVARCHAR(20) NOT NULL CHECK (Categorie IN (N'tiers', N'site', N'centre_cout', N'famille')),
    Nom        NVARCHAR(300) NOT NULL,
    Detail     NVARCHAR(MAX) NULL,                          -- JSON des colonnes de l'écran
    CONSTRAINT UQ_Referentiels UNIQUE (Categorie, Nom)
);

-- 3. Fichiers déposés -----------------------------------------
IF OBJECT_ID('dbo.Fichiers') IS NULL
CREATE TABLE dbo.Fichiers (
    Id         NVARCHAR(80) PRIMARY KEY,                    -- identifiant actuel (serveur/donnees/fichiers)
    Nom        NVARCHAR(300) NOT NULL,
    TypeMime   NVARCHAR(150) NULL,
    Taille     BIGINT NULL,
    Nature     NVARCHAR(20) NOT NULL DEFAULT N'autre'
               CHECK (Nature IN (N'partenaire', N'signe', N'vocal', N'modele', N'autre')),
    DeposePar  NVARCHAR(100) NULL,
    DeposeLe   DATETIME2(0) NOT NULL DEFAULT SYSDATETIME()
);

IF OBJECT_ID('dbo.ModelesWord') IS NULL
CREATE TABLE dbo.ModelesWord (                             -- modèle Word déposé par Mr.SOUSSI pour un type
    Id         INT IDENTITY(1,1) PRIMARY KEY,
    TypeId     INT NOT NULL REFERENCES dbo.TypesContrat(Id),
    FichierId  NVARCHAR(80) NULL REFERENCES dbo.Fichiers(Id),
    Methode    NVARCHAR(20) NULL,                           -- « titres » ou « ia »
    DeposePar  NVARCHAR(100) NULL,
    DeposeLe   DATETIME2(0) NOT NULL DEFAULT SYSDATETIME(),
    Actif      BIT NOT NULL DEFAULT 1
);

-- 4. Contrats -------------------------------------------------
IF OBJECT_ID('dbo.Contrats') IS NULL
CREATE TABLE dbo.Contrats (
    Id                INT IDENTITY(1,1) PRIMARY KEY,
    Reference         NVARCHAR(40) NOT NULL UNIQUE,         -- « VEN-2026-132 »
    Titre             NVARCHAR(400) NOT NULL,
    TypeId            INT NULL REFERENCES dbo.TypesContrat(Id),
    Mode              NVARCHAR(10) NULL CHECK (Mode IN (N'gen', N'rap', N'ined')),  -- modèle, partenaire, guidée
    DemandeurId       INT NULL REFERENCES dbo.Utilisateurs(Id),
    ProprietaireId    INT NULL REFERENCES dbo.Utilisateurs(Id),
    Tiers             NVARCHAR(300) NULL,
    Site              NVARCHAR(300) NULL,
    Duree             NVARCHAR(300) NULL,
    Montant           NVARCHAR(300) NULL,
    Etat              NVARCHAR(40) NOT NULL DEFAULT N'Brouillon',  -- Brouillon, En cours, À corriger, Refusé, Validé, Enregistré, Signé et cacheté…
    EtatClasse        NVARCHAR(20) NULL,                    -- classe d'affichage de la maquette (p-att, p-neg…)
    Source            NVARCHAR(200) NULL,                   -- « Rédigé depuis un modèle »
    MessageDemandeur  NVARCHAR(MAX) NULL,
    Besoin            NVARCHAR(MAX) NULL,
    FichierPartenaire NVARCHAR(80) NULL REFERENCES dbo.Fichiers(Id),
    FichierSigne      NVARCHAR(80) NULL REFERENCES dbo.Fichiers(Id),
    CreeLe            DATETIME2(0) NOT NULL DEFAULT SYSDATETIME(),
    MajLe             DATETIME2(0) NOT NULL DEFAULT SYSDATETIME()
);

IF OBJECT_ID('dbo.ArticlesContrat') IS NULL
CREATE TABLE dbo.ArticlesContrat (
    Id                 INT IDENTITY(1,1) PRIMARY KEY,
    ContratId          INT NOT NULL REFERENCES dbo.Contrats(Id) ON DELETE CASCADE,
    Ordre              INT NOT NULL,
    Titre              NVARCHAR(300) NOT NULL,
    Texte              NVARCHAR(MAX) NOT NULL,
    Etat               NVARCHAR(10) NOT NULL DEFAULT N'' CHECK (Etat IN (N'', N'mod', N'new', N'sup')),
    Origine            NVARCHAR(20) NULL CHECK (Origine IN (N'modele', N'ia', N'utilisateur', N'juriste', N'partenaire')),
    Auteur             NVARCHAR(100) NULL,
    VersionRemplacee   NVARCHAR(MAX) NULL,                  -- texte avant la modification de l'utilisateur
    VersionRemplaceeDe NVARCHAR(10) NULL CHECK (VersionRemplaceeDe IN (N'ia', N'modele')),
    CONSTRAINT UQ_ArticlesContrat UNIQUE (ContratId, Ordre)
);

IF OBJECT_ID('dbo.HistoriqueContrat') IS NULL
CREATE TABLE dbo.HistoriqueContrat (
    Id         INT IDENTITY(1,1) PRIMARY KEY,
    ContratId  INT NOT NULL REFERENCES dbo.Contrats(Id) ON DELETE CASCADE,
    Action     NVARCHAR(60) NOT NULL,                       -- envoi, validation, renvoi, refus, enregistrement, signature, transfert…
    Detail     NVARCHAR(MAX) NULL,
    Par        NVARCHAR(100) NULL,
    Le         DATETIME2(0) NOT NULL DEFAULT SYSDATETIME()
);

-- 5. Échanges -------------------------------------------------
IF OBJECT_ID('dbo.Messages') IS NULL
CREATE TABLE dbo.Messages (
    Id              INT IDENTITY(1,1) PRIMARY KEY,
    ContratId       INT NULL REFERENCES dbo.Contrats(Id) ON DELETE CASCADE,
    Fil             NVARCHAR(80) NOT NULL,                  -- référence du contrat ou fil de brouillon
    Auteur          NVARCHAR(100) NULL,
    RoleAuteur      NVARCHAR(10) NULL,                      -- 'gerant' (utilisateur) ou 'jur'
    Texte           NVARCHAR(MAX) NULL,
    FichierVocalId  NVARCHAR(80) NULL REFERENCES dbo.Fichiers(Id),
    Le              DATETIME2(0) NOT NULL DEFAULT SYSDATETIME(),
    Lu              BIT NOT NULL DEFAULT 0
);

IF OBJECT_ID('dbo.Notifications') IS NULL
CREATE TABLE dbo.Notifications (
    Id               INT IDENTITY(1,1) PRIMARY KEY,
    DestinataireRole NVARCHAR(10) NULL,                     -- 'gerant', 'jur', 'adm'
    Destinataire     NVARCHAR(100) NULL,                    -- personne précise, sinon tout le rôle
    Genre            NVARCHAR(10) NULL,                     -- ok, wa, cr, in
    Texte            NVARCHAR(MAX) NOT NULL,
    ContratId        INT NULL REFERENCES dbo.Contrats(Id) ON DELETE SET NULL,
    Le               DATETIME2(0) NOT NULL DEFAULT SYSDATETIME(),
    Lue              BIT NOT NULL DEFAULT 0
);

-- 6. Suivi ----------------------------------------------------
IF OBJECT_ID('dbo.Echeances') IS NULL
CREATE TABLE dbo.Echeances (
    Id               INT IDENTITY(1,1) PRIMARY KEY,
    ContratId        INT NOT NULL REFERENCES dbo.Contrats(Id) ON DELETE CASCADE,
    DateEcheance     DATE NOT NULL,
    Decision         NVARCHAR(20) NULL CHECK (Decision IN (N'Reconduit', N'Renégocié', N'Résilié')),
    DecidePar        NVARCHAR(100) NULL,
    DecideLe         DATETIME2(0) NULL,
    AlerteEnvoyeeLe  DATETIME2(0) NULL
);

-- 7. IA -------------------------------------------------------
IF OBJECT_ID('dbo.ResultatsIA') IS NULL
CREATE TABLE dbo.ResultatsIA (
    Id         INT IDENTITY(1,1) PRIMARY KEY,
    ContratId  INT NULL REFERENCES dbo.Contrats(Id) ON DELETE CASCADE,
    Type       NVARCHAR(30) NOT NULL,                       -- fiche, analyse, correction, regen, trame, genNouveau, modele…
    Donnees    NVARCHAR(MAX) NOT NULL,                      -- JSON du résultat
    ModeleIA   NVARCHAR(100) NULL,
    Par        NVARCHAR(100) NULL,
    Le         DATETIME2(0) NOT NULL DEFAULT SYSDATETIME()
);

IF OBJECT_ID('dbo.Reglages') IS NULL
CREATE TABLE dbo.Reglages (                                -- fournisseur et modèle d'IA… (jamais la clé API)
    Cle     NVARCHAR(100) PRIMARY KEY,
    Valeur  NVARCHAR(MAX) NULL,
    MajLe   DATETIME2(0) NOT NULL DEFAULT SYSDATETIME()
);

-- Index pour les écrans les plus utilisés ---------------------
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Contrats_Etat')
    CREATE INDEX IX_Contrats_Etat ON dbo.Contrats (Etat, MajLe);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Contrats_Demandeur')
    CREATE INDEX IX_Contrats_Demandeur ON dbo.Contrats (DemandeurId);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Messages_Fil')
    CREATE INDEX IX_Messages_Fil ON dbo.Messages (Fil, Le);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Notifications_Dest')
    CREATE INDEX IX_Notifications_Dest ON dbo.Notifications (DestinataireRole, Destinataire, Lue);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Historique_Contrat')
    CREATE INDEX IX_Historique_Contrat ON dbo.HistoriqueContrat (ContratId, Le);

-- ============================================================
--  Version 2 du schéma — ce qui manquait pour les 12 objectifs
--  (cohérence, droits, traçabilité, archivage, rapports, journal)
--  Toujours relançable : rien n'est effacé, rien n'est recréé.
-- ============================================================

-- 8. États possibles d'un contrat (cohérence : un contrat ne peut avoir qu'un état connu)
IF OBJECT_ID('dbo.EtatsContrat') IS NULL
CREATE TABLE dbo.EtatsContrat (
    Code        NVARCHAR(40) PRIMARY KEY,                   -- « En cours », « Validé »…
    Ordre       INT NOT NULL DEFAULT 99,                    -- ordre dans le parcours du contrat
    Description NVARCHAR(300) NULL,
    Final       BIT NOT NULL DEFAULT 0,                     -- plus aucune action attendue
    AjouteAuto  BIT NOT NULL DEFAULT 0                      -- apparu dans l'application, à confirmer
);
IF NOT EXISTS (SELECT 1 FROM dbo.EtatsContrat)
INSERT INTO dbo.EtatsContrat (Code, Ordre, Description, Final) VALUES
 (N'Brouillon', 1, N'Gardé par l''utilisateur, pas encore envoyé', 0),
 (N'En cours', 2, N'Envoyé à Mr.SOUSSI, en traitement', 0),
 (N'À corriger', 3, N'Renvoyé à l''utilisateur pour correction', 0),
 (N'Validé', 4, N'Accepté par Mr.SOUSSI, à enregistrer', 0),
 (N'Enregistré', 5, N'Enregistré par l''utilisateur, à signer', 0),
 (N'Envoyé au tiers', 6, N'Transmis au partenaire', 0),
 (N'Signé et cacheté', 7, N'Version officielle signée et archivée', 1),
 (N'Refusé', 8, N'Refusé par Mr.SOUSSI', 1),
 (N'Remplacé', 9, N'Remplacé par une nouvelle version', 1),
 (N'Arrêté', 10, N'Arrêté avant son terme', 1),
 (N'Terminé', 11, N'Arrivé à son terme', 1),
 (N'Supprimé', 12, N'Supprimé', 1);
INSERT INTO dbo.EtatsContrat (Code, AjouteAuto)
    SELECT DISTINCT c.Etat, 1 FROM dbo.Contrats c WHERE NOT EXISTS (SELECT 1 FROM dbo.EtatsContrat e WHERE e.Code = c.Etat);
IF OBJECT_ID('FK_Contrats_Etat') IS NULL
    ALTER TABLE dbo.Contrats ADD CONSTRAINT FK_Contrats_Etat FOREIGN KEY (Etat) REFERENCES dbo.EtatsContrat(Code) ON UPDATE CASCADE;

-- 9. Droits : qui a le droit de faire quoi (contrôle des droits)
IF OBJECT_ID('dbo.Droits') IS NULL
CREATE TABLE dbo.Droits (
    Role        NVARCHAR(10) NOT NULL CHECK (Role IN (N'util', N'jur', N'adm')),
    Action      NVARCHAR(60) NOT NULL,
    Description NVARCHAR(300) NULL,
    Autorise    BIT NOT NULL DEFAULT 1,
    CONSTRAINT PK_Droits PRIMARY KEY (Role, Action)
);
IF NOT EXISTS (SELECT 1 FROM dbo.Droits)
INSERT INTO dbo.Droits (Role, Action, Description, Autorise) VALUES
 (N'util', N'creer_contrat', N'Créer un contrat (3 façons) et l''envoyer à Mr.SOUSSI', 1),
 (N'util', N'corriger_contrat', N'Corriger un contrat renvoyé', 1),
 (N'util', N'enregistrer_contrat', N'Enregistrer un contrat validé', 1),
 (N'util', N'deposer_signe', N'Déposer le contrat signé et cacheté', 1),
 (N'util', N'voir_ses_contrats', N'Voir uniquement ses propres contrats', 1),
 (N'jur', N'creer_contrat', N'Rédiger un contrat', 1),
 (N'jur', N'valider_contrat', N'Valider, renvoyer ou refuser un contrat', 1),
 (N'jur', N'fixer_echeance', N'Fixer ou changer la date d''échéance', 1),
 (N'jur', N'valider_signe', N'Vérifier et valider le fichier signé', 1),
 (N'jur', N'gerer_modeles', N'Gérer les types, modèles Word et clauses', 1),
 (N'jur', N'gerer_utilisateurs', N'Attribuer les accès des utilisateurs', 1),
 (N'jur', N'changer_ia', N'Changer le fournisseur, le modèle et la clé de l''IA', 1),
 (N'jur', N'voir_tous_contrats', N'Voir les contrats de tous les utilisateurs', 1),
 (N'adm', N'gerer_utilisateurs', N'Attribuer les accès des utilisateurs', 1),
 (N'adm', N'changer_ia', N'Changer le fournisseur, le modèle et la clé de l''IA', 1),
 (N'adm', N'voir_tous_contrats', N'Voir les contrats de tous les utilisateurs', 1);

-- 10. Fichiers : le contenu est gardé dans la base, avec son empreinte (archivage durable)
IF COL_LENGTH('dbo.Fichiers', 'Contenu') IS NULL
    ALTER TABLE dbo.Fichiers ADD Contenu VARBINARY(MAX) NULL;
IF COL_LENGTH('dbo.Fichiers', 'Empreinte') IS NULL
    ALTER TABLE dbo.Fichiers ADD Empreinte CHAR(64) NULL;          -- SHA-256 : prouve que le fichier n'a pas changé

-- 11. Échéances : qui l'a fixée et quand (traçabilité)
IF COL_LENGTH('dbo.Echeances', 'FixeePar') IS NULL
    ALTER TABLE dbo.Echeances ADD FixeePar NVARCHAR(100) NULL;
IF COL_LENGTH('dbo.Echeances', 'FixeeLe') IS NULL
    ALTER TABLE dbo.Echeances ADD FixeeLe DATETIME2(0) NULL;
IF COL_LENGTH('dbo.Echeances', 'Source') IS NULL
    ALTER TABLE dbo.Echeances ADD Source NVARCHAR(20) NULL;         -- 'soussi' (fixée par Mr.SOUSSI) ou 'application'

-- 12. Versions d'un contrat (traçabilité, archivage)
IF OBJECT_ID('dbo.VersionsContrat') IS NULL
CREATE TABLE dbo.VersionsContrat (
    Id         INT IDENTITY(1,1) PRIMARY KEY,
    ContratId  INT NOT NULL REFERENCES dbo.Contrats(Id) ON DELETE CASCADE,
    Numero     INT NOT NULL,                                -- 1, 2, 3…
    Etat       NVARCHAR(40) NULL,                           -- état du contrat quand la version a été gardée
    Articles   NVARCHAR(MAX) NOT NULL,                      -- JSON des articles de cette version
    Empreinte  CHAR(64) NOT NULL,                           -- SHA-256 du texte
    FichierId  NVARCHAR(80) NULL REFERENCES dbo.Fichiers(Id),
    Par        NVARCHAR(100) NULL,
    Le         DATETIME2(0) NOT NULL DEFAULT SYSDATETIME(),
    CONSTRAINT UQ_VersionsContrat UNIQUE (ContratId, Numero)
);

-- 13. Archives des contrats signés (archivage durable)
IF OBJECT_ID('dbo.ArchivesSignees') IS NULL
CREATE TABLE dbo.ArchivesSignees (
    Id               INT IDENTITY(1,1) PRIMARY KEY,
    ContratId        INT NOT NULL UNIQUE REFERENCES dbo.Contrats(Id),   -- jamais d'effacement en cascade
    FichierId        NVARCHAR(80) NULL REFERENCES dbo.Fichiers(Id),
    NomFichier       NVARCHAR(300) NULL,
    Empreinte        CHAR(64) NULL,
    SignePar         NVARCHAR(100) NULL,
    ArchiveLe        DATETIME2(0) NOT NULL DEFAULT SYSDATETIME(),
    ConserverJusquau DATE NOT NULL                          -- 10 ans après l'archivage
);

-- 14. Brouillons de création (avant l'envoi à Mr.SOUSSI)
IF OBJECT_ID('dbo.Brouillons') IS NULL
CREATE TABLE dbo.Brouillons (
    Id             INT IDENTITY(1,1) PRIMARY KEY,
    Reference      NVARCHAR(40) NOT NULL UNIQUE,
    UtilisateurId  INT NULL REFERENCES dbo.Utilisateurs(Id),
    Donnees        NVARCHAR(MAX) NULL,                      -- JSON du formulaire
    Actif          BIT NOT NULL DEFAULT 1,                  -- 0 : envoyé ou abandonné
    CreeLe         DATETIME2(0) NOT NULL DEFAULT SYSDATETIME(),
    MajLe          DATETIME2(0) NOT NULL DEFAULT SYSDATETIME()
);

-- 15. Délai de rappel des échéances, propre à chaque personne
IF OBJECT_ID('dbo.RappelsUtilisateur') IS NULL
CREATE TABLE dbo.RappelsUtilisateur (
    UtilisateurId INT PRIMARY KEY REFERENCES dbo.Utilisateurs(Id),
    JoursAvant    INT NOT NULL DEFAULT 10 CHECK (JoursAvant BETWEEN 0 AND 365),
    MajLe         DATETIME2(0) NOT NULL DEFAULT SYSDATETIME()
);

-- 16. Journal des actions, rangé dans la base (sécurité ; transition hors du fichier journal)
IF OBJECT_ID('dbo.Evenements') IS NULL
CREATE TABLE dbo.Evenements (
    N          INT PRIMARY KEY,                             -- place dans le journal (1, 2, 3…)
    Uid        NVARCHAR(80) NULL,
    SessionId  NVARCHAR(80) NULL,                           -- un onglet ouvert
    Genre      NVARCHAR(20) NOT NULL,                       -- clic, saisie, ia, fichiers…
    Qui        NVARCHAR(100) NULL,
    Role       NVARCHAR(10) NULL,
    Ecran      NVARCHAR(20) NULL,
    Le         DATETIME2(3) NULL,
    Donnees    NVARCHAR(MAX) NOT NULL                       -- l'action complète (JSON)
);

-- 17. Connexions : qui a travaillé, quand, combien d'actions (plusieurs personnes en même temps)
IF OBJECT_ID('dbo.Sessions') IS NULL
CREATE TABLE dbo.Sessions (
    SessionId  NVARCHAR(80) NOT NULL,
    Qui        NVARCHAR(100) NOT NULL DEFAULT N'',
    Role       NVARCHAR(10) NULL,
    Debut      DATETIME2(0) NULL,
    Fin        DATETIME2(0) NULL,
    NbActions  INT NOT NULL DEFAULT 0,
    CONSTRAINT PK_Sessions PRIMARY KEY (SessionId, Qui)
);

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Evenements_Session')
    CREATE INDEX IX_Evenements_Session ON dbo.Evenements (SessionId, Le);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Evenements_Qui')
    CREATE INDEX IX_Evenements_Qui ON dbo.Evenements (Qui, Le);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Echeances_Date')
    CREATE INDEX IX_Echeances_Date ON dbo.Echeances (DateEcheance);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Versions_Contrat')
    CREATE INDEX IX_Versions_Contrat ON dbo.VersionsContrat (ContratId, Numero);

-- 18. Vues prêtes pour Excel / Power BI (recherches et rapports)
EXEC(N'CREATE OR ALTER VIEW dbo.vContrats AS
SELECT c.Reference, c.Titre, t.Nom AS TypeContrat, p.Nom AS Pole, u.Nom AS Proprietaire, u.Domaine,
       c.Etat, e.Ordre AS OrdreEtat, c.Tiers, c.Site, c.Montant, c.CreeLe, c.MajLe,
       (SELECT MIN(x.DateEcheance) FROM dbo.Echeances x WHERE x.ContratId = c.Id AND x.DateEcheance >= CAST(SYSDATETIME() AS DATE)) AS ProchaineEcheance,
       CASE WHEN c.FichierSigne IS NOT NULL OR c.Etat = N''Signé et cacheté'' THEN 1 ELSE 0 END AS Signe
FROM dbo.Contrats c
LEFT JOIN dbo.TypesContrat t ON t.Id = c.TypeId
LEFT JOIN dbo.Poles p ON p.Id = t.PoleId
LEFT JOIN dbo.Utilisateurs u ON u.Id = c.ProprietaireId
LEFT JOIN dbo.EtatsContrat e ON e.Code = c.Etat');

EXEC(N'CREATE OR ALTER VIEW dbo.vEcheances AS
SELECT c.Reference, c.Titre, u.Nom AS Proprietaire, x.DateEcheance,
       DATEDIFF(DAY, CAST(SYSDATETIME() AS DATE), x.DateEcheance) AS JoursRestants,
       x.FixeePar, x.FixeeLe, x.Decision, x.DecidePar, c.Etat
FROM dbo.Echeances x
JOIN dbo.Contrats c ON c.Id = x.ContratId
LEFT JOIN dbo.Utilisateurs u ON u.Id = c.ProprietaireId');

EXEC(N'CREATE OR ALTER VIEW dbo.vHistorique AS
SELECT c.Reference, c.Titre, h.Action, h.Detail, h.Par, h.Le
FROM dbo.HistoriqueContrat h JOIN dbo.Contrats c ON c.Id = h.ContratId');

EXEC(N'CREATE OR ALTER VIEW dbo.vActivite AS
SELECT Qui, Role, CAST(Le AS DATE) AS Jour, COUNT(*) AS Actions, MIN(Le) AS Debut, MAX(Le) AS Fin
FROM dbo.Evenements GROUP BY Qui, Role, CAST(Le AS DATE)');

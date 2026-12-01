# ============================================================
#  Contrathèque — base de données SQL Server (gérée avec SSMS)
#  Réglages dans serveur/.env (ou dans les paramètres de la Web App sur Azure) :
#     SQL_SERVEUR=DESKTOP-NHGH22N      (nom du serveur dans SSMS ; Azure : monserveur.database.windows.net)
#     SQL_BASE=Contratheque
#     SQL_PILOTE=ODBC Driver 17 for SQL Server   (Azure : ODBC Driver 18 for SQL Server)
#     SQL_AUTH=windows    → authentification Windows, comme dans SSMS (par défaut)
#     SQL_AUTH=managee    → Azure SQL Database avec l'identité managée de la Web App (sans mot de passe)
#                           (identité « affectée par l'utilisateur » : SQL_IDENTITE=<client id>)
#     SQL_AUTH=sql        → compte SQL : SQL_UTILISATEUR et SQL_MOT_DE_PASSE
#     SQL_CHAINE=…        → chaîne ODBC complète (remplace tous les réglages ci-dessus)
#  Utilisation :
#     python serveur/base_sql.py --creer   → crée la base et ses tables (sans rien effacer)
#     python serveur/base_sql.py --etat    → liste les tables et leur nombre de lignes
# ============================================================
import os
import re
import threading
import sys
from pathlib import Path

import pyodbc
from dotenv import load_dotenv

ICI = Path(__file__).resolve().parent
load_dotenv(ICI / ".env")

SERVEUR = os.getenv("SQL_SERVEUR", "DESKTOP-NHGH22N")
BASE = os.getenv("SQL_BASE", "Contratheque")
PILOTE = os.getenv("SQL_PILOTE", "ODBC Driver 17 for SQL Server")
AUTH = (os.getenv("SQL_AUTH", "windows").strip().lower() or "windows")
CHAINE = os.getenv("SQL_CHAINE", "").strip()
AZURE = AUTH in ("managee", "sql") or ".database.windows.net" in SERVEUR.lower()
SCHEMA = ICI / "base" / "schema.sql"


def _chaine(base=None):
    """Chaîne de connexion ODBC selon SQL_AUTH."""
    if CHAINE:
        return CHAINE.rstrip(";") + ";" + (f"DATABASE={base};" if base and "database=" not in CHAINE.lower() else "")
    c = f"DRIVER={{{PILOTE}}};"
    if AZURE:
        serveur = SERVEUR if SERVEUR.lower().startswith("tcp:") else f"tcp:{SERVEUR},1433"
        c += f"SERVER={serveur};Encrypt=yes;TrustServerCertificate=no;Connection Timeout=30;"
        if AUTH == "sql":
            c += "UID={%s};PWD={%s};" % (os.getenv("SQL_UTILISATEUR", "").replace("}", "}}"),
                                        os.getenv("SQL_MOT_DE_PASSE", "").replace("}", "}}"))
        else:   # identité managée de la Web App
            c += "Authentication=ActiveDirectoryMsi;"
            if os.getenv("SQL_IDENTITE", "").strip():
                c += f"UID={os.getenv('SQL_IDENTITE').strip()};"
    else:   # serveur local : authentification Windows, chiffrement accepté comme dans SSMS
        c += f"SERVER={SERVEUR};Trusted_Connection=yes;Encrypt=yes;TrustServerCertificate=yes;"
    return c + (f"DATABASE={base};" if base else "")


def connexion(base=None, autocommit=False):
    """Connexion au serveur (Windows en local, identité managée ou compte SQL sur Azure)."""
    # Azure SQL (niveau serverless) peut mettre ~1 min à se réveiller : délai plus long
    return pyodbc.connect(_chaine(base), timeout=60 if AZURE else 10, autocommit=autocommit)


def base():
    """Connexion à la base de la Contrathèque."""
    return connexion(BASE)


def creer():
    """Crée la base (si besoin) puis les tables manquantes. Ne supprime jamais rien."""
    if AZURE or CHAINE:
        # Azure SQL Database : la base est créée dans le portail (classement French_CI_AS) ;
        # ici on ne crée que les tables manquantes.
        with connexion(BASE, autocommit=True) as c:
            c.cursor().execute(SCHEMA.read_text(encoding="utf-8"))
        print(f"✅ Tables à jour dans « {BASE} » ({SERVEUR})")
        return
    with connexion(autocommit=True) as c:
        if not c.cursor().execute("SELECT 1 FROM sys.databases WHERE name = ?", BASE).fetchone():
            c.cursor().execute(f"CREATE DATABASE [{BASE}] COLLATE French_CI_AS")
            print(f"✅ Base « {BASE} » créée sur {SERVEUR}")
        else:
            print(f"ℹ️  Base « {BASE} » déjà présente sur {SERVEUR}")
    with connexion(BASE, autocommit=True) as c:
        c.cursor().execute(SCHEMA.read_text(encoding="utf-8"))
    print("✅ Tables à jour")


def _date(h):
    """« 27/10/2026 à 11:50 », « 2026-11-03T00:00:00.000Z » → datetime (None si illisible)."""
    import re
    from datetime import datetime
    h = str(h or "")
    m = re.search(r"(\d{2})/(\d{2})/(\d{4})(?:\D+(\d{1,2})[:h](\d{2}))?", h)
    if m:
        j, mo, a, hh, mi = m.groups()
        return datetime(int(a), int(mo), int(j), int(hh or 0), int(mi or 0))
    m = re.match(r"(\d{4})-(\d{2})-(\d{2})", h)
    return datetime(*map(int, m.groups())) if m else None


_verrou = threading.Lock()   # deux onglets n'écrivent jamais la base en même temps


def importer(e, dossier_fichiers=None, evenements=None):
    """Range dans la base l'état exporté par la page (pont/base.js → exporterEtat).
    Fusion, jamais d'effacement : ce qui est dans l'export est ajouté ou mis à jour ; ce qui en est
    absent reste dans la base (un chargement de la page qui aurait mal rejoué une action ne fait
    rien disparaître). Le tout en une transaction : rien n'est changé si une erreur survient.
    `evenements` : toutes les actions du journal (rangées dans Evenements ; les résultats de l'IA en sont tirés).
    Renvoie le nombre de lignes par table."""
    with _verrou:
        return _importer(e, dossier_fichiers, evenements or [])


def _un(cur, sql, *params):
    r = cur.execute(sql, *params).fetchone()
    return r[0] if r else None


def _importer(e, dossier_fichiers, evenements):
    import json
    import hashlib
    evenements_ia = [ev for ev in evenements if ev.get("k") == "ia"]
    from datetime import datetime
    from pathlib import Path
    J = lambda v: json.dumps(v, ensure_ascii=False)
    with base() as c:
        cur = c.cursor()

        # fichiers déposés (le contenu reste dans serveur/donnees/fichiers)
        fichiers = set(r[0] for r in cur.execute("SELECT Id FROM dbo.Fichiers").fetchall())
        if dossier_fichiers and Path(dossier_fichiers).is_dir():
            for meta in Path(dossier_fichiers).glob("*.json"):
                fid = meta.stem
                if fid in fichiers:
                    continue
                try:
                    m = json.loads(meta.read_text(encoding="utf-8"))
                except ValueError:
                    m = {}
                corps = Path(dossier_fichiers) / fid
                cur.execute("INSERT INTO dbo.Fichiers (Id, Nom, TypeMime, Taille, Nature) VALUES (?, ?, ?, ?, ?)",
                            fid, (m.get("nom") or fid)[:300], m.get("type"), corps.stat().st_size if corps.exists() else None,
                            "vocal" if fid.startswith("v") else "autre")
                fichiers.add(fid)
        if dossier_fichiers and Path(dossier_fichiers).is_dir():
            for (fid,) in cur.execute("SELECT Id FROM dbo.Fichiers WHERE Contenu IS NULL").fetchall():
                corps = Path(dossier_fichiers) / fid
                if corps.is_file():
                    octets = corps.read_bytes()
                    cur.execute("UPDATE dbo.Fichiers SET Contenu = ?, Empreinte = ?, Taille = ? WHERE Id = ?",
                                octets, hashlib.sha256(octets).hexdigest(), len(octets), fid)

        ids_util = {}
        for u in e.get("utilisateurs", []):
            uid = _un(cur, "SELECT Id FROM dbo.Utilisateurs WHERE Nom = ?", u["nom"])
            vals = (u.get("role") or "util", u.get("dom") or None, 1 if u.get("jur") else 0, 1 if u.get("ass") else 0)
            if uid is not None:
                cur.execute("UPDATE dbo.Utilisateurs SET Role = ?, Domaine = ?, AccesJuridique = ?, AccesAssurance = ?, Actif = 1 WHERE Id = ?", *vals, uid)
            else:
                uid = _un(cur, "INSERT INTO dbo.Utilisateurs (Nom, Role, Domaine, AccesJuridique, AccesAssurance) OUTPUT INSERTED.Id VALUES (?, ?, ?, ?, ?)", u["nom"], *vals)
            ids_util[u["nom"]] = uid
        for nom, uid in cur.execute("SELECT Nom, Id FROM dbo.Utilisateurs").fetchall():
            ids_util.setdefault(nom, uid)

        ids_pole = {}
        for p in e.get("poles", []):
            pid = _un(cur, "SELECT Id FROM dbo.Poles WHERE Nom = ?", p["nom"])
            if pid is None:
                pid = _un(cur, "INSERT INTO dbo.Poles (Nom) OUTPUT INSERTED.Id VALUES (?)", p["nom"])
            ids_pole[p["code"]] = pid

        ids_type = {}
        for t in e.get("types", []):
            vals = (t["nom"], t.get("fam"), ids_pole.get(t.get("pole")), "ass" if "assurance" in str(t.get("fam", "")).lower() else "jur",
                    t.get("role"), t.get("tiers"), t.get("tiersLong"), t.get("site"), t.get("duree"), t.get("montant"),
                    t.get("annexes"), J(t.get("opts") or []))
            tid = _un(cur, "SELECT Id FROM dbo.TypesContrat WHERE Numero = ?", t["numero"])
            if tid is not None:
                cur.execute("UPDATE dbo.TypesContrat SET Nom = ?, Famille = ?, PoleId = ?, Domaine = ?, RolePartie = ?, Tiers = ?, TiersLong = ?, "
                            "Site = ?, Duree = ?, Montant = ?, Annexes = ?, Options = ? WHERE Id = ?", *vals, tid)
            else:
                tid = _un(cur, "INSERT INTO dbo.TypesContrat (Nom, Famille, PoleId, Domaine, RolePartie, Tiers, TiersLong, Site, Duree, Montant, Annexes, Options, Numero) "
                               "OUTPUT INSERTED.Id VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", *vals, t["numero"])
            ids_type[t["numero"]] = tid
            # clauses du modèle : celles de l'export remplacent les précédentes (elles en sont l'état actuel)
            cur.execute("DELETE FROM dbo.ClausesModele WHERE TypeId = ?", tid)
            for k, a in enumerate(t.get("arts") or []):
                cur.execute("INSERT INTO dbo.ClausesModele (TypeId, Ordre, Titre, Texte, Source) VALUES (?, ?, ?, ?, ?)",
                            tid, k + 1, (a.get("t") or "—")[:300], a.get("x") or "", a.get("s") or None)
            m = t.get("modele")
            if m and None is _un(cur, "SELECT Id FROM dbo.ModelesWord WHERE TypeId = ? AND ISNULL(FichierId, N'') = ISNULL(?, N'')",
                             tid, m.get("fichier") if m.get("fichier") in fichiers else None):
                cur.execute("UPDATE dbo.ModelesWord SET Actif = 0 WHERE TypeId = ?", tid)
                cur.execute("INSERT INTO dbo.ModelesWord (TypeId, FichierId, Methode, DeposePar) VALUES (?, ?, ?, ?)",
                            tid, m.get("fichier") if m.get("fichier") in fichiers else None, m.get("methode"), m.get("qui"))

        ids_contrat = {}
        for ct in e.get("contrats", []):
            ref = ct["ref"]
            if ref in ids_contrat:
                continue
            proprio = ids_util.get(ct.get("proprietaire") or "")
            etat_ct = (ct.get("etat") or "Brouillon")[:40]
            if None is _un(cur, "SELECT 1 FROM dbo.EtatsContrat WHERE Code = ?", etat_ct):
                cur.execute("INSERT INTO dbo.EtatsContrat (Code, AjouteAuto) VALUES (?, 1)", etat_ct)
            ligne = cur.execute("SELECT Id, Etat FROM dbo.Contrats WHERE Reference = ?", ref).fetchone()
            if ligne:
                cid, ancien = ligne
                cur.execute("UPDATE dbo.Contrats SET Titre = ?, TypeId = ?, ProprietaireId = ?, Tiers = ?, Site = ?, Etat = ?, EtatClasse = ?, "
                            "MajLe = CASE WHEN Etat <> ? THEN SYSDATETIME() ELSE MajLe END WHERE Id = ?",
                            (ct.get("titre") or ref)[:400], ids_type.get(ct.get("type")), proprio, ct.get("tiers"), ct.get("site"),
                            etat_ct, ct.get("etatCls"), etat_ct, cid)
                if ancien != etat_ct:
                    cur.execute("INSERT INTO dbo.HistoriqueContrat (ContratId, Action, Detail, Par) VALUES (?, N'changement d''état', ?, ?)",
                                cid, f"{ancien} → {etat_ct}", ct.get("proprietaire"))
            else:
                cid = _un(cur, "INSERT INTO dbo.Contrats (Reference, Titre, TypeId, ProprietaireId, DemandeurId, Tiers, Site, Etat, EtatClasse) "
                               "OUTPUT INSERTED.Id VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                          ref, (ct.get("titre") or ref)[:400], ids_type.get(ct.get("type")), proprio, proprio,
                          ct.get("tiers"), ct.get("site"), etat_ct, ct.get("etatCls"))
                cur.execute("INSERT INTO dbo.HistoriqueContrat (ContratId, Action, Detail, Par) VALUES (?, N'contrat repris', ?, ?)",
                            cid, etat_ct, ct.get("proprietaire"))
            ids_contrat[ref] = cid
            # articles : ceux de l'export sont l'état actuel du contrat (s'il en a)
            if ct.get("articles"):
                cur.execute("DELETE FROM dbo.ArticlesContrat WHERE ContratId = ?", cid)
                for k, a in enumerate(ct["articles"]):
                    cur.execute("INSERT INTO dbo.ArticlesContrat (ContratId, Ordre, Titre, Texte, Etat, Origine, Auteur, VersionRemplacee, VersionRemplaceeDe) "
                                "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                                cid, k + 1, (a.get("t") or "—")[:300], a.get("x") or "", a.get("etat") or "", a.get("origine") or "modele",
                                a.get("par") or None, a.get("avant"), a.get("de") if a.get("de") in ("ia", "modele") else None)
            if ct.get("articles"):
                texte = J(ct["articles"])
                emp = hashlib.sha256(texte.encode("utf-8")).hexdigest()
                der = cur.execute("SELECT TOP 1 Numero, Empreinte FROM dbo.VersionsContrat WHERE ContratId = ? ORDER BY Numero DESC", cid).fetchone()
                if not der or der[1] != emp:
                    cur.execute("INSERT INTO dbo.VersionsContrat (ContratId, Numero, Etat, Articles, Empreinte, Par) VALUES (?, ?, ?, ?, ?, ?)",
                                cid, (der[0] if der else 0) + 1, etat_ct, texte, emp, ct.get("proprietaire"))
            def histo(action, detail, par, le):
                if None is _un(cur, "SELECT Id FROM dbo.HistoriqueContrat WHERE ContratId = ? AND Action = ? AND ISNULL(Detail, N'') = ISNULL(?, N'')", cid, action, detail):
                    cur.execute("INSERT INTO dbo.HistoriqueContrat (ContratId, Action, Detail, Par, Le) VALUES (?, ?, ?, ?, ISNULL(?, SYSDATETIME()))",
                                cid, action, detail, par, le)
            for s in ct.get("supprimes") or []:
                histo("article supprimé par l'utilisateur", f"{s.get('t')} : {s.get('x')}", None, None)
            sg = ct.get("signe")
            if sg:
                histo("signature déposée", sg.get("nom"), sg.get("par"), _date(sg.get("quand")))
                if None is _un(cur, "SELECT Id FROM dbo.ArchivesSignees WHERE ContratId = ?", cid):
                    f = cur.execute("SELECT TOP 1 Id, Empreinte FROM dbo.Fichiers WHERE Nom = ? ORDER BY CASE WHEN Taille = ? THEN 0 ELSE 1 END, DeposeLe DESC",
                                    (sg.get("nom") or "")[:300], sg.get("taille")).fetchone()
                    quand = _date(sg.get("quand")) or datetime.now()
                    cur.execute("INSERT INTO dbo.ArchivesSignees (ContratId, FichierId, NomFichier, Empreinte, SignePar, ArchiveLe, ConserverJusquau) "
                                "VALUES (?, ?, ?, ?, ?, ?, DATEADD(YEAR, 10, CAST(? AS DATE)))",
                                cid, f[0] if f else None, (sg.get("nom") or "")[:300], f[1] if f else None, sg.get("par"), quand, quand)
                    if f:
                        cur.execute("UPDATE dbo.Fichiers SET Nature = N'signe' WHERE Id = ?", f[0])
                        cur.execute("UPDATE dbo.Contrats SET FichierSigne = ? WHERE Id = ? AND FichierSigne IS NULL", f[0], cid)
            tr = ct.get("transfert")
            if tr:
                histo("transfert", f"version de {tr.get('orig')} transférée par {tr.get('de')}", tr.get("par"), _date(tr.get("h")))
        for ref, cid in cur.execute("SELECT Reference, Id FROM dbo.Contrats").fetchall():
            ids_contrat.setdefault(ref, cid)

        # messages : un fil de l'export remplace le même fil dans la base
        fils = {}
        for m in e.get("messages", []):
            fils.setdefault(m["fil"], []).append(m)
        for fil, liste in fils.items():
            cur.execute("DELETE FROM dbo.Messages WHERE Fil = ?", fil[:80])
            for m in liste:
                cur.execute("INSERT INTO dbo.Messages (ContratId, Fil, RoleAuteur, Texte, Le, Lu) VALUES (?, ?, ?, ?, ISNULL(?, SYSDATETIME()), 1)",
                            ids_contrat.get(fil), fil[:80], m.get("q"), m.get("t") or ("(message vocal)" if m.get("vocal") else ""), _date(m.get("h")))
        for n in e.get("notifications", []):
            texte = (n.get("t") or "") + (" — " + n["d"] if n.get("d") else "")
            le = _date(n.get("h"))
            nid = _un(cur, "SELECT Id FROM dbo.Notifications WHERE DestinataireRole = ? AND Texte = ? AND ISNULL(Le, '19000101') = ISNULL(?, '19000101')",
                      n.get("role"), texte, le)
            if nid is not None:
                cur.execute("UPDATE dbo.Notifications SET Lue = ? WHERE Id = ?", 1 if n.get("lu") else 0, nid)
            else:
                cur.execute("INSERT INTO dbo.Notifications (DestinataireRole, Genre, Texte, ContratId, Le, Lue) VALUES (?, ?, ?, ?, ISNULL(?, SYSDATETIME()), ?)",
                            n.get("role"), (n.get("k") or "")[:10], texte, ids_contrat.get(n.get("ref") or ""), le, 1 if n.get("lu") else 0)
        for ev in e.get("echeances", []):
            cid, d = ids_contrat.get(ev.get("ref") or ""), _date(ev.get("date"))
            if cid is not None and d and None is _un(cur, "SELECT Id FROM dbo.Echeances WHERE ContratId = ? AND DateEcheance = ?", cid, d.date()):
                cur.execute("INSERT INTO dbo.Echeances (ContratId, DateEcheance, Source) VALUES (?, ?, N'application')", cid, d.date())

        for r in e.get("referentiels", []):
            cat, nom = r.get("categorie"), (r.get("nom") or "")[:300]
            if not nom or cat not in ("tiers", "site", "centre_cout", "famille"):
                continue
            if None is not _un(cur, "SELECT Id FROM dbo.Referentiels WHERE Categorie = ? AND Nom = ?", cat, nom):
                cur.execute("UPDATE dbo.Referentiels SET Detail = ? WHERE Categorie = ? AND Nom = ?", J(r.get("detail") or {}), cat, nom)
            else:
                cur.execute("INSERT INTO dbo.Referentiels (Categorie, Nom, Detail) VALUES (?, ?, ?)", cat, nom, J(r.get("detail") or {}))

        # résultats de l'IA, lus dans le journal : chacun n'est rangé qu'une fois (Le + Type + Par)
        for ev in evenements_ia:
            if ev.get("k") != "ia" or not ev.get("type") or ev.get("type") == "approfondie":
                continue
            le = datetime.fromtimestamp(ev["t"] // 1000) if isinstance(ev.get("t"), (int, float)) else None   # à la seconde, comme la colonne
            if None is not _un(cur, "SELECT Id FROM dbo.ResultatsIA WHERE Type = ? AND ISNULL(Le, '19000101') = ISNULL(?, '19000101') AND ISNULL(Par, N'') = ISNULL(?, N'')",
                   ev["type"][:30], le, ev.get("qui") or None):
                continue
            d = {k: v for k, v in ev.items() if k not in ("k", "c", "uid", "t", "n", "recu", "qui", "type", "modele")}
            cur.execute("INSERT INTO dbo.ResultatsIA (ContratId, Type, Donnees, ModeleIA, Par, Le) VALUES (?, ?, ?, ?, ?, ISNULL(?, SYSDATETIME()))",
                        ids_contrat.get(ev.get("ref") or ""), ev["type"][:30], J(d), ev.get("modele") or None, ev.get("qui") or None, le)

        _importer_v2(cur, e, evenements, evenements_ia, ids_util, ids_contrat, J)

        for cle, valeur in (e.get("reglages") or {}).items():   # jamais la clé API
            if "cle" in cle.lower() and cle != "ia_cle_definie":
                continue
            if None is not _un(cur, "SELECT 1 FROM dbo.Reglages WHERE Cle = ?", cle[:100]):
                cur.execute("UPDATE dbo.Reglages SET Valeur = ?, MajLe = SYSDATETIME() WHERE Cle = ?", None if valeur is None else str(valeur), cle[:100])
            else:
                cur.execute("INSERT INTO dbo.Reglages (Cle, Valeur) VALUES (?, ?)", cle[:100], None if valeur is None else str(valeur))
        c.commit()
    return dict(etat())


def _ms(t):
    """Horodatage du journal (millisecondes) → datetime."""
    from datetime import datetime
    try:
        return datetime.fromtimestamp(int(t) / 1000)
    except (TypeError, ValueError, OSError):
        return None


def _importer_v2(cur, e, evenements, evenements_ia, ids_util, ids_contrat, J):
    """Tables ajoutées pour les 12 objectifs : échéances de Mr.SOUSSI, brouillons, rappels,
    journal des actions (Evenements) et connexions (Sessions)."""
    import json

    # échéance fixée par Mr.SOUSSI : la dernière date choisie pour chaque contrat
    derniere = {}
    for ev in evenements_ia:
        if ev.get("type") == "echeanceSoussi" and ev.get("ref") and re.match(r"^\d{4}-\d\d-\d\d$", str(ev.get("date") or "")):
            derniere[ev["ref"]] = ev
    for ref, ev in derniere.items():
        cid = ids_contrat.get(ref)
        if cid is None:
            continue
        d, par, le = _date(ev["date"]).date(), ev.get("par") or ev.get("qui") or "Mr.SOUSSI", _ms(ev.get("t"))
        ligne = cur.execute("SELECT Id, DateEcheance FROM dbo.Echeances WHERE ContratId = ? AND Source = N'soussi'", cid).fetchone()
        # les dates venues de l'application pour ce contrat sont remplacées par celle de Mr.SOUSSI
        cur.execute("DELETE FROM dbo.Echeances WHERE ContratId = ? AND ISNULL(Source, N'application') = N'application' AND Decision IS NULL", cid)
        if not ligne:
            cur.execute("INSERT INTO dbo.Echeances (ContratId, DateEcheance, FixeePar, FixeeLe, Source) VALUES (?, ?, ?, ?, N'soussi')", cid, d, par, le)
            cur.execute("INSERT INTO dbo.HistoriqueContrat (ContratId, Action, Detail, Par, Le) VALUES (?, N'échéance fixée', ?, ?, ISNULL(?, SYSDATETIME()))",
                        cid, d.strftime("%d/%m/%Y"), par, le)
        elif ligne[1] != d:
            cur.execute("UPDATE dbo.Echeances SET DateEcheance = ?, FixeePar = ?, FixeeLe = ? WHERE Id = ?", d, par, le, ligne[0])
            cur.execute("INSERT INTO dbo.HistoriqueContrat (ContratId, Action, Detail, Par, Le) VALUES (?, N'échéance changée', ?, ?, ISNULL(?, SYSDATETIME()))",
                        cid, f"{ligne[1].strftime('%d/%m/%Y')} → {d.strftime('%d/%m/%Y')}", par, le)

    # brouillons gardés avant l'envoi
    for b in e.get("brouillons") or []:
        ref = (b.get("ref") or "")[:40]
        if not ref:
            continue
        uid = ids_util.get(b.get("qui") or "")
        if None is not _un(cur, "SELECT Id FROM dbo.Brouillons WHERE Reference = ?", ref):
            cur.execute("UPDATE dbo.Brouillons SET Donnees = ?, UtilisateurId = ISNULL(?, UtilisateurId), MajLe = SYSDATETIME() WHERE Reference = ? AND ISNULL(Donnees, N'') <> ?",
                        J(b.get("donnees") or {}), uid, ref, J(b.get("donnees") or {}))
        else:
            cur.execute("INSERT INTO dbo.Brouillons (Reference, UtilisateurId, Donnees) VALUES (?, ?, ?)", ref, uid, J(b.get("donnees") or {}))
    cur.execute("UPDATE b SET Actif = CASE WHEN c.Etat = N'Brouillon' THEN 1 ELSE 0 END FROM dbo.Brouillons b JOIN dbo.Contrats c ON c.Reference = b.Reference")

    # délai de rappel de la personne connectée
    r = e.get("rappel") or {}
    uid = ids_util.get(r.get("qui") or "")
    try:
        jours = int(r.get("jours"))
    except (TypeError, ValueError):
        jours = None
    if uid is not None and jours is not None and 0 <= jours <= 365:
        if None is not _un(cur, "SELECT 1 FROM dbo.RappelsUtilisateur WHERE UtilisateurId = ?", uid):
            cur.execute("UPDATE dbo.RappelsUtilisateur SET JoursAvant = ?, MajLe = SYSDATETIME() WHERE UtilisateurId = ? AND JoursAvant <> ?", jours, uid, jours)
        else:
            cur.execute("INSERT INTO dbo.RappelsUtilisateur (UtilisateurId, JoursAvant) VALUES (?, ?)", uid, jours)

    # journal des actions : seules les nouvelles sont ajoutées.
    # Session = période de travail d'une personne : ses actions à moins de 30 minutes d'écart.
    dernier = _un(cur, "SELECT ISNULL(MAX(N), 0) FROM dbo.Evenements") or 0
    if len(evenements) <= dernier:
        return
    lignes, sessions, courante = [], {}, {}
    for n, ev in enumerate(evenements, 1):   # numéro = place dans le journal (deux anciens numéros y sont en double)
        ctx = ev.get("c") if isinstance(ev.get("c"), dict) else {}
        qui = str(ev.get("qui") or ctx.get("u") or "")[:100]
        le = _ms(ev.get("t"))
        s = courante.get(qui)
        if not s or not le or not s["fin"] or (le - s["fin"]).total_seconds() > 1800:
            s = {"id": (qui + "|" + (le.strftime("%Y%m%d%H%M%S") if le else str(n)))[:80], "qui": qui,
                 "role": str(ctx.get("r") or "")[:10] or None, "debut": le, "fin": le, "nb": 0}
            courante[qui] = s
            sessions[s["id"]] = s
        s["fin"] = le or s["fin"]
        s["nb"] += 1
        if n > dernier:
            lignes.append((n, str(ev.get("uid") or "")[:80] or None, s["id"], str(ev.get("k") or "?")[:20], qui or None,
                           str(ctx.get("r") or "")[:10] or None, str(ctx.get("s") or "")[:20] or None, le,
                           json.dumps(ev, ensure_ascii=False)))
    cur.fast_executemany = True
    cur.executemany("INSERT INTO dbo.Evenements (N, Uid, SessionId, Genre, Qui, Role, Ecran, Le, Donnees) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)", lignes)
    cur.execute("DELETE FROM dbo.Sessions")
    cur.executemany("INSERT INTO dbo.Sessions (SessionId, Qui, Role, Debut, Fin, NbActions) VALUES (?, ?, ?, ?, ?, ?)",
                    [(s["id"], s["qui"], s["role"], s["debut"], s["fin"], s["nb"]) for s in sessions.values()])
    cur.fast_executemany = False


def etat():
    """Tables de la base et nombre de lignes de chacune."""
    with base() as c:
        lignes = c.cursor().execute(
            "SELECT t.name, SUM(p.rows) FROM sys.tables t JOIN sys.partitions p ON p.object_id = t.object_id "
            "AND p.index_id IN (0, 1) GROUP BY t.name ORDER BY t.name").fetchall()
    return [(nom, int(n)) for nom, n in lignes]


if __name__ == "__main__":
    if "--creer" in sys.argv:
        creer()
    if "--etat" in sys.argv or "--creer" in sys.argv:
        for nom, n in etat():
            print(f"   {nom:<20} {n:>6} ligne(s)")

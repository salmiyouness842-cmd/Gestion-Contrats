# ============================================================
#  Contrathèque — contrôle des droits par le serveur
#  Chaque action envoyée par un navigateur est vérifiée AVANT d'entrer
#  dans le journal : une action réservée à Mr.SOUSSI (ou à un
#  administrateur) venant d'un autre rôle est refusée.
#  Les règles viennent de la table SQL Server dbo.Droits (rôle × action),
#  relue toutes les minutes ; sans la base, les règles ci-dessous servent.
#  Avec la connexion Microsoft (Azure), le rôle est celui du compte connecté
#  (serveur/identite.py) ; en démonstration, celui que déclare la page.
# ============================================================
import re
import threading
import time

# règles par défaut (identiques au contenu initial de dbo.Droits)
DEFAUT = {
    "util": {"creer_contrat", "corriger_contrat", "enregistrer_contrat", "deposer_signe", "voir_ses_contrats"},
    "jur": {"creer_contrat", "valider_contrat", "fixer_echeance", "valider_signe", "gerer_modeles",
            "gerer_utilisateurs", "changer_ia", "voir_tous_contrats"},
    "adm": {"gerer_utilisateurs", "changer_ia", "voir_tous_contrats"},
}
# écrans et zones réservés : un geste dont l'élément visé s'y trouve demande ce droit
ZONES = [("#v1", "valider_contrat"), ("#s10", "valider_contrat"),
         ("#adm", "gerer_utilisateurs"), ("#s8", "gerer_utilisateurs"),
         ("#mc", "gerer_modeles"), ("#s16", "gerer_modeles"),
         ("#ia", "changer_ia"), ("#s17", "changer_ia")]
# résultats enregistrés dans le journal qui demandent un droit
RESULTATS = {"echeanceSoussi": "fixer_echeance", "modele": "gerer_modeles", "conformiteDecision": "valider_contrat"}
ROLES = {"ferme": "util", "util": "util", "jur": "jur", "adm": "adm"}
LIBELLES = {"valider_contrat": "valider ou renvoyer un contrat", "fixer_echeance": "fixer une date d'échéance",
            "gerer_modeles": "gérer les modèles de contrat", "gerer_utilisateurs": "gérer les utilisateurs",
            "changer_ia": "changer l'IA", "conformiteDecision": "décider de la conformité d'un contrat signé"}

_verrou = threading.Lock()
_cache = {"regles": None, "lu": 0.0}


def regles():
    """Règles en vigueur : table dbo.Droits (relue chaque minute), sinon les règles par défaut."""
    with _verrou:
        if _cache["regles"] is not None and time.time() - _cache["lu"] < 60:
            return _cache["regles"]
        r = None
        try:
            import base_sql
            with base_sql.base() as c:
                lignes = c.cursor().execute("SELECT Role, Action FROM dbo.Droits WHERE Autorise = 1").fetchall()
            if lignes:
                r = {}
                for role, action in lignes:
                    r.setdefault(role, set()).add(action)
        except Exception:
            r = None
        _cache["regles"] = r or DEFAUT
        _cache["lu"] = time.time()
        return _cache["regles"]


def action_de(ev):
    """Le droit qu'une action demande (None : action libre)."""
    if ev.get("k") == "ia":
        return RESULTATS.get(ev.get("type"))
    sel = str(ev.get("s") or "")
    for zone, action in ZONES:
        if sel.startswith(zone) or ("section" + zone) in sel:
            return action
    return None


def role_de(ev):
    c = ev.get("c") if isinstance(ev.get("c"), dict) else {}
    return ROLES.get(str(c.get("r") or ""), "")


def autorise(role, action):
    return action is None or action in regles().get(ROLES.get(role, role), set())


def _nom(s):
    return re.sub(r"[\s.]", "", str(s or "")).lower()


def verifier(ev, compte=None):
    """(True, None) si l'action est permise, sinon (False, message).
    compte : le compte Microsoft connecté (Azure) — son rôle fait foi, pas celui que déclare la page."""
    action = action_de(ev)
    if compte is not None:
        role = compte.get("role") or ""
        if not role:
            return False, "Action refusée : l'administrateur ne vous a pas encore affecté de rôle."
        c = ev.get("c") if isinstance(ev.get("c"), dict) else {}
        if role == "util":
            # un utilisateur n'agit qu'en son nom et avec son rôle
            if c.get("r") and ROLES.get(str(c.get("r"))) != "util":
                return False, "Action refusée : elle ne correspond pas au rôle de votre compte."
            if c.get("u") and _nom(c.get("u")) != _nom(compte.get("nom")):
                return False, "Action refusée : elle est faite au nom d'une autre personne."
        if autorise(role, action):
            return True, None
        return False, "Action refusée : vous n'avez pas le droit de " + LIBELLES.get(action, action) + "."
    if autorise(role_de(ev), action):
        return True, None
    return False, "Action refusée : vous n'avez pas le droit de " + LIBELLES.get(action, action) + "."

# ============================================================
#  Contrathèque — connexion avec les comptes Microsoft (Active Directory / Entra ID)
#
#  Sur Azure, l'« Authentification » d'App Service (Easy Auth) connecte la personne avec
#  son compte Microsoft et transmet son identité au serveur dans des en-têtes
#  (X-MS-CLIENT-PRINCIPAL…) qu'un navigateur ne peut pas fabriquer.
#
#  - Accès : seuls les membres du groupe AD indiqué entrent (ACCES_GROUPES=<id du groupe>,
#    plusieurs séparés par des virgules).
#  - Rôle : affecté par l'administrateur dans l'écran Administration. Une personne du groupe
#    qui se connecte pour la première fois apparaît « en attente de rôle » ; tant que
#    l'administrateur ne lui a pas donné de rôle, elle ne voit rien.
#  - ADMINS=prenom.nom@domaine.ma,… : administrateurs fixés par la configuration (ne peuvent
#    pas être retirés depuis l'écran : évite de perdre tout accès à l'Administration).
#  Les comptes et leurs rôles sont gardés dans <données>/comptes.json.
#
#  En local (sans Azure) : connexion de démonstration habituelle (choix du compte à l'écran),
#  sauf AUTH_MICROSOFT=1. Pour essayer en local : AUTH_TEST_UTILISATEUR=email|Nom|id-groupe
# ============================================================
import base64
import json
import os
import re
import threading
import time
import uuid

from chemins import DONNEES, SUR_AZURE

FICHIER = DONNEES / "comptes.json"
ROLES = ("util", "jur", "adm")
ROLE_PONT = {"util": "ferme", "jur": "jur", "adm": "adm"}

ACTIF = SUR_AZURE or os.getenv("AUTH_MICROSOFT", "").strip() in ("1", "oui", "true")
GROUPES = {g.strip().lower() for g in re.split(r"[,; ]+", os.getenv("ACCES_GROUPES", "")) if g.strip()}
ADMINS = {a.strip().lower() for a in re.split(r"[,; ]+", os.getenv("ADMINS", "")) if a.strip()}
TEST = "" if SUR_AZURE else os.getenv("AUTH_TEST_UTILISATEUR", "").strip()

_verrou = threading.Lock()


# ── qui est connecté ─────────────────────────────────────────
def lire(entetes):
    """{email, nom, groupes, surplus} de la personne connectée, ou None."""
    if TEST and not entetes.get("X-MS-CLIENT-PRINCIPAL-NAME"):   # essai local seulement
        p = (TEST.split("|") + ["", "", ""])[:3]
        return {"email": p[0].strip().lower(), "nom": p[1].strip() or p[0], "surplus": False,
                "groupes": {g.strip().lower() for g in p[2].split(",") if g.strip()}}
    # sur Azure, les en-têtes ne sont fiables que si l'authentification d'App Service est active
    # (elle efface ceux qu'un navigateur essaierait d'envoyer)
    if SUR_AZURE and os.getenv("WEBSITE_AUTH_ENABLED", "").lower() != "true":
        return None
    brut = entetes.get("X-MS-CLIENT-PRINCIPAL", "")
    email = (entetes.get("X-MS-CLIENT-PRINCIPAL-NAME", "") or "").strip().lower()
    nom, groupes, surplus = "", set(), False
    if brut:
        try:
            d = json.loads(base64.b64decode(brut + "=" * (-len(brut) % 4)).decode("utf-8"))
            for c in d.get("claims") or []:
                t, v = str(c.get("typ") or ""), str(c.get("val") or "")
                if t in ("groups", "http://schemas.microsoft.com/ws/2008/06/identity/claims/groups"):
                    groupes.add(v.lower())
                elif t == "name" and not nom:
                    nom = v
                elif t in ("preferred_username", "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/upn",
                           "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress") and not email:
                    email = v.lower()
                elif t in ("_claim_names", "hasgroups"):
                    surplus = True   # trop de groupes : Entra ne les liste pas (voir le guide)
        except (ValueError, UnicodeDecodeError):
            pass
    if not email:
        return None
    return {"email": email, "nom": nom or email.split("@")[0], "groupes": groupes, "surplus": surplus}


def dans_le_groupe(ident):
    return not GROUPES or bool(GROUPES & ident["groupes"])


# ── comptes et rôles ─────────────────────────────────────────
def _lire_fichier():
    try:
        return json.loads(FICHIER.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def _charger():
    return _lire_fichier().get("comptes") or []


def initialise():
    """False tant qu'aucun administrateur n'a enregistré la liste : les utilisateurs déjà créés
    dans l'application (sans compte Microsoft) sont alors gardés à côté des nouveaux."""
    return bool(_lire_fichier().get("initialise"))


def _ecrire(comptes, init=None):
    DONNEES.mkdir(parents=True, exist_ok=True)
    if init is None:
        init = initialise()
    tmp = FICHIER.with_suffix(".tmp")
    tmp.write_text(json.dumps({"comptes": comptes, "initialise": bool(init)}, ensure_ascii=False, indent=1), encoding="utf-8")
    tmp.replace(FICHIER)


def _propre(c):
    role = c.get("role") if c.get("role") in ROLES else ""
    return {"email": str(c.get("email") or "").strip().lower(), "nom": str(c.get("nom") or "").strip()[:80],
            "role": role, "dom": str(c.get("dom") or "")[:120], "jur": bool(c.get("jur", True)), "ass": bool(c.get("ass", False)),
            "fonction": str(c.get("fonction") or "")[:120], "direction": str(c.get("direction") or "")[:120],
            "vu": c.get("vu") or ""}


def liste():
    with _verrou:
        return _charger()


def compte_de(ident):
    """Le compte de la personne connectée (créé « en attente de rôle » à sa première connexion).
    Renvoie (compte, nouveau)."""
    with _verrou:
        comptes = _charger()
        c = next((x for x in comptes if x.get("email") == ident["email"]), None)
        nouveau = c is None
        if nouveau:
            c = _propre({"email": ident["email"], "nom": ident["nom"], "role": "", "dom": "", "jur": True})
            comptes.append(c)
        if ident["email"] in ADMINS and c.get("role") != "adm":
            c["role"] = "adm"
            c["dom"] = c.get("dom") or "Tous les domaines"
            nouveau = True
        jour = time.strftime("%Y-%m-%d")
        if nouveau or c.get("vu") != jour:
            c["vu"] = jour
            _ecrire(comptes)
        return dict(c), nouveau


def enregistrer(nouvelle):
    """Liste envoyée par l'écran Administration. Les personnes en attente qui n'y figurent pas sont gardées."""
    with _verrou:
        avant = _charger()
        propres, vus = [], set()
        # une adresse posée sur un utilisateur existant remplace la ligne « en attente » de la même personne
        avec_role = {str(c.get("email") or "").strip().lower() for c in (nouvelle if isinstance(nouvelle, list) else [])
                     if isinstance(c, dict) and c.get("role") in ROLES}
        for c in nouvelle if isinstance(nouvelle, list) else []:
            if not isinstance(c, dict):
                continue
            p = _propre(c)
            if p["email"] and not p["role"] and p["email"] in avec_role:
                continue
            cle = p["email"] or ("nom:" + p["nom"].lower())
            if not p["nom"] or cle in vus:
                continue
            vus.add(cle)
            ancien = next((a for a in avant if p["email"] and a.get("email") == p["email"]), None)
            if ancien:
                p["vu"] = ancien.get("vu") or ""
            if p["email"] in ADMINS:
                p["role"] = "adm"
            propres.append(p)
        for a in avant:   # jamais perdre une personne en attente ni un administrateur fixé
            if a.get("email") and a["email"] not in vus and (not a.get("role") or a["email"] in ADMINS):
                propres.append(a)
        _ecrire(propres, True)
        return propres


def evenement(comptes, qui=""):
    """Action « comptes » ajoutée au journal : chaque poste met l'Administration à jour (et le rejeu aussi)."""
    return {"uid": "srv-" + uuid.uuid4().hex[:16], "t": int(time.time() * 1000), "k": "ia", "type": "comptes",
            "qui": qui, "fusion": not initialise(), "comptes": [dict(c, vu=None) for c in comptes]}


def publique(ident, c):
    """Ce que la page reçoit sur la personne connectée."""
    return {"mode": "microsoft", "email": ident["email"], "nom": c.get("nom") or ident["nom"],
            "role": c.get("role") or "", "rolePont": ROLE_PONT.get(c.get("role") or "", ""),
            "dom": c.get("dom") or "", "jur": c.get("jur", True), "ass": c.get("ass", False),
            "enAttente": not c.get("role")}


def meme_nom(a, b):
    n = lambda s: re.sub(r"[\s.]", "", str(s or "")).lower()
    return n(a) == n(b)

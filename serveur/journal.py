# ============================================================
#  Contrathèque — journal partagé des actions
#  L'application est la maquette elle-même : son état vit dans la page.
#  Pour que tous les postes voient les mêmes contrats, chaque action
#  (clic, saisie, fichier déposé, réponse de l'IA…) est ajoutée à ce journal ;
#  chaque navigateur rejoue le journal au chargement, puis reçoit les
#  nouvelles actions des autres utilisateurs.
#
#  - serveur/donnees/journal.jsonl  : une action par ligne, numérotée (n)
#  - serveur/donnees/meta.json      : date d'origine des données (horloge de départ)
#  - serveur/donnees/fichiers/<id>  : fichiers déposés (Word, PDF, scans, messages vocaux)
# ============================================================
import json
import re
import shutil
import threading
import time
from pathlib import Path

from chemins import DONNEES

DOSSIER = DONNEES                        # serveur/donnees, ou DOSSIER_DONNEES (Azure : /home/donnees)
FICHIER_JOURNAL = DOSSIER / "journal.jsonl"
FICHIER_META = DOSSIER / "meta.json"
DOSSIER_FICHIERS = DOSSIER / "fichiers"
TAILLE_MAX_FICHIER = 25 * 1024 * 1024

_verrou = threading.Lock()
_nouveau = threading.Condition(_verrou)   # réveille les navigateurs en attente d'un nouveau geste
_cache = {"evenements": None, "meta": None, "uids": set()}


def _charger():
    if _cache["evenements"] is not None:
        return
    DOSSIER.mkdir(parents=True, exist_ok=True)
    evenements = []
    if FICHIER_JOURNAL.exists():
        with FICHIER_JOURNAL.open(encoding="utf-8") as f:
            for ligne in f:
                ligne = ligne.strip()
                if not ligne:
                    continue
                try:
                    evenements.append(json.loads(ligne))
                except ValueError:
                    print("⚠️  Ligne illisible ignorée dans le journal.")
    meta = None
    if FICHIER_META.exists():
        try:
            meta = json.loads(FICHIER_META.read_text(encoding="utf-8"))
        except (ValueError, OSError):
            meta = None
    if not meta or not isinstance(meta.get("origine"), (int, float)):
        meta = {"origine": int(time.time() * 1000)}
        FICHIER_META.write_text(json.dumps(meta), encoding="utf-8")
    _cache["evenements"] = evenements
    _cache["meta"] = meta
    _cache["uids"] = {e.get("uid") for e in evenements if e.get("uid")}


def etat():
    with _verrou:
        _charger()
        return {"origine": _cache["meta"]["origine"], "total": len(_cache["evenements"])}


def lire(depuis=0, attente=0):
    """Actions numérotées au-delà de `depuis` (numéros à partir de 1).
    Avec `attente` (secondes), la réponse attend qu'une nouvelle action arrive."""
    with _nouveau:
        _charger()
        if attente > 0 and len(_cache["evenements"]) <= depuis:
            _nouveau.wait_for(lambda: len(_cache["evenements"]) > depuis, timeout=attente)
        ev = _cache["evenements"]
        return len(ev), ev[max(0, depuis):]


def ajouter(liste):
    """Ajoute des actions au journal ; une action déjà reçue (même uid) n'est pas doublée."""
    with _verrou:
        _charger()
        ev = _cache["evenements"]
        numeros = []
        nouvelles = []
        for e in liste:
            if not isinstance(e, dict):
                continue
            uid = e.get("uid")
            if uid and uid in _cache["uids"]:
                numeros.append(next((x["n"] for x in ev if x.get("uid") == uid), None))
                continue
            e = dict(e)
            e["n"] = len(ev) + 1
            e["recu"] = int(time.time() * 1000)
            ev.append(e)
            nouvelles.append(e)
            if uid:
                _cache["uids"].add(uid)
            numeros.append(e["n"])
        if nouvelles:
            with FICHIER_JOURNAL.open("a", encoding="utf-8") as f:
                for e in nouvelles:
                    f.write(json.dumps(e, ensure_ascii=False, separators=(",", ":")) + "\n")
            _nouveau.notify_all()
        return numeros, len(ev)


def reinitialiser():
    """Repart des données de la maquette ; l'ancien journal est gardé en sauvegarde."""
    with _verrou:
        DOSSIER.mkdir(parents=True, exist_ok=True)
        horodatage = time.strftime("%Y%m%d-%H%M%S")
        if FICHIER_JOURNAL.exists() or FICHIER_META.exists():
            sauvegarde = DOSSIER / f"sauvegarde-{horodatage}"
            sauvegarde.mkdir(parents=True, exist_ok=True)
            for f in (FICHIER_JOURNAL, FICHIER_META):
                if f.exists():
                    shutil.move(str(f), str(sauvegarde / f.name))
        _cache.update({"evenements": None, "meta": None, "uids": set()})
        _charger()
        return horodatage


# ── fichiers déposés ─────────────────────────────────────────
_ID = re.compile(r"^[A-Za-z0-9_-]{8,64}$")


def enregistrer_fichier(fid, contenu, nom, type_mime):
    if not _ID.match(fid or ""):
        raise ValueError("Identifiant de fichier invalide.")
    if len(contenu) > TAILLE_MAX_FICHIER:
        raise ValueError("Fichier trop volumineux (25 Mo maximum).")
    DOSSIER_FICHIERS.mkdir(parents=True, exist_ok=True)
    (DOSSIER_FICHIERS / fid).write_bytes(contenu)
    (DOSSIER_FICHIERS / (fid + ".json")).write_text(json.dumps({"nom": nom, "type": type_mime}, ensure_ascii=False), encoding="utf-8")
    return fid


def lire_fichier(fid):
    if not _ID.match(fid or ""):
        return None
    chemin = DOSSIER_FICHIERS / fid
    if not chemin.exists():
        return None
    meta = {"nom": fid, "type": "application/octet-stream"}
    try:
        meta.update(json.loads((DOSSIER_FICHIERS / (fid + ".json")).read_text(encoding="utf-8")))
    except (ValueError, OSError):
        pass
    return chemin.read_bytes(), meta["nom"], meta["type"]

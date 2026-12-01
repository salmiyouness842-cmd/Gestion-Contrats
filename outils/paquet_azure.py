# ============================================================
#  Contrathèque — préparation du déploiement sur Azure App Service
#  python outils/paquet_azure.py
#  Produit dans le dossier « azure/ » (à côté de l'application) :
#    - contratheque-app.zip  : le code à déployer sur la Web App (sans .env, sans .venv, sans données)
#    - donnees.zip           : les données actuelles (journal, fichiers déposés, réglages IA)
#                              à déposer UNE FOIS dans /home/donnees sur la Web App
#  Les chemins dans les zip utilisent « / » (Compress-Archive de Windows met des « \ »
#  que Linux ne comprend pas).
# ============================================================
import sys
import time
import zipfile
from pathlib import Path

APP = Path(__file__).resolve().parent.parent
SORTIE = APP / "azure"

EXCLUS_DOSSIERS = {".venv", "venv", "__pycache__", "donnees", "azure", "maquette", "outils", ".git", ".vscode"}
EXCLUS_FICHIERS = {".env", "Thumbs.db", "desktop.ini"}


def code():
    cible = SORTIE / "contratheque-app.zip"
    n = 0
    with zipfile.ZipFile(cible, "w", zipfile.ZIP_DEFLATED) as z:
        for f in sorted(APP.rglob("*")):
            rel = f.relative_to(APP)
            if not f.is_file() or any(p in EXCLUS_DOSSIERS for p in rel.parts[:-1]) or f.name in EXCLUS_FICHIERS \
                    or f.suffix in (".pyc", ".bat", ".log"):
                continue
            z.write(f, rel.as_posix())
            n += 1
    return cible, n


def donnees():
    sys.path.insert(0, str(APP / "serveur"))
    from chemins import DONNEES
    cible = SORTIE / "donnees.zip"
    n = 0
    with zipfile.ZipFile(cible, "w", zipfile.ZIP_DEFLATED) as z:
        for nom in ("journal.jsonl", "meta.json", "ia.json", "courriels.json"):
            if (DONNEES / nom).exists():
                z.write(DONNEES / nom, nom)
                n += 1
        for f in sorted((DONNEES / "fichiers").glob("*")):
            if f.is_file():
                z.write(f, "fichiers/" + f.name)
                n += 1
    return cible, n


if __name__ == "__main__":
    for _f in (sys.stdout, sys.stderr):
        try:
            _f.reconfigure(encoding="utf-8", errors="replace")
        except (AttributeError, ValueError):
            pass
    SORTIE.mkdir(exist_ok=True)
    c, n = code()
    print(f"✅ Code    : {c}  ({n} fichiers, {c.stat().st_size // 1024} Ko)")
    d, m = donnees()
    print(f"✅ Données : {d}  ({m} fichiers, {d.stat().st_size // 1024} Ko) — instantané du {time.strftime('%d/%m/%Y %H:%M')}")
    print("   Arrêtez le serveur local avant de faire l'instantané définitif des données.")

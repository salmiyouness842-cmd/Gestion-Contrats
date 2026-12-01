# ============================================================
#  Contrathèque — emplacement des données (journal, fichiers déposés, réglages IA, alertes)
#  Par défaut : serveur/donnees.
#  Sur Azure App Service : DOSSIER_DONNEES=/home/donnees (dossier permanent, gardé
#  entre les redémarrages et les redéploiements). Réglable aussi dans serveur/.env.
# ============================================================
import os
from pathlib import Path

from dotenv import load_dotenv

ICI = Path(__file__).resolve().parent
load_dotenv(ICI / ".env")

DONNEES = Path(os.getenv("DOSSIER_DONNEES", "").strip() or (ICI / "donnees")).resolve()

# Azure App Service définit toujours WEBSITE_SITE_NAME
SUR_AZURE = bool(os.getenv("WEBSITE_SITE_NAME"))

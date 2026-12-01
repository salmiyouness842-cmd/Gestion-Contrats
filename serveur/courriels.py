# ============================================================
#  Contrathèque — alertes d'échéance par e-mail
#  Configuration dans serveur/.env (sinon les alertes restent dans l'application) :
#    SMTP_HOTE=smtp.office365.com   SMTP_PORT=587
#    SMTP_UTILISATEUR=contratheque@domaines.co.ma   SMTP_MOT_DE_PASSE=…
#    SMTP_EXPEDITEUR=contratheque@domaines.co.ma    (facultatif)
#  Chaque alerte n'est envoyée qu'une fois à chaque personne (serveur/donnees/courriels.json).
# ============================================================
import json
import os
import smtplib
import ssl
import threading
import time
from email.message import EmailMessage
from pathlib import Path

from chemins import DONNEES

FICHIER = DONNEES / "courriels.json"
_verrou = threading.Lock()


def configure():
    return bool(os.getenv("SMTP_HOTE") and os.getenv("SMTP_UTILISATEUR"))


def _deja():
    try:
        return json.loads(FICHIER.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def envoyer_alertes(a, nom, alertes):
    """Envoie en un seul e-mail les alertes pas encore envoyées à cette adresse. Renvoie (nombre, raison)."""
    if not a or "@" not in a:
        return 0, "adresse e-mail inconnue"
    with _verrou:
        deja = _deja()
        vus = deja.get(a, {})
        nouvelles = [x for x in alertes if (x.get("ref", "") + "|" + x.get("t", "")) not in vus]
        if not nouvelles:
            return 0, "déjà envoyées"
        if not configure():
            return 0, "SMTP non configuré (serveur/.env)"
        msg = EmailMessage()
        msg["Subject"] = f"Contrathèque — {len(nouvelles)} alerte(s) d'échéance"
        msg["From"] = os.getenv("SMTP_EXPEDITEUR") or os.getenv("SMTP_UTILISATEUR")
        msg["To"] = a
        corps = [f"Bonjour {nom},", "", "Les contrats suivants arrivent à échéance :", ""]
        corps += [f"• {x.get('t', '')}\n  {x.get('d', '')}" for x in nouvelles]
        corps += ["", "Ouvrez la Contrathèque (Échéancier et alertes) pour décider : reconduire, renégocier ou résilier.",
                  "", "— Contrathèque · Direction Juridique & Assurances · Les Domaines Agricoles"]
        msg.set_content("\n".join(corps))
        port = int(os.getenv("SMTP_PORT", "587"))
        try:
            if port == 465:
                with smtplib.SMTP_SSL(os.getenv("SMTP_HOTE"), port, context=ssl.create_default_context(), timeout=30) as s:
                    s.login(os.getenv("SMTP_UTILISATEUR"), os.getenv("SMTP_MOT_DE_PASSE", ""))
                    s.send_message(msg)
            else:
                with smtplib.SMTP(os.getenv("SMTP_HOTE"), port, timeout=30) as s:
                    s.starttls(context=ssl.create_default_context())
                    s.login(os.getenv("SMTP_UTILISATEUR"), os.getenv("SMTP_MOT_DE_PASSE", ""))
                    s.send_message(msg)
        except Exception as e:
            return 0, f"envoi impossible : {type(e).__name__} : {e}"
        jour = time.strftime("%Y-%m-%d")
        for x in nouvelles:
            vus[x.get("ref", "") + "|" + x.get("t", "")] = jour
        deja[a] = vus
        FICHIER.parent.mkdir(parents=True, exist_ok=True)
        FICHIER.write_text(json.dumps(deja, ensure_ascii=False, indent=1), encoding="utf-8")
        return len(nouvelles), ""

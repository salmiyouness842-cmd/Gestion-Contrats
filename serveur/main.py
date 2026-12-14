# ============================================================
#  Contrathèque — serveur de l'application (copie exacte de la maquette)
#  - sert l'application (dossier parent : index.html = la maquette, pont/)
#  - garde le journal partagé des actions : tous les postes voient les mêmes contrats
#  - relaie les demandes d'IA vers Google Gemini : la clé reste sur le serveur (.env),
#    elle n'est jamais envoyée au navigateur
#  - repli automatique : si un modèle est saturé (503) ou a atteint son quota (429),
#    le modèle suivant de la liste est essayé
#
#  Lancement :   python main.py                   → http://localhost:8091 (ouvert automatiquement)
#                python main.py --console         → assistant Gemini en ligne de commande
#                python main.py --reinitialiser   → repartir des données de la maquette
# ============================================================
import json
import re
import os
import posixpath
import sys
import threading
import time
import webbrowser
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, quote, unquote, urlparse

from dotenv import load_dotenv

import courriels      # alertes d'échéance par e-mail (serveur/courriels.py)
import documents      # lecture des documents déposés (serveur/documents.py)
import fournisseurs   # fournisseurs d'IA (serveur/fournisseurs.py)
import regles         # règles de vérification par type de contrat (serveur/regles.py)
import journal        # journal partagé (serveur/journal.py)
import identite       # connexion avec les comptes Microsoft (serveur/identite.py)

# console Windows (cp1252) : on force l'UTF-8 pour les accents et les émojis
for _flux in (sys.stdout, sys.stderr):
    try:
        _flux.reconfigure(encoding="utf-8", errors="replace")
    except (AttributeError, ValueError):
        pass

ICI = Path(__file__).resolve().parent
APPLICATION = ICI.parent                      # dossier de l'application (index.html)

# ── 1. Configuration (.env) ──────────────────────────────────
load_dotenv(ICI / ".env")
API_KEY = os.getenv("GEMINI_API_KEY", "").strip()
from chemins import SUR_AZURE
# sur Azure App Service : écoute sur toutes les interfaces et sur le port fourni par Azure (PORT)
HOTE = os.getenv("HOTE", "0.0.0.0" if SUR_AZURE else "127.0.0.1")   # 0.0.0.0 pour ouvrir au réseau interne
PORT = int(os.getenv("PORT", "8000" if SUR_AZURE else "8091"))

# ── 2. Ordre de préférence des modèles (repli automatique) ───
# Modifiable dans .env : GEMINI_MODELES=gemini-3.8-flash,gemini-2.5-flash,…
PREFERRED_MODELS = [m.strip() for m in os.getenv("GEMINI_MODELES", ",".join([
    "gemini-3.6-flash",       # rapide et disponible ← priorité 1
    "gemini-3.5-flash",
    "gemini-2.5-flash",
    "gemini-3.8-flash",       # le plus récent, souvent saturé sur l'offre gratuite
    "gemini-3.5-flash-lite",
    "gemini-3.1-flash-lite",
    "gemini-2.5-flash-lite",
    "gemini-2.5-pro",         # quota gratuit plus faible ← dernier recours
])).split(",") if m.strip()]

PAUSE_SATURE = 600    # secondes pendant lesquelles un modèle saturé ou trop lent est sauté
DELAI_MODELE = int(os.getenv("GEMINI_DELAI_MODELE", "20"))   # secondes accordées à chaque modèle avant de passer au suivant
DELAI_LONG = int(os.getenv("GEMINI_DELAI_LONG", "120"))      # idem pour les réponses longues (analyse approfondie, écarts)
BUDGET_RAPIDE = int(os.getenv("GEMINI_BUDGET_RAPIDE", "28"))  # secondes au total pour générer un contrat, repli d'un modèle à l'autre compris
PAUSE_QUOTA = 600     # secondes pendant lesquelles un modèle hors quota est sauté
_indisponible = {}    # modèle → horodatage jusqu'auquel on le saute
_verrou = threading.Lock()

SYSTEM_PROMPT_DEFAUT = ("Tu es un assistant juridique professionnel. Tu réponds toujours en français, "
                        "de façon précise, claire et concise.")

_clients = {}


def client(cle=None):
    """Client Gemini (un par clé), créé à la première demande (l'application fonctionne aussi sans clé)."""
    cle = cle or API_KEY
    if not cle:
        raise RuntimeError("Clé API manquante : renseignez-la dans Administration → Assistant IA, ou GEMINI_API_KEY dans serveur/.env", [])
    if cle not in _clients:
        from google import genai
        from google.genai import types
        # une seule tentative par modèle : en cas d'échec on passe tout de suite au suivant
        _clients[cle] = genai.Client(api_key=cle, http_options=types.HttpOptions(
            timeout=180_000, retry_options=types.HttpRetryOptions(attempts=1)))
    return _clients[cle]


def demander_ia(prompt, system=SYSTEM_PROMPT_DEFAUT, schema=None, max_tokens=16000, temperature=0.3, cfg=None, pdf=None, delai=None, rapide=False):
    """Envoie la demande au fournisseur choisi par l'administrateur. Renvoie (texte, modele, essais).
    `pdf` : contenu d'un PDF à joindre tel quel (Gemini le lit directement, scans compris).
    `delai` : secondes accordées à chaque modèle (réponse longue), sinon DELAI_MODELE.
    `rapide` : génération d'un contrat — réflexion légère et réponse en moins de BUDGET_RAPIDE secondes, repli compris."""
    cfg = fournisseurs.lire() if cfg is None else cfg
    f = cfg.get("fournisseur") or "gemini"
    if f == "gemini":
        return ask_gemini(prompt, system, schema, max_tokens, temperature, cle=cfg.get("cle") or None, modele=cfg.get("modele") or None, pdf=pdf, delai=delai, rapide=rapide)
    if pdf:
        raise RuntimeError("Ce document n'a pas de texte lisible (PDF scanné ou photo) : seul Gemini sait le lire.", [])
    debut = time.time()
    texte, modele = fournisseurs.demander(cfg, prompt, system or SYSTEM_PROMPT_DEFAUT, schema, max_tokens, temperature)
    return texte, modele, [{"modele": modele, "ok": True, "secondes": round(time.time() - debut, 1)}]


# ── 3. Appel à Gemini avec repli automatique ─────────────────
def _respecte(texte, schema):
    """Vrai si la réponse est du JSON qui contient les champs obligatoires du schéma."""
    try:
        d = json.loads(texte)
    except ValueError:
        return False
    return isinstance(d, dict) and all(k in d for k in schema.get("required", []))


def ask_gemini(prompt, system=SYSTEM_PROMPT_DEFAUT, schema=None, max_tokens=16000, temperature=0.3, cle=None, modele=None, pdf=None, delai=None, rapide=False):
    """Envoie la demande au premier modèle disponible. Renvoie (texte, modele, essais)."""
    from google.genai import errors, types
    cl = client(cle)
    essais = []
    maintenant = time.time()
    modeles = ([modele] if modele else []) + [m for m in PREFERRED_MODELS if m != modele]
    with _verrou:
        ordre = [m for m in modeles if _indisponible.get(m, 0) <= maintenant]
        ordre += [m for m in modeles if m not in ordre]   # en dernier recours, on réessaie tout
    # délai par modèle : un modèle trop lent (offre gratuite surchargée) est abandonné au profit du suivant
    config = types.GenerateContentConfig(system_instruction=system, temperature=temperature, max_output_tokens=max_tokens,
                                         http_options=types.HttpOptions(timeout=(delai or DELAI_MODELE) * 1000))
    if schema:
        # sortie JSON garantie conforme au schéma (articles d'un contrat, analyse…)
        config.response_mime_type = "application/json"
        config.response_json_schema = schema
    fin = maintenant + BUDGET_RAPIDE if rapide else None
    for modele in ordre:
        debut = time.time()
        if rapide:
            # un temps total borné : chaque modèle n'a que ce qui reste du budget, et réfléchit peu
            reste = fin - debut
            if reste < 4:
                essais.append({"modele": modele, "erreur": "budget de temps épuisé"})
                break
            config.http_options = types.HttpOptions(timeout=int(min(delai or DELAI_MODELE, reste) * 1000))
            config.thinking_config = (types.ThinkingConfig(thinking_level="low")
                                      if modele.startswith("gemini-3") and "thinking_level" in types.ThinkingConfig.model_fields
                                      else types.ThinkingConfig(thinking_budget=1024))
        try:
            contenu = [types.Part.from_bytes(data=bytes(pdf), mime_type=getattr(pdf, "mime", "application/pdf")), prompt] if pdf else prompt
            r = cl.models.generate_content(model=modele, contents=contenu, config=config)
            texte = r.text or ""
            if not texte.strip():
                raison = getattr(r.candidates[0], "finish_reason", "?") if r.candidates else "aucune réponse"
                essais.append({"modele": modele, "erreur": f"réponse vide ({raison})"})
                continue
            if schema and not _respecte(texte, schema):
                essais.append({"modele": modele, "erreur": "réponse hors format (JSON attendu)"})
                continue
            essais.append({"modele": modele, "ok": True, "secondes": round(time.time() - debut, 1)})
            return texte, modele, essais
        except errors.APIError as e:
            code = getattr(e, "code", 0)
            with _verrou:
                if code == 429:
                    _indisponible[modele] = time.time() + PAUSE_QUOTA
                elif code in (500, 503, 504):
                    _indisponible[modele] = time.time() + PAUSE_SATURE
                elif code == 404:
                    _indisponible[modele] = time.time() + 86400
            essais.append({"modele": modele, "erreur": f"{code} {str(e)[:160]}"})
            if code in (400, 401, 403):     # demande ou clé invalide : inutile d'essayer les autres
                if code in (401, 403) or "API_KEY" in str(e) or "API key" in str(e):
                    raise RuntimeError("Clé API refusée par Google : la clé est invalide ou n'a pas accès à Gemini. Vérifiez-la dans Google AI Studio.", essais)
                break
        except Exception as e:              # réseau, délai dépassé…
            with _verrou:
                _indisponible[modele] = time.time() + PAUSE_SATURE
            essais.append({"modele": modele, "erreur": f"{type(e).__name__} : {str(e)[:160]}"})
    raise RuntimeError("Tous les modèles Gemini sont indisponibles pour le moment.", essais)


# ── 4. Serveur web ───────────────────────────────────────────
class Gestionnaire(SimpleHTTPRequestHandler):
    def guess_type(self, path):
        mime_type = super().guess_type(path)
        if mime_type == "text/html":
            return "text/html; charset=utf-8"
        return mime_type

    def _json(self, code, corps):
        data = json.dumps(corps, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def end_headers(self):
        # l'application est toujours rechargée à jour (pas de cache périmé)
        if not self.path.startswith("/api/"):
            self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def _corps(self, maximum):
        longueur = int(self.headers.get("Content-Length", 0))
        if longueur > maximum:
            raise ValueError(f"Envoi trop volumineux ({maximum // 1_000_000} Mo maximum).")
        return self.rfile.read(longueur) if longueur else b""

    # ── connexion Microsoft (Azure) : qui est là, membre du groupe, quel rôle ──
    ident = None     # personne connectée (None en mode démonstration)
    compte = None    # son compte dans la Contrathèque (rôle affecté par l'administrateur)

    def _page_refus(self, code, titre, texte):
        html = ("<!doctype html><meta charset='utf-8'><meta name='viewport' content='width=device-width'>"
                "<title>Contrathèque</title><body style='font-family:Segoe UI,Arial,sans-serif;background:#f6f5f2;color:#222;"
                "display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0'>"
                "<div style='max-width:520px;background:#fff;border:1px solid #ddd;border-radius:12px;padding:28px 32px'>"
                f"<h2 style='margin-top:0'>{titre}</h2><p style='line-height:1.5'>{texte}</p>"
                "<p><a href='/.auth/logout'>Se connecter avec un autre compte</a></p></div></body>").encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(html)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(html)

    def _garde(self, chemin):
        """True si la demande peut continuer ; sinon la réponse de refus est déjà envoyée."""
        if not identite.ACTIF:
            return True
        api = chemin.startswith("/api/")
        ident = identite.lire(self.headers)
        if not ident:
            if api:
                self._json(401, {"erreur": "Connexion Microsoft requise."})
            else:
                self._page_refus(401, "Connexion requise", "Connectez-vous avec votre compte Microsoft de l’entreprise. "
                                 "Si ce message reste affiché, l’authentification Microsoft n’est pas activée sur la Web App.")
            return False
        if not identite.dans_le_groupe(ident):
            print(f"⛔ Accès refusé (hors du groupe autorisé) : {ident['email']}")
            texte = (f"Le compte <b>{ident['email']}</b> n’est pas membre du groupe autorisé à utiliser la Contrathèque. "
                     "Demandez à l’administrateur de vous y ajouter.")
            if ident.get("surplus"):
                texte += " (Votre compte appartient à de nombreux groupes : l’administrateur doit configurer les groupes « affectés à l’application ».)"
            if api:
                self._json(403, {"erreur": "Vous n'êtes pas membre du groupe autorisé."})
            else:
                self._page_refus(403, "Accès refusé", texte)
            return False
        compte, nouveau = identite.compte_de(ident)
        if nouveau:   # première connexion (en attente de rôle) : l'Administration la voit tout de suite
            print(f"👤 Nouvelle connexion : {ident['email']} ({compte.get('role') or 'en attente de rôle'})")
            journal.ajouter([identite.evenement(identite.liste(), ident["email"])])
        self.ident, self.compte = ident, compte
        # en attente de rôle : la page s'affiche (avec un message), mais aucune donnée
        if api and not compte.get("role") and chemin not in ("/api/moi", "/api/etat"):
            self._json(403, {"erreur": "L'administrateur ne vous a pas encore affecté de rôle."})
            return False
        return True

    def _role(self):
        """Le rôle de la personne : celui de son compte Microsoft, sinon (démonstration) celui que déclare la page."""
        if self.compte is not None:
            return self.compte.get("role") or ""
        return self.headers.get("X-Role", "")

    def do_HEAD(self):
        if not self._garde(urlparse(self.path).path):
            return
        return super().do_HEAD()

    def do_GET(self):
        url = urlparse(self.path)
        if not self._garde(url.path):
            return
        if url.path == "/api/moi":
            if self.compte is None:
                return self._json(200, {"mode": "demonstration"})
            return self._json(200, identite.publique(self.ident, self.compte))
        if url.path == "/api/comptes":
            import droits
            if not droits.autorise(self._role(), "gerer_utilisateurs"):
                return self._json(403, {"erreur": "Réservé à l'administration."})
            return self._json(200, {"comptes": identite.liste(), "admins": sorted(identite.ADMINS)})
        if url.path == "/api/etat":
            return self._json(200, journal.etat())
        if url.path == "/api/base/etat":
            try:
                import base_sql   # base SQL Server (facultative : l'application fonctionne sans)
                return self._json(200, {"serveur": base_sql.SERVEUR, "base": base_sql.BASE, "tables": dict(base_sql.etat())})
            except Exception as e:
                return self._json(503, {"erreur": f"Base SQL Server indisponible : {type(e).__name__} : {e}"})
        if url.path == "/api/journal":
            q = parse_qs(url.query)
            try:
                depuis = int((q.get("depuis") or ["0"])[0])
                attente = min(25.0, max(0.0, float((q.get("attente") or ["0"])[0])))
            except ValueError:
                depuis, attente = 0, 0.0
            total, evenements = journal.lire(depuis, attente)
            return self._json(200, {"total": total, "evenements": evenements})
        if url.path.startswith("/api/fichiers/") and url.path.endswith("/apercu"):
            # aperçu d'un fichier déposé : PDF et images tels quels, Word converti en page lisible
            fid = url.path[len("/api/fichiers/"):-len("/apercu")]
            f = journal.lire_fichier(fid)
            if not f:
                corps = documents._page("Fichier introuvable", "<div class='note'>Le fichier n'est pas enregistré sur le serveur "
                                        "(il n'a peut-être pas fini d'arriver au moment du dépôt).</div>").encode("utf-8")
                self.send_response(404)
                self.send_header("Content-Type", "text/html; charset=utf-8")
                self.send_header("Content-Length", str(len(corps)))
                self.end_headers()
                self.wfile.write(corps)
                return
            contenu, nom, type_mime = f
            genre, donnees = documents.apercu(contenu, nom, type_mime)
            corps = donnees if isinstance(donnees, bytes) else donnees.encode("utf-8")
            ctype = "application/pdf" if genre == "pdf" else (type_mime or "image/png") if genre == "image" else "text/html; charset=utf-8"
            self.send_response(200)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(corps)))
            self.send_header("Content-Disposition", "inline; filename*=UTF-8''" + quote(nom))
            self.send_header("Cache-Control", "private, max-age=3600")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.end_headers()
            self.wfile.write(corps)
            return
        if url.path.startswith("/api/fichiers/") and url.path.endswith("/texte"):
            # texte complet d'un fichier déposé (contrat signé affiché à côté de la version validée)
            f = journal.lire_fichier(url.path[len("/api/fichiers/"):-len("/texte")])
            if not f:
                return self._json(404, {"erreur": "Fichier introuvable."})
            try:
                texte, joint = documents.lire(*f)
            except ValueError as e:
                return self._json(200, {"texte": "", "scan": False, "erreur": str(e)})
            return self._json(200, {"texte": texte or "", "scan": bool(joint) and not (texte or "").strip()})
        if url.path.startswith("/api/fichiers/"):
            f = journal.lire_fichier(url.path.split("/api/fichiers/", 1)[1])
            if not f:
                return self._json(404, {"erreur": "Fichier introuvable."})
            contenu, nom, type_mime = f
            self.send_response(200)
            self.send_header("Content-Type", type_mime)
            self.send_header("Content-Length", str(len(contenu)))
            self.send_header("Content-Disposition", "inline; filename*=UTF-8''" + quote(nom))
            self.send_header("Cache-Control", "private, max-age=31536000, immutable")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.end_headers()
            self.wfile.write(contenu)
            return
        if url.path == "/api/ia/statut":
            cfg = fournisseurs.public(fournisseurs.lire(), API_KEY)
            return self._json(200, dict(cfg, ok=cfg["cleDefinie"] or cfg["fournisseur"] == "local"))
        if url.path == "/api/ia/config":
            return self._json(200, fournisseurs.public(fournisseurs.lire(), API_KEY))
        # jamais de fichier du serveur (.env avec la clé), des outils ni de fichier caché
        chemin = posixpath.normpath(unquote(url.path)).replace("\\", "/").lower()
        segments = [s for s in chemin.split("/") if s]
        if (segments and segments[0] in ("serveur", "outils", "maquette")) or any(s.startswith(".") for s in segments):
            return self._json(404, {"erreur": "introuvable"})
        return super().do_GET()

    def do_POST(self):
        url = urlparse(self.path)
        if not self._garde(url.path):
            return
        if url.path == "/api/comptes":
            import droits
            if not droits.autorise(self._role(), "gerer_utilisateurs"):
                return self._json(403, {"erreur": "Seul un administrateur ou Mr.SOUSSI peut affecter les rôles."})
            try:
                d = json.loads(self._corps(2_000_000) or b"{}")
            except ValueError:
                return self._json(400, {"erreur": "Demande illisible."})
            comptes = identite.enregistrer(d.get("comptes"))
            qui = self.ident["email"] if self.ident else ""
            journal.ajouter([identite.evenement(comptes, qui)])
            print(f"👥 Rôles enregistrés par {qui or 'démonstration'} : {len(comptes)} compte(s)")
            return self._json(200, {"comptes": comptes})
        if url.path == "/api/journal":
            try:
                d = json.loads(self._corps(60_000_000) or b"{}")
                liste = d.get("evenements")
                if not isinstance(liste, list):
                    return self._json(400, {"erreur": "Liste d'actions attendue."})
                # contrôle des droits : une action réservée venant d'un autre rôle n'entre pas dans le journal
                import droits
                gardes, refuses = [], []
                for ev in liste:
                    ok, message = droits.verifier(ev, self.compte) if isinstance(ev, dict) else (True, None)
                    if ok:
                        gardes.append(ev)
                    else:
                        refuses.append({"uid": ev.get("uid"), "message": message})
                        print(f"⛔ {message} ({(ev.get('c') or {}).get('u') or ev.get('qui') or '?'}, rôle {(ev.get('c') or {}).get('r')})")
                numeros, total = journal.ajouter(gardes)
                return self._json(200, {"numeros": numeros, "total": total, "refuses": refuses})
            except ValueError as e:
                return self._json(413, {"erreur": str(e)})
        if url.path.startswith("/api/fichiers/"):
            try:
                contenu = self._corps(journal.TAILLE_MAX_FICHIER)
                fid = journal.enregistrer_fichier(url.path.split("/api/fichiers/", 1)[1], contenu,
                                                  unquote(self.headers.get("X-Nom", "fichier")),
                                                  self.headers.get("Content-Type", "application/octet-stream"))
                return self._json(200, {"id": fid})
            except ValueError as e:
                return self._json(413, {"erreur": str(e)})
        if url.path in ("/api/ia/config", "/api/ia/tester"):
            import droits
            if not droits.autorise(self._role(), "changer_ia"):
                return self._json(403, {"ok": False, "erreur": "Seul Mr.SOUSSI ou un administrateur peut changer l'IA."})
            try:
                d = json.loads(self._corps(100_000) or b"{}")
            except ValueError:
                return self._json(400, {"erreur": "Demande illisible."})
            actuel = fournisseurs.lire()
            f = str(d.get("fournisseur") or "gemini")
            cle = str(d.get("cle") or "").strip()
            if not cle or "•" in cle:   # clé masquée : on garde celle déjà enregistrée pour ce fournisseur
                cle = actuel.get("cle", "") if actuel.get("fournisseur", "gemini") == f else ""
            cfg = {"fournisseur": f, "modele": str(d.get("modele") or "").strip(), "cle": cle, "url": str(d.get("url") or "").strip()}
            if url.path == "/api/ia/config":
                fournisseurs.ecrire(cfg)
                print(f"⚙️  Fournisseur d'IA : {fournisseurs.NOMS.get(f, f)} · {cfg['modele'] or 'modèle par défaut'}")
                return self._json(200, fournisseurs.public(cfg, API_KEY))
            debut = time.time()
            try:
                texte, modele, _ = demander_ia("Réponds simplement : OK", max_tokens=400, temperature=0, cfg=cfg)
                return self._json(200, {"ok": True, "modele": modele, "secondes": round(time.time() - debut, 1), "texte": texte[:80]})
            except RuntimeError as e:
                return self._json(200, {"ok": False, "erreur": e.args[0]})
            except Exception as e:
                return self._json(200, {"ok": False, "erreur": f"{type(e).__name__} : {e}"})
        if url.path == "/api/ia/analyser":
            return self._analyser()
        if url.path == "/api/ia/approfondir":
            return self._approfondir()
        if url.path == "/api/ia/corriger":
            return self._corriger()
        if url.path == "/api/ia/conformite":
            return self._conformite()
        if url.path == "/api/contrat-corrige":
            return self._contrat_corrige()
        if url.path == "/api/ia/signature":
            return self._signature()
        if url.path == "/api/base/importer":
            return self._base_importer()
        if url.path == "/api/modeles/lire":
            return self._lire_modele()
        if url.path == "/api/courriel/alertes":
            try:
                d = json.loads(self._corps(500_000) or b"{}")
                n, raison = courriels.envoyer_alertes(str(d.get("a") or ""), str(d.get("nom") or ""), d.get("alertes") or [])
                if n:
                    print(f"📧 {n} alerte(s) d'échéance envoyée(s) à {d.get('a')}")
                return self._json(200, {"envoyes": n, "raison": raison})
            except ValueError:
                return self._json(400, {"erreur": "Demande illisible."})
        if url.path != "/api/ia/generer":
            return self._json(404, {"erreur": "inconnu"})
        try:
            longueur = int(self.headers.get("Content-Length", 0))
            if longueur > 4_000_000:
                return self._json(413, {"erreur": "Demande trop volumineuse (4 Mo maximum)."})
            d = json.loads(self.rfile.read(longueur) or b"{}")
            prompt = str(d.get("prompt", "")).strip()
            if not prompt:
                return self._json(400, {"erreur": "Le champ « prompt » est vide."})
            texte, modele, essais = demander_ia(prompt, system=d.get("system") or SYSTEM_PROMPT_DEFAUT,
                                               schema=d.get("schema"), max_tokens=int(d.get("max_tokens") or 16000),
                                               temperature=float(d.get("temperature") if d.get("temperature") is not None else 0.3),
                                               rapide=bool(d.get("rapide")))
            print(f"✅ {d.get('tache') or 'demande'} → {modele} ({essais[-1].get('secondes')} s, {len(essais)} essai(s))")
            return self._json(200, {"texte": texte, "modele": modele, "essais": essais})
        except RuntimeError as e:
            print(f"❌ {e.args[0]}")
            return self._json(503, {"erreur": e.args[0], "essais": e.args[1] if len(e.args) > 1 else []})
        except Exception as e:
            return self._json(500, {"erreur": f"{type(e).__name__} : {e}"})

    def _lire_modele(self):
        """Modèle Word déposé par Mr.SOUSSI : lu sur le serveur et découpé en articles.
        Le découpage suit les titres « Article n » du fichier ; sans titres reconnaissables, l'IA structure le texte."""
        try:
            d = json.loads(self._corps(100_000) or b"{}")
            f = journal.lire_fichier(str(d.get("fichier") or ""))
            if not f:
                return self._json(404, {"erreur": "Le fichier déposé est introuvable sur le serveur."})
            contenu, nom, type_mime = f
            texte, pdf = documents.lire(contenu, nom, type_mime)
            arts = documents.articles(texte) if texte else []
            methode, modele = "titres", ""
            if len(arts) < 2:
                prompt = ("MODÈLE DE CONTRAT « " + nom + " » déposé par la Direction Juridique.\n"
                          + ("\nTEXTE DU DOCUMENT :\n" + texte[:60000] if texte else "\n(le document est joint en PDF)")
                          + "\n\nTÂCHE : découpe ce modèle en articles, dans l'ordre du document, sans rien ajouter ni résumer. "
                            "Pour chaque article : t = son titre court (sans le mot « Article » ni son numéro) ; "
                            "x = son texte complet, tel quel. Laisse de côté la page de titre, les parties et les signatures.")
                schema = {"type": "object", "properties": {"articles": {"type": "array", "items": {"type": "object", "properties": {
                    "t": {"type": "string"}, "x": {"type": "string"}}, "required": ["t", "x"]}}}, "required": ["articles"]}
                texte_ia, modele, _ = demander_ia(prompt, schema=schema, max_tokens=16000, temperature=0.1, pdf=pdf)
                arts = [a for a in json.loads(texte_ia).get("articles", []) if str(a.get("t", "")).strip() and str(a.get("x", "")).strip()]
                methode = "ia"
            print(f"📄 Modèle « {nom} » lu : {len(arts)} articles ({methode}{' · ' + modele if modele else ''})")
            return self._json(200, {"nom": nom, "arts": arts, "methode": methode, "modele": modele, "caracteres": len(texte or "")})
        except ValueError as e:
            return self._json(400, {"erreur": str(e)})
        except RuntimeError as e:
            return self._json(503, {"erreur": e.args[0]})
        except Exception as e:
            return self._json(500, {"erreur": f"{type(e).__name__} : {e}"})

    def _analyser(self):
        """Contrat reçu d'un fournisseur : lu sur le serveur, comparé par l'IA aux clauses du modèle type."""
        try:
            d = json.loads(self._corps(4_000_000) or b"{}")
            f = journal.lire_fichier(str(d.get("fichier") or ""))
            if not f:
                return self._json(404, {"erreur": "Le document déposé est introuvable sur le serveur."})
            contenu, nom, type_mime = f
            texte, pdf = documents.lire(contenu, nom, type_mime)
            t = d.get("type") or {}
            clauses = d.get("clauses") or []
            prompt = ("CONTRAT REÇU D'UN TIERS : « " + nom + " »\n"
                      + ("\nTEXTE DU DOCUMENT :\n" + texte[:60000] if texte else "\n(le document est joint en PDF)") + "\n\n"
                      + "MODÈLE TYPE DE LA DIRECTION JURIDIQUE : « " + str(t.get("nom", "")) + " » (" + str(t.get("fam", "")) + ")\n"
                      + "\n".join("[" + str(c.get("t", "")) + " · " + str(c.get("v", "")) + "] " + str(c.get("x", "")) for c in clauses)
                      + "\n\nTÂCHE : compare le contrat reçu aux clauses du modèle type et relève les écarts. Pour chacun : "
                        "sujet = le titre EXACT de la clause du modèle concernée (ou un titre court si le modèle ne la prévoit pas) ; "
                        "grav = « cr » (écart critique : risque juridique ou financier, clause défavorable ou absente) ou « wa » (point d'attention) ; "
                        "tag = qualification en 2 à 5 mots ; recu = ce que dit le contrat reçu (citation courte ou résumé fidèle, « absent » si la clause manque) ; "
                        "std = ce que prévoit votre standard ; stdv = sa version entre crochets si indiquée ; "
                        "prop = la contre-rédaction proposée, texte complet de l'article à insérer. "
                        "Indique aussi le tiers (raison sociale) s'il figure dans le document. Relève TOUS les écarts, du plus grave au moins grave, sans en omettre ni les résumer. "
                        "Les champs prop sont du texte de contrat ; tag, std et les explications sont de l'analyse. "
                        "RÈGLE DE LANGUE (obligatoire) : détecte la langue du contrat reçu (langue = son code : fr, en, es, ar…). Tout TEXTE DE CONTRAT que tu rédiges (clauses corrigées, clauses ajoutées et leurs titres, contre-rédactions) est écrit dans LA MÊME LANGUE que le contrat reçu : en anglais si le contrat est en anglais, en français s'il est en français ; si une clause du modèle type est en français et que le contrat est en anglais, traduis-la fidèlement en anglais juridique. Toute ton ANALYSE (analyse globale, justifications, explications, qualifications) est TOUJOURS en français correct, avec ses accents. ")
            schema = {"type": "object", "properties": {
                "tiers": {"type": "string"},
                "ecarts": {"type": "array", "items": {"type": "object", "properties": {
                    "sujet": {"type": "string"}, "grav": {"type": "string", "enum": ["cr", "wa"]}, "tag": {"type": "string"},
                    "recu": {"type": "string"}, "std": {"type": "string"}, "stdv": {"type": "string"}, "prop": {"type": "string"}},
                    "required": ["sujet", "grav", "tag", "recu", "std", "prop"]}}},
                "required": ["ecarts"]}
            texte_ia, modele, _ = demander_ia(prompt, schema=schema, max_tokens=32000, temperature=0.2, pdf=pdf, delai=DELAI_LONG)
            r = json.loads(texte_ia)
            print(f"✅ Analyse du contrat reçu « {nom} » → {modele} ({len(r.get('ecarts', []))} écarts)")
            res = d.get("resultat") if isinstance(d.get("resultat"), dict) else {}
            enregistre = False
            if res.get("uid"):
                # même mise en forme que la page (pont/ia.js) : la page rechargée reçoit l'analyse comme toute action
                def esc(t):
                    return str("" if t is None else t).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
                ecarts = []
                for x in r.get("ecarts", []) or []:
                    if not isinstance(x, dict) or not str(x.get("sujet") or "").strip():
                        continue
                    ecarts.append({"sujet": str(x.get("sujet") or "").strip(), "grav": "cr" if x.get("grav") == "cr" else "wa",
                                   "tag": esc(x.get("tag") or ""), "recu": esc(x.get("recu") or ""), "std": esc(x.get("std") or ""),
                                   "stdv": esc(x.get("stdv") or "standard"), "prop": esc(x.get("prop") or ""), "ia": True})
                ev = {"uid": str(res["uid"])[:80], "t": int(time.time() * 1000), "k": "ia",
                      "c": res.get("c") if isinstance(res.get("c"), dict) else {}, "qui": str(res.get("qui") or ""),
                      "type": "analyse", "i": res.get("i"), "nom": str(res.get("nom") or nom), "tiers": r.get("tiers", "") or "",
                      "ecarts": ecarts, "modele": modele}
                try:
                    journal.ajouter([ev])
                    enregistre = True
                except Exception as e:
                    print(f"⚠️  Analyse non enregistrée : {e}")
            return self._json(200, {"tiers": r.get("tiers", ""), "ecarts": r.get("ecarts", []), "modele": modele, "lu": "texte" if texte else "pdf",
                                    "enregistre": enregistre})
        except ValueError as e:
            return self._json(400, {"erreur": str(e)})
        except RuntimeError as e:
            return self._json(503, {"erreur": e.args[0]})
        except Exception as e:
            return self._json(500, {"erreur": f"{type(e).__name__} : {e}"})

    def _approfondir(self):
        """« Lancer l'analyse » : analyse complète et approfondie du dossier (contexte, risques, clauses clés,
        points de vigilance), rendue avant les résultats du mode. Le document déposé (mode partenaire) est lu ici."""
        try:
            d = json.loads(self._corps(4_000_000) or b"{}")
            dossier = str(d.get("dossier") or "").strip()
            texte, pdf, nom = "", None, ""
            if d.get("fichier"):
                f = journal.lire_fichier(str(d.get("fichier")))
                if not f:
                    return self._json(404, {"erreur": "Le document déposé est introuvable sur le serveur."})
                contenu, nom, type_mime = f
                texte, pdf = documents.lire(contenu, nom, type_mime)
            if not dossier and not texte and not pdf:
                return self._json(400, {"erreur": "Rien à analyser."})
            prompt = (dossier
                      + (("\n\nCONTRAT REÇU DU PARTENAIRE : « " + nom + " »\n"
                          + ("TEXTE DU DOCUMENT :\n" + texte if texte else "(le document est joint en PDF)")) if nom else "")
                      + "\n\nTÂCHE : avant toute rédaction, produis une analyse juridique COMPLÈTE et APPROFONDIE de ce dossier, "
                        "en droit marocain, adressée au demandeur. Ne résume pas : développe chaque point en phrases complètes.\n"
                        "- contexte : l'opération, les parties et leurs rôles, l'objet, l'économie du contrat (montant, durée, sites), "
                        "ce que le dossier contient et ce qui manque (plusieurs paragraphes séparés par une ligne vide) ;\n"
                        "- risques : TOUS les risques juridiques, financiers et opérationnels identifiés ; pour chacun : titre, "
                        "niveau (« élevé », « moyen » ou « faible »), description détaillée, recommandation concrète ;\n"
                        "- clauses : TOUTES les clauses clés du contrat à surveiller ; pour chacune : titre, enjeu détaillé, recommandation de rédaction ;\n"
                        "- vigilance : TOUS les points de vigilance avant la signature (informations à confirmer, pièces à obtenir, délais, "
                        "obligations légales) ; pour chacun : titre et détail.\n"
                        "N'invente aucun fait, chiffre ou nom absent du dossier : signale ce qui manque. "
                        "Rédige dans un français correct, avec tous ses accents (é, è, à, ç…).")
            schema = {"type": "object", "properties": {
                "contexte": {"type": "string"},
                "risques": {"type": "array", "items": {"type": "object", "properties": {
                    "titre": {"type": "string"}, "niveau": {"type": "string", "enum": ["élevé", "moyen", "faible"]},
                    "description": {"type": "string"}, "recommandation": {"type": "string"}}, "required": ["titre", "niveau", "description"]}},
                "clauses": {"type": "array", "items": {"type": "object", "properties": {
                    "titre": {"type": "string"}, "enjeu": {"type": "string"}, "recommandation": {"type": "string"}}, "required": ["titre", "enjeu"]}},
                "vigilance": {"type": "array", "items": {"type": "object", "properties": {
                    "titre": {"type": "string"}, "detail": {"type": "string"}}, "required": ["titre", "detail"]}}},
                "required": ["contexte", "risques", "clauses", "vigilance"]}
            debut = time.time()
            texte_ia, modele, _ = demander_ia(prompt, system=str(d.get("system") or "") or SYSTEM_PROMPT_DEFAUT, schema=schema,
                                              max_tokens=32000, temperature=0.3, pdf=pdf, delai=DELAI_LONG)
            r = json.loads(texte_ia)
            print(f"✅ Analyse approfondie ({d.get('mode') or '?'}) → {modele} ({round(time.time() - debut, 1)} s)")
            return self._json(200, {"analyse": r, "modele": modele})
        except ValueError as e:
            return self._json(400, {"erreur": str(e)})
        except RuntimeError as e:
            return self._json(503, {"erreur": e.args[0]})
        except Exception as e:
            return self._json(500, {"erreur": f"{type(e).__name__} : {e}"})

    def _corriger(self):
        """Correcteur du mode « partenaire » : analyse globale puis clause par clause du contrat reçu,
        selon les règles du type de contrat ; une proposition et sa justification par clause, et les
        clauses manquantes. Le texte d'origine de chaque clause reste celui du document."""
        res = {}
        nom = ""

        def noter(type_, donnees):
            """le résultat (ou l'échec) entre dans le journal côté serveur : la page peut avoir été rechargée"""
            if not res.get("uid"):
                return
            ev = {"uid": str(res["uid"])[:80], "t": int(time.time() * 1000), "k": "ia",
                  "c": res.get("c") if isinstance(res.get("c"), dict) else {}, "qui": str(res.get("qui") or ""), "type": type_}
            ev.update(donnees)
            try:
                journal.ajouter([ev])
            except Exception as e:
                print(f"⚠️  Résultat de correction non enregistré : {e}")

        try:
            d = json.loads(self._corps(4_000_000) or b"{}")
            res = d.get("resultat") if isinstance(d.get("resultat"), dict) else {}
            nom = str(res.get("nom") or "")
            f = journal.lire_fichier(str(d.get("fichier") or ""))
            if not f:
                noter("correctionEchec", {"nom": nom, "erreur": "Le document déposé est introuvable sur le serveur."})
                return self._json(404, {"erreur": "Le document déposé est introuvable sur le serveur."})
            contenu, nom, type_mime = f
            texte, pdf = documents.lire(contenu, nom, type_mime)
            t = d.get("type") or {}
            cat, liste = regles.regles(t.get("fam"), t.get("nom"))
            decoupe = documents.articles(texte) if texte else []
            if len(decoupe) < 2:
                decoupe = []
            modele = "\n\n".join("« " + str(c.get("t", "")) + " »\n" + str(c.get("x", "")) for c in (d.get("clauses") or []))
            prompt = ("CONTRAT REÇU DU PARTENAIRE : « " + nom + " »\n"
                      + ("\n".join("[" + str(k) + "] " + a["t"] + "\n" + a["x"] for k, a in enumerate(decoupe)) if decoupe
                         else ("TEXTE DU DOCUMENT :\n" + texte if texte else "(le document est joint en PDF)"))
                      + "\n\nTYPE DE CONTRAT : « " + str(t.get("nom", "")) + " » (" + str(t.get("fam", "")) + ")"
                      + "\n\nRÈGLES DE VÉRIFICATION À APPLIQUER (code : règle) :\n" + "\n".join(c + " : " + r for c, r in liste)
                      + "\n\nMODÈLE TYPE DE LA DIRECTION JURIDIQUE (titres et textes) :\n" + (modele or "(aucun)")
                      + "\n\nTÂCHE : tu es le correcteur juridique des Domaines Agricoles. "
                        "1) global : analyse globale du contrat en un paragraphe (équilibre, principaux défauts, priorités de correction). "
                        "2) clauses : examine CHAQUE clause du contrat reçu, dans l'ordre, sans en omettre aucune"
                      + (" ; k = son numéro entre crochets ci-dessus" if decoupe else " ; titre = son titre, original = son texte complet, recopié tel quel")
                      + ". Pour chacune : modele = le titre EXACT de la clause du modèle type qui lui correspond (« » si aucune) ; "
                        "statut = « conforme » (rien à changer), « corriger » (non conforme à une règle ou défavorable) ou « reformuler » (fond acceptable, rédaction imprécise ou ambiguë) ; "
                        "regles = les codes des règles concernées ; proposition = pour « corriger » ou « reformuler », le texte COMPLET de la clause corrigée, prête à signer "
                        "(droit marocain, style juridique, sans note ni commentaire ; vide si conforme) ; "
                        "justification = une phrase courte qui explique la correction (ou pourquoi la clause est conforme). "
                        "3) manquantes : les clauses exigées par les règles et absentes du contrat ; pour chacune : titre, modele (titre du modèle type correspondant ou « »), "
                        "regle (code), proposition (texte complet à ajouter, en reprenant le modèle type s'il en a une) et justification courte. "
                        "N'invente aucun chiffre, nom ou date absent du contrat ou du modèle : laisse un blanc entre crochets. "
                        "RÈGLE DE LANGUE (obligatoire) : détecte la langue du contrat reçu (langue = son code : fr, en, es, ar…). Tout TEXTE DE CONTRAT que tu rédiges (clauses corrigées, clauses ajoutées et leurs titres, contre-rédactions) est écrit dans LA MÊME LANGUE que le contrat reçu : en anglais si le contrat est en anglais, en français s'il est en français ; si une clause du modèle type est en français et que le contrat est en anglais, traduis-la fidèlement en anglais juridique. Toute ton ANALYSE (analyse globale, justifications, explications, qualifications) est TOUJOURS en français correct, avec ses accents. ")
            item = {"modele": {"type": "string"}, "statut": {"type": "string", "enum": ["conforme", "corriger", "reformuler"]},
                    "regles": {"type": "array", "items": {"type": "string"}}, "proposition": {"type": "string"}, "justification": {"type": "string"}}
            if decoupe:
                item = dict(item, k={"type": "integer"})
                requis = ["k", "statut", "justification"]
            else:
                item = dict(item, titre={"type": "string"}, original={"type": "string"})
                requis = ["titre", "original", "statut", "justification"]
            schema = {"type": "object", "properties": {
                "global": {"type": "string"},
                "clauses": {"type": "array", "items": {"type": "object", "properties": item, "required": requis}},
                "manquantes": {"type": "array", "items": {"type": "object", "properties": {
                    "titre": {"type": "string"}, "modele": {"type": "string"}, "regle": {"type": "string"},
                    "proposition": {"type": "string"}, "justification": {"type": "string"}}, "required": ["titre", "proposition", "justification"]}}},
                "required": ["global", "clauses", "manquantes"]}
            schema["properties"]["langue"] = {"type": "string"}
            schema["required"].append("langue")
            debut = time.time()
            texte_ia, modele_ia, _ = demander_ia(prompt, system=str(d.get("system") or "") or SYSTEM_PROMPT_DEFAUT, schema=schema,
                                                 max_tokens=60000, temperature=0.2, pdf=pdf, delai=DELAI_LONG)
            r = json.loads(texte_ia)
            clauses = []
            for c in r.get("clauses", []):
                if decoupe:
                    k = c.get("k")
                    if not isinstance(k, int) or not 0 <= k < len(decoupe) or any(x.get("k") == k for x in clauses):
                        continue
                    c = dict(c, titre=decoupe[k]["t"], original=decoupe[k]["x"])
                if not str(c.get("original", "")).strip():
                    continue
                if c.get("statut") == "conforme":
                    c["proposition"] = ""
                clauses.append(c)
            if decoupe:   # une clause oubliée par l'IA reste dans le contrat, telle quelle, à relire
                vus = {c["k"] for c in clauses}
                for k, a in enumerate(decoupe):
                    if k not in vus:
                        clauses.append({"k": k, "titre": a["t"], "original": a["x"], "modele": "", "statut": "conforme", "regles": [],
                                        "proposition": "", "justification": "Clause non examinée par l'IA : à relire."})
                clauses.sort(key=lambda c: c["k"])
            print(f"✅ Correction du contrat « {nom} » ({cat or 'règles communes'}) → {modele_ia} ({round(time.time() - debut, 1)} s, "
                  f"{len(clauses)} clauses, {len(r.get('manquantes', []))} manquantes)")
            resultat = {"global": r.get("global", ""), "clauses": clauses, "manquantes": r.get("manquantes", []),
                        "categorie": cat, "regles": [{"code": c, "texte": t2} for c, t2 in liste], "modele": modele_ia,
                        "langue": str(r.get("langue") or "fr").strip().lower()[:5]}
            noter("correction", dict(resultat, nom=nom, fichier=str(d.get("fichier") or "")))
            return self._json(200, dict(resultat, enregistre=bool(res.get("uid"))))
        except ValueError as e:
            noter("correctionEchec", {"nom": nom, "erreur": str(e)})
            return self._json(400, {"erreur": str(e), "enregistre": bool(res.get("uid"))})
        except RuntimeError as e:
            noter("correctionEchec", {"nom": nom, "erreur": e.args[0]})
            return self._json(503, {"erreur": e.args[0], "enregistre": bool(res.get("uid"))})
        except Exception as e:
            noter("correctionEchec", {"nom": nom, "erreur": f"{type(e).__name__} : {e}"})
            return self._json(500, {"erreur": f"{type(e).__name__} : {e}", "enregistre": bool(res.get("uid"))})

    # ------------------------------------------------------------------
    #  Contrôle de conformité : le contrat signé et cacheté déposé est-il
    #  identique (sur le fond) à la version validée par Mr.SOUSSI ?
    #  Le résultat entre dans le journal côté serveur (événement 'ia'
    #  « conformite »), même si la page a été rechargée entre-temps.
    # ------------------------------------------------------------------
    RANG_CONF = {"montant": 0, "duree": 1, "responsabilite": 2, "penalite": 3, "taux": 4, "delai": 5, "date": 6,
                 "quantite": 7, "lieu": 8, "parties": 9, "tribunal": 10, "clause": 11, "annexe": 12, "autre": 13}

    REGLES_FOND = (
        "RÈGLE ABSOLUE : compare le FOND (le sens et le contenu de chaque clause et de chaque condition), JAMAIS la forme, "
        "et jamais caractère par caractère.\n"
        "MÉTHODE : 1) normalise d'abord les deux textes : retire la mise en forme, la page de garde, les en-têtes et pieds de page, "
        "les numéros de page, les paraphes et le bloc de signature ; uniformise espaces, majuscules et ponctuation. "
        "2) Fais correspondre les articles par leur CONTENU et leur titre, pas par leur numéro ni par la façon d'écrire le titre. "
        "3) Pour chaque différence, pose la question : « est-ce que cela change un droit, une obligation, un montant, un délai ou une condition ? » "
        "Si la réponse est non, NE LA SIGNALE PAS.\n"
        "CE QUI N'EST PAS UN CHANGEMENT (à ignorer complètement) : police, taille, couleurs, marges, alignement, retraits, sauts de ligne ou de page ; "
        "page de garde, en-tête, pied de page, numéros de page, paraphes, référence ou mention « exemplaire original » ; "
        "la façon d'écrire les titres d'articles (« Article 3 — Rémunération » = « ART. 3 | RÉMUNÉRATION ») et leur numérotation ; "
        "majuscules/minuscules, ponctuation, espaces, apostrophes, guillemets ; bloc de signature, « Lu et approuvé », « Fait à … le … », signatures, cachets ; "
        "petites erreurs de lecture d'un scan (OCR) qui ne changent pas le sens ; un paragraphe coupé en deux ou deux paragraphes réunis avec le même texte ; "
        "un mot remplacé par un synonyme exact sans effet juridique.\n"
        "CE QUI EST UN CHANGEMENT (à signaler dans changements) : montant, prix, taux, pourcentage, pénalité ; durée, délai, date, préavis ; "
        "quantité, tonnage, site, lieu ; changement de partie au contrat ou de ses obligations (qui paie, qui transporte, qui est responsable) ; "
        "une phrase dont le sens change même avec peu de mots (« s'engage à » devenu « n'est pas tenu de ») ; clause ajoutée, clause supprimée, "
        "phrase supprimée dans une clause ; tribunal compétent ou droit applicable.\n"
        "EN CAS DE DOUTE (par exemple une mention d'identification de la même partie absente ou ajoutée — ICE, RC, adresse —, un blanc [ … ] du modèle "
        "complété ou laissé vide, une formulation légèrement différente dont l'effet n'est pas sûr) : mets-la dans a_verifier avec une explication, "
        "PAS dans changements.\n")

    def _conformite(self):
        res, d = {}, {}

        def noter(donnees):
            if not res.get("uid"):
                return False
            ev = {"uid": str(res["uid"])[:80], "t": int(time.time() * 1000), "k": "ia",
                  "c": res.get("c") if isinstance(res.get("c"), dict) else {}, "qui": str(res.get("qui") or ""), "type": "conformite",
                  "ref": str(res.get("ref") or ""), "nom": str(res.get("nom") or "")}
            ev.update(donnees)
            try:
                journal.ajouter([ev])
                return True
            except Exception as e:
                print(f"⚠️  Contrôle de conformité non enregistré : {e}")
                return False

        def impossible(raison, code=200):
            ok = noter({"statut": "illisible", "raison": raison, "changements": [], "a_verifier": [], "resume": ""})
            print(f"⚠️  Conformité {res.get('ref', '')} : vérification impossible — {raison}")
            return self._json(code, {"statut": "illisible", "raison": raison, "enregistre": ok})

        def norm(t):
            t = str(t or "").lower().replace("’", "'").replace("«", "").replace("»", "").replace(" ", " ")
            return re.sub(r"[\W_]+", "", t)

        try:
            d = json.loads(self._corps(4_000_000) or b"{}")
            res = d.get("resultat") if isinstance(d.get("resultat"), dict) else {}
            valide = [a for a in (d.get("valide") or []) if isinstance(a, dict) and str(a.get("x") or a.get("t") or "").strip()]
            if not valide:
                return impossible("La version validée de ce contrat est introuvable dans l'application.")
            f = journal.lire_fichier(str(d.get("fichier") or ""))
            if not f:
                return impossible("Le fichier signé déposé est introuvable sur le serveur.")
            contenu, nom, type_mime = f
            try:
                texte, joint = documents.lire(contenu, nom, type_mime)
            except ValueError as e:
                return impossible(str(e))
            if not joint and len((texte or "").strip()) < 80:
                return impossible("Le fichier signé ne contient presque aucun texte lisible.")
            version = "\n\n".join("[" + str(k + 1) + "] " + str(a.get("t") or "") + "\n" + str(a.get("x") or "") for k, a in enumerate(valide))
            prompt = ("VERSION VALIDÉE PAR LE JURISTE (Mr.SOUSSI) — contrat « " + str(d.get("titre") or "") + " » :\n" + version
                      + "\n\nCONTRAT SIGNÉ ET CACHETÉ DÉPOSÉ (« " + nom + " ») :\n"
                      + (texte[:120000] if texte else "(le document est joint : c'est un scan ou une photo ; lis-en d'abord tout le texte, comme un OCR)")
                      + "\n\nTÂCHE : tu es le contrôleur juridique des Domaines Agricoles. Vérifie que le contrat signé contient exactement les mêmes "
                        "clauses et les mêmes conditions que la version validée.\n" + self.REGLES_FOND
                      + "lisible = false si tu ne peux pas lire le contrat signé de façon fiable (scan illisible, pages manquantes, autre document) ; "
                        "explique pourquoi dans raison. couverture = la part (0 à 100) des articles de la version validée retrouvés et lus dans le signé.\n"
                        "Pour chaque changement RÉEL : article = titre de l'article de la version validée (ou du signé pour une clause ajoutée) ; "
                        "nature = « modifie », « ajoute » ou « supprime » ; categorie ; importance = 1 (argent, durée, responsabilité, pénalité, parties), "
                        "2 (notable) ou 3 (mineur) ; texte_valide = le passage exact de la version validée (vide si ajoutée) ; "
                        "texte_signe = le passage correspondant du signé (vide si supprimée) ; explication = pourquoi c'est important, en une phrase simple.\n"
                        "a_verifier : les différences douteuses, même format (article, texte_valide, texte_signe, explication).\n"
                        "resume = une phrase qui résume le résultat. Si aucun changement réel : changements = [] et dis-le dans resume. "
                        "Rédige en français correct, avec les accents.")
            item = {"article": {"type": "string"}, "nature": {"type": "string", "enum": ["modifie", "ajoute", "supprime"]},
                    "categorie": {"type": "string", "enum": list(self.RANG_CONF.keys())},
                    "importance": {"type": "integer"}, "texte_valide": {"type": "string"}, "texte_signe": {"type": "string"},
                    "explication": {"type": "string"}}
            schema = {"type": "object", "properties": {
                "lisible": {"type": "boolean"}, "couverture": {"type": "integer"}, "raison": {"type": "string"}, "resume": {"type": "string"},
                "changements": {"type": "array", "items": {"type": "object", "properties": item, "required": ["article", "nature", "categorie", "importance", "explication"]}},
                "a_verifier": {"type": "array", "items": {"type": "object", "properties": {
                    "article": {"type": "string"}, "texte_valide": {"type": "string"}, "texte_signe": {"type": "string"}, "explication": {"type": "string"}},
                    "required": ["article", "explication"]}}},
                "required": ["lisible", "couverture", "changements", "a_verifier", "resume"]}
            if joint:
                schema["properties"]["transcription"] = {"type": "string"}
                prompt += ("\ntranscription = le texte COMPLET du contrat signé tel que tu l'as lu dans le scan, article par article, "
                           "sans les signatures ni les cachets (pour l'afficher à côté de la version validée).")
            debut = time.time()
            try:
                texte_ia, modele_ia, _ = demander_ia(prompt, system=SYSTEM_PROMPT_DEFAUT, schema=schema, max_tokens=32000,
                                                     temperature=0, pdf=joint, delai=DELAI_LONG)
                r = json.loads(texte_ia)
            except RuntimeError as e:
                return impossible("L'IA n'a pas pu analyser le fichier : " + str(e.args[0]))
            except (ValueError, TypeError) as e:
                return impossible("Réponse de l'IA illisible : " + str(e))
            ch, forme = [], 0
            for c in r.get("changements") or []:
                if not isinstance(c, dict):
                    continue
                tv, ts = str(c.get("texte_valide") or ""), str(c.get("texte_signe") or "")
                if tv and ts and norm(tv) == norm(ts):      # même texte une fois la forme retirée : pas un changement
                    forme += 1
                    continue
                cat = c.get("categorie") if c.get("categorie") in self.RANG_CONF else "autre"
                imp = c.get("importance") if c.get("importance") in (1, 2, 3) else 2
                ch.append({"article": str(c.get("article") or ""), "nature": c.get("nature") if c.get("nature") in ("modifie", "ajoute", "supprime") else "modifie",
                           "categorie": cat, "importance": imp, "texte_valide": tv, "texte_signe": ts, "explication": str(c.get("explication") or "")})
            ch.sort(key=lambda c: (0 if self.RANG_CONF[c["categorie"]] <= 2 else 1, c["importance"], self.RANG_CONF[c["categorie"]]))
            av = []
            for c in r.get("a_verifier") or []:
                if not isinstance(c, dict):
                    continue
                tv, ts = str(c.get("texte_valide") or ""), str(c.get("texte_signe") or "")
                if tv and ts and norm(tv) == norm(ts):
                    continue
                av.append({"article": str(c.get("article") or ""), "texte_valide": tv, "texte_signe": ts, "explication": str(c.get("explication") or "")})
            couverture = r.get("couverture") if isinstance(r.get("couverture"), int) else 0
            transcription = str(r.get("transcription") or "")[:80000] if joint else ""
            if not r.get("lisible") or couverture < 60:
                raison = str(r.get("raison") or "") or ("Seule une partie du contrat a pu être lue (" + str(couverture) + " % des articles retrouvés).")
                ok = noter({"statut": "illisible", "raison": raison, "changements": ch, "a_verifier": av, "resume": str(r.get("resume") or ""),
                            "couverture": couverture, "modele": modele_ia, "transcription": transcription})
                print(f"⚠️  Conformité {res.get('ref', '')} : illisible ({couverture} %) → {modele_ia} ({round(time.time() - debut, 1)} s)")
                return self._json(200, {"statut": "illisible", "raison": raison, "enregistre": ok})
            statut = "modifie" if ch else "conforme"
            resume = str(r.get("resume") or "")
            if statut == "conforme" and ch == [] and (r.get("changements") or []):
                resume = "Aucun changement réel : les différences relevées ne portent que sur la présentation."
            ok = noter({"statut": statut, "changements": ch, "a_verifier": av, "resume": resume, "couverture": couverture,
                        "modele": modele_ia, "transcription": transcription})
            print(f"✅ Conformité {res.get('ref', '')} : {statut} ({len(ch)} changement(s), {len(av)} à vérifier, {forme} de pure forme écartée(s), "
                  f"{couverture} % lu) → {modele_ia} ({round(time.time() - debut, 1)} s)")
            return self._json(200, {"statut": statut, "changements": ch, "a_verifier": av, "enregistre": ok})
        except Exception as e:
            return impossible(f"{type(e).__name__} : {e}", 500)

    # ------------------------------------------------------------------
    #  Signature et cachet : un contrat déposé comme « signé et cacheté »
    #  doit réellement en porter (vérifié AVANT de le classer).
    # ------------------------------------------------------------------
    def _signature(self):
        try:
            d = json.loads(self._corps(200_000) or b"{}")
            f = journal.lire_fichier(str(d.get("fichier") or ""))
            if not f:
                return self._json(404, {"statut": "indetermine", "detail": "Le fichier déposé est introuvable sur le serveur."})
            contenu, nom, type_mime = f
            schema = {"type": "object", "properties": {
                "lisible": {"type": "boolean"}, "signature": {"type": "boolean"}, "cachet": {"type": "boolean"},
                "detail": {"type": "string"}}, "required": ["lisible", "signature", "cachet", "detail"]}
            consigne = ("Tu vérifies qu'un contrat déposé comme « signé et cacheté » porte réellement une SIGNATURE MANUSCRITE (tracé à la main, "
                        "ou image d'une signature manuscrite) et un CACHET (tampon d'entreprise, rond ou rectangulaire, imprimé ou apposé), "
                        "en principe dans le bloc de signature en fin de contrat. Un nom tapé à la machine, une ligne « Signature : ____ » "
                        "ou la mention « Lu et approuvé » NE SONT PAS une signature ; un logo d'en-tête N'EST PAS un cachet. "
                        "lisible = false si le document est trop illisible pour en juger. signature / cachet = présents ou non. "
                        "detail = une phrase simple qui dit ce qui est présent et ce qui manque, pour quelle partie si c'est lisible "
                        "(par exemple « Signature des Domaines Agricoles présente, cachet du prestataire absent »).")
            n = (nom or "").lower()
            images = []
            if documents._zip(contenu, "word/document.xml") is not None:                 # Word : seules ses images peuvent être signature ou cachet
                import zipfile, io
                with zipfile.ZipFile(io.BytesIO(contenu)) as z:
                    for i in z.infolist():
                        if i.filename.startswith("word/media/") and i.file_size > 400:
                            ext = i.filename[i.filename.rfind("."):].lower()
                            mime = documents.IMAGES.get(ext)
                            if mime:
                                images.append((i.filename, z.read(i), mime))
                if not images:
                    return self._json(200, {"statut": "absent", "signature": False, "cachet": False,
                                            "detail": "Le fichier Word ne contient aucune image de signature ni de cachet."})
                sig = cach = False
                details = []
                for nomi, octets, mime in images[-6:]:
                    try:
                        t, _m, _ = demander_ia("Cette image est extraite d'un contrat Word (« " + nom + " »). " + consigne
                                               + " Juge uniquement cette image.", schema=schema, max_tokens=2000, temperature=0,
                                               pdf=documents.joint(octets, mime), delai=60)
                        r = json.loads(t)
                        sig = sig or bool(r.get("signature")); cach = cach or bool(r.get("cachet"))
                        if r.get("detail"):
                            details.append(str(r["detail"]))
                    except Exception as e:
                        details.append("image non analysée (" + type(e).__name__ + ")")
                manque = [x for x, ok in (("la signature", sig), ("le cachet", cach)) if not ok]
                statut = "present" if not manque else "absent"
                detail = ("Signature et cachet présents." if not manque else "Il manque " + " et ".join(manque) + ".") + (" " + " ".join(details[:3]) if details else "")
                print(f"✍️  Signature/cachet « {nom} » : {statut} ({len(images)} image(s))")
                return self._json(200, {"statut": statut, "signature": sig, "cachet": cach, "detail": detail})
            try:
                texte, joint = documents.lire(contenu, nom, type_mime)
            except ValueError as e:
                return self._json(200, {"statut": "indetermine", "detail": str(e)})
            if n.endswith(".pdf") or contenu[:4] == b"%PDF":
                joint = documents.joint(contenu, "application/pdf")             # le PDF entier : ses images (signatures, cachets) comptent
            if not joint:
                return self._json(200, {"statut": "absent", "signature": False, "cachet": False,
                                        "detail": "Ce fichier ne contient que du texte : il ne porte ni signature ni cachet."})
            t, _m, _ = demander_ia("Document : « " + nom + " ». " + consigne, schema=schema, max_tokens=2000, temperature=0, pdf=joint, delai=90)
            r = json.loads(t)
            if not r.get("lisible"):
                statut = "indetermine"
            else:
                statut = "present" if r.get("signature") and r.get("cachet") else "absent"
            print(f"✍️  Signature/cachet « {nom} » : {statut}")
            return self._json(200, {"statut": statut, "signature": bool(r.get("signature")), "cachet": bool(r.get("cachet")),
                                    "detail": str(r.get("detail") or "")})
        except RuntimeError as e:
            return self._json(200, {"statut": "indetermine", "detail": "L'IA n'a pas pu examiner le document : " + str(e.args[0])})
        except Exception as e:
            return self._json(200, {"statut": "indetermine", "detail": f"{type(e).__name__} : {e}"})

    def _contrat_corrige(self):
        """Contrat corrigé complet dans la présentation du contrat d'origine (Word du partenaire corrigé sur place)."""
        import uuid
        try:
            d = json.loads(self._corps(4_000_000) or b"{}")
            fid = str(d.get("fichier") or "")
            f = journal.lire_fichier(fid) if fid else None
            if not f and d.get("nom"):            # anciennes corrections : on retrouve le fichier par son nom (le plus récent)
                meilleurs = []
                for m in journal.DOSSIER_FICHIERS.glob("*.json"):
                    try:
                        if json.loads(m.read_text(encoding="utf-8")).get("nom") == d.get("nom"):
                            meilleurs.append((m.stat().st_mtime, m.stem))
                    except (ValueError, OSError):
                        pass
                if meilleurs:
                    fid = sorted(meilleurs)[-1][1]
                    f = journal.lire_fichier(fid)
            if not f:
                return self._json(404, {"erreur": "Le contrat d'origine du partenaire est introuvable sur le serveur."})
            contenu, nom, type_mime = f
            if documents._zip(contenu, "word/document.xml") is None:
                ext = nom[nom.rfind("."):].lower() if "." in nom else ""
                return self._json(200, {"format": False, "ext": ext, "nom": nom})
            octets, rapport = documents.corriger_docx(contenu, d.get("articles") or [], d.get("supprimes") or [])
            base = re.sub(r"\.docx?$", "", nom, flags=re.I)
            nid = "corr" + uuid.uuid4().hex[:24]
            nom_corr = base + " - corrigé.docx"
            journal.enregistrer_fichier(nid, octets, nom_corr, "application/vnd.openxmlformats-officedocument.wordprocessingml.document")
            print(f"📝 Contrat corrigé (même présentation) « {nom_corr} » : {len(rapport['remplacees'])} clause(s) corrigée(s), "
                  f"{len(rapport['ajoutees'])} ajoutée(s), {len(rapport['supprimees'])} supprimée(s), {len(rapport['introuvables'])} introuvable(s)")
            return self._json(200, {"format": True, "id": nid, "nom": nom_corr, "rapport": rapport})
        except Exception as e:
            return self._json(500, {"erreur": f"{type(e).__name__} : {e}"})

    def _base_importer(self):
        """L'état complet de l'application (exporté par pont/base.js) est rangé dans la base SQL Server."""
        try:
            import base_sql
            d = json.loads(self._corps(50_000_000) or b"{}")
            cfg = fournisseurs.public(fournisseurs.lire(), API_KEY)   # réglages de l'IA, sans la clé
            d["reglages"] = {"ia_fournisseur": cfg.get("fournisseur"), "ia_nom": cfg.get("nom"), "ia_modele": cfg.get("modele") or "automatique",
                             "ia_url": cfg.get("url") or "", "ia_cle_definie": "oui" if cfg.get("cleDefinie") else "non",
                             "export_le": d.get("exporteLe") or ""}
            debut = time.time()
            _, evenements = journal.lire(0)
            tables = base_sql.importer(d, journal.DOSSIER_FICHIERS, evenements)
            print(f"🗄️  État de l'application rangé dans la base {base_sql.BASE} ({round(time.time() - debut, 1)} s) : "
                  + ", ".join(f"{t} {n}" for t, n in tables.items() if n))
            return self._json(200, {"ok": True, "tables": tables})
        except ValueError as e:
            return self._json(400, {"erreur": str(e)})
        except Exception as e:
            return self._json(500, {"erreur": f"{type(e).__name__} : {e}"})

    def log_message(self, fmt, *args):
        ligne = str(args[0] if args else "")
        # la vérification des nouvelles actions (toutes les 1,5 s) reste silencieuse
        if "/api/" in ligne and "/api/journal?depuis" not in ligne and "/api/fichiers/" not in ligne:
            sys.stderr.write("[contratheque] " + fmt % args + "\n")


class Serveur(ThreadingHTTPServer):
    # Sous Windows, SO_REUSEADDR laisserait ouvrir un port déjà pris par un autre logiciel :
    # le navigateur tomberait alors sur cet autre logiciel.
    allow_reuse_address = sys.platform != "win32"

    def handle_error(self, request, client_address):
        # un onglet fermé ou rechargé pendant l'attente des nouveaux gestes : rien d'anormal
        if isinstance(sys.exc_info()[1], (ConnectionAbortedError, ConnectionResetError, BrokenPipeError)):
            return
        super().handle_error(request, client_address)


def preparer_base():
    """Sur Azure : crée les tables manquantes d'Azure SQL au démarrage (sans rien effacer).
    Réessaie toutes les 5 minutes tant que la Web App n'a pas reçu l'accès à la base."""
    def essai():
        while True:
            try:
                import base_sql
                base_sql.creer()
                print("🗄️  Base Azure SQL prête : " + ", ".join(f"{n} {c}" for n, c in base_sql.etat()[:6]) + "…")
                return
            except Exception as e:
                print(f"⚠️  Base Azure SQL pas encore accessible ({type(e).__name__}: {str(e)[:200]}) — nouvel essai dans 5 min")
                time.sleep(300)
    threading.Thread(target=essai, daemon=True).start()


def lancer_serveur():
    serveur = None
    if SUR_AZURE and os.getenv("SQL_SERVEUR"):
        preparer_base()
    # sur Azure, le port est imposé : pas d'essai d'un autre port
    for port in ([PORT] if SUR_AZURE else range(PORT, PORT + 20)):          # port occupé → on essaie le suivant
        try:
            serveur = Serveur((HOTE, port), partial(Gestionnaire, directory=str(APPLICATION)))
            break
        except OSError:
            print(f"⚠️  Port {port} déjà utilisé par un autre logiciel, essai du port {port + 1}…")
    if not serveur:
        raise SystemExit(f"❌ Aucun port libre entre {PORT} et {PORT + 19}. Choisissez-en un autre avec PORT=… dans serveur/.env")
    port = serveur.server_address[1]
    url = f"http://localhost:{port}"
    e = journal.etat()
    print("=" * 60)
    print("   📚 CONTRATHÈQUE — copie exacte de la maquette")
    print("=" * 60)
    print(f"   Application : {url}")
    print(f"   Données     : {e['total']} action(s) enregistrée(s) dans serveur/donnees/")
    print(f"   IA          : {'Google Gemini — ' + ', '.join(PREFERRED_MODELS[:3]) + '…' if API_KEY else 'désactivée (GEMINI_API_KEY absente de serveur/.env)'}")
    print("   Arrêt       : Ctrl+C\n")
    if "--sans-navigateur" not in sys.argv and not SUR_AZURE:
        threading.Timer(1.0, lambda: webbrowser.open(url)).start()   # ouvre l'application automatiquement
    try:
        serveur.serve_forever()
    except KeyboardInterrupt:
        print("\n👋 Serveur arrêté.")


# ── 5. Mode console (assistant en ligne de commande) ─────────
def console():
    print("=" * 50)
    print("       🤖 ASSISTANT GEMINI AI - PRÊT !")
    print("=" * 50)
    print("Tapez 'quitter' pour arrêter.\n")
    while True:
        question = input("👤 Vous : ").strip()
        if question.lower() in ["quitter", "exit", "quit", "q"]:
            print("👋 Au revoir !")
            break
        if not question:
            print("⚠️  Veuillez entrer un message.\n")
            continue
        try:
            texte, modele, essais = demander_ia(question, temperature=0.7, max_tokens=2048)
            for e in essais[:-1]:
                print(f"❌ Échec sur {e['modele']} : {e['erreur']}")
            print(f"✅ Réponse obtenue avec : {modele}\n\n🤖 Gemini : {texte}")
        except RuntimeError as e:
            print(f"❌ {e.args[0]}")
        print("-" * 50 + "\n")


if __name__ == "__main__":
    if "--reinitialiser" in sys.argv:
        h = journal.reinitialiser()
        print(f"✅ Données remises à l'état de la maquette (ancien journal sauvegardé : serveur/donnees/sauvegarde-{h}).")
    elif "--console" in sys.argv:
        console()
    else:
        lancer_serveur()

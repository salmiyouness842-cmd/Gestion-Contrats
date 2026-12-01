# ============================================================
#  Contrathèque — fournisseurs d'IA
#  Le fournisseur, le modèle et la clé sont choisis par l'administrateur
#  (Administration → « Assistant IA — fournisseur et clé API ») et valent
#  pour tous les utilisateurs. Ils sont gardés dans serveur/donnees/ia.json ;
#  la clé n'est jamais renvoyée au navigateur (seule sa fin est affichée).
#  Par défaut : Google Gemini avec la clé de serveur/.env.
# ============================================================
import json
import re
import threading
import urllib.error
import urllib.request
from pathlib import Path

from chemins import DONNEES

FICHIER = DONNEES / "ia.json"
_verrou = threading.Lock()

URLS = {
    "anthropic": "https://api.anthropic.com/v1/messages",
    "openai": "https://api.openai.com/v1/chat/completions",
    "mistral": "https://api.mistral.ai/v1/chat/completions",
    "local": "http://localhost:11434/api/chat",
}
NOMS = {"anthropic": "Claude (Anthropic)", "openai": "OpenAI", "gemini": "Gemini (Google)", "mistral": "Mistral AI",
        "azure": "Azure OpenAI (Microsoft 365)", "local": "Serveur interne (Ollama, données sur site)"}


def lire():
    with _verrou:
        try:
            return json.loads(FICHIER.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return {}


def ecrire(cfg):
    with _verrou:
        FICHIER.parent.mkdir(parents=True, exist_ok=True)
        FICHIER.write_text(json.dumps(cfg, ensure_ascii=False, indent=1), encoding="utf-8")


def masquer(cle):
    cle = cle or ""
    return (cle[:4] + "•" * 20 + cle[-4:]) if len(cle) > 10 else ("•" * len(cle))


def public(cfg, cle_defaut):
    """Ce que le navigateur peut voir de la configuration."""
    f = cfg.get("fournisseur") or "gemini"
    cle = cfg.get("cle") or (cle_defaut if f == "gemini" else "")
    return {"fournisseur": f, "nom": NOMS.get(f, f), "modele": cfg.get("modele") or "", "url": cfg.get("url") or "",
            "cle": masquer(cle), "cleDefinie": bool(cle)}


def _post(url, corps, entetes, delai=120):
    req = urllib.request.Request(url, data=json.dumps(corps).encode("utf-8"),
                                 headers=dict({"Content-Type": "application/json"}, **entetes), method="POST")
    try:
        with urllib.request.urlopen(req, timeout=delai) as r:
            return json.loads(r.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        detail = e.read().decode("utf-8", "replace")[:300]
        raise RuntimeError(f"{e.code} — {detail}", [])
    except urllib.error.URLError as e:
        raise RuntimeError(f"Service injoignable : {e.reason}", [])


def _consigne_json(prompt, schema):
    if not schema:
        return prompt
    return (prompt + "\n\nRéponds UNIQUEMENT par un objet JSON valide, sans texte autour, conforme à ce schéma JSON :\n"
            + json.dumps(schema, ensure_ascii=False))


def _extraire_json(texte):
    m = re.search(r"\{[\s\S]*\}", texte or "")
    return m.group(0) if m else texte


def demander(cfg, prompt, system, schema, max_tokens, temperature):
    """Appel à un fournisseur autre que Gemini (Gemini est géré dans main.py). Renvoie (texte, modele)."""
    f = cfg.get("fournisseur")
    cle = cfg.get("cle") or ""
    modele = cfg.get("modele") or ""
    url = cfg.get("url") or URLS.get(f, "")
    texte_utilisateur = _consigne_json(prompt, schema)
    if f == "anthropic":
        d = _post(url, {"model": modele, "max_tokens": min(int(max_tokens), 16000), "temperature": temperature, "system": system,
                        "messages": [{"role": "user", "content": texte_utilisateur}]},
                  {"x-api-key": cle, "anthropic-version": "2023-06-01"})
        texte = "".join(b.get("text", "") for b in d.get("content", []) if b.get("type") == "text")
    elif f in ("openai", "mistral", "azure"):
        corps = {"messages": [{"role": "system", "content": system}, {"role": "user", "content": texte_utilisateur}],
                 "temperature": temperature, "max_tokens": min(int(max_tokens), 16000)}
        if schema:
            corps["response_format"] = {"type": "json_object"}
        if f == "azure":
            if "/chat/completions" not in url:
                url = url.rstrip("/") + "/" + modele + "/chat/completions?api-version=2024-06-01"
            entetes = {"api-key": cle}
        else:
            corps["model"] = modele
            entetes = {"Authorization": "Bearer " + cle}
        d = _post(url, corps, entetes)
        texte = ((d.get("choices") or [{}])[0].get("message") or {}).get("content", "")
    elif f == "local":
        corps = {"model": modele, "stream": False, "messages": [{"role": "system", "content": system}, {"role": "user", "content": texte_utilisateur}],
                 "options": {"temperature": temperature}}
        if schema:
            corps["format"] = "json"
        d = _post(url, corps, {}, delai=300)
        texte = (d.get("message") or {}).get("content", "")
    else:
        raise RuntimeError(f"Fournisseur inconnu : {f}", [])
    if not (texte or "").strip():
        raise RuntimeError("Réponse vide du fournisseur d'IA.", [])
    return (_extraire_json(texte) if schema else texte), modele

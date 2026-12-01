# ============================================================
#  Contrathèque — lecture du texte des documents déposés
#  .docx : lu directement (archive Word) · .pdf : avec pypdf s'il est installé ;
#  un PDF scanné (sans texte) est confié tel quel à Gemini, qui sait le lire.
# ============================================================
import html
import io
import re
import zipfile


def texte_docx(contenu):
    with zipfile.ZipFile(io.BytesIO(contenu)) as z:
        xml = z.read("word/document.xml").decode("utf-8", "replace")
    xml = re.sub(r"</w:p>", "\n", xml)
    xml = re.sub(r"<w:tab/>", "\t", xml)
    xml = re.sub(r"<w:br[^>]*/>", "\n", xml)
    texte = html.unescape(re.sub(r"<[^>]+>", "", xml))
    return re.sub(r"\n{3,}", "\n\n", texte).strip()


def texte_pdf(contenu):
    try:
        from pypdf import PdfReader
    except ImportError:
        return ""
    try:
        lecteur = PdfReader(io.BytesIO(contenu))
        return "\n".join((p.extract_text() or "") for p in lecteur.pages).strip()
    except Exception:
        return ""


_TITRE_ARTICLE = re.compile(r"^\s*(?:article|art\.?)\s*(\d{1,2}|premier|1er|[ivxl]{1,5})\b\s*[.:\-–—)]?\s*(.*?)\s*$", re.I)
_TITRE_NUMERO = re.compile(r"^\s*(\d{1,2})\s*[.\-–—)]\s+([A-ZÀ-Ý][^\n]{2,80})$")


def articles(texte):
    """Découpe le texte d'un modèle Word en articles [{t: titre, x: texte}].
    Reconnaît « Article 1 — Objet », « ARTICLE PREMIER : … », « Art. 2 », et à défaut des titres numérotés « 1. Objet »."""
    lignes = [l.rstrip() for l in (texte or "").split("\n")]
    if any(_TITRE_ARTICLE.match(l) for l in lignes):
        motif = _TITRE_ARTICLE
    elif sum(1 for l in lignes if _TITRE_NUMERO.match(l)) >= 3:
        motif = _TITRE_NUMERO
    else:
        return []
    out, cur = [], None
    for l in lignes:
        m = motif.match(l)
        if m:
            if cur:
                out.append(cur)
            cur = {"t": (m.group(2) or "").strip(" .:-–—"), "x": []}
            continue
        if cur is None:
            continue
        s = l.strip()
        if not s:
            continue
        if not cur["t"] and not cur["x"] and len(s) < 90:   # « Article 3 » seul, puis son titre sur la ligne suivante
            cur["t"] = s
            continue
        cur["x"].append(s)
    if cur:
        out.append(cur)
    resultat = []
    for k, a in enumerate(out, 1):
        x = "\n".join(a["x"]).strip()
        if not x and not a["t"]:
            continue
        resultat.append({"t": a["t"] or ("Article " + str(k)), "x": x})
    return resultat


class Joint(bytes):
    """Document confié tel quel à Gemini (PDF scanné, photo, image) : garde son type."""
    mime = "application/pdf"


def joint(contenu, mime):
    j = Joint(contenu)
    j.mime = mime
    return j


def _zip(contenu, membre):
    try:
        with zipfile.ZipFile(io.BytesIO(contenu)) as z:
            return z.read(membre).decode("utf-8", "replace") if membre in z.namelist() else None
    except zipfile.BadZipFile:
        return None


def texte_odt(contenu):
    xml = _zip(contenu, "content.xml") or ""
    xml = re.sub(r"</text:(?:p|h)>", "\n", xml)
    xml = re.sub(r"<text:tab/>", "\t", xml)
    xml = re.sub(r"<text:line-break/>", "\n", xml)
    texte = html.unescape(re.sub(r"<[^>]+>", "", xml))
    return re.sub(r"\n{3,}", "\n\n", texte).strip()


_RTF_IGNORES = {"fonttbl", "colortbl", "stylesheet", "info", "pict", "header", "footer", "headerl", "headerr", "footerl",
                "footerr", "listtable", "listoverridetable", "rsidtbl", "generator", "xmlnstbl", "themedata",
                "colorschememapping", "datastore", "latentstyles", "object", "fldinst", "filetbl", "revtbl"}


def texte_rtf(contenu):
    s = contenu.decode("latin-1")
    sortie, pile, ignore, i = [], [], False, 0
    while i < len(s):
        c = s[i]
        if c == "{":
            pile.append(ignore); i += 1
        elif c == "}":
            ignore = pile.pop() if pile else False; i += 1
        elif c == "\\":
            m = re.match(r"\\([a-zA-Z]+)(-?\d+)? ?|\\'([0-9a-fA-F]{2})|\\(.)", s[i:])
            if not m:
                i += 1; continue
            mot, arg, hexa, sym = m.groups()
            i += m.end()
            if hexa:
                if not ignore: sortie.append(bytes([int(hexa, 16)]).decode("cp1252", "replace"))
            elif sym:
                if sym == "*": ignore = True
                elif not ignore and sym in "\\{}": sortie.append(sym)
                elif not ignore and sym == "~": sortie.append(" ")
            elif mot in _RTF_IGNORES:
                ignore = True
            elif not ignore:
                if mot in ("par", "line", "sect", "page", "row"): sortie.append("\n")
                elif mot in ("tab", "cell"): sortie.append("\t")
                elif mot == "u" and arg:
                    sortie.append(chr(int(arg) % 65536))
                    if i < len(s) and s[i] == "?": i += 1
        else:
            if not ignore and c not in "\r\n": sortie.append(c)
            i += 1
    return re.sub(r"\n{3,}", "\n\n", "".join(sortie)).strip()


def texte_doc(contenu):
    """Ancien Word (.doc, format binaire) : le texte y est en clair, en UTF-16 ou en 8 bits ; on le récupère tel quel."""
    # un même fichier mêle souvent les deux encodages : les morceaux sont repris dans l'ordre du fichier
    def lisible(m):
        return (sum(ch.isalnum() or ch.isspace() or ch in ".,;:'’()-–—«»%/…&\"°+*=_[]!?" for ch in m) > 0.9 * len(m)
                and sum("a" <= ch.lower() <= "z" for ch in m) > 0.4 * len(m))
    morceaux = [(x.start(), x.group().decode("utf-16le", "replace")) for x in re.finditer(
        rb"(?:[\x09\x0a\x0d\x20-\x7e\xa0-\xff]\x00|[\x10-\x3a]\x20|[\x52\x53\x60\x61\x78\x7d\x7e\x92]\x01){12,}", contenu)]
    morceaux += [(x.start(), x.group().decode("cp1252", "replace")) for x in re.finditer(rb"[\x20-\x7e\x80-\xff\r\t\n]{20,}", contenu)]
    texte = "\n".join(m for _, m in sorted(morceaux) if lisible(m)).replace("\r", "\n").replace("\x07", "\t")
    # après le texte viennent les noms de styles et les propriétés du fichier : on s'arrête là
    texte = re.split(r"\n\s*(?:Police par défaut|Default Paragraph Font)\s*\n", texte)[0]
    return re.sub(r"\n{3,}", "\n\n", texte).strip()


def _en_texte(contenu):
    """Le contenu lu comme du texte, s'il en est (sinon None)."""
    for enc in ("utf-8-sig", "cp1252"):
        try:
            t = contenu.decode(enc)
        except UnicodeDecodeError:
            continue
        if t and sum(ch.isprintable() or ch in "\r\n\t" for ch in t[:20000]) > 0.95 * len(t[:20000]):
            return t
    return None


IMAGES = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".jfif": "image/jpeg", ".webp": "image/webp",
          ".heic": "image/heic", ".heif": "image/heif"}


def lire(contenu, nom, type_mime):
    """Renvoie (texte, joint) : le texte du document, ou le document à confier tel quel à Gemini
    (PDF scanné, photo) quand il n'a pas de texte lisible. Tout format courant est accepté."""
    n = (nom or "").lower()
    ext = n[n.rfind("."):] if "." in n else ""
    mime = (type_mime or "").lower()
    if _zip(contenu, "word/document.xml") is not None:            # .docx, .docm, .dotx…
        return texte_docx(contenu), None
    if _zip(contenu, "content.xml") is not None:                  # .odt, .ott (LibreOffice / OpenOffice)
        return texte_odt(contenu), None
    if ext == ".pdf" or mime == "application/pdf" or contenu[:4] == b"%PDF":
        t = texte_pdf(contenu)
        return (t, None) if len(t) > 200 else ("", joint(contenu, "application/pdf"))
    if contenu[:5] == b"{\\rtf" or ext == ".rtf":
        return texte_rtf(contenu), None
    if contenu[:8] == b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1":        # ancien Word .doc / .dot
        t = texte_doc(contenu)
        if len(t) < 50:
            raise ValueError("Ce fichier Word ancien (.doc) ne laisse pas lire son texte : ouvrez-le dans Word et enregistrez-le en .docx ou en PDF.")
        return t, None
    if ext in IMAGES or mime in IMAGES.values():
        return "", joint(contenu, IMAGES.get(ext) or mime)
    if mime.startswith("image/"):
        raise ValueError("Image dans un format non lu (" + (ext or mime) + ") : enregistrez-la en JPG, PNG ou PDF.")
    t = _en_texte(contenu)
    if t is not None:
        if ext in (".html", ".htm", ".xml", ".xhtml") or "<html" in t[:2000].lower():
            t = re.sub(r"<(script|style)[^>]*>.*?</\1>", "", t, flags=re.S | re.I)
            t = re.sub(r"<br\s*/?>|</(?:p|div|h\d|li|tr)>", "\n", t, flags=re.I)
            t = html.unescape(re.sub(r"<[^>]+>", "", t))
        return re.sub(r"\n{3,}", "\n\n", t).strip(), None
    raise ValueError("Format non lu (" + (ext or mime or "inconnu") + ") : déposez le contrat en Word, PDF, ODT, RTF, texte ou image.")


# ------------------------------------------------------------------
#  Aperçu lisible d'un document Word (.docx) : texte, titres, tableaux
#  et images (signatures, cachets) — affiché dans l'application.
# ------------------------------------------------------------------
_W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
_A = "{http://schemas.openxmlformats.org/drawingml/2006/main}"
_R = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"
_V = "{urn:schemas-microsoft-com:vml}"


def _page(titre, corps):
    return ("<!doctype html><html lang='fr'><head><meta charset='utf-8'><title>" + html.escape(titre) + "</title><style>"
            "body{margin:0;background:#f1eeea;font:14px/1.55 Georgia,'Times New Roman',serif;color:#222}"
            ".page{max-width:820px;margin:18px auto;background:#fff;padding:48px 56px;box-shadow:0 2px 10px rgba(0,0,0,.12)}"
            "p{margin:0 0 8px;text-align:justify}h1,h2,h3{font-family:Arial,sans-serif;margin:16px 0 8px}"
            "table{border-collapse:collapse;width:100%;margin:10px 0}td,th{border:1px solid #ccc;padding:6px;vertical-align:top}"
            "img{max-width:100%;height:auto}.ent{color:#777;font-size:12px;border-bottom:1px solid #ddd;margin-bottom:14px;padding-bottom:6px}"
            ".note{font-family:Arial,sans-serif;color:#555;background:#fff8e1;border:1px solid #f0d58a;padding:8px 10px;border-radius:6px;margin-bottom:14px}"
            "</style></head><body><div class='page'>" + corps + "</div></body></html>")


def apercu_docx(contenu, nom=""):
    import base64
    import xml.etree.ElementTree as ET
    with zipfile.ZipFile(io.BytesIO(contenu)) as z:
        noms = set(z.namelist())
        racine_xml = ET.fromstring(z.read("word/document.xml"))
        liens = {}
        if "word/_rels/document.xml.rels" in noms:
            for rel in ET.fromstring(z.read("word/_rels/document.xml.rels")):
                liens[rel.get("Id")] = rel.get("Target")

        def image(rid):
            cible = liens.get(rid)
            if not cible:
                return ""
            chemin = cible if cible.startswith("word/") else "word/" + cible.lstrip("/")
            chemin = re.sub(r"word/\.\./", "", chemin)
            if chemin not in noms:
                return ""
            ext = chemin[chemin.rfind("."):].lower()
            mime = IMAGES.get(ext) or {".gif": "image/gif", ".bmp": "image/bmp"}.get(ext)
            if not mime:
                return ""
            data = base64.b64encode(z.read(chemin)).decode()
            return "<img alt='image du document' src='data:" + mime + ";base64," + data + "'>"

        def runs(el):
            out = []
            for r in el.iter():
                if r.tag == _W + "t":
                    t = html.escape(r.text or "")
                    rpr = None
                    out.append(t)
                elif r.tag == _W + "tab":
                    out.append("&emsp;")
                elif r.tag in (_W + "br", _W + "cr"):
                    out.append("<br>")
                elif r.tag == _A + "blip":
                    out.append(image(r.get(_R + "embed")))
                elif r.tag == _V + "imagedata":
                    out.append(image(r.get(_R + "id")))
            return "".join(out)

        def paragraphe(pel):
            ppr = pel.find(_W + "pPr")
            style = ""
            align = ""
            if ppr is not None:
                st = ppr.find(_W + "pStyle")
                style = (st.get(_W + "val") or "").lower() if st is not None else ""
                jc = ppr.find(_W + "jc")
                align = jc.get(_W + "val") if jc is not None else ""
            # gras sur tout le paragraphe
            tout_gras = all((rp := r.find(_W + "rPr")) is not None and rp.find(_W + "b") is not None
                            for r in pel.findall(_W + "r") if r.find(_W + "t") is not None) and pel.find(_W + "r") is not None
            contenu_p = runs(pel)
            if not contenu_p.strip():
                return "<p>&nbsp;</p>" if pel.find(".//" + _W + "br") is not None else ""
            css = " style='text-align:center'" if align == "center" else (" style='text-align:right'" if align in ("right", "end") else "")
            if style.startswith("title") or style.startswith("titre"):
                return "<h1" + css + ">" + contenu_p + "</h1>"
            if "heading" in style or style.startswith("titre") or re.match(r"^(heading|titre)\s*\d", style):
                return "<h3" + css + ">" + contenu_p + "</h3>"
            return "<p" + css + ">" + ("<b>" + contenu_p + "</b>" if tout_gras else contenu_p) + "</p>"

        def bloc(el):
            out = []
            for enfant in el:
                if enfant.tag == _W + "p":
                    out.append(paragraphe(enfant))
                elif enfant.tag == _W + "tbl":
                    lignes = []
                    for tr in enfant.findall(_W + "tr"):
                        cellules = ["<td>" + bloc(tc) + "</td>" for tc in tr.findall(_W + "tc")]
                        lignes.append("<tr>" + "".join(cellules) + "</tr>")
                    out.append("<table>" + "".join(lignes) + "</table>")
                elif enfant.tag == _W + "sdt":
                    c = enfant.find(_W + "sdtContent")
                    if c is not None:
                        out.append(bloc(c))
            return "".join(out)

        corps = racine_xml.find(_W + "body")
        entete = ""
        for n in sorted(x for x in noms if re.match(r"word/header\d*\.xml$", x)):
            t = re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", z.read(n).decode("utf-8", "replace")))).strip()
            if t:
                entete = "<div class='ent'>" + html.escape(t) + "</div>"
                break
        return _page(nom or "Document", entete + (bloc(corps) if corps is not None else ""))


def apercu(contenu, nom, type_mime):
    """(type, données) pour afficher un document déposé : ('pdf'|'image', octets) servis tels quels,
    ('html', page) pour un Word ou un texte, ou ('html', page d'explication) si l'aperçu est impossible."""
    n = (nom or "").lower()
    ext = n[n.rfind("."):] if "." in n else ""
    mime = (type_mime or "").lower()
    if ext == ".pdf" or mime == "application/pdf" or contenu[:4] == b"%PDF":
        return "pdf", contenu
    if ext in IMAGES or mime.startswith("image/"):
        return "image", contenu
    if _zip(contenu, "word/document.xml") is not None:
        try:
            return "html", apercu_docx(contenu, nom)
        except Exception as e:
            t = texte_docx(contenu)
            return "html", _page(nom, "<div class='note'>Aperçu simplifié (mise en page non reproduite).</div>"
                                 + "".join("<p>" + html.escape(x) + "</p>" for x in t.split("\n") if x.strip()))
    try:
        texte, joint_ = lire(contenu, nom, type_mime)
    except ValueError as e:
        return "html", _page(nom, "<div class='note'>Aperçu impossible : " + html.escape(str(e)) + " Utilisez « Télécharger ».</div>")
    if texte and texte.strip():
        note = "<div class='note'>Aperçu du texte du document (" + html.escape(ext or "fichier") + ") : la mise en page d'origine n'est pas reproduite ; "
        note += "téléchargez le fichier pour le voir tel qu'il a été déposé.</div>"
        return "html", _page(nom, note + "".join("<p>" + html.escape(x) + "</p>" for x in texte.split("\n") if x.strip()))
    return "html", _page(nom, "<div class='note'>Ce format ne peut pas être prévisualisé. Utilisez « Télécharger le fichier signé ».</div>")


# ------------------------------------------------------------------
#  Contrat corrigé « même présentation » : le Word du partenaire, corrigé
#  sur place (seul le texte des clauses corrigées change).
# ------------------------------------------------------------------
def corriger_docx(contenu, articles, supprimes=()):
    """articles : [{titre, avant, texte}] dans l'ordre du contrat corrigé (avant = texte d'origine du
    partenaire, vide pour une clause ajoutée). Renvoie (octets du .docx, rapport)."""
    import copy
    import difflib
    from lxml import etree
    W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
    XML = "{http://www.w3.org/XML/1998/namespace}"

    with zipfile.ZipFile(io.BytesIO(contenu)) as z:
        membres = [(i, z.read(i.filename)) for i in z.infolist()]
    xml = dict((i.filename, d) for i, d in membres)["word/document.xml"]
    racine_xml = etree.fromstring(xml)
    corps = racine_xml.find(W + "body")

    def norm(s):
        s = str(s or "").replace("’", "'").replace(" ", " ").replace("‑", "-")
        return re.sub(r"\s+", " ", s).strip().lower()

    def texte_p(p):
        """texte du paragraphe ; un saut de ligne interne (w:br) compte comme une nouvelle ligne"""
        out = []
        for el in p.iter(W + "t", W + "br", W + "cr", W + "tab"):
            out.append(el.text or "" if el.tag == W + "t" else ("\t" if el.tag == W + "tab" else "\n"))
        return "".join(out)

    TITRE = re.compile(r"^\s*(article|art\.?)\s*(\d+|premier|1er)\b", re.I)
    CLOTURE = re.compile(r"^\s*(fait\s+à|fait\s+a\s|lu\s+et\s+approuv|pour\s+(le|la|les)\s|signature|cachet|le\s+client\s*:|le\s+prestataire\s*:)", re.I)
    titres_articles = set()

    def paragraphes():
        """paragraphes du corps du contrat (hors tableaux : bloc de signature, cachets…)"""
        return [p for p in corps.iter(W + "p") if not any(a.tag == W + "tbl" for a in p.iterancestors())]

    def a_image(p):
        return p.find(".//" + W + "drawing") is not None or p.find(".//" + W + "pict") is not None

    def ecrire(p, texte):
        """remplace le texte du paragraphe en gardant sa mise en forme (style du paragraphe et du 1er morceau de texte)"""
        rpr = None
        for r in p.iter(W + "r"):
            if r.find(W + "t") is not None:
                x = r.find(W + "rPr")
                rpr = copy.deepcopy(x) if x is not None else None
                break
        for r in list(p.iter(W + "r")):
            if r.find(W + "t") is not None and r.find(".//" + W + "drawing") is None:
                r.getparent().remove(r)
        for h in list(p.iter(W + "hyperlink")):
            if not len(h):
                h.getparent().remove(h)
        for n, morceau in enumerate(str(texte).split("\n")):
            r = etree.SubElement(p, W + "r")
            if rpr is not None:
                r.append(copy.deepcopy(rpr))
            if n:
                etree.SubElement(r, W + "br")
            t = etree.SubElement(r, W + "t")
            t.text = morceau
            t.set(XML + "space", "preserve")

    def nouveau_apres(modele, apres, texte):
        p = copy.deepcopy(modele)
        for r in list(p.iter(W + "r")):
            if r.find(".//" + W + "drawing") is not None or r.find(".//" + W + "pict") is not None:
                r.getparent().remove(r)
        ecrire(p, texte)
        apres.addnext(p)
        return p

    def lignes(s):
        return [l.strip() for l in str(s or "").split("\n") if l.strip()]

    def est_titre(t):
        return bool(TITRE.match(t)) or t in titres_articles

    def trouver(liste, debut, avant):
        """les paragraphes qui portent le texte d'origine d'une clause (dans l'ordre, à partir de debut).
        Jamais un titre d'article ni le bloc de clôture (« Fait à… », « Pour le Client », « Signature et cachet »)."""
        L = [norm(x) for x in lignes(avant)]
        L = [x for x in L if not CLOTURE.match(x)]
        if not L:
            return None
        # chaque ligne de chaque paragraphe (un paragraphe peut contenir des sauts de ligne)
        E = []
        for pi, p in enumerate(liste):
            for l in texte_p(p).split("\n"):
                if norm(l):
                    E.append((pi, norm(l)))
        connus = set(x for _, x in E)
        Ls = [x for x in L if x in connus]          # lignes hors du corps (tableau de signature…) : ignorées
        if Ls and len(Ls) >= len(L) / 2:
            L = Ls
        ordre = [e for e in range(len(E)) if E[e][0] >= debut] + [e for e in range(len(E)) if E[e][0] < debut]
        for e in ordre:                               # 1) texte identique, ligne par ligne
            if E[e][1] != L[0]:
                continue
            if all(e + k < len(E) and E[e + k][1] == L[k] for k in range(len(L))):
                return sorted(set(E[e + k][0] for k in range(len(L))))
        cible = " ".join(L)
        for e in ordre:                               # 2) texte presque identique (petites différences de saisie)
            if est_titre(E[e][1]) or CLOTURE.match(E[e][1]) or difflib.SequenceMatcher(None, E[e][1][:200], L[0][:200]).ratio() < 0.75:
                continue
            acc, pris, j = "", [], e
            while j < len(E) and len(acc) < len(cible) * 1.05:
                if est_titre(E[j][1]) or CLOTURE.match(E[j][1]):
                    break
                acc = (acc + " " + E[j][1]).strip(); pris.append(E[j][0]); j += 1
            if pris and difflib.SequenceMatcher(None, acc, cible).ratio() >= 0.85:
                return sorted(set(pris))
        return None

    rapport = {"remplacees": [], "inchangees": 0, "ajoutees": [], "supprimees": [], "introuvables": []}
    for a in articles:
        if a.get("titre"):
            titres_articles.add(norm(a.get("titre")))
    NUM = re.compile(r"^(\s*(?:article|art\.?)\s*)(\d+)(\s*[—–\-:.|)]\s*)", re.I)
    numeros = [int(m.group(2)) for p in paragraphes() for m in [NUM.match(texte_p(p))] if m]
    prochain = (max(numeros) + 1) if numeros else None

    def hors_clause(p, Lset):
        """lignes du paragraphe qui n'appartiennent pas à la clause (titre, clôture…) : conservées"""
        brut = [l for l in texte_p(p).split("\n") if l.strip()]
        avant_, apres_, vu = [], [], False
        for l in brut:
            if norm(l) in Lset:
                vu = True
            elif not vu:
                avant_.append(l)
            else:
                apres_.append(l)
        return avant_, apres_

    liste = paragraphes()
    curseur, dernier, modele_titre, modele_corps = 0, None, None, None
    for a in articles:
        avant, texte, titre = a.get("avant") or "", a.get("texte") or "", a.get("titre") or ""
        if avant.strip():
            pris = trouver(liste, curseur, avant)
            if not pris:
                rapport["introuvables"].append(titre)
                continue
            ps = [liste[i] for i in pris]
            if modele_corps is None:
                modele_corps = ps[0]
                prec = ps[0].getprevious()
                while prec is not None and (prec.tag != W + "p" or not texte_p(prec).strip()):
                    prec = prec.getprevious()
                if prec is not None and len(texte_p(prec)) < 160:
                    modele_titre = prec
            fin = ps[-1]
            if norm(avant) == norm(texte):
                rapport["inchangees"] += 1
            else:
                neuves = lignes(texte) or [""]
                Lset = set(norm(x) for x in lignes(avant) if not CLOTURE.match(norm(x)))
                fin = None
                for k, p in enumerate(ps):
                    av_, ap_ = hors_clause(p, Lset)
                    if k < len(neuves):
                        ecrire(p, "\n".join(av_ + [neuves[k]] + ap_)); fin = p
                    elif av_ or ap_:
                        ecrire(p, "\n".join(av_ + ap_)); fin = p
                    elif a_image(p) or p.find(".//" + W + "sectPr") is not None:
                        fin = p
                    else:
                        p.getparent().remove(p)
                for l in neuves[len(ps):]:
                    fin = nouveau_apres(fin, fin, l)
                rapport["remplacees"].append(titre)
            dernier = fin
            liste = paragraphes()
            try:
                curseur = liste.index(dernier) + 1
            except ValueError:
                pass
        else:
            # clause ajoutée : insérée après la clause précédente, dans le style des titres et du texte du contrat
            if dernier is None or modele_corps is None:
                rapport["introuvables"].append(titre)
                continue
            titre_aff = titre
            mt = NUM.match(texte_p(modele_titre)) if modele_titre is not None else None
            if mt and prochain is not None and not NUM.match(titre):   # même numérotation que le contrat d'origine
                titre_aff = mt.group(1) + str(prochain) + mt.group(3) + titre
                prochain += 1
            p = nouveau_apres(modele_titre if modele_titre is not None else modele_corps, dernier, titre_aff)
            for l in lignes(texte):
                p = nouveau_apres(modele_corps, p, l)
            dernier = p
            rapport["ajoutees"].append(titre)
            liste = paragraphes()
            curseur = liste.index(dernier) + 1
    for s_ in supprimes or ():
        pris = trouver(paragraphes(), 0, s_.get("texte") or "")
        if not pris:
            continue
        ps = [paragraphes()[i] for i in pris]
        prec = ps[0].getprevious()
        if prec is not None and prec.tag == W + "p" and s_.get("titre") and norm(s_.get("titre")) in norm(texte_p(prec)):
            ps.insert(0, prec)
        for p in ps:
            if not a_image(p) and p.find(".//" + W + "sectPr") is None:
                p.getparent().remove(p)
        rapport["supprimees"].append(s_.get("titre") or "")
    sortie = io.BytesIO()
    nouveau_xml = etree.tostring(racine_xml, xml_declaration=True, encoding="UTF-8", standalone=True)
    with zipfile.ZipFile(sortie, "w", zipfile.ZIP_DEFLATED) as z:
        for info, donnees in membres:
            z.writestr(info, nouveau_xml if info.filename == "word/document.xml" else donnees)
    return sortie.getvalue(), rapport

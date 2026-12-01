/* ============================================================
   Contrathèque — IA Google Gemini branchée sur la maquette
   (la clé reste sur le serveur : le navigateur appelle /api/ia/generer)

   - Assistant : la réponse est rédigée par Gemini à partir des données
     de l'application (contrats, statuts, discussions) et de la réponse
     de la maquette.
   - Rédiger depuis un modèle → « Régénérer le contrat » : Gemini adapte
     les articles du modèle type aux informations du formulaire.
   - Création assistée par l'IA → « Régénérer la trame » : Gemini rédige
     les articles qu'aucune clause de la bibliothèque ne couvre.
   - Envoi à Mehdi Soussi : Gemini établit la fiche de validation
     (points critiques, à confirmer, conformes) que reçoit Mr.SOUSSI.
   Chaque résultat est enregistré dans le journal : les autres postes et
   les rechargements le retrouvent tel quel, sans redemander à Gemini.
   ============================================================ */
(function(){
  'use strict';
  var P = window.__PONT;
  if(!P || P.horsLigne || !P.IA) return;
  var $ = function(id){ return document.getElementById(id); };
  var esc = function(t){ return String(t == null ? '' : t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); };
  var txt = function(el){ return el ? el.textContent.replace(/\s+/g, ' ').trim() : ''; };
  var toast = function(m){ if(window.__toast) window.__toast(m); };
  var BADGE_ADAPTE = '<span class="bia b-ia"><svg class="i" viewBox="0 0 16 16"><use href="#i-warn"/></svg>Adapté par l\'IA</span>';

  var disponible = false, config = null;
  function lireConfig(){
    return fetch('/api/ia/statut', {cache: 'no-store'}).then(function(r){ return r.json(); })
      .then(function(d){ disponible = !!d.ok; config = d; afficherConfig(); }).catch(function(){});
  }
  lireConfig();

  /* ----------------------------------------------------------------
     0. Administration → « Assistant IA — fournisseur et clé API »
        Le choix est enregistré sur le serveur et vaut pour tous.
     ---------------------------------------------------------------- */
  function afficherConfig(){
    var prov = $('iaProv'), mod = $('iaModele'), cle = $('iaCle'), etat = $('iaEtat');
    if(!prov || !config) return;
    if(prov.value !== config.fournisseur && prov.querySelector('option[value="' + config.fournisseur + '"]')){
      prov.value = config.fournisseur;
      prov.dispatchEvent(new Event('change'));   /* la maquette remplit la liste des modèles */
    }
    if(mod){
      if(!config.modele){
        if(!mod.querySelector('option[value=""]')){ var o = document.createElement('option'); o.value = ''; o.textContent = 'automatique (le meilleur disponible)'; mod.insertBefore(o, mod.firstChild); }
        mod.value = '';
      } else {
        if(!mod.querySelector('option[value="' + CSS.escape(config.modele) + '"]')){ var o2 = document.createElement('option'); o2.value = config.modele; o2.textContent = config.modele; mod.appendChild(o2); }
        mod.value = config.modele;
      }
    }
    if(cle) cle.value = config.cle || '';
    if(etat) etat.textContent = 'Actif : ' + config.nom + ' · ' + (config.modele || 'modèle automatique') + (config.cleDefinie || config.fournisseur === 'local' ? '' : ' · clé manquante');
  }
  P.apresRejeu.push(afficherConfig);
  /* le rôle de la session, vérifié par le serveur (seuls Mr.SOUSSI et les administrateurs changent l'IA) */
  function roleCourant(){ var b = document.querySelector('#roles button.on'); return (b && b.dataset.role) || (document.body.classList.contains('r-ferme') ? 'ferme' : 'jur'); }
  function demandeConfig(){
    return {fournisseur: ($('iaProv') || {}).value, modele: ($('iaModele') || {}).value, cle: ($('iaCle') || {}).value, url: ($('iaUrl') || {}).value || ''};
  }
  document.addEventListener('click', function(e){
    if(!e.target.closest || !P.enSession()) return;
    var msg = $('iaMsg');
    if(e.target.closest('#iaTest')){
      e.stopImmediatePropagation();   /* un vrai test, à la place de la simulation */
      var b = $('iaTest'), t = b.innerHTML; b.disabled = true; b.textContent = 'Connexion en cours…'; if(msg) msg.textContent = '';
      fetch('/api/ia/tester', {method: 'POST', headers: {'Content-Type': 'application/json', 'X-Role': roleCourant()}, body: JSON.stringify(demandeConfig())})
        .then(function(r){ return r.json(); })
        .then(function(d){
          if(!msg) return;
          var p = $('iaProv');
          msg.innerHTML = d.ok
            ? '<span style="color:var(--ok-text)">Connexion réussie · ' + esc(p.options[p.selectedIndex].text) + ' · ' + esc(d.modele) + ' · ' + String(d.secondes).replace('.', ',') + ' s</span>'
            : '<span style="color:var(--crit-text)">Échec de la connexion : ' + esc(d.erreur) + '</span>';
        })
        .catch(function(err){ if(msg) msg.innerHTML = '<span style="color:var(--crit-text)">Serveur injoignable : ' + esc(err.message) + '</span>'; })
        .then(function(){ b.disabled = false; b.innerHTML = t; });
      return;
    }
    if(e.target.closest('#iaSave')){
      fetch('/api/ia/config', {method: 'POST', headers: {'Content-Type': 'application/json', 'X-Role': roleCourant()}, body: JSON.stringify(demandeConfig())})
        .then(function(r){ return r.json(); })
        .then(function(d){ if(d && d.erreur && msg) msg.innerHTML = '<span style="color:var(--crit-text)">' + esc(d.erreur) + '</span>'; return lireConfig(); })
        .catch(function(err){ if(msg) msg.innerHTML = '<span style="color:var(--crit-text)">Non enregistré : ' + esc(err.message) + '</span>'; });
    }
  }, true);

  var SYSTEME = 'Tu es l’assistant juridique de la Contrathèque, la plateforme de gestion des contrats de la Direction Juridique & Assurances '
    + 'des Domaines Agricoles (Maroc). Les contrats sont rédigés en droit marocain, en français, dans un style juridique sobre et précis. '
    + 'Mr.SOUSSI (Mohamed Soussi) est le juriste qui valide les contrats envoyés par les utilisateurs des domaines. '
    + 'Tu n’inventes jamais de faits : si une information manque, tu le signales.';

  function gemini(o){
    return fetch('/api/ia/generer', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(o)})
      .then(function(r){ return r.json().then(function(d){ if(!r.ok) throw new Error(d.erreur || ('HTTP ' + r.status)); return d; }); });
  }
  function lireJSON(d){
    try { return JSON.parse(d.texte); }
    catch(e){ var m = String(d.texte || '').match(/\{[\s\S]*\}/); return m ? JSON.parse(m[0]) : null; }
  }
  var SCHEMA_FICHE = {type: 'object', properties: {
    critiques: {type: 'array', items: {type: 'object', properties: {t: {type: 'string'}, d: {type: 'string'}, w: {type: 'string'}}, required: ['t']}},
    attention: {type: 'array', items: {type: 'object', properties: {t: {type: 'string'}, d: {type: 'string'}, w: {type: 'string'}}, required: ['t']}},
    conformes: {type: 'array', items: {type: 'object', properties: {t: {type: 'string'}, s: {type: 'string'}}, required: ['t']}},
    descriptif: {type: 'object', properties: {t: {type: 'string'}, statut: {type: 'string', enum: ['conforme', 'confirmer', 'critique']}, d: {type: 'string'}, w: {type: 'string'}}, required: ['t', 'statut']},
    synthese: {type: 'string'}},
    required: ['critiques', 'attention', 'conformes', 'descriptif']};
  /* le texte d'un article, sans son numéro ni son titre répétés en tête */
  function corpsArticle(t){ return String(t || '').trim().replace(/^(article\s*[\dA-Za-z]*\s*[—–:-][^:\n]{0,90}:\s*)/i, '').trim(); }
  function creation(){ return P.etatsLocaux.creation ? P.etatsLocaux.creation.lire() : null; }
  function texteArticle(el){ var p = el.querySelector('[data-txt]') || el.querySelector('p.legal'); return p ? p.textContent.trim() : ''; }
  function titreArticle(el){ return txt(el.querySelector('h4')).replace(/^Article\s*\d+\s*[—-]\s*/, ''); }

  /* textes rédigés par l'IA : leur badge reste « Adapté par l'IA » même quand la maquette redessine */
  var TEXTES_IA = new Set();
  /* dernière version de chaque article rédigée par l'IA, par personne : quand l'utilisateur la
     modifie, Mr.SOUSSI voit sa modification à côté de cette version */
  var VERSION_IA = {};
  function versionsIA(){ var c = P.contexte(), k = c.r === 'ferme' ? c.u : c.r; return VERSION_IA[k] || (VERSION_IA[k] = {}); }
  function marquer(zone){
    var E = creation(); if(!zone || !E) return;
    zone.querySelectorAll('.art[data-key]').forEach(function(a){
      var k = a.dataset.key, x = E.MODIF[k];
      if(x == null || !TEXTES_IA.has(k + '\u0001' + x)) return;
      var b = a.querySelector('[data-bia]');
      if(b && b.textContent.indexOf('Modifié par vous') >= 0) b.innerHTML = BADGE_ADAPTE;
    });
  }
  ['genBody', 'trameBody'].forEach(function(id){
    var z = $(id); if(!z) return;
    new MutationObserver(function(){ marquer(z); }).observe(z, {childList: true});
  });

  /* ----------------------------------------------------------------
     L'IA réfléchit : pendant le traitement, la zone est couverte par un
     panneau (étapes, temps écoulé) ; la réponse n'apparaît qu'à la fin
     ---------------------------------------------------------------- */
  function reflexion(hote, titre, etapes){
    if(!hote) return {fin: function(){}};
    var d = document.createElement('div');
    d.className = 'pont-reflexion'; d.setAttribute('data-pont', '');
    d.innerHTML = '<span class="pr-rond"></span><b class="pr-t"></b><span class="pr-e"></span><span class="pr-s">0 s</span>';
    d.querySelector('.pr-t').textContent = titre;
    hote.classList.add('pont-attente-hote');
    hote.appendChild(d);
    var debut = P.vraiMaintenant(), k = 0;
    var maj = function(){
      var s = Math.round((P.vraiMaintenant() - debut) / 1000);
      d.querySelector('.pr-e').textContent = etapes[Math.min(etapes.length - 1, Math.floor(s / 3))] || '';
      d.querySelector('.pr-s').textContent = s + ' s';
    };
    maj();
    var it = P.vraiSetInterval(maj, 500);
    return {fin: function(){ P.vraiClearInterval(it); if(d.parentNode) d.remove(); hote.classList.remove('pont-attente-hote'); }};
  }
  P.reflexion = reflexion;
  var deux = function(a, b){ return {fin: function(){ a.fin(); b.fin(); }}; };
  var carteDe = function(id){ var z = $(id); return z ? (z.closest('.card') || z.parentElement) : null; };

  /* « Lancer l'analyse » n'affiche plus d'analyse approfondie (retirée à la demande de l'utilisateur) :
     les analyses déjà enregistrées dans le journal sont ignorées au rejeu. */
  P.IA.approfondie = function(){};
  function paragraphes(t){
    return String(t || '').split(/\n+/).map(function(p){ return p.trim(); }).filter(Boolean)
      .map(function(p){ return '<p>' + esc(p) + '</p>'; }).join('');
  }
  function rubrique(titre, n, corps){
    return '<section class="pa-r"><h4>' + titre + (n != null ? ' <span class="pa-n">' + n + '</span>' : '') + '</h4>' + corps + '</section>';
  }

  /* ----------------------------------------------------------------
     1. Régénérer le contrat (rédaction depuis un modèle)
     ---------------------------------------------------------------- */
  var attenteRegen = null;
  document.addEventListener('click', function(e){
    var b = e.target.closest && e.target.closest('#btnRegen, #btnTrame');
    if(!b || b.classList.contains('off') || !P.enSession() || !disponible) return;
    var gen = b.id === 'btnRegen';
    if(attenteRegen && attenteRegen.attente) attenteRegen.attente.fin();
    attenteRegen = {zone: gen ? 'genBody' : 'trameBody', c: P.contexte(),
      attente: gen
        ? deux(reflexion(carteDe('genBody'), 'L’IA rédige votre contrat', ['Lecture du modèle type et des clauses validées…', 'Analyse des informations du formulaire…', 'Adaptation des articles au contrat…', 'Vérification des montants, durées et parties…', 'Mise en forme du contrat…']),
               reflexion(carteDe('valList'), 'En attente du contrat', ['La provenance de chaque article s’affichera ici.']))
        : reflexion(carteDe('trameBody'), 'L’IA construit la trame', ['Lecture de votre besoin…', 'Recherche des clauses de la bibliothèque…', 'Rédaction des articles manquants…', 'Relecture juridique de la trame…'])};
  }, true);
  ['genBody', 'trameBody'].forEach(function(id){
    var z = $(id); if(!z) return;
    new MutationObserver(function(){
      if(!attenteRegen || attenteRegen.zone !== id || P.rejeu) return;
      var a = attenteRegen; attenteRegen = null;
      if(id === 'genBody') adapter(a.c, a.attente); else trameIA(a.c, a.attente);
    }).observe(z, {childList: true});
  });
  /* tant que l'IA rédige, le contrat ne part pas */
  var gardes = {};
  function bloquerEnvoi(ids, oui){
    ids.forEach(function(id){
      var b = $(id); if(!b) return;
      if(oui){
        b.classList.add('off'); b.setAttribute('data-pont-ia', '');
        /* la maquette réactive le bouton à la fin de son animation : il reste désactivé tant que l'IA travaille */
        if(!gardes[id]){ gardes[id] = new MutationObserver(function(){ if(b.hasAttribute('data-pont-ia') && !b.classList.contains('off')) b.classList.add('off'); }); gardes[id].observe(b, {attributes: true, attributeFilter: ['class']}); }
      } else if(b.hasAttribute('data-pont-ia')){
        if(gardes[id]){ gardes[id].disconnect(); delete gardes[id]; }
        b.classList.remove('off'); b.removeAttribute('data-pont-ia');
      }
    });
  }

  function infosFormulaire(){
    var spec = window.__spec ? window.__spec.valeurs() : [];
    return [['Nom du contrat', ($('nomCtr') || {}).value], ['Famille', ($('famVal') || {}).value], ['Tiers', ($('tiersVal') || {}).value],
            ['Sites desservis', ($('siteVal') || {}).value], ['Durée', ($('dureeVal') || {}).value], ['Montant', ($('montantVal') || {}).value]]
      .concat(spec).filter(function(p){ return p[1] && String(p[1]).trim(); });
  }

  /* ----------------------------------------------------------------
     Aucun chiffre inventé : un chiffre écrit par l'IA à la place d'un blanc
     du modèle doit venir des données (formulaire, besoin, mentions, modèle),
     sinon le blanc est remis (ex. « au prix de [prix] MAD/q »)
     ---------------------------------------------------------------- */
  /* un code comme « R1 » n'est pas un chiffre : rien de collé à une lettre ou à un chiffre */
  var RE_NOMBRE = /(?<![\p{L}\d])(?:\d{1,3}(?:[ \u00a0\u202f]\d{3})+(?!\d)(?:,\d+)?|\d+(?:[.,]\d+)?)(?![\p{L}\d])/gu;
  function nombres(t){
    return (String(t || '').match(RE_NOMBRE) || []).map(function(n){ return parseFloat(n.replace(/[   ]/g, '').replace(',', '.')); })
      .filter(function(v){ return !isNaN(v); });
  }
  function chiffreConnu(v, connus){
    return connus.some(function(c){
      return [1, 1000, 0.001, 100, 0.01].some(function(f){ return Math.abs(c * f - v) <= Math.abs(v) * 1e-9 + 1e-9; });
    });
  }
  function remettreBlancs(origine, texte, sources){
    var connus = nombres(sources + ' ' + origine), m, re = /\[([^\[\]\n]{1,60})\]/g, finPrec = 0;
    while((m = re.exec(origine))){
      var avant = origine.slice(Math.max(finPrec, m.index - 18), m.index);
      var suite = origine.slice(m.index + m[0].length), coupe = suite.indexOf('[');
      var apres = (coupe >= 0 ? suite.slice(0, coupe) : suite).slice(0, 14);
      finPrec = m.index + m[0].length;
      if(avant.length < 4 || apres.length < 3) continue;
      var i = texte.indexOf(avant); if(i < 0) continue;
      var j = texte.indexOf(apres, i + avant.length); if(j < 0) continue;
      var milieu = texte.slice(i + avant.length, j);
      if(milieu.length > 60 || milieu.indexOf('[') >= 0) continue;
      var annee = /ann|campagne/i.test(m[1]) && !/\d{4}/.test(milieu);   /* une durée ne remplit pas une campagne */
      if(annee || nombres(milieu).some(function(v){ return !chiffreConnu(v, connus); }))
        texte = texte.slice(0, i + avant.length) + m[0] + texte.slice(j);
    }
    return texte;
  }

  /* ----------------------------------------------------------------
     Champs du formulaire → blancs du modèle. Chaque valeur saisie remplace
     directement le blanc de son article (sans passer par l'IA) :
     [nom du blanc, nom du champ (titre de l'article), occurrence dans l'article]
     ---------------------------------------------------------------- */
  var CHAMPS_BLANCS = {
    'Semences et multiplication': [
      ['Variété', 'variété', 'Objet', 0], ['Quantité de semences de base (kg)', 'quantité', 'Objet', 0],
      ['Superficie de multiplication (ha)', 'superficie', 'Objet', 0], ['Lieu de multiplication', 'lieu', 'Objet', 0],
      ['Rendement attendu (q/ha)', 'rendement', 'Rendement', 0], ['Prix par quintal (MAD/q)', 'prix', 'Rendement', 0],
      ['Catégorie de certification', 'catégorie', 'Rendement', 0], ['Délai de règlement après certification (jours)', 'délai', 'Rendement', 0],
      ['Campagne (ex. 2026-2027)', 'année-année', 'Durée', 0], ['Ville du tribunal', 'ville', 'Durée', 0]],
    'Transport de personnel': [
      ['Effectif transporté (salariés)', 'effectif', 'Objet', 0], ['Points de ramassage', 'localités', 'Objet', 0], ['Sites desservis', 'sites', 'Objet', 0],
      ['Nombre de véhicules', 'nombre', 'Obligations', 0], ['Capacité par véhicule (places)', 'capacité', 'Obligations', 0],
      ['Montant mensuel HT (MAD)', 'montant', 'Prix', 0], ['Tarif par rotation supplémentaire (MAD)', 'tarif', 'Prix', 0],
      ['Délai de paiement (jours)', 'délai', 'Prix', 0],
      ['Campagne (ex. 2026-2027)', 'année-année', 'Durée', 0], ['Date de début', 'date', 'Durée', 0], ['Date de fin', 'date', 'Durée', 1],
      ['Pénalité par occurrence (MAD)', 'montant', 'Durée', 0], ['Préavis de résiliation (jours)', 'délai', 'Durée', 0],
      ['Ville du tribunal', 'ville', 'Durée', 0]]
  };
  function motDeTitre(t){ return String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').split(/[^a-z]+/).filter(Boolean)[0] || ''; }
  function champsDuType(c){
    var vals = {}; (window.__spec ? window.__spec.valeurs() : []).forEach(function(p){ vals[p[0]] = p[1]; });
    return (CHAMPS_BLANCS[c.nom] || []).map(function(ch){ return {blanc: ch[1], titre: ch[2], occ: ch[3], valeur: vals[ch[0]] || ''}; });
  }
  function remplirBlancs(texte, titre, champs){
    var voulus = {};   // nom du blanc → {occurrence: valeur}
    (champs || []).forEach(function(ch){
      if(!ch.valeur || motDeTitre(titre) !== motDeTitre(ch.titre)) return;
      (voulus[ch.blanc] = voulus[ch.blanc] || {})[ch.occ] = ch.valeur;
    });
    Object.keys(voulus).forEach(function(nom){
      var marque = '[' + nom + ']', morceaux = String(texte).split(marque), k = 0;
      texte = morceaux.reduce(function(acc, morceau, i){
        if(i === 0) return morceau;
        var v = voulus[nom].hasOwnProperty(k) ? voulus[nom][k] : marque;
        k++;
        return acc + v + morceau;
      }, '');
    });
    return polir(texte);
  }
  /* tournures : « les sites de Site Mnasra », « de Douars principaux », « des Domaines Agricoles » */
  function polir(t){
    return String(t)
      .replace(/\b([Ss]ites?|[Ff]ermes?|[Ll]ocalités?) (de|du|des) (?:Sites?|Fermes?|Localités?) (?=\p{Lu})/gu, '$1 de ')
      .replace(/\bde (Douars|Points|Fermes|Localités|Centres|Villages)\b(?= [a-zà-ÿ])/gu, function(m, n){ return 'des ' + n.toLowerCase(); })
      .replace(/\b(des|aux|les) (Douars|Points|Fermes|Localités|Centres|Villages)\b(?= [a-zà-ÿ])/gu, function(m, p, n){ return p + ' ' + n.toLowerCase(); })
      .replace(/\b(?:personnel|salariés|employés) des Domaines Agricoles\b/g, function(m){ return m.replace('des Domaines Agricoles', 'de la société Les Domaines Agricoles'); });
  }

  function adapter(ctx, attente){
    attente = attente || {fin: function(){}};
    var E = creation(); if(!E || E.idx == null){ attente.fin(); return; }
    var c = (window.__CT || [])[E.idx]; if(!c){ attente.fin(); return; }
    var besoin = window.__spec ? window.__spec.besoin().trim() : '';
    var champs = champsDuType(c);
    var arts = [].slice.call($('genBody').querySelectorAll('.art[data-key]')).filter(function(a){
      return !a.dataset.html && !a.dataset.vous && !/Modifié par vous/.test(txt(a.querySelector('[data-bia]')));
    }).map(function(a){
      /* l'IA repart toujours du texte du modèle de Mr.SOUSSI (et non d'une adaptation précédente) */
      var titre = titreArticle(a), affiche = texteArticle(a);
      var m = (c.arts || []).filter(function(x){ return String(x.t || '').trim() === titre.trim(); })[0];
      var bib = m && m.x ? String(m.x).trim() : affiche;
      return {key: a.dataset.key, titre: titre, texte: remplirBlancs(bib, titre, champs), affiche: affiche, bib: bib};
    });
    if(!besoin){
      var ctxAjout = 'T' + E.idx, ajouts = E.AJOUTS && E.AJOUTS[ctxAjout] || [];
      var conserves = ajouts.filter(function(a){ return a.source !== 'description'; });
      if(conserves.length !== ajouts.length){
        if(conserves.length) E.AJOUTS[ctxAjout] = conserves;
        else delete E.AJOUTS[ctxAjout];
        P.etatsLocaux.creation.ecrire(E);
        if(P.rendreCreation && P.rendreCreation.genere) P.rendreCreation.genere();
      }
    }
    if(besoin) nouvelArticleGen(besoin, ctx, arts, c);
    if(!arts.length){ attente.fin(); return; }
    bloquerEnvoi(['genEnv', 'wGen'], true);
    var meta = $('genMeta'), avant = meta ? meta.textContent : '';
    if(meta) meta.textContent = avant + ' · adaptation par l’IA en cours…';
    var sources = infosFormulaire().map(function(x){ return x[1]; }).join(' ; ') + ' ; ' + besoin;
    var prompt = 'Type de contrat : « ' + c.nom + ' » (' + c.fam + '). Partie au contrat : ' + (c.role || 'le cocontractant') + '.\n\n'
      + 'INFORMATIONS PARTICULIÈRES SAISIES DANS LE FORMULAIRE :\n' + infosFormulaire().map(function(p){ return '- ' + p[0] + ' : ' + p[1]; }).join('\n')
      + '\n\nARTICLES DU MODÈLE TYPE (clé, titre, texte) :\n' + arts.map(function(a){ return '[' + a.key + '] ' + a.titre + '\n' + a.texte; }).join('\n\n')
      + '\n\nTÂCHE : adapte les articles du modèle type à ce contrat précis. N’intègre jamais la clause de la description additionnelle dans un article : elle est rédigée à part. Intègre dans le texte les informations particulières '
      + '(tiers, sites, durée, montant, quantités, prix, conditions…) là où elles doivent figurer, et corrige ce qui deviendrait inexact. '
      + 'Ne modifie pas un article qui n’a pas besoin de l’être. Conserve le style juridique et la numérotation des renvois. '
      + 'BLANCS : une mention entre crochets, par exemple [prix] ou [ville], est un blanc du modèle. Remplace-le seulement par une valeur '
      + 'donnée telle quelle dans le formulaire, le besoin ou les mentions complétées ; sinon recopie le blanc à l’identique, crochets compris. '
      + 'CHIFFRES : n’écris jamais un chiffre (prix, délai, montant, date, durée, pourcentage, quantité) qui ne figure pas tel quel dans ces données ou dans le modèle ; '
      + 'ne le calcule pas et ne le déduis pas : un montant global de 900 000 MAD ne donne PAS un prix par quintal, donc [prix] reste [prix]. '
      + 'FRANÇAIS : relis chaque phrase après avoir inséré les valeurs et corrige la grammaire : pas de mot répété (« les sites de Site Mnasra » → « le site de Mnasra »), '
      + 'minuscule aux noms communs au milieu d’une phrase (« de Douars principaux » → « des douars principaux »), accords et articles corrects ; '
      + 'désigne les parties exactement comme dans le préambule (« Les Domaines Agricoles », jamais « des Domaines Agricoles »). Ne change aucune valeur ni aucun chiffre. '
      + 'Le texte d’un article ne contient que des stipulations contractuelles : jamais de note, de commentaire ni de remarque à l’attention du juriste '
      + '(signale une incohérence ou une information manquante dans le motif). '
      + 'Renvoie uniquement les articles modifiés, avec leur clé exacte, le texte complet adapté et le motif en une phrase.';
    gemini({tache: 'Régénérer le contrat', rapide: true, system: SYSTEME, prompt: prompt, max_tokens: 12000,
            schema: {type: 'object', properties: {articles: {type: 'array', items: {type: 'object', properties: {
              key: {type: 'string'}, texte: {type: 'string'}, motif: {type: 'string'}}, required: ['key', 'texte']}}}, required: ['articles']}})
      .then(function(d){
        var r = lireJSON(d);
        if(!r || !Array.isArray(r.articles)){
          attente.fin(); bloquerEnvoi(['genEnv', 'wGen'], false);
          if(meta && meta.textContent.indexOf('en cours') >= 0) meta.textContent = avant;
          toast('<b>L’IA n’a pas renvoyé un contrat exploitable</b> (' + esc(d.modele || 'modèle inconnu') + '). Cliquez de nouveau sur « Lancer l’analyse ».');
          return;
        }
        var cles = {}, modele = {}, titreDe = {}; arts.forEach(function(a){ cles[a.key] = a.affiche; modele[a.key] = a.texte; titreDe[a.key] = a.titre; });
        /* l'IA peut légèrement reformuler une clé : on retrouve l'article par son numéro de partie et son titre */
        var trouver = function(k){
          if(cles.hasOwnProperty(k)) return k;
          var pre = String(k).split('|')[0], mot = function(s){ return String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').split(/[^a-z]+/).filter(Boolean)[0] || ''; };
          var m1 = mot(String(k).split('|').slice(1).join('|'));
          var c = arts.filter(function(a){ return a.key.split('|')[0] === pre && m1 && mot(a.titre) === m1; });
          return c.length === 1 ? c[0].key : null;
        };
        var recus = (r.articles || []).map(function(a){ return {key: trouver(a.key), texte: a.texte, motif: a.motif}; }).filter(function(a){ return a.key; });
        var liste = recus.filter(function(a){ return a.texte && a.texte.trim() !== cles[a.key]; })
          .map(function(a){ return {key: a.key, x: remplirBlancs(remettreBlancs(modele[a.key], corpsArticle(a.texte), sources), titreDe[a.key], champs), motif: a.motif || ''}; })
          .filter(function(a){ return a.x !== cles[a.key]; });
        /* un article que l'IA laisse tel quel revient au texte du modèle (efface une ancienne adaptation) */
        arts.forEach(function(a){
          if(a.affiche !== a.texte && !liste.some(function(x){ return x.key === a.key; }) && !recus.some(function(x){ return x.key === a.key; }))
            liste.push({key: a.key, x: a.texte, retour: true, valeurs: a.texte !== a.bib});
        });
        P.enregistrerIA('regen', {arts: liste, modele: d.modele}, ctx);
        attente.fin(); bloquerEnvoi(['genEnv', 'wGen'], false);
        var nAdaptes = liste.filter(function(a){ return !a.retour; }).length;
        toast(nAdaptes ? '<b>' + nAdaptes + ' article' + (nAdaptes > 1 ? 's adaptés' : ' adapté') + ' par l’IA</b> aux informations du formulaire.'
          : (recus.length ? 'L’IA n’a trouvé aucun article à adapter.' : '<b>Aucun article reconnu dans la réponse de l’IA</b> : cliquez de nouveau sur « Lancer l’analyse ».'));
      })
      .catch(function(err){
        attente.fin(); bloquerEnvoi(['genEnv', 'wGen'], false);
        if(meta && meta.textContent.indexOf('en cours') >= 0) meta.textContent = avant;
        toast('IA indisponible : ' + esc(err.message));
      });
  }
  function nouvelArticleGen(besoin, ctx, arts, c){
    var apres = arts.length ? arts[arts.length - 1].key : '__debut__';
    var prompt = 'DESCRIPTION ADDITIONNELLE DU DEMANDEUR (clause à ajouter) :\n' + besoin + '\n\n'
      + 'Type de contrat : « ' + c.nom + ' ».\n'
      + 'ARTICLES DÉJÀ DANS LE CONTRAT (ne pas les répéter) :\n' + arts.map(function(a){ return '- ' + a.titre; }).join('\n')
      + '\n\nTÂCHE : rédige UN article distinct, en droit marocain et style juridique, qui contient exactement la clause décrite par le demandeur '
      + 'et qu’aucun article ci-dessus ne contient. Titre court et texte complet. Stipulations seulement, sans note ni commentaire. N’invente aucun chiffre absent de la description.';
    gemini({tache: 'Article de la description additionnelle', rapide: true, system: SYSTEME, prompt: prompt, max_tokens: 3000,
            schema: {type: 'object', properties: {titre: {type: 'string'}, texte: {type: 'string'}}, required: ['titre', 'texte']}})
      .then(function(d){
        var r = lireJSON(d);
        if(!r || !r.texte) return;
        P.enregistrerIA('genNouveau', {titre: r.titre, texte: r.texte, apres: apres, modele: d.modele}, ctx);
      })
      .catch(function(err){ toast('IA indisponible pour la description : ' + esc(err.message)); });
  }
  P.IA.genNouveau = function(ev){
    var E = creation(); if(!E) return;
    var ctxG = 'T' + E.idx;
    E.AJOUTS = E.AJOUTS || {};
    E.AJOUTS[ctxG] = (E.AJOUTS[ctxG] || []).filter(function(a){
      return !document.body.classList.contains('r-ferme') && a.source !== 'description';
    });
    E.nAjout = (E.nAjout || 0) + 1;
    E.AJOUTS[ctxG].push({key: 'NEW|' + E.nAjout, apres: ev.apres, t: ev.titre || 'Nouvel article', x: ev.texte, source: 'description'});
    versionsIA()['NEW|' + E.nAjout] = ev.texte;   /* rédigé par l'IA, pas ajouté par l'utilisateur */
    P.etatsLocaux.creation.ecrire(E);
    if(P.rendreCreation && P.rendreCreation.genere) P.rendreCreation.genere();
  };
  P.IA.regen = function(ev){
    var E = creation(); if(!E) return;
    var vIA = versionsIA();
    (ev.arts || []).forEach(function(a){
      if(a.retour) delete vIA[a.key]; else vIA[a.key] = a.x;
      if(a.retour && !a.valeurs){ delete E.MODIF[a.key]; return; }
      E.MODIF[a.key] = a.x; TEXTES_IA.add(a.key + '\u0001' + a.x);
    });
    var z = $('genBody');
    (ev.arts || []).forEach(function(a){
      var el = z && z.querySelector('.art[data-key="' + CSS.escape(a.key) + '"]'); if(!el) return;
      var p = el.querySelector('[data-txt]'); if(p) p.textContent = a.x;
      var b = el.querySelector('[data-bia]');
      if(a.retour){
        if(b) b.innerHTML = a.valeurs ? '<span class="bia b-hu"><svg class="i" viewBox="0 0 16 16"><use href="#i-db"/></svg>Complété depuis le formulaire</span>'
          : '<span class="bia b-lib"><svg class="i" viewBox="0 0 16 16"><use href="#i-lock"/></svg>Bibliothèque</span>';
        el.removeAttribute('title'); return;
      }
      if(b) b.innerHTML = BADGE_ADAPTE;
      if(a.motif) el.title = 'Adapté par l’IA : ' + a.motif;
    });
    if(P.majBlancs) P.majBlancs();
    var meta = $('genMeta');
    if(meta){ meta.textContent = meta.textContent.replace(/ · adaptation par l’IA en cours…$/, '').replace(/ · \d+ adaptés? par l’IA \(Gemini\)$/, '')
      + ' · ' + (ev.arts || []).filter(function(a){ return !a.retour; }).length + ' adapté' + ((ev.arts || []).filter(function(a){ return !a.retour; }).length > 1 ? 's' : '') + ' par l’IA (Gemini)'; }
  };

  /* Les blancs non renseignés restent visibles dans le contrat, sans
     encadré de saisie ni obligation de les compléter avant l'envoi. */
  function majBlancs(){
    var boite = $('pontBlancs'); if(boite) boite.remove();
    if(window.CSS && CSS.highlights) CSS.highlights.delete('pont-blanc');
  }
  P.majBlancs = majBlancs;
  /* la maquette écrit les articles progressivement : on attend que le texte se stabilise */
  (function(){
    var z = $('genBody'), minuterie = null; if(!z) return;
    new MutationObserver(function(){
      if(minuterie) P.vraiClearTimeout(minuterie);
      minuterie = P.vraiSetTimeout(function(){ minuterie = null; majBlancs(); }, 200);
    }).observe(z, {childList: true, subtree: true, characterData: true});
  })();

  /* ----------------------------------------------------------------
     2. Création assistée : les articles que la bibliothèque ne couvre pas
     ---------------------------------------------------------------- */
  function trameIA(ctx, attente){
    attente = attente || {fin: function(){}};
    var z = $('trameBody'); if(!z){ attente.fin(); return; }
    var besoin = txt($('besoinTxt'));
    var tous = [].slice.call(z.querySelectorAll('.art[data-key]'));
    var ia = tous.filter(function(a){ return a.classList.contains('ia') && /^IA\|/.test(a.dataset.key); });
    var sel = $('inedSel'), c = sel ? (window.__CT || [])[+sel.value] : null;
    if(!besoin || !c){ attente.fin(); return; }
    bloquerEnvoi(['inedEnv', 'wIned'], true);
    var bando = $('inedBan'), avant = bando ? bando.textContent : '';
    if(bando) bando.textContent = 'L’IA rédige les articles propres à votre besoin…';
    var biblio = tous.filter(function(a){ return ia.indexOf(a) < 0; });
    var prompt = 'BESOIN DÉCRIT PAR LE DEMANDEUR :\n' + besoin + '\n\nType de contrat retenu : « ' + c.nom + ' » (' + c.fam + ').\n\n'
      + 'ARTICLES DE LA TRAME ISSUS DE LA BIBLIOTHÈQUE (déjà validés, ne pas les réécrire) :\n'
      + biblio.map(function(a){ return '- ' + titreArticle(a) + ' : ' + texteArticle(a); }).join('\n')
      + '\n\nARTICLES DÉJÀ PRÉVUS POUR L’IA (clé, titre, premier jet) :\n'
      + (ia.length ? ia.map(function(a){ return '[' + a.dataset.key + '] ' + titreArticle(a) + '\n' + texteArticle(a); }).join('\n\n') : '(aucun)')
      + '\n\nTÂCHE : 1) rédige le texte complet de chacun des articles « déjà prévus pour l’IA » à partir du formulaire seulement : ne reprends jamais la description du besoin dans ces articles (garde sa clé exacte) ; '
      + '2) ajoute dans « nouveaux » UN SEUL article distinct, qui contient exactement la clause décrite dans le besoin et qu’aucun article de la bibliothèque ne contient : '
      + 'titre court + texte complet, sans inventer de contenu. Droit marocain, style juridique, stipulations seulement (aucune note). '
      + 'N’invente pas de chiffres absents du besoin : laisse un blanc à compléter entre crochets.';
    gemini({tache: 'Création assistée', rapide: true, system: SYSTEME, prompt: prompt, max_tokens: 12000,
            schema: {type: 'object', properties: {
              articles: {type: 'array', items: {type: 'object', properties: {key: {type: 'string'}, texte: {type: 'string'}}, required: ['key', 'texte']}},
              nouveaux: {type: 'array', items: {type: 'object', properties: {titre: {type: 'string'}, texte: {type: 'string'}}, required: ['titre', 'texte']}}},
              required: ['articles', 'nouveaux']}})
      .then(function(d){
        var r = lireJSON(d) || {};
        var cles = {}; ia.forEach(function(a){ cles[a.dataset.key] = 1; });
        var liste = (r.articles || []).filter(function(a){ return cles[a.key] && a.texte; }).map(function(a){ return {key: a.key, x: a.texte.trim()}; });
        var nouveaux = (r.nouveaux || []).filter(function(a){ return a.titre && a.texte; }).slice(0, 1).map(function(a){ return {t: a.titre.trim(), x: a.texte.trim()}; });
        var dernier = tous.length ? tous[tous.length - 1].dataset.key : '__debut__';
        P.enregistrerIA('trame', {arts: liste, nouveaux: nouveaux, apres: dernier, modele: d.modele}, ctx);
        attente.fin(); bloquerEnvoi(['inedEnv', 'wIned'], false);
        var n = liste.length + nouveaux.length;
        toast(n ? '<b>' + n + ' article' + (n > 1 ? 's rédigés' : ' rédigé') + ' par l’IA</b> à partir de votre besoin — à relire.' : 'La bibliothèque couvre déjà tout le besoin : aucun article à rédiger.');
      })
      .catch(function(err){ attente.fin(); bloquerEnvoi(['inedEnv', 'wIned'], false); if(bando) bando.textContent = avant; toast('IA indisponible : ' + esc(err.message)); });
  }
  var AJOUTS_IA = new Set();
  P.IA.trame = function(ev){
    var E = creation(); if(!E) return;
    var vIA = versionsIA();
    (ev.arts || []).forEach(function(a){ E.MODIF[a.key] = a.x; TEXTES_IA.add(a.key + '\u0001' + a.x); vIA[a.key] = a.x; });
    if((ev.nouveaux || []).length){
      var ctxA = 'IA' + E.inedCtx, apres = ev.apres;
      E.AJOUTS[ctxA] = [];
      ev.nouveaux.forEach(function(a){
        E.nAjout++;
        var key = 'NEW|' + E.nAjout;
        E.AJOUTS[ctxA].push({key: key, apres: apres, t: a.t, x: a.x});
        AJOUTS_IA.add(key + '\u0001' + a.x);
        vIA[key] = a.x;
        apres = key;
      });
      P.etatsLocaux.creation.ecrire(E);
    }
    if(P.rendreCreation && E.dernierTrame) P.rendreCreation.trame();
    else {
      var z = $('trameBody');
      (ev.arts || []).forEach(function(a){
        var el = z && z.querySelector('.art[data-key="' + CSS.escape(a.key) + '"]'); if(!el) return;
        var p = el.querySelector('[data-txt]'); if(p) p.textContent = a.x;
      });
    }
  };
  /* les articles ajoutés par l'IA portent son badge, même après un nouveau dessin */
  (function(){
    var z = $('trameBody'); if(!z) return;
    var BADGE = '<span class="bia b-ia"><svg class="i" viewBox="0 0 16 16"><use href="#i-warn"/></svg>Rédigé par l\'IA — à revoir intégralement</span>';
    new MutationObserver(function(){
      var E = creation(); if(!E) return;
      var k = 0;
      z.querySelectorAll('.art[data-vous]').forEach(function(a){
        var p = a.querySelector('[data-txt]');
        if(!p || !AJOUTS_IA.has(a.dataset.key + '\u0001' + p.textContent)) return;
        k++;
        var b = a.querySelector('[data-bia]'); if(b && b.innerHTML !== BADGE){ b.innerHTML = BADGE; a.classList.add('ia'); }
      });
      if(!k) return;
      var ti = $('trameTitre'), ban = $('inedBan'), pl = function(n, s, p){ return n + ' ' + (n > 1 ? p : s); };
      if(ti){
        var m = ti.textContent.match(/^(Trame générée — \d+ articles)(?: · (\d+) ajoutés? par vous)?/);
        if(m){ var moi = Math.max(0, (+m[2] || 0) - k);
          var t2 = m[1] + (moi ? ' · ' + pl(moi, 'ajouté par vous', 'ajoutés par vous') : '') + ' · ' + pl(k, 'rédigé par l’IA', 'rédigés par l’IA');
          if(ti.textContent !== t2) ti.textContent = t2; }
      }
      if(ban){
        var m2 = ban.textContent.match(/^(\d+) articles? sur (\d+)/);
        if(m2){ var n = +m2[1] + k, b2 = n + ' article' + (n > 1 ? 's' : '') + ' sur ' + m2[2] + ' rédigé' + (n > 1 ? 's' : '') + ' par l\'IA · aucun export avant revue complète';
          if(ban.textContent !== b2 && !/IA \(/.test(ban.textContent)) ban.textContent = b2; }
      }
    }).observe(z, {childList: true});
  })();

  /* ----------------------------------------------------------------
     2 bis. Contrat d'un fournisseur : le document déposé est lu et
            comparé par l'IA aux clauses du modèle type
     ---------------------------------------------------------------- */
  document.addEventListener('click', function(e){
    var b = e.target.closest && e.target.closest('#btnAnalyse');
    if(!b || b.classList.contains('off') || !P.enSession() || !disponible) return;
    var champ = $('a2Fichier'), fx = champ && champ.__pontFichiers;
    if(!fx || !fx.meta.length){ toast('Déposez le contrat reçu (Word ou PDF) : l’IA l’analysera réellement. Sans fichier, l’analyse affichée est celle du modèle.'); return; }
    var i = +($('refSel') || {}).value, c = (window.__CT || [])[i]; if(!c) return;
    var ctx = P.contexte(), nom = fx.meta[0].nom;
    var attente = reflexion($('a2'), 'L’IA analyse « ' + nom + ' »', ['Lecture du document déposé…', 'Reconnaissance des clauses…', 'Comparaison avec votre modèle type…', 'Classement des écarts critiques et points d’attention…', 'Rédaction des contre-propositions…']);
    bloquerEnvoi(['rapEnv', 'wRap'], true);
    /* le serveur enregistre lui-même l'analyse (rien ne se perd si la page est rechargée pendant l'attente) */
    var resultat = {uid: 'ana' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10),
      c: ctx, qui: (P.compte() || {}).nom || '', nom: nom, i: i};
    fx.pret.then(function(){
      return fetch('/api/ia/analyser', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({
        fichier: fx.meta[0].id, type: {nom: c.nom, fam: c.fam, role: c.role, tiers: c.tiers}, resultat: resultat,
        clauses: c.arts.map(function(a){ return {t: a.t, x: a.x, v: String(a.s || '').replace(/^lib /, '')}; })})});
    }).then(function(r){ return r.json().then(function(d){ if(!r.ok) throw new Error(d.erreur || ('HTTP ' + r.status)); return d; }); })
      .then(function(d){
        var ecarts = (d.ecarts || []).map(function(x){
          return {sujet: String(x.sujet || '').trim(), grav: x.grav === 'cr' ? 'cr' : 'wa', tag: esc(x.tag || ''), recu: esc(x.recu || ''),
                  std: esc(x.std || ''), stdv: esc(x.stdv || 'standard'), prop: esc(x.prop || ''), ia: true};
        }).filter(function(x){ return x.sujet; });
        attente.fin(); bloquerEnvoi(['rapEnv', 'wRap'], false);
        if(!d.enregistre) P.enregistrerIA('analyse', {i: i, nom: nom, tiers: d.tiers || '', ecarts: ecarts, modele: d.modele}, ctx);
        toast('<b>Analyse terminée</b> : ' + ecarts.filter(function(x){ return x.grav === 'cr'; }).length + ' écart(s) critique(s), '
          + ecarts.filter(function(x){ return x.grav === 'wa'; }).length + ' point(s) d’attention dans « ' + esc(nom) + ' ».');
      })
      .catch(function(err){ attente.fin(); bloquerEnvoi(['rapEnv', 'wRap'], false); toast('Analyse IA impossible : ' + esc(err.message)); });
  }, true);
  P.IA.analyse = function(ev){
    var c = (window.__CT || [])[ev.i]; if(!c || !P.EC) return;
    var idx = (ev.ecarts || []).map(function(x){ P.EC.push(x); return P.EC.length - 1; });
    c.ecarts = idx;
    var zone = $('rapZone');
    if(P.rendreCreation && zone && zone.style.display !== 'none' && +($('refSel') || {}).value === ev.i){
      P.rendreCreation.analyse();
      var f = $('a2File'), faux = f ? f.textContent : '';
      if(f) f.textContent = ev.nom;
      var s = $('rapSub'); if(s){ if(faux) s.innerHTML = s.innerHTML.split(esc(faux)).join(esc(ev.nom)); s.innerHTML += ' · <b>analysé par l’IA</b>'; }
      if(ev.tiers){ var t = $('a2Tiers'); if(t) t.innerHTML = esc(ev.tiers) + ' <span class="cv">▾</span>'; }
    }
  };

  /* ----------------------------------------------------------------
     2 ter. Correcteur du contrat d'un partenaire : après l'analyse globale,
     le contrat reçu est revu clause par clause selon les règles de son type
     (prestation, fourniture, location…). Chaque clause porte la correction
     proposée et sa justification ; l'utilisateur accepte, rejette ou modifie
     chacune, puis valide : c'est ce contrat corrigé qui part à Mr.SOUSSI.
     Le bloc n'est pas « data-pont » : ses clics et saisies sont des gestes,
     rejoués comme ceux de la maquette ; tout son état est dans le DOM (donc
     dans l'espace de travail de chaque personne).
     ---------------------------------------------------------------- */
  var STATUT_CC = {conforme: 'Conforme', corriger: 'À corriger', reformuler: 'À reformuler', manquante: 'Clause manquante'};
  /* le bloc est ajouté en fin de #rapZone (le rapport d'analyse) ; la feuille de style le place
     juste après « Conforme », avant le contrat régénéré et l'envoi */
  function blocCorrecteur(creer){
    var b = $('pontCorrecteur'), zone = $('rapZone');
    if(b && zone && b.parentNode !== zone) zone.appendChild(b);
    if(b || !creer || !zone) return b;
    b = document.createElement('div');
    b.id = 'pontCorrecteur'; b.className = 'card pont-analyse pont-correcteur';
    zone.appendChild(b);
    return b;
  }
  /* début et échec de la correction : enregistrés, pour que l'envoi se comporte pareil sur tous les postes */
  P.IA.correctionDebut = function(ev){
    var bloc = blocCorrecteur(true); if(!bloc) return;
    bloc.removeAttribute('data-valide'); bloc.setAttribute('data-attente', '');
    bloc.innerHTML = '<div class="pa-titre"><h2>Contrat corrigé complet</h2><div class="pa-sous">' + esc(ev.nom || '') + ' <span class="mut pa-meta">· en cours…</span></div></div>'
      + '<div class="cbd pa-vide">L’IA corrige le contrat reçu et prépare la version complète.</div>';
  };
  P.IA.correctionEchec = function(ev){
    var bloc = blocCorrecteur(true); if(!bloc) return;
    bloc.removeAttribute('data-attente');
    bloc.innerHTML = '<div class="pa-titre"><h2>Contrat corrigé complet</h2></div><div class="cbd pa-vide">Correction impossible : ' + esc(ev.erreur || '') + '</div>';
  };
  document.addEventListener('click', function(e){
    var b = e.target.closest && e.target.closest('#btnAnalyse');
    if(!b || b.classList.contains('off') || !P.enSession() || !disponible) return;
    var fx = ($('a2Fichier') || {}).__pontFichiers;
    if(!fx || !fx.meta.length) return;
    var c = (window.__CT || [])[+(($('refSel') || {}).value)]; if(!c) return;
    var ctx = P.contexte(), nom = fx.meta[0].nom;
    P.enregistrerIA('correctionDebut', {nom: nom}, ctx);
    var bloc = blocCorrecteur(true); if(!bloc) return;
    var attente = reflexion(bloc, 'L’IA prépare le contrat corrigé complet',
      ['Découpage du contrat en clauses…', 'Règles du type « ' + c.nom + ' »…', 'Vérification de chaque clause…', 'Rédaction des corrections proposées…', 'Recherche des clauses manquantes…']);
    /* le serveur enregistre lui-même le résultat dans le journal (uid fixé ici) : rien ne se perd
       si la page est rechargée ou quittée pendant l'analyse ; la page le reçoit comme toute action */
    var resultat = {uid: 'cor' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10),
      c: ctx, qui: (P.compte() || {}).nom || '', nom: nom};
    var envoye = false;
    fx.pret.then(function(){
      envoye = true;
      return fetch('/api/ia/corriger', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({
        fichier: fx.meta[0].id, system: SYSTEME, type: {nom: c.nom, fam: c.fam, role: c.role}, resultat: resultat,
        clauses: (c.arts || []).map(function(a){ return {t: a.t, x: a.x}; })})});
    }).then(function(r){ return r.json().then(function(d){ if(!r.ok){ var e = new Error(d.erreur || ('HTTP ' + r.status)); e.enregistre = d.enregistre; throw e; } return d; }); })
      .then(function(d){
        attente.fin();
        if(d.enregistre) return;
        P.enregistrerIA('correction', {nom: nom, global: d.global, clauses: d.clauses, manquantes: d.manquantes,
          categorie: d.categorie, regles: d.regles, modele: d.modele}, ctx);
      })
      .catch(function(err){
        attente.fin();
        /* échec déjà noté par le serveur, ou analyse peut-être encore en cours (connexion coupée) : on attend son résultat */
        if(err.enregistre || (envoye && err instanceof TypeError)) return;
        P.enregistrerIA('correctionEchec', {nom: nom, erreur: err.message}, ctx);
      });
  }, true);
  function clauseCC(x, k, manquante){
    var statut = manquante ? 'manquante' : (STATUT_CC[x.statut] ? x.statut : 'conforme');
    var aDecider = statut !== 'conforme' && !!String(x.proposition || '').trim();
    var regles = (manquante ? [x.regle] : (x.regles || [])).filter(Boolean);
    var final = manquante ? '' : String(x.original || '');
    return '<div class="pc-cl" data-cc="' + (manquante ? 'm' : '') + k + '" data-statut="' + statut + '" data-etat="' + (aDecider ? 'attente' : 'conforme') + '"'
      + ' data-titre="' + esc(x.titre || '').replace(/"/g, '&quot;') + '" data-modele="' + esc(x.modele || '').replace(/"/g, '&quot;') + '">'
      + '<div class="pc-h"><b>' + (manquante ? 'Clause à ajouter — ' : 'Clause ' + (k + 1) + ' — ') + esc(x.titre || '') + '</b>'
      + '<span class="pa-tag pc-' + statut + '">' + STATUT_CC[statut] + '</span>'
      + regles.map(function(r){ return '<span class="pc-regle">' + esc(r) + '</span>'; }).join('') + '<span class="pc-decision"></span></div>'
      + (manquante ? '' : '<div class="pc-bloc"><div class="pc-lab">Texte reçu du partenaire</div><div class="pc-orig">' + paragraphes(x.original) + '</div></div>')
      + (aDecider ? '<div class="pc-bloc pc-prop"><div class="pc-lab">' + (manquante ? 'Clause proposée' : 'Correction proposée') + '</div><div class="pc-propt">' + paragraphes(x.proposition) + '</div></div>' : '')
      + '<div class="pc-just"><b>Justification :</b> ' + esc(x.justification || '—') + '</div>'
      + '<div class="pc-final-z" style="display:none"><div class="pc-lab">Texte retenu</div><div class="pc-final-v"></div></div>'
      + '<div class="pc-edit" style="display:none"><textarea class="inp" data-cc-txt rows="8"></textarea>'
      + '<div class="row" style="gap:7px;margin-top:8px"><button class="btn sm p" data-cc-save>Enregistrer ma version</button><button class="btn sm g" data-cc-annuler>Annuler</button></div></div>'
      + '<div class="row pc-act" style="gap:7px">'
      + (aDecider ? '<button class="btn sm p" data-cc-acc>Accepter</button><button class="btn sm" data-cc-rej>Rejeter</button>' : '')
      + '<button class="btn sm' + (aDecider ? '' : ' g') + '" data-cc-mod>Modifier</button></div>'
      + '<div class="pc-texte" hidden>' + esc(final) + '</div>'
      + '<div class="pc-orig-brut" hidden>' + esc(manquante ? '' : x.original || '') + '</div>'
      + '<div class="pc-prop-brut" hidden>' + esc(x.proposition || '') + '</div>'
      + '</div>';
  }
  P.IA.correction = function(ev){
    var bloc = blocCorrecteur(true); if(!bloc) return;
    var cl = ev.clauses || [], mq = ev.manquantes || [];
    bloc.setAttribute('data-nom', ev.nom || ''); bloc.setAttribute('data-fichier', ev.fichier || '');
    bloc.setAttribute('data-langue', ev.langue || 'fr');
    bloc.removeAttribute('data-valide'); bloc.removeAttribute('data-attente');
    bloc.innerHTML = '<div class="pa-titre"><h2>Correction clause par clause</h2><div class="pa-sous">Importer un contrat existant d’un modèle prestataire'
      + ' <span class="mut pa-meta">· ' + esc(ev.nom || '') + (ev.categorie ? ' · règles « ' + esc(ev.categorie) + ' »' : '') + (ev.modele ? ' · ' + esc(ev.modele) : '') + '</span></div></div>'
      + '<div class="cbd">'
      + rubrique('Analyse globale du contrat', null, paragraphes(ev.global) || '<p class="mut">—</p>')
      + '<section class="pa-r"><h4>Règles de vérification appliquées <span class="pa-n">' + (ev.regles || []).length + '</span></h4><ul class="pc-regles">'
      + (ev.regles || []).map(function(r){ return '<li><span class="pc-regle">' + esc(r.code) + '</span> ' + esc(r.texte) + '</li>'; }).join('') + '</ul></section>'
      + '<section class="pa-r"><h4>Clauses du contrat <span class="pa-n">' + cl.length + '</span></h4><div class="pc-liste">'
      + cl.map(function(x, k){ return clauseCC(x, k, false); }).join('') + '</div></section>'
      + (mq.length ? '<section class="pa-r"><h4>Clauses manquantes <span class="pa-n">' + mq.length + '</span></h4><div class="pc-liste">'
          + mq.map(function(x, k){ return clauseCC(x, k, true); }).join('') + '</div></section>' : '')
      + '<div class="pc-fin"><span class="pc-resume"></span><button class="btn p" data-cc-final>Créer le contrat corrigé complet</button>'
      + '<button class="btn p" data-cc-valider>Valider les corrections</button></div>'
      + '<div class="pf-zone"></div>'
      + '</div>';
    /* seul le contrat corrigé complet est affiché : les corrections de l'IA y sont appliquées
       directement (l'utilisateur garde la main en modifiant chaque article) */
    [].forEach.call(bloc.querySelectorAll('.pc-cl[data-etat="attente"]'), function(c){ decider(c, 'accepte', c.querySelector('.pc-prop-brut').textContent); });
    majCorrecteur(bloc);
    construireFinal(bloc);
  };

  /* ----------------------------------------------------------------
     Contrat corrigé complet : une fois les suggestions traitées, le contrat
     est reconstruit du début à la fin (préambule, articles dans l'ordre du
     contrat reçu, clauses ajoutées, signatures) avec les décisions de
     l'utilisateur : corrections acceptées ou modifiées, textes du partenaire
     conservés, et écarts acceptés ou modifiés dans le rapport d'analyse.
     Chaque article reste modifiable ; c'est ce contrat qui part à Mr.SOUSSI.
     ---------------------------------------------------------------- */
  var LIB_CORR = {accepte: 'Corrigé par l’IA', modifie: 'Modifié par l’utilisateur', rejete: 'Texte du partenaire', conforme: 'Texte du partenaire'};
  var LIB_AJOUT = {accepte: 'Clause ajoutée par l’IA', modifie: 'Clause ajoutée, modifiée par l’utilisateur'};
  function attr(t){ return esc(t || '').replace(/"/g, '&quot;'); }
  function construireFinal(bloc){
    var zone = bloc.querySelector('.pf-zone'); if(!zone) return;
    var c = (window.__CT || [])[+(($('refSel') || {}).value)] || {};
    var norm = function(s){ return String(s || '').toLowerCase().replace(/\s+/g, ' ').trim(); };
    var items = [].slice.call(bloc.querySelectorAll('.pc-cl')).map(function(cl){
      var etat = cl.dataset.etat, manquante = cl.dataset.statut === 'manquante';
      var x = cl.querySelector('.pc-texte').textContent.trim();
      if(!x) return null;   /* clause manquante rejetée : absente du contrat */
      return {t: cl.dataset.titre, modele: cl.dataset.modele, x: x, avant: cl.querySelector('.pc-orig-brut').textContent.trim(),
              lib: manquante ? (LIB_AJOUT[etat] || 'Clause ajoutée') : (LIB_CORR[etat] || 'Texte du partenaire')};
    }).filter(Boolean);
    /* écarts du rapport d'analyse acceptés ou modifiés par l'utilisateur : ils remplacent la clause
       correspondante, ou s'ajoutent s'il n'y en a pas */
    var E = creation(), modif = (E && E.MODIF) || {};
    (window.__decisionsEcarts ? window.__decisionsEcarts() : []).forEach(function(e){
      if(e.etat !== 'accepte' && e.etat !== 'modifie') return;
      var x = e.etat === 'modifie' && modif.hasOwnProperty(e.key) ? String(modif[e.key]) : e.x;
      var lib = e.etat === 'modifie' ? 'Écart modifié par l’utilisateur' : 'Écart accepté (rapport d’analyse)';
      var cible = items.filter(function(it){ return norm(it.modele) === norm(e.t) || norm(it.t) === norm(e.t); })[0];
      if(cible){ cible.x = x; cible.lib = lib; }
      else items.push({t: e.t, modele: e.t, x: x, avant: '', lib: lib});
    });
    var tiers = txt($('a2Tiers')).replace(/▾/g, '').trim() || c.tiers || 'le cocontractant';
    var en = /^en/.test(bloc.getAttribute('data-langue') || '');   /* contrat en anglais : le contrat corrigé reste en anglais */
    zone.innerHTML = '<section class="pf-contrat"' + (en ? ' lang="en"' : '') + '>'
      + '<div class="pf-tete"><h2>Contrat corrigé complet</h2><div class="pf-sous">' + esc(c.nom || '') + ' · avec ' + esc(tiers)
      + ' · ' + items.length + ' articles — vérifiez-le : chaque article peut encore être modifié avant l’envoi</div>'
      + '<div class="pf-outils" data-pont><button class="btn sm p" data-pont-pfstyle="voir">Voir le contrat corrigé (même présentation que l’original)</button>'
      + '<button class="btn sm" data-pont-pfstyle="dl">Télécharger en Word</button><span class="mut pf-outils-msg"></span></div></div>'
      + (en ? '<div class="pf-bloc"><h4>Preamble — the Parties</h4><p><b>Les Domaines Agricoles SA</b>, a public limited company governed by Moroccan law, having its registered office in Casablanca, '
              + 'hereinafter « Les Domaines Agricoles », <i>of the one part</i>,</p><p>and <b>' + esc(tiers) + '</b>, hereinafter « the Contracting Party », <i>of the other part</i>.</p></div>'
            : '<div class="pf-bloc"><h4>Préambule — les parties</h4><p><b>Les Domaines Agricoles SA</b>, société anonyme de droit marocain, dont le siège est à Casablanca, '
              + 'ci-après « Les Domaines Agricoles », <i>d’une part</i>,</p><p>et <b>' + esc(tiers) + '</b>, ci-après « ' + esc(c.role || 'le Cocontractant') + ' », <i>d’autre part</i>.</p></div>')
      + '<div class="pf-liste">' + items.map(articleFinal).join('') + '</div>'
      + '<div class="pf-supprimes" hidden></div>'
      + (en ? '<div class="pf-bloc pf-sign"><h4>Signatures</h4><div class="pf-sg"><div>For Les Domaines Agricoles<br><span class="mut">Name, title, signature and stamp</span></div>'
              + '<div>For ' + esc(tiers) + '<br><span class="mut">Name, title, signature and stamp</span></div></div></div>'
            : '<div class="pf-bloc pf-sign"><h4>Signatures</h4><div class="pf-sg"><div>Pour Les Domaines Agricoles<br><span class="mut">Nom, qualité, signature et cachet</span></div>'
              + '<div>Pour ' + esc(tiers) + '<br><span class="mut">Nom, qualité, signature et cachet</span></div></div></div>')
      + '</section>';
    majCorrecteur(bloc);
  }
  /* un article du contrat corrigé complet : Modifier, Ajouter un article (après celui-ci), Supprimer */
  function articleFinal(it, k){
    return '<div class="pf-art" data-pf="' + k + '" data-titre="' + attr(it.t) + '" data-modele="' + attr(it.modele) + '" data-lib="' + attr(it.lib) + '">'
      + '<div class="pf-h"><h4>Article ' + (k + 1) + ' — <span class="pf-titre">' + esc(it.t) + '</span></h4><span class="pa-tag pf-src">' + esc(it.lib) + '</span></div>'
      + '<div class="pf-txt">' + paragraphes(it.x) + '</div>'
      + '<div class="pf-edit" style="display:none"><input class="inp" data-pf-tit placeholder="Titre de l’article">'
      + '<textarea class="inp" data-pf-txt rows="7" placeholder="Texte de l’article"></textarea>'
      + '<div class="row" style="gap:7px;margin-top:8px"><button class="btn sm p" data-pf-save>Enregistrer</button><button class="btn sm g" data-pf-annuler>Annuler</button></div></div>'
      + '<div class="pf-confirmer" style="display:none"><span>Supprimer cet article du contrat ?</span>'
      + '<button class="btn sm p" data-pf-oui>Supprimer</button><button class="btn sm g" data-pf-non>Annuler</button></div>'
      + '<div class="row pf-act"><button class="btn sm" data-pf-mod>Modifier</button><button class="btn sm g" data-pf-add>+ Ajouter un article</button>'
      + '<button class="btn sm g" data-pf-del>× Supprimer</button></div>'
      + '<div class="pf-texte" hidden>' + esc(it.x) + '</div><div class="pf-avant" hidden>' + esc(it.avant) + '</div></div>';
  }
  /* numéros des articles après un ajout ou une suppression */
  function renumeroter(liste){
    [].forEach.call(liste.querySelectorAll(':scope > .pf-art'), function(a, k){
      a.setAttribute('data-pf', k);
      var h = a.querySelector('.pf-h h4'); if(h) h.firstChild.textContent = 'Article ' + (k + 1) + ' — ';
    });
    var s = liste.closest('.pf-contrat').querySelector('.pf-sous'), n = liste.querySelectorAll(':scope > .pf-art').length;
    if(s) s.innerHTML = s.innerHTML.replace(/\d+ articles? —/, n + ' article' + (n > 1 ? 's' : '') + ' —');
  }
  document.addEventListener('click', function(e){
    var t = e.target.closest && e.target.closest('#pontCorrecteur .pf-art button'); if(!t) return;
    var art = t.closest('.pf-art'), liste = art.parentNode, ed = art.querySelector('.pf-edit'), ta = art.querySelector('[data-pf-txt]'), ti = art.querySelector('[data-pf-tit]');
    var cf = art.querySelector('.pf-confirmer');
    if(t.hasAttribute('data-pf-mod')){ ti.value = art.dataset.titre; ta.value = art.querySelector('.pf-texte').textContent; ed.style.display = ''; return; }
    if(t.hasAttribute('data-pf-annuler')){
      if(art.hasAttribute('data-pf-nouveau') && !art.querySelector('.pf-texte').textContent.trim()){ art.remove(); renumeroter(liste); return; }   /* ajout abandonné */
      ed.style.display = 'none'; return;
    }
    if(t.hasAttribute('data-pf-save')){
      var v = ta.value.trim(), tt = ti.value.trim() || art.dataset.titre || 'Nouvel article';
      if(!v){ if(!P.rejeu) toast('Le texte de l’article est vide.'); return; }
      var lib = art.hasAttribute('data-pf-nouveau') ? 'Ajouté par l’utilisateur' : 'Modifié par l’utilisateur';
      art.querySelector('.pf-texte').textContent = v;
      art.querySelector('.pf-txt').innerHTML = paragraphes(v);
      art.setAttribute('data-titre', tt); art.querySelector('.pf-titre').textContent = tt;
      art.setAttribute('data-lib', lib); art.querySelector('.pf-src').textContent = lib;
      ed.style.display = 'none';
      return;
    }
    if(t.hasAttribute('data-pf-add')){
      var d = document.createElement('div');
      d.innerHTML = articleFinal({t: 'Nouvel article', modele: '', x: '', avant: '', lib: 'Ajouté par l’utilisateur'}, 0);
      var n = d.firstChild; n.setAttribute('data-pf-nouveau', '');
      art.parentNode.insertBefore(n, art.nextSibling);
      renumeroter(liste);
      n.querySelector('[data-pf-tit]').value = ''; n.querySelector('.pf-edit').style.display = '';
      if(!P.rejeu){ n.scrollIntoView({block: 'center', behavior: 'smooth'}); n.querySelector('[data-pf-tit]').focus(); }
      return;
    }
    if(t.hasAttribute('data-pf-del')){ cf.style.display = ''; return; }
    if(t.hasAttribute('data-pf-non')){ cf.style.display = 'none'; return; }
    if(t.hasAttribute('data-pf-oui')){
      /* supprimé : gardé à part pour que Mr.SOUSSI voie ce qui a été retiré */
      var x = art.querySelector('.pf-texte').textContent.trim(), sup = art.closest('.pf-contrat').querySelector('.pf-supprimes');
      if(x && !art.hasAttribute('data-pf-nouveau') && sup){
        var r = document.createElement('div'); r.setAttribute('data-t', art.dataset.titre); r.setAttribute('data-lib', art.dataset.lib); r.textContent = x;
        sup.appendChild(r);
      }
      art.remove(); renumeroter(liste);
    }
  });
  var DECISION = {accepte: 'Correction acceptée', rejete: 'Rejetée — texte d’origine conservé', modifie: 'Modifiée par vous', conforme: ''};
  function decider(cl, etat, texte){
    cl.setAttribute('data-etat', etat);
    cl.querySelector('.pc-texte').textContent = texte;
    var manquante = cl.dataset.statut === 'manquante';
    var lib = etat === 'rejete' && manquante ? 'Rejetée — clause non ajoutée' : DECISION[etat];
    cl.querySelector('.pc-decision').innerHTML = lib ? '<span class="pa-tag pc-d-' + etat + '">' + lib + '</span>' : '';
    var z = cl.querySelector('.pc-final-z'), voir = etat === 'modifie';
    z.style.display = voir ? '' : 'none';
    cl.querySelector('.pc-final-v').innerHTML = voir ? paragraphes(texte) : '';
    cl.querySelector('.pc-edit').style.display = 'none';
  }
  function majCorrecteur(bloc){
    var cls = [].slice.call(bloc.querySelectorAll('.pc-cl')), n = function(e){ return cls.filter(function(c){ return c.dataset.etat === e; }).length; };
    var reste = n('attente'), v = bloc.querySelector('[data-cc-valider]'), r = bloc.querySelector('.pc-resume');
    if(v) v.classList.toggle('off', reste > 0);
    var final = bloc.querySelector('.pf-contrat'), bf = bloc.querySelector('[data-cc-final]');
    if(bf){ bf.classList.toggle('off', reste > 0); bf.textContent = final ? 'Recréer le contrat corrigé complet' : 'Créer le contrat corrigé complet'; }
    if(r) r.innerHTML = bloc.hasAttribute('data-valide')
      ? '<b style="color:var(--ok-text)">Contrat corrigé complet envoyé</b> à la Direction Juridique.'
      : (reste ? '<b>' + reste + '</b> suggestion' + (reste > 1 ? 's' : '') + ' à accepter, rejeter ou modifier, puis le contrat corrigé complet sera créé'
               : final ? '<b style="color:var(--ok-text)">Prêt</b> : le contrat corrigé complet ci-dessous partira avec « Envoyer à la Direction Juridique »'
                       : 'Toutes les suggestions sont traitées')
        + ' · ' + n('accepte') + ' acceptée(s) · ' + n('rejete') + ' rejetée(s) · ' + n('modifie') + ' modifiée(s)';
  }
  /* « Envoyer à la Direction Juridique » envoie la version corrigée. Tant que la correction tourne ou
     qu'une suggestion n'est pas traitée, l'envoi attend. La décision ne dépend que de l'état enregistré
     du bloc : elle est identique en direct et au rejeu. */
  document.addEventListener('click', function(e){
    var b = e.target.closest && e.target.closest('#rapEnv'); if(!b || b.classList.contains('off')) return;
    var bloc = $('pontCorrecteur'); if(!bloc) return;
    var reste = bloc.querySelectorAll('.pc-cl[data-etat="attente"]');
    if(bloc.hasAttribute('data-attente') || reste.length){
      e.preventDefault(); e.stopImmediatePropagation();
      if(!P.rejeu){
        toast(bloc.hasAttribute('data-attente')
          ? 'La correction clause par clause est en cours : l’envoi sera possible dès qu’elle sera affichée.'
          : '<b>' + reste.length + ' suggestion' + (reste.length > 1 ? 's' : '') + '</b> de la correction clause par clause à accepter, rejeter ou modifier avant l’envoi.');
        (reste[0] || bloc).scrollIntoView({block: 'center', behavior: 'smooth'});
      }
      return;
    }
    if(bloc.querySelector('.pc-cl') && !bloc.querySelector('.pf-contrat')){
      /* le contrat corrigé complet n'existe pas encore : il est créé, à vérifier avant l'envoi */
      e.preventDefault(); e.stopImmediatePropagation();
      construireFinal(bloc);
      if(!P.rejeu){
        toast('<b>Contrat corrigé complet créé</b> : vérifiez-le, puis cliquez de nouveau sur « Envoyer à la Direction Juridique ».');
        var pf = bloc.querySelector('.pf-contrat'); if(pf) pf.scrollIntoView({block: 'start', behavior: 'smooth'});
      }
      return;
    }
    if(bloc.querySelector('.pc-cl')){ bloc.setAttribute('data-valide', ''); majCorrecteur(bloc); }
  }, true);
  document.addEventListener('click', function(e){
    var t = e.target.closest && e.target.closest('#pontCorrecteur button'); if(!t) return;
    var bloc = t.closest('#pontCorrecteur'), cl = t.closest('.pc-cl');
    if(t.hasAttribute('data-cc-final')){
      if(t.classList.contains('off')){ if(!P.rejeu) toast('Acceptez, rejetez ou modifiez d’abord chaque suggestion.'); return; }
      construireFinal(bloc);
      if(!P.rejeu){ var pf = bloc.querySelector('.pf-contrat'); if(pf) pf.scrollIntoView({block: 'start', behavior: 'smooth'}); }
      return;
    }
    if(t.closest('.pf-art')) return;   /* boutons du contrat corrigé complet : traités plus haut */
    if(t.hasAttribute('data-cc-valider')){
      if(t.classList.contains('off')){ toast('Acceptez, rejetez ou modifiez chaque suggestion avant de valider.'); return; }
      bloc.setAttribute('data-valide', '');
      majCorrecteur(bloc);
      toast('<b>Corrections validées.</b> Envoyez le contrat à la Direction Juridique : il part dans sa version corrigée.');
      return;
    }
    if(!cl) return;
    var orig = cl.querySelector('.pc-orig-brut').textContent, prop = cl.querySelector('.pc-prop-brut').textContent;
    if(t.hasAttribute('data-cc-acc')) decider(cl, 'accepte', prop);
    else if(t.hasAttribute('data-cc-rej')) decider(cl, 'rejete', orig);
    else if(t.hasAttribute('data-cc-mod')){
      var ta = cl.querySelector('[data-cc-txt]');
      ta.value = cl.dataset.etat === 'attente' ? prop : cl.querySelector('.pc-texte').textContent || prop;
      cl.querySelector('.pc-edit').style.display = '';
      return;
    }
    else if(t.hasAttribute('data-cc-annuler')){ cl.querySelector('.pc-edit').style.display = 'none'; return; }
    else if(t.hasAttribute('data-cc-save')){
      var v = cl.querySelector('[data-cc-txt]').value.trim();
      if(!v){ toast('Le texte de la clause est vide.'); return; }
      decider(cl, 'modifie', v);
    }
    else return;
    majCorrecteur(bloc);
    /* dernière suggestion traitée, ou décision changée : le contrat corrigé complet est (re)créé */
    if(!bloc.querySelector('.pc-cl[data-etat="attente"]')) construireFinal(bloc);
  });
  /* le contrat corrigé, dans l'ordre du document puis les clauses ajoutées */
  function contratCorrige(){
    var bloc = $('pontCorrecteur'); if(!bloc || !bloc.hasAttribute('data-valide')) return null;
    var arts = bloc.querySelectorAll('.pf-contrat .pf-art');
    if(arts.length) return [].slice.call(arts).map(function(a){   /* le contrat corrigé complet, tel que vérifié */
      return {t: a.dataset.titre, modele: a.dataset.modele, x: a.querySelector('.pf-texte').textContent.trim(), lib: a.dataset.lib,
              avant: a.querySelector('.pf-avant').textContent.trim(), complet: true};
    }).filter(function(a){ return a.x; });
    return [].slice.call(bloc.querySelectorAll('.pc-cl')).map(function(cl){
      return {t: cl.dataset.titre, modele: cl.dataset.modele, x: cl.querySelector('.pc-texte').textContent.trim(), etat: cl.dataset.etat,
              manquante: cl.dataset.statut === 'manquante'};
    }).filter(function(a){ return a.x; });
  }
  var LIB_ETAT = {accepte: 'correction acceptée', rejete: 'texte du partenaire', modifie: 'modifié par l’utilisateur', conforme: 'texte du partenaire, conforme'};

  /* ----------------------------------------------------------------
     3. Envoi à Mehdi Soussi : ce que l'utilisateur a corrigé ou que l'IA a
        adapté part avec le contrat, et Gemini établit la fiche de validation
     ---------------------------------------------------------------- */
  var CONTENEUR = {gen: 'genBody', rap: 'rapContratBody', ined: 'trameBody'};
  var _env = window.__envoyerAValider;
  if(_env) window.__envoyerAValider = function(o){
    var ref = _env.apply(this, arguments);
    var E = creation();
    /* les articles modifiés (par l'utilisateur ou par l'IA) figurent dans le contrat reçu par Mr.SOUSSI */
    if(o && (o.mode === 'gen' || o.mode === 'ined') && E && window.__corrMod && window.__corrAdd) envoyerArticles(ref, o, E);
    /* contrat d'un partenaire passé au correcteur et validé : c'est sa version corrigée qui part.
       Une clause rattachée à un article du modèle le remplace ; les autres sont ajoutées ;
       les articles du modèle sans équivalent dans le contrat corrigé sont retirés. */
    var corrige = o && o.mode === 'rap' && window.__corrMod ? contratCorrige() : null, cR = corrige && (window.__CT || [])[o.type];
    if(cR && corrige.length && corrige[0].complet){
      /* contrat corrigé complet : il remplace entièrement le modèle, dans son ordre, et chaque
         article garde son origine pour l'affichage chez Mr.SOUSSI */
      cR.arts.forEach(function(m, i){ if(!window.__corrSupprime(ref, i)) window.__corrSup(ref, i); });
      corrige.forEach(function(a){ window.__corrAdd(ref, a.t, a.x); });
      var supprimes = [].map.call(document.querySelectorAll('#pontCorrecteur .pf-supprimes > div'), function(r){
        return {t: r.getAttribute('data-t'), x: r.textContent, de: /IA/.test(r.getAttribute('data-lib') || '') ? 'ia' : 'partenaire'};
      });
      ORIGINE[ref] = {mod: {}, sup: supprimes, add: corrige.map(function(a){ return {par: 'corr', lib: a.lib, avant: a.avant && a.avant !== a.x ? a.avant : ''}; })};
    }
    else if(cR){
      var pris = {};
      corrige.forEach(function(a){
        var n = -1;
        if(a.modele) cR.arts.forEach(function(m, i){ if(n < 0 && !pris[i] && m.t === a.modele) n = i; });
        if(n >= 0){ pris[n] = 1; if(a.x !== cR.arts[n].x) window.__corrMod(ref, n, a.x); }
        else window.__corrAdd(ref, a.t, a.x);
      });
      cR.arts.forEach(function(m, i){ if(!pris[i] && !window.__corrSupprime(ref, i)) window.__corrSup(ref, i); });
    }
    if(o && o.mode && CONTENEUR[o.mode]){
      ficheEnAttente(ref);   /* chez Mr.SOUSSI : « l'IA analyse le contrat » jusqu'à la fiche */
      if(P.enSession()){ if(disponible) fiche(ref, o, P.contexte()); else P.enregistrerIA('fiche', {ref: ref, fiche: null}); }
    }
    if(ORIGINE[ref]) marquerCarte(ref);
    return ref;
  };
  /* « Rédiger depuis un modèle » et « Rédaction de contrat guidée » : le contrat tel qu'affiché part
     chez Mr.SOUSSI, avec ce que l'utilisateur y a changé : un article modifié (badge « Modifié par
     vous ») garde la version qu'il remplace — celle de l'IA, sinon celle du modèle —, un article ajouté
     par l'utilisateur est signalé comme tel, un article supprimé est listé avec son texte. */
  var ORIGINE = {};   // réf → {mod: {n° d'article du modèle: info}, add: [info], sup: [{t, x, de}]} ; info = {par: 'util'|'ia', avant, de, ajout}
  var TEXTE_NOUVEL_ARTICLE = 'Saisissez ici le texte de cet article.';
  P.origineArticles = function(ref){ return ORIGINE[ref] || null; };   /* export vers la base (pont/base.js) */
  /* un article retiré des ajouts (ex. par Mr.SOUSSI dans « Modifier le contrat ») : son étiquette d'origine
     part avec lui (les suivantes ne se décalent pas) et il rejoint la liste des articles supprimés */
  /* un article inséré au milieu des ajouts (ex. par Mr.SOUSSI) : place vide dans les étiquettes d'origine,
     pour que celles des articles suivants restent en face de leur article */
  var _insererAjout = window.__corrAddApres;
  if(_insererAjout) window.__corrAddApres = function(ref, k){
    _insererAjout.apply(this, arguments);
    var g = ORIGINE[ref]; if(g && g.add && k + 1 <= g.add.length) g.add.splice(k + 1, 0, null);
  };
  var _retirerAjout = window.__corrDelAdd;
  if(_retirerAjout) window.__corrDelAdd = function(ref, k){
    var g = ORIGINE[ref], a = (window.__corrAjouts ? window.__corrAjouts(ref) : [])[k];
    _retirerAjout.apply(this, arguments);
    if(g && g.add && a){
      g.add.splice(k, 1);
      (g.sup = g.sup || []).push({t: a.t, x: a.x, de: 'partenaire', par: document.body.classList.contains('r-ferme') ? 'util' : 'jur'});
    }
  };
  function envoyerArticles(ref, o, E){
    var cM = (window.__CT || [])[o.type], z = $(CONTENEUR[o.mode]); if(!cM || !z) return;
    var vIA = versionsIA(), pre = 'T' + o.type + '|', orig = ORIGINE[ref] = {mod: {}, add: [], sup: []};
    var dt = E.dernierTrame, brut = function(titre){ var a = dt && (dt.tout || []).filter(function(x){ return x.t === titre; })[0]; return a ? a.x : ''; };
    var info = function(el, key, avantDefaut){
      if(/^NEW\|/.test(key) && !vIA.hasOwnProperty(key) && el.hasAttribute('data-vous')) return {par: 'util', ajout: true};
      if(!/Modifié par vous/.test(txt(el.querySelector('[data-bia]')))) return {par: 'ia'};
      var ia = vIA.hasOwnProperty(key) || /^IA\|/.test(key);
      return {par: 'util', avant: vIA.hasOwnProperty(key) ? vIA[key] : avantDefaut, de: ia ? 'ia' : 'modele'};
    };
    var presents = {};
    [].slice.call(z.querySelectorAll('.art[data-key]')).forEach(function(el){
      var key = el.dataset.key; presents[key] = 1;
      if(key.indexOf(pre) === 0){
        if(!E.MODIF.hasOwnProperty(key)) return;
        var titre = key.slice(pre.length), n = -1;
        cM.arts.forEach(function(a, i){ if(n < 0 && a.t === titre) n = i; });
        if(n < 0 || E.MODIF[key] === cM.arts[n].x) return;
        window.__corrMod(ref, n, E.MODIF[key]);
        orig.mod[n] = info(el, key, cM.arts[n].x);
      }
      else if(o.mode === 'ined' || /^NEW\|/.test(key)){   /* articles rédigés pour le besoin ou ajoutés : à la suite du modèle */
        var x = E.MODIF.hasOwnProperty(key) ? E.MODIF[key] : texteArticle(el);
        if(!x || x === TEXTE_NOUVEL_ARTICLE) return;
        window.__corrAdd(ref, titreArticle(el), x);
        orig.add.push(info(el, key, brut(titreArticle(el))));
      }
    });
    /* articles supprimés par l'utilisateur : ceux du modèle, et ceux que l'IA avait rédigés pour la trame */
    cM.arts.forEach(function(a, n){
      if(!E.SUPPR || !E.SUPPR[pre + a.t] || presents[pre + a.t]) return;
      if(!(window.__corrSupprime && window.__corrSupprime(ref, n))) window.__corrSup(ref, n);
      orig.sup.push({t: a.t, x: E.MODIF.hasOwnProperty(pre + a.t) ? E.MODIF[pre + a.t] : a.x, de: 'modele'});
    });
    if(o.mode === 'ined' && dt) (dt.tout || []).forEach(function(a){
      var key = 'IA|' + a.t;
      if(a.s === 'ia' && E.SUPPR && E.SUPPR[key] && !presents[key]) orig.sup.push({t: a.t, x: vIA[key] || a.x, de: 'ia'});
    });
    if(!Object.keys(orig.mod).length && !orig.add.length && !orig.sup.length) delete ORIGINE[ref];
  }
  /* chez Mr.SOUSSI : les changements de l'utilisateur, sur la carte et dans le contrat complet */
  function typeDe(ref, card){ return (window.__CT || [])[window.__typeDeContrat ? window.__typeDeContrat(ref) : (+card.dataset.ct || 0)]; }
  function bilanUtil(ref){
    var g = ORIGINE[ref]; if(!g) return null;
    var corr = (g.add || []).filter(function(i){ return i.par === 'corr'; });
    if(corr.length) return {corr: corr.length, ajout: corr.filter(function(i){ return /^Ajouté par l’utilisateur/.test(i.lib); }).length,
                            util: corr.filter(function(i){ return /utilisateur/.test(i.lib) && !/^Ajouté par l’utilisateur/.test(i.lib); }).length,
                            ia: corr.filter(function(i){ return /IA|Écart/.test(i.lib) && !/utilisateur/.test(i.lib); }).length, sup: (g.sup || []).filter(function(x){ return x.par !== 'jur'; }).length};
    var l = Object.keys(g.mod).map(function(n){ return g.mod[n]; }).concat(g.add).filter(function(i){ return i.par === 'util'; });
    return {mod: l.filter(function(i){ return !i.ajout; }).length, add: l.filter(function(i){ return i.ajout; }).length, sup: (g.sup || []).length};
  }
  function resumeCorr(b){
    return b.ia + ' corrigé(s) ou ajouté(s) par l’IA, ' + b.util + ' modifié(s) par l’utilisateur, ' + b.ajout + ' ajouté(s) par l’utilisateur, '
      + (b.corr - b.ia - b.util - b.ajout) + ' texte(s) du partenaire conservé(s)' + (b.sup ? ', ' + b.sup + ' supprimé(s) par l’utilisateur' : '');
  }
  function texteBilan(b){
    var p = [], s = function(n, un, plusieurs){ return n + ' article' + (n > 1 ? 's ' + plusieurs : ' ' + un); };
    if(b.corr) return 'contrat du partenaire corrigé, ' + b.corr + ' articles : ' + resumeCorr(b);
    if(b.mod) p.push(s(b.mod, 'modifié', 'modifiés'));
    if(b.add) p.push(s(b.add, 'ajouté', 'ajoutés'));
    if(b.sup) p.push(s(b.sup, 'supprimé', 'supprimés'));
    return p.join(', ');
  }
  function marquerCarte(ref){
    var card = document.querySelector('#s10 .card[data-ref="' + CSS.escape(ref) + '"]'); if(!card) return;
    var bl = bilanUtil(ref), resume = bl && texteBilan(bl), b = card.querySelector('[data-pont-modifs]');
    if(!resume){ if(b) b.remove(); return; }
    if(!b){
      var cbd = card.querySelector('.cbd'); if(!cbd) return;
      b = document.createElement('div'); b.setAttribute('data-pont', ''); b.setAttribute('data-pont-modifs', ''); b.className = 'pont-modifs';
      var f = cbd.querySelector('.fsy, [data-pont-fiche-attente]');
      if(f) f.parentNode.insertBefore(b, f); else cbd.appendChild(b);
    }
    var t = bl.corr
      ? '<div class="pont-corr-recu"><div><b>📄 Contrat corrigé complet reçu</b> — ' + bl.corr + ' articles : ' + resumeCorr(bl) + '.</div>'
        + '<button class="btn sm p" data-pont-voir-corrige>Voir le contrat corrigé complet</button></div>'
      : '<b>✎ Changements de l’utilisateur : ' + resume + '</b> par rapport au contrat généré'
        + ' — « Voir le contrat complet » les signale, avec la version remplacée ou supprimée.';
    if(b.innerHTML !== t) b.innerHTML = t;
    /* contrat créé « à partir d'un partenaire » : Mr.SOUSSI ne reçoit que le contrat corrigé complet,
       ouvert d'office (la fiche de validation et « le point à relire » sont masqués par la feuille de style) */
    if(bl.corr){
      card.classList.add('pont-carte-corrigee');
      /* compteurs de l'ancienne analyse (« 4 à relire », « écarts critiques à arbitrer ») : sans objet ici */
      [].forEach.call(card.querySelectorAll('.cbd > .row *'), function(el){
        if(!el.children.length && /articles? validés?|à relire|écarts? critiques?/.test(el.textContent) && el.style.display !== 'none') el.style.display = 'none';
      });
    }
  }
  /* « Voir le contrat corrigé complet » : ouvre le contrat complet de la carte (affichage seulement) */
  document.addEventListener('click', function(e){
    var v = e.target.closest && e.target.closest('[data-pont-voir-corrige]'); if(!v) return;
    var card = v.closest('.card'), box = card && card.querySelector('.ctcomplet');
    if(!box){ var bc = card && card.querySelector('button[data-complet]'); if(bc) bc.click(); box = card && card.querySelector('.ctcomplet'); }
    if(box) box.scrollIntoView({block: 'start', behavior: 'smooth'});
  });
  function marquerContrat(card){
    var ref = card.dataset.ref, g = ref && ORIGINE[ref], box = card.querySelector('.ctcomplet'), c = ref && typeDe(ref, card);
    if(!g || !box || !c || box.hasAttribute('data-pont-marque')) return;
    box.setAttribute('data-pont-marque', '');
    if((g.add || []).some(function(i){ return i.par === 'corr'; })){   /* contrat d'un partenaire : c'est le contrat corrigé complet */
      var tk = box.querySelector('.tk'); if(tk) tk.textContent = tk.textContent.replace(/^CONTRAT COMPLET/, 'CONTRAT CORRIGÉ COMPLET');
      /* « Le point à relire » de la maquette montre un écart non corrigé : il contredirait le contrat corrigé */
      [].forEach.call(box.querySelectorAll(':scope > .tk'), function(t){
        if(!/POINT À RELIRE/.test(t.textContent)) return;
        t.style.display = 'none';
        for(var s = t.nextElementSibling; s && !/Préambule|Message de l’utilisateur/.test(s.textContent) && !s.classList.contains('pont-modifs'); s = s.nextElementSibling) s.style.display = 'none';
      });
    }
    var liste = window.__articlesContrat ? window.__articlesContrat(ref, c.arts) : [], gardes = [];
    c.arts.forEach(function(a, n){ if(!(window.__corrSupprime && window.__corrSupprime(ref, n))) gardes.push(n); });
    var els = [].slice.call(box.querySelectorAll(':scope > .art')).filter(function(el){ return /^Article \d+/.test(txt(el.querySelector('h4'))); }).slice(-liste.length);
    els.forEach(function(el, k){
      var a = liste[k], i = k < gardes.length ? g.mod[gardes[k]] : g.add[k - gardes.length];
      if(!a || !i || (a.etat !== 'mod' && a.etat !== 'new') || a.par !== 'gerant') return;
      var tag = el.querySelector('.arth .tg, .arth .bia');
      if(i.par === 'corr'){   /* contrat d'un partenaire corrigé : origine de l'article */
        var util = /utilisateur/.test(i.lib || ''), ia = /IA|Écart/.test(i.lib || '');
        if(util || ia) el.classList.add('pont-art-util');
        if(tag) tag.outerHTML = '<span class="pa-tag ' + (util ? 'pont-tag-util' : ia ? 'pont-tag-corr' : 'pont-tag-part') + '">' + esc(i.lib || 'Texte du partenaire') + '</span>';
        if(i.avant){
          var dp = document.createElement('details'); dp.setAttribute('data-pont', ''); dp.className = 'pont-avant';
          dp.innerHTML = '<summary>Voir le texte d’origine du partenaire</summary><p class="legal">' + esc(i.avant) + '</p>';
          el.appendChild(dp);
        }
        return;
      }
      if(i.par !== 'util'){ if(tag) tag.outerHTML = '<span class="bia b-ia">' + (a.etat === 'new' ? 'Rédigé par l’IA' : 'Adapté par l’IA') + '</span>'; return; }
      el.classList.add('pont-art-util');
      if(tag) tag.outerHTML = '<span class="pa-tag pont-tag-util">' + (i.ajout ? '＋ Ajouté par l’utilisateur' : '✎ Modifié par l’utilisateur') + '</span>';
      if(i.avant){
        var d = document.createElement('details'); d.setAttribute('data-pont', ''); d.className = 'pont-avant';
        d.innerHTML = '<summary>Voir ' + (i.de === 'ia' ? 'la version générée par l’IA' : 'la version du modèle') + ' (avant la modification)</summary><p class="legal">' + esc(i.avant) + '</p>';
        el.appendChild(d);
      }
    });
    var bl = bilanUtil(ref), resume = bl && texteBilan(bl);
    if(resume){
      var ban = document.createElement('div'); ban.setAttribute('data-pont', ''); ban.className = 'pont-modifs';
      ban.innerHTML = '<b>✎ Changements de l’utilisateur : ' + resume + '</b> — signalés ci-dessous.';
      box.insertBefore(ban, box.children[1] || null);
    }
    if((g.sup || []).length){
      var sup = document.createElement('div'); sup.setAttribute('data-pont', ''); sup.className = 'pont-supprimes';
      sup.innerHTML = '<div class="tk">ARTICLES SUPPRIMÉS — ' + g.sup.length + '</div>'
        + g.sup.map(function(s){
            return '<details class="pont-avant"><summary>✕ ' + esc(s.t) + ' <span class="mut">(supprimé par ' + (s.par === 'jur' ? 'Mr.SOUSSI' : 'l’utilisateur') + ' · ' + (s.de === 'ia' ? 'rédigé par l’IA' : s.de === 'partenaire' ? 'texte du partenaire' : 'article du modèle') + ')</span></summary><p class="legal">' + esc(s.x) + '</p></details>';
          }).join('');
      var fin = [].slice.call(box.children).filter(function(c){ return /Annexes à joindre/.test(c.textContent); })[0];
      box.insertBefore(sup, fin || null);
    }
  }
  document.addEventListener('click', function(e){
    var b = e.target.closest && e.target.closest('#s10 button[data-complet]'); if(!b) return;
    var card = b.closest('.card'); if(card) marquerContrat(card);
  });
  P.apresRejeu.push(function(){ Object.keys(ORIGINE).forEach(marquerCarte); });

  /* la fiche provisoire de la maquette reste cachée tant que l'IA n'a pas rendu la sienne */
  function ficheEnAttente(ref){
    var card = document.querySelector('#s10 .card[data-ref="' + CSS.escape(ref) + '"]'); if(!card) return;
    var f = card.querySelector('.fsy'); if(!f || card.querySelector('[data-pont-fiche-attente]')) return;
    f.classList.add('pont-fiche-cachee');
    var d = document.createElement('div'); d.setAttribute('data-pont-fiche-attente', ''); d.className = 'pont-fiche-attente';
    d.innerHTML = '<span class="pr-rond"></span><div><b>Fiche de validation — l’IA analyse le contrat</b>'
      + '<span>Points critiques, points à confirmer et articles conformes s’afficheront ici dans quelques secondes.</span>'
      + '<span class="lk" data-pont-fiche-voir>Afficher la fiche provisoire</span></div>';
    f.parentNode.insertBefore(d, f);
  }
  document.addEventListener('click', function(e){
    var l = e.target.closest && e.target.closest('[data-pont-fiche-voir]'); if(!l) return;
    var card = l.closest('.card'), f = card && card.querySelector('.fsy.pont-fiche-cachee');
    if(f){ f.classList.remove('pont-fiche-cachee'); l.textContent = 'Masquer la fiche provisoire'; }
    else { f = card && card.querySelector('.fsy'); if(f){ f.classList.add('pont-fiche-cachee'); l.textContent = 'Afficher la fiche provisoire'; } }
  });

  /* la fiche est lue par Mr.SOUSSI lui-même : on s'adresse à lui, et un article
     seulement complété avec les valeurs du formulaire n'est pas un point à décider */
  var LECTEUR = 'La fiche est lue par Mr.SOUSSI lui-même : adresse-toi à lui en le vouvoyant (« Vérifiez… », « Vous devez… ») et ne parle jamais de lui '
    + 'à la troisième personne (jamais « Mr.SOUSSI doit… »). Un article du modèle dont seuls les blancs ont été remplis avec les valeurs du formulaire '
    + 'est conforme au modèle : ce n’est pas un point critique. Est critique un texte ajouté ou réécrit au-delà du modèle (par exemple une clause '
    + 'demandée dans la description du besoin) : cite-le en résumé. synthese = résumé du contrat en 2 ou 3 phrases (objet, parties, montant, durée, '
    + 'ce qui a été ajouté au modèle et ce qu’il vous reste à décider).';
  function fiche(ref, o, ctx){
    var z = $(CONTENEUR[o.mode]), corr = o.mode === 'rap' ? contratCorrige() : null;
    if(corr){
      z = document.createElement('div');
      z.innerHTML = corr.map(function(a, k){
        return '<div class="art"><h4>Article ' + (k + 1) + ' — ' + esc(a.t) + '</h4><span class="bia">' + (a.lib || ((a.manquante ? 'clause ajoutée — ' : '') + LIB_ETAT[a.etat])) + '</span>'
          + '<p data-txt>' + esc(a.x) + '</p></div>';
      }).join('');
    }
    else if(o.mode === 'rap' && (!z || !z.textContent.trim())) z = $('ecBody');
    var arts = z ? [].slice.call(z.querySelectorAll('.art, [data-ecbloc]')).map(function(a){
      return (txt(a.querySelector('h4')) || '') + ' [' + txt(a.querySelector('.bia, .tg')) + ']\n' + (texteArticle(a) || txt(a));
    }).filter(function(s){ return s.trim().length > 4 && !/^\s*Signatures/i.test(s); }) : [];
    var base = JSON.parse(JSON.stringify(o.fiche || {}));
    var titresAjout = z ? [].slice.call(z.querySelectorAll('.art')).filter(function(a){ return /ajout/i.test(txt(a.querySelector('.bia, .tg'))); })
      .map(function(a){ return txt(a.querySelector('h4')).replace(/^Article\s*\d+\s*[—-]\s*/, ''); }) : [];
    if(o.mode === 'gen'){
      var v = function(id){ var el = $(id); return el && el.value.trim(); };
      base.duree = v('dureeVal') || base.duree; base.montant = v('montantVal') || base.montant;
      base.site = v('siteVal') || base.site;
    }
    var champs = [['Titre', o.titre], ['Type de contrat', base.type], ['Tiers', o.tiers || base.tiers], ['Site', o.site || base.site],
                  ['Durée', base.duree], ['Montant', base.montant], ['Mode de création', base.methode], ['Message de l’utilisateur', o.comm]]
      .concat(o.mode === 'gen' ? infosFormulaire() : []);
    var descrFiche = String(o.besoin || '').trim();
    var prompt = 'CONTRAT ENVOYÉ À MR.SOUSSI POUR VALIDATION (' + ref + ')\n'
      + champs.filter(function(p){ return p[1]; }).map(function(p){ return '- ' + p[0] + ' : ' + p[1]; }).join('\n')
      + (descrFiche ? '\n\nDESCRIPTION ADDITIONNELLE DONNÉE PAR LE DEMANDEUR (à analyser à part, dans « descriptif », même si elle est déjà dans un article) :\n' + descrFiche : '')
      + '\n\nARTICLES (titre [provenance], texte) :\n' + arts.join('\n\n')
      + '\n\nTÂCHE : établis la fiche de validation que lira Mr.SOUSSI à la place du contrat complet. '
      + 'Classe chaque point en : « critiques » (ce qu’il doit décider : clause absente ou dangereuse, information manquante empêchant la signature, '
      + 'texte rédigé ou modifié hors bibliothèque, risque juridique ou financier), « attention » (à confirmer : variante, montant au regard du seuil de délégation '
      + 'de 1 000 000 MAD, reconduction tacite, pièce à joindre…) et « conformes » (articles repris de la bibliothèque sans changement, avec leur version si elle est indiquée). '
      + 'Pour chaque point : t = titre court (ex. « Article 6 — Prix et révision : indexation sans plafond »), d = explication factuelle en une ou deux phrases, '
      + 'w = conséquence ou conseil. Pour les conformes : t = « Article n — titre », s = version ou « bibliothèque ». Sois concis. '
      + 'Ne signale jamais l’absence de signatures ni de paraphes : elles sont apposées sur papier après validation. '
      + (descrFiche
        ? 'La description additionnelle du demandeur doit être analysée dans « descriptif », même si elle ne produit aucun article ajouté ou si son contenu figure déjà dans un article. '
        + 'L’article issu de cette description (provenance d’ajout, hors bibliothèque) ne figure dans aucune des trois listes : renvoie-le aussi dans « descriptif » '
        + 'avec t = son titre, statut = « conforme » (même sens qu’une clause de la bibliothèque), « confirmer » (nouvelle clause sûre ou paramètre acceptable) '
        + 'ou « critique » (contradiction avec la bibliothèque, annulation d’une pénalité, risque juridique ou financier), d = explication, '
        + 'w = impact juridique et financier pour Mr.SOUSSI.'
        : 'Aucune description additionnelle n’a été saisie : ne crée aucun résumé de description dans « descriptif » ; renvoie seulement t = « Aucune description additionnelle » et statut = « conforme ».')
      + LECTEUR;
    gemini({tache: 'Fiche de validation', system: SYSTEME, prompt: prompt, max_tokens: 8000,
            schema: SCHEMA_FICHE})
      .then(function(d){
        var r = lireJSON(d); if(!r) return;
        var f = {type: base.type, tiers: o.tiers || base.tiers, site: o.site || base.site, duree: base.duree, montant: base.montant,
                 methode: (base.methode || '') + ' · fiche établie par l’IA',
                 critiques: r.critiques || [], attention: r.attention || [], conformes: r.conformes || [],
                 descriptif: descrFiche ? (r.descriptif || null) : null, descriptionFournie: !!descrFiche,
                 descriptionBesoin: descrFiche, ajouts: titresAjout, synthese: r.synthese || ''};
        P.enregistrerIA('fiche', {ref: ref, fiche: f, modele: d.modele}, ctx);
      })
      .catch(function(err){ if(window.console) console.warn('[ia] fiche de validation', err); P.enregistrerIA('fiche', {ref: ref, fiche: null}, ctx); });
  }
  P.IA.fiche = function(ev){
    var card = document.querySelector('#s10 .card[data-ref="' + CSS.escape(ev.ref) + '"]');
    if(!card || !window.__ficheHTML) return;
    var att = card.querySelector('[data-pont-fiche-attente]'); if(att) att.remove();
    var cachee = card.querySelector('.fsy.pont-fiche-cachee'); if(cachee) cachee.classList.remove('pont-fiche-cachee');
    if(!ev.fiche) return;   /* l'IA n'a pas répondu : la fiche de la maquette reste */
    /* pas de consigne adressée à Mr.SOUSSI (« Vous devez valider… ») : seulement les faits */
    ['critiques', 'attention'].forEach(function(k){ (ev.fiche[k] || []).forEach(function(x){ delete x.w; }); });
    var sansAccent = function(s){ return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''); };
    var ajouts = (ev.fiche.ajouts || []).map(sansAccent).filter(Boolean);
    if(ev.fiche.descriptionFournie === false) ev.fiche.descriptif = null;
    if(ajouts.length) ['critiques', 'attention', 'conformes'].forEach(function(k){
      ev.fiche[k] = (ev.fiche[k] || []).filter(function(x){ var t = sansAccent(x.t); return !ajouts.some(function(a){ return t.indexOf(a) >= 0; }); });
    });
    card.__ficheBase = JSON.parse(JSON.stringify(ev.fiche));
    var vieille = card.querySelector('.fsy');
    var d = document.createElement('div'); d.innerHTML = window.__ficheHTML(ev.fiche);
    var k = ev.fiche.synthese && d.querySelector('.fsyk');
    if(k){ var sy = document.createElement('div'); sy.className = 'pont-synthese';
      sy.innerHTML = '<span class="k">RÉSUMÉ</span>' + esc(ev.fiche.synthese); k.parentNode.insertBefore(sy, k.nextSibling); }
    if(vieille) vieille.parentNode.replaceChild(d.firstChild, vieille);
    else if(window.__poserFiche) window.__poserFiche(card, ev.fiche);
  };

  /* ----------------------------------------------------------------
     3 bis. Contrat corrigé et renvoyé : l'IA refait la fiche résumée
            que reçoit Mr.SOUSSI, à partir du contrat tel qu'il est maintenant
     ---------------------------------------------------------------- */
  var _rel = window.__relanceValidation;
  if(_rel) window.__relanceValidation = function(ref){
    var r = _rel.apply(this, arguments);
    var corrige = window.__resumeCorr && window.__resumeCorr(ref);
    if(corrige){
      ficheEnAttente(ref);
      if(P.enSession()){ if(disponible) ficheRenvoi(ref, P.contexte()); else P.enregistrerIA('fiche', {ref: ref, fiche: null}); }
    }
    return r;
  };
  function ficheRenvoi(ref, ctx){
    var card = document.querySelector('#s10 .card[data-ref="' + CSS.escape(ref) + '"]'); if(!card) return;
    var ti = window.__typeDeContrat ? window.__typeDeContrat(ref) : (+card.dataset.ct || 0);
    var c = (window.__CT || [])[ti]; if(!c) return;
    var arts = window.__articlesContrat ? window.__articlesContrat(ref, c.arts) : c.arts;
    var base = card.__ficheBase || {};
    var descriptionFournie = base.descriptionFournie === true || (base.descriptionFournie !== false && !!base.descriptif);
    var fil = (window.__filDe ? window.__filDe(ref) : []).slice(-6).map(function(m){ return (m.q === 'jur' ? 'Mr.SOUSSI' : 'Utilisateur') + ' (' + m.h + ') : ' + (m.t || 'message vocal'); });
    var prompt = 'CONTRAT ' + ref + ' CORRIGÉ ET RENVOYÉ PAR L’UTILISATEUR À MR.SOUSSI\nType : ' + c.nom + ' · tiers : ' + (base.tiers || c.tiers) + ' · montant : ' + (base.montant || c.montant) + ' · durée : ' + (base.duree || c.duree)
      + (descriptionFournie && base.descriptionBesoin ? '\n\nDESCRIPTION ADDITIONNELLE INITIALE DU DEMANDEUR :\n' + base.descriptionBesoin : '')
      + '\n\nDISCUSSION RÉCENTE :\n' + fil.join('\n')
      + '\n\nARTICLES ACTUELS (état : vide = modèle, mod = modifié, new = ajouté ; auteur) :\n'
      + arts.map(function(a, k){ return 'Article ' + (k + 1) + ' — ' + a.t + ' [' + (a.etat || 'modèle') + (a.par ? ', ' + (a.par === 'jur' ? 'Mr.SOUSSI' : 'utilisateur') : '') + ']\n' + String(a.x || ''); }).join('\n\n')
      + '\n\nTÂCHE : établis la nouvelle fiche de validation de Mr.SOUSSI pour ce contrat renvoyé. Mets en évidence ce que '
      + 'l’utilisateur a changé (articles modifiés ou ajoutés) et dis si ses corrections répondent aux demandes de la discussion. '
      + '« critiques » = ce qu’il doit encore décider ; « attention » = à confirmer ; « conformes » = articles repris du modèle sans changement. '
      + (descriptionFournie ? 'Si une description additionnelle initiale est fournie, analyse-la dans « descriptif ». ' : 'Aucune description additionnelle initiale n’a été saisie : ne crée pas de résumé dans « descriptif ». ')
      + 't = titre court, d = explication factuelle, w = conseil. Sois concis. ' + LECTEUR;
    gemini({tache: 'Fiche après correction', system: SYSTEME, prompt: prompt, max_tokens: 8000, schema: SCHEMA_FICHE})
      .then(function(d){
        var r = lireJSON(d); if(!r) return;
        var f = {type: base.type || c.nom, tiers: base.tiers || c.tiers, site: base.site || c.site, duree: base.duree || c.duree, montant: base.montant || c.montant,
                 methode: String(base.methode || 'Rédigé depuis le modèle type').replace(/ · fiche établie par l’IA.*$/, '') + ' · corrigé par l’utilisateur · fiche établie par l’IA',
                 critiques: r.critiques || [], attention: r.attention || [], conformes: r.conformes || [],
                 descriptif: descriptionFournie ? (r.descriptif || null) : null,
                 descriptionFournie: descriptionFournie, descriptionBesoin: base.descriptionBesoin || '', synthese: r.synthese || ''};
        P.enregistrerIA('fiche', {ref: ref, fiche: f, modele: d.modele}, ctx);
      })
      .catch(function(err){ if(window.console) console.warn('[ia] fiche après correction', err); P.enregistrerIA('fiche', {ref: ref, fiche: null}, ctx); });
  }

  /* ----------------------------------------------------------------
     3 ter. Colonne « Validation article par article » de Créer contrat :
            « Demander une variante » → l'IA réécrit l'article en cours ;
            « Réécrire à la main » ouvre cet article en modification
     ---------------------------------------------------------------- */
  function articleEnCours(){
    var E = creation(); if(!E) return null;
    var arts = [].slice.call(($('genBody') || document.createElement('div')).querySelectorAll('.art[data-key]')).filter(function(a){ return !a.dataset.html; });
    var n = Math.min(E.vDone || 0, arts.length - 1);
    return n >= 0 ? arts[n] : null;
  }
  document.addEventListener('click', function(e){
    var b = e.target.closest && e.target.closest('#valBtns button'); if(!b || b.id === 'valBtn') return;
    var t = b.textContent.trim(), art = articleEnCours();
    if(t === 'Réécrire à la main'){
      if(!art){ toast('Générez d’abord le contrat.'); return; }
      var ed = art.querySelector('[data-edit]'); if(ed) ed.click();
      return;
    }
    if(t !== 'Demander une variante' || !P.enSession()) return;
    if(!art){ toast('Générez d’abord le contrat.'); return; }
    if(!disponible){ toast('IA indisponible : vérifiez la clé dans Administration.'); return; }
    var E = creation(), c = (window.__CT || [])[E.idx]; if(!c) return;
    var ctx = P.contexte(), key = art.dataset.key, titre = titreArticle(art), texte = texteArticle(art);
    var tb = b.textContent; b.textContent = 'Variante en cours de rédaction…'; b.classList.add('off');
    var attente = reflexion(art, 'L’IA rédige une variante', ['Lecture de l’article…', 'Recherche d’une rédaction plus protectrice…', 'Rédaction de la variante…']);
    var prompt = 'Type de contrat : « ' + c.nom + ' ».\nINFORMATIONS DU CONTRAT :\n' + infosFormulaire().map(function(p){ return '- ' + p[0] + ' : ' + p[1]; }).join('\n')
      + '\n\nARTICLE ACTUEL — ' + titre + ' :\n' + texte
      + '\n\nTÂCHE : propose une variante de cet article, juridiquement solide et plus protectrice pour Les Domaines Agricoles, '
      + 'adaptée à ce contrat. Texte complet de l’article sans répéter son numéro ni son titre, stipulations seulement (aucune note), et le motif en une phrase.';
    gemini({tache: 'Variante d’article', system: SYSTEME, prompt: prompt, max_tokens: 4000,
            schema: {type: 'object', properties: {texte: {type: 'string'}, motif: {type: 'string'}}, required: ['texte']}})
      .then(function(d){
        var r = lireJSON(d) || {};
        if(!r.texte) throw new Error('réponse vide');
        P.enregistrerIA('regen', {arts: [{key: key, x: corpsArticle(r.texte), motif: r.motif || 'variante'}], modele: d.modele}, ctx);
        toast('<b>Variante proposée par l’IA</b> pour « ' + esc(titre) + ' »' + (r.motif ? ' — ' + esc(r.motif) : '') + '.');
      })
      .catch(function(err){ toast('IA indisponible : ' + esc(err.message)); })
      .then(function(){ attente.fin(); b.textContent = tb; b.classList.remove('off'); });
  }, true);

  /* ----------------------------------------------------------------
     3 quater. Pilotage → Dossier de renouvellement → « Régénérer » :
               l'IA rédige l'argumentaire de négociation
     ---------------------------------------------------------------- */
  function zoneDossier(){ var g = $('dosGen'); return g ? (g.closest('.pane') || g.closest('.card')) : null; }
  document.addEventListener('click', function(e){
    if(!e.target.closest || !e.target.closest('#dosRegen') || !P.enSession() || !disponible) return;
    var z = zoneDossier(); if(!z) return;
    var ctx = P.contexte();
    var attente = reflexion(z, 'L’IA prépare l’argumentaire de négociation', ['Lecture de l’historique des primes…', 'Analyse de la sinistralité…', 'Comparaison avec les sites équivalents…', 'Rédaction des arguments…']);
    var donnees = txt(z).replace(/Régénérer|Partager au comité|PDF|Imprimer/g, '').slice(0, 9000);
    var prompt = 'DOSSIER DE RENOUVELLEMENT D’UN CONTRAT D’ASSURANCE (données de la Contrathèque) :\n' + donnees
      + '\n\nTÂCHE : rédige pour Mr.SOUSSI l’argumentaire de négociation avec l’assureur : 3 à 5 arguments chiffrés tirés de ces données '
      + '(évolution de la prime, sinistralité, poids du groupe, comparaison des sites), la position à tenir et les points de vigilance. '
      + 'N’invente aucun chiffre absent des données.';
    gemini({tache: 'Dossier de renouvellement', system: SYSTEME, prompt: prompt, max_tokens: 4000,
            schema: {type: 'object', properties: {arguments: {type: 'array', items: {type: 'string'}}, position: {type: 'string'}, vigilance: {type: 'array', items: {type: 'string'}}},
                     required: ['arguments', 'position']}})
      .then(function(d){ attente.fin(); var r = lireJSON(d); if(r) P.enregistrerIA('dossier', {r: r, modele: d.modele}, ctx); })
      .catch(function(err){ attente.fin(); toast('IA indisponible : ' + esc(err.message)); });
  });
  P.IA.dossier = function(ev){
    var z = zoneDossier(); if(!z) return;
    var b = z.querySelector('[data-pont-dossier]');
    if(!b){ b = document.createElement('div'); b.setAttribute('data-pont-dossier', ''); b.style.cssText = 'margin-top:22px;padding-top:14px;border-top:1px solid var(--border)'; (z.querySelector('.cbd') || z).appendChild(b); }
    var r = ev.r || {};
    b.innerHTML = '<div class="row" style="justify-content:space-between;align-items:center;margin-bottom:8px"><div class="tk">ARGUMENTAIRE DE NÉGOCIATION</div>'
      + '<span class="bia b-ia"><svg class="i" viewBox="0 0 16 16"><use href="#i-warn"/></svg>Commentaires rédigés par l\'IA</span></div>'
      + '<ol style="margin:0 0 10px 18px;padding:0;font-size:13px;line-height:20px">' + (r.arguments || []).map(function(a){ return '<li>' + esc(a) + '</li>'; }).join('') + '</ol>'
      + (r.position ? '<div style="font-size:13px;line-height:20px;margin-bottom:8px"><b>Position à tenir :</b> ' + esc(r.position) + '</div>' : '')
      + ((r.vigilance || []).length ? '<div style="font-size:12.5px;line-height:19px;color:var(--warn-text)"><b>Vigilance :</b> ' + (r.vigilance || []).map(esc).join(' · ') + '</div>' : '')
      + '<div class="mut" style="font-size:11.5px;margin-top:8px">Les commentaires d’analyse doivent être vérifiés avant d’être opposés à l’assureur.</div>';
  };

  /* ----------------------------------------------------------------
     4. Assistant : réponse rédigée par Gemini
     ---------------------------------------------------------------- */
  var L = $('botL'), Q = $('botQ'), question = null;
  var BALISES = /^(b|strong|i|em|br|ol|ul|li|p|table|tr|td|th|span|div)$/i;
  function nettoyer(html){
    var t = document.createElement('template'); t.innerHTML = String(html || '');
    (function net(n){
      [].slice.call(n.childNodes).forEach(function(x){
        if(x.nodeType === 1){
          if(!BALISES.test(x.tagName)){ x.replaceWith(document.createTextNode(x.textContent)); return; }
          [].slice.call(x.attributes).forEach(function(a){ if(a.name !== 'class') x.removeAttribute(a.name); });
          net(x);
        } else if(x.nodeType !== 3) x.remove();
      });
    })(t.content);
    var d = document.createElement('div'); d.appendChild(t.content); return d.innerHTML;
  }
  if(L && Q){
    document.addEventListener('click', function(e){
      if(!e.target.closest || !e.target.closest('#botGo') || !P.enSession() || !disponible) return;
      var q = Q.value.trim(); if(q) question = q;
    }, true);
    /* les questions proposées passent aussi par l'IA */
    document.addEventListener('click', function(e){
      var b = e.target.closest && e.target.closest('#botS [data-botsug]');
      if(b && P.enSession() && disponible) question = b.textContent.trim();
    }, true);
    new MutationObserver(function(ms){
      if(!question || P.rejeu) return;
      ms.forEach(function(m){ [].forEach.call(m.addedNodes, function(n){
        if(!question || n.nodeType !== 1 || !n.classList.contains('bot')) return;
        var q = question; question = null;
        repondre(n, q);
      }); });
    }).observe(L, {childList: true});
  }
  function donneesAppli(){
    var jur = !document.body.classList.contains('r-ferme');
    var moi = window.__userCourant ? window.__userCourant() : '';
    var lignes = [];
    (window.__CT || []).forEach(function(c, i){
      (window.__contratsDuType ? window.__contratsDuType(i) : []).forEach(function(k){
        if(!jur && window.__ownerDe && window.__ownerDe(k[0]) !== moi && !document.querySelector('#s9 .mrow[data-mref="' + k[0] + '"]:not([data-uhide="1"])')) return;
        var f = window.__filDe ? window.__filDe(k[0]) : [], dm = f[f.length - 1];
        lignes.push(k[0] + ' | ' + k[1] + ' | type ' + c.nom + ' | tiers ' + k[2] + ' | site ' + k[3] + ' | statut ' + k[6]
          + (dm ? ' | dernier message (' + (dm.q === 'jur' ? 'Mr.SOUSSI' : 'utilisateur') + ', ' + dm.h + ') : ' + String(dm.t || 'message vocal').slice(0, 120) : ''));
      });
    });
    var ech = [].slice.call(document.querySelectorAll('#s4 [data-viewpane="lst"] tbody:not(#encBody) tr')).slice(0, 30).map(function(tr){ return txt(tr); });
    return {jur: jur, moi: jur ? 'Mr.SOUSSI' : moi, contrats: lignes.slice(0, 120), echeances: ech};
  }
  function repondre(bulle, q){
    var base = bulle.innerHTML, src = bulle.querySelector('.src');
    var sources = src ? src.outerHTML : '';
    bulle.innerHTML = '<span class="pont-reflechit">L’assistant réfléchit<i>.</i><i>.</i><i>.</i></span>';
    var d = donneesAppli();
    var prompt = 'Personne qui pose la question : ' + d.moi + (d.jur ? ' (juriste, Direction Juridique)' : ' (utilisateur d’un domaine)') + '.\n'
      + 'QUESTION : ' + q + '\n\n'
      + 'RÉPONSE DE L’AIDE INTÉGRÉE (exacte, à reprendre et compléter) :\n' + txt(Object.assign(document.createElement('div'), {innerHTML: base})) + '\n\n'
      + 'CONTRATS VISIBLES PAR CETTE PERSONNE (réf | titre | type | tiers | site | statut | dernier message) :\n' + d.contrats.join('\n')
      + (d.echeances.length ? '\n\nÉCHÉANCES (date · jours restants · nature · réf · titre · tiers…) :\n' + d.echeances.join('\n') : '')
      + '\n\nRéponds en français, en 150 mots au plus, en HTML simple (<b>, <br>, <ol>, <li>, <table>, <tr>, <td> seulement). '
      + 'Appuie-toi uniquement sur ces données et sur le fonctionnement de l’application ; cite les références de contrats concernées. '
      + (d.jur ? 'Tu t’adresses au juriste lui-même : ne le renvoie pas vers Mr.SOUSSI.'
               : 'Pour une interprétation juridique engageante, renvoie vers Mr.SOUSSI (discussion du contrat).');
    gemini({tache: 'Assistant', system: SYSTEME, prompt: prompt + '\nMets ta réponse finale dans le champ « reponse ».', max_tokens: 6000, temperature: 0.2,
            schema: {type: 'object', properties: {reponse: {type: 'string'}}, required: ['reponse']}})
      .then(function(r){
        var j = lireJSON(r), h = j && j.reponse;
        if(!h) throw new Error('réponse vide');
        bulle.innerHTML = nettoyer(h.replace(/^```html?|```$/g, '')) + sources; if(L) L.scrollTop = L.scrollHeight;
      })
      .catch(function(){ bulle.innerHTML = base; });
  }
})();

/* ============================================================
   Date d'échéance (fin du contrat) fixée par Mr.SOUSSI
   - Sur chaque contrat reçu dans « À traiter » (les 3 façons de créer un
     contrat), Mr.SOUSSI choisit la date dans un petit calendrier et clique
     sur « Ajouter l'échéance ». Il peut la changer ensuite.
   - Dès qu'elle est ajoutée, le contrat rejoint « Échéancier et alertes » :
     liste, calendrier, prochaines échéances et alertes.
   Enregistrée dans le journal ('ia' → echeanceSoussi) : tous les postes et
   les rechargements la retrouvent telle quelle.
   ============================================================ */
(function(){
  'use strict';
  var P = window.__PONT;
  if(!P || P.horsLigne || !P.IA) return;
  var esc = function(t){ return String(t == null ? '' : t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
  var txt = function(el){ return el ? el.textContent.replace(/\s+/g, ' ').trim() : ''; };
  var fr = function(s){ var m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(s || ''); return m ? m[3] + '/' + m[2] + '/' + m[1] : (s || ''); };
  var jur = function(){ return !document.body.classList.contains('r-ferme'); };
  var ECHS = {};   // réf → {date: 'aaaa-mm-jj', titre, tiers, dom, pole, montant, resp, par}

  function carte(ref){ return document.querySelector('#s10 .card[data-ref="' + ref + '"]'); }
  function statut(ref){ var s = window.__statutDe ? window.__statutDe(ref) : null; return (s && s[1]) || ''; }
  function ligneCt(ref){
    var ti = window.__typeDeContrat ? window.__typeDeContrat(ref) : -1, k = null;
    (window.__contratsDuType ? window.__contratsDuType(ti) : []).forEach(function(x){ if(x[0] === ref) k = x; });
    return {ti: ti, k: k};
  }
  function infos(ref, date){
    var c = carte(ref), l = ligneCt(ref), t = c ? c.innerText : '';
    var qui = (c && c.dataset.commq) || (window.__ownerDe ? window.__ownerDe(ref) : '') || '—';
    var dom = (((window.__ANNUAIRE || {})[qui] || {}).domaines || '').split(' · ')[0] || (l.k && l.k[3]) || '—';
    var ti = l.ti >= 0 ? l.ti : (c ? +c.dataset.ct : -1);
    var tr = document.querySelector('#s11 tbody tr[data-t="' + ti + '"]'), cti = tr && tr.closest('.card') && tr.closest('.card').querySelector('.cti');
    var mt = /MONTANT\s*\n?\s*([\d\s  ]+)\s*MAD/i.exec(t);
    return {ref: ref, date: date, titre: (c && c.dataset.titre) || (l.k && l.k[1]) || (c && txt(c.querySelector('b[style*="15px"]'))) || ref, tiers: (l.k && l.k[2]) || '—', dom: dom,
            pole: cti ? txt(cti) : '—', montant: mt ? mt[1].replace(/\s+/g, ' ').trim() + ' MAD' : '—', resp: qui};
  }

  /* ---- la ligne dans « Échéancier et alertes » (liste ; le calendrier et les alertes suivent) ---- */
  function corps(){ return document.querySelector('#s4 [data-viewpane="lst"] tbody:not(#encBody)'); }
  function poser(e){
    var tb = corps(), EV = window.__evEch ? window.__evEch() : null; if(!tb || !EV) return;
    var vieux = tb.querySelector('tr[data-pont-echref="' + e.ref + '"]');
    if(vieux){ for(var i = EV.length - 1; i >= 0; i--) if(EV[i].tr === vieux) EV.splice(i, 1); vieux.remove(); }
    var p = e.date.split('-'), date = new Date(+p[0], +p[1] - 1, +p[2]);
    var auj = new Date(P.vraiMaintenant()); auj.setHours(0, 0, 0, 0);
    var jr = Math.round((date - auj) / 864e5);
    var tr = document.createElement('tr');
    tr.setAttribute('data-ech', e.ref); tr.setAttribute('data-pont-echref', e.ref); tr.dataset.fhide = '';
    tr.innerHTML = '<td class="num">' + fr(e.date) + '</td>'
      + '<td><span class="jr ' + (jr <= 45 ? 'c' : 'w') + '">' + (jr >= 0 ? 'J-' + jr : 'Échue') + '</span></td>'
      + '<td><span class="tg wa">Échéance</span></td><td class="ref">' + esc(e.ref) + '</td><td class="ti">' + esc(e.titre) + '</td>'
      + '<td>' + esc(e.tiers) + '</td><td>' + esc(e.dom) + '</td><td class="mut" data-pole-td="1">' + esc(e.pole) + '</td>'
      + '<td class="r num">' + esc(e.montant) + '</td><td>' + esc(e.resp) + '</td>'
      + '<td><button class="btn sm p" data-decider style="margin-right:6px">Décider</button><button class="btn sm" data-ouvrir>Ouvrir</button></td>';
    var apres = null;
    [].slice.call(tb.children).some(function(x){ var j = +((txt(x.children[1]).match(/\d+/) || [0])[0]); if(x.children.length > 8 && /^J-/.test(txt(x.children[1])) && j > jr){ apres = x; return true; } return false; });
    tb.insertBefore(tr, apres);
    EV.push({tr: tr, date: date, jr: jr, nature: 'Échéance', cls: 'wa', ref: e.ref, titre: e.titre, tiers: e.tiers, dom: e.dom, pole: e.pole, montant: e.montant, resp: e.resp});
  }
  function rafraichir(){
    if(window.__appliquerFiltresAutres) try { window.__appliquerFiltresAutres('s4'); } catch(e){}
    if(window.__horizonCourant) try { window.__horizonCourant(); } catch(e){}
    if(window.__majEnCours) try { window.__majEnCours(true); } catch(e){}
    boites();
  }
  P.IA.echeanceSoussi = function(ev){
    if(!ev.ref || !/^\d{4}-\d\d-\d\d$/.test(ev.date || '')) return;
    ECHS[ev.ref] = {ref: ev.ref, date: ev.date, titre: ev.titre, tiers: ev.tiers, dom: ev.dom, pole: ev.pole, montant: ev.montant, resp: ev.resp, par: ev.par};
    poser(ECHS[ev.ref]);
    rafraichir();
  };
  window.__echeanceDe = function(ref){ return ECHS[ref] || null; };
  /* au rechargement, l'échéancier est redessiné par la page : on y remet les échéances */
  P.apresRejeu.push(function(){ Object.keys(ECHS).forEach(function(r){ if(!document.querySelector('#s4 tr[data-pont-echref="' + r + '"]')) poser(ECHS[r]); }); rafraichir(); });

  /* ---- la case sur chaque contrat reçu par Mr.SOUSSI ---- */
  var ICO = '<svg class="i" viewBox="0 0 16 16"><use href="#i-cal"/></svg>';
  function boite(c){
    var ref = c.dataset.ref, cbd = c.querySelector(':scope > .cbd') || c, st = statut(ref), e = ECHS[ref];
    var b = cbd.querySelector(':scope > [data-pont-echbox]');
    if(/Refusé|Supprimé/.test(st)){ if(b) b.style.display = 'none'; return; }
    if(!b){ b = document.createElement('div'); b.setAttribute('data-pont', ''); b.setAttribute('data-pont-echbox', ''); b.className = 'pont-echbox'; cbd.appendChild(b); }
    b.style.display = '';
    var etat = e ? 'ok:' + e.date : 'vide';
    if(b.dataset.etat === etat || b.dataset.etat === 'chg') return;
    b.dataset.etat = etat;
    if(e){
      b.innerHTML = '<div class="pe-l">' + ICO + '<b>Date d’échéance : ' + fr(e.date) + '</b><span class="mut">fin du contrat — affichée dans « Échéancier et alertes »</span>'
        + '<button class="btn sm g" data-pe-voir>Voir l’échéancier</button><button class="btn sm g" data-pe-chg>Changer la date</button></div>';
      return;
    }
    b.innerHTML = '<div class="pe-l">' + ICO + '<b>Date d’échéance — fin du contrat</b>'
      + '<input type="date" data-pont-ech><button class="btn sm p" data-pe-ok>Ajouter l’échéance</button></div>'
      + '<div class="mut pe-d">Choisissez la date de fin de ce contrat : elle apparaîtra dans « Échéancier et alertes » (liste, calendrier et alertes).</div>';
  }
  function boites(){ document.querySelectorAll('#s10 .card[data-ref]').forEach(boite); }
  var att = false;
  function plusTard(){ if(att) return; att = true; P.vraiSetTimeout(function(){ att = false; boites(); }, 60); }
  var s10 = document.getElementById('s10');
  if(s10) new MutationObserver(function(ms){
    for(var i = 0; i < ms.length; i++){ var t = ms[i].target; if(t.closest && t.closest('[data-pont-echbox]')) continue; plusTard(); return; }
  }).observe(s10, {childList: true, subtree: true});
  P.apresRejeu.push(boites);

  document.addEventListener('click', function(e){
    var b = e.target.closest && e.target.closest('[data-pont-echbox] button'); if(!b) return;
    var box = b.closest('[data-pont-echbox]'), c = box.closest('.card[data-ref]'), ref = c && c.dataset.ref; if(!ref) return;
    if(b.hasAttribute('data-pe-voir')){ if(window.__allerA) window.__allerA('s4', ref, '[data-pont-echref="' + ref + '"]', true); return; }
    if(b.hasAttribute('data-pe-chg')){
      var e0 = ECHS[ref];
      box.dataset.etat = 'chg';
      box.innerHTML = '<div class="pe-l">' + ICO + '<b>Nouvelle date d’échéance</b><input type="date" data-pont-ech value="' + (e0 ? e0.date : '') + '">'
        + '<button class="btn sm p" data-pe-ok>Enregistrer la date</button><button class="btn sm g" data-pe-non>Annuler</button></div>';
      return;
    }
    if(b.hasAttribute('data-pe-non')){ box.dataset.etat = ''; boite(c); return; }
    if(b.hasAttribute('data-pe-ok')){
      if(!P.enSession() || !jur()) return;
      var v = (box.querySelector('[data-pont-ech]') || {}).value;
      if(!/^\d{4}-\d\d-\d\d$/.test(v || '')){ if(window.__toast) window.__toast('Choisissez d’abord la date d’échéance dans le calendrier.'); return; }
      var d = infos(ref, v); d.par = 'Mr.SOUSSI';
      box.dataset.etat = '';
      P.vraiSetTimeout(function(){ P.enregistrerIA('echeanceSoussi', d); }, 0);
      if(window.__toast) window.__toast('Échéance du ' + fr(v) + ' ajoutée — ' + esc(ref) + ' figure dans « Échéancier et alertes ».');
    }
  });
})();

/* ======================================================================
   Contrat corrigé complet « même présentation » : le serveur reprend le
   Word du partenaire et n'y change que le texte des clauses corrigées.
   ====================================================================== */
(function(){
  var P = window.__PONT || {};
  var esc = function(t){ return String(t == null ? '' : t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
  var txt = function(el){ return el ? el.textContent.trim() : ''; };
  function donnees(bouton){
    var bloc = bouton.closest('#pontCorrecteur'), pf = bouton.closest('.pf-contrat');
    var nomOrig = bloc.getAttribute('data-nom') || '';
    if(!nomOrig){ var m = /·\s*([^·]+\.(?:docx?|pdf|odt|rtf|png|jpe?g))/i.exec(txt(bloc.querySelector('.pa-meta'))); if(m) nomOrig = m[1].trim(); }
    return {fichier: bloc.getAttribute('data-fichier') || '', nom: nomOrig,
      articles: [].map.call(pf.querySelectorAll('.pf-liste > .pf-art'), function(a){
        return {titre: txt(a.querySelector('.pf-titre')), avant: txt(a.querySelector('.pf-avant')), texte: txt(a.querySelector('.pf-texte'))};
      }),
      supprimes: [].map.call(pf.querySelectorAll('.pf-supprimes > div'), function(r){ return {titre: r.getAttribute('data-t') || '', texte: r.textContent}; })};
  }
  function visionneuse(id, nom, rapport){
    var old = document.getElementById('pontCorrVue'); if(old) old.remove();
    var r = rapport || {}, n = function(l){ return (l || []).length; };
    var m = document.createElement('div'); m.id = 'pontCorrVue'; m.setAttribute('data-pont', '');
    m.innerHTML = '<div class="pcv-box"><div class="pcv-top"><div><div class="tk">CONTRAT CORRIGÉ — MÊME PRÉSENTATION QUE L’ORIGINAL</div><b>' + esc(nom) + '</b>'
      + '<div class="mut" style="font-size:12px;margin-top:3px">' + n(r.remplacees) + ' clause(s) corrigée(s) · ' + n(r.ajoutees) + ' ajoutée(s) · ' + n(r.supprimees) + ' supprimée(s)'
      + (n(r.introuvables) ? ' · <b style="color:var(--warn-text,#8F5D13)">' + n(r.introuvables) + ' non retrouvée(s) dans l’original : ' + esc(r.introuvables.join(', ')) + '</b>' : '') + '</div></div>'
      + '<div class="row" style="gap:7px;flex:none"><a class="btn sm p" href="/api/fichiers/' + encodeURIComponent(id) + '" download="' + esc(nom) + '">Télécharger en Word</a>'
      + '<button class="btn sm" data-pcv-fermer>Fermer</button></div></div>'
      + '<iframe title="Contrat corrigé" src="/api/fichiers/' + encodeURIComponent(id) + '/apercu"></iframe></div>';
    document.body.appendChild(m);
  }
  document.addEventListener('click', function(e){
    if(e.target.closest && e.target.closest('[data-pcv-fermer]')){ var v = document.getElementById('pontCorrVue'); if(v) v.remove(); return; }
    var b = e.target.closest && e.target.closest('[data-pont-pfstyle]'); if(!b || P.rejeu) return;
    var mode = b.getAttribute('data-pont-pfstyle'), msg = b.parentNode.querySelector('.pf-outils-msg');
    var d = donnees(b);
    if(msg) msg.textContent = 'Préparation du contrat corrigé…';
    fetch('/api/contrat-corrige', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(d)})
      .then(function(r){ return r.json(); })
      .then(function(r){
        if(msg) msg.textContent = '';
        if(r.erreur){ if(msg) msg.textContent = r.erreur; return; }
        if(!r.format){
          /* original en PDF, scan ou image : sa mise en page ne peut pas être reprise ; Word au format de l'application */
          if(msg) msg.textContent = 'L’original est un ' + (r.ext || 'fichier') + ' : sa mise en page ne peut pas être reprise. Le contrat corrigé est téléchargé en Word au format de l’application.';
          if(window.__telechargerDocx) window.__telechargerDocx((d.nom || 'contrat').replace(/\.[a-z0-9]+$/i, '') + ' - corrigé',
            [].concat.apply([], d.articles.map(function(a){ return [{t: a.titre, k: 'b'}].concat(a.texte.split('\n').filter(Boolean).map(function(x){ return {t: x, k: 'p'}; })); })));
          return;
        }
        if(mode === 'dl'){
          var a = document.createElement('a'); a.href = '/api/fichiers/' + encodeURIComponent(r.id); a.download = r.nom;
          document.body.appendChild(a); a.click(); a.remove();
        } else visionneuse(r.id, r.nom, r.rapport);
      }, function(){ if(msg) msg.textContent = 'Le serveur ne répond pas : réessayez.'; });
  });
})();

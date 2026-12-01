/* ============================================================
   Contrathèque — comptes Microsoft et rôles (Administration)

   - Événement « comptes » (ajouté au journal par le serveur) : la liste des utilisateurs
     de l'Administration devient celle des comptes Microsoft et de leurs rôles. Rejoué
     comme les autres, il fait foi : les anciens gestes de l'Administration sont remplacés.
   - Avec la connexion Microsoft (Azure) : chaque ligne de l'Administration montre l'adresse
     du compte Microsoft (modifiable), les personnes connectées sans rôle apparaissent
     « En attente de rôle », et chaque changement fait par l'administrateur est envoyé au
     serveur (POST /api/comptes), qui le diffuse à tous les postes.
   ============================================================ */
(function(){
  var P = window.__PONT; if(!P || !P.IA) return;
  var esc = function(t){ return String(t == null ? '' : t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'); };
  var ADMINS = [], adminsLus = false;
  var dernier = null;      // dernière liste reçue du serveur (signature)

  function versU(c){
    return {nom: c.nom, role: c.role || '', jur: c.jur !== false, ass: !!c.ass, dom: c.dom || '',
            fonction: c.fonction || '', direction: c.direction || '', email: c.email || ''};
  }
  function versServeur(u){
    return {nom: u.nom, role: u.role || '', jur: !!u.jur, ass: !!u.ass, dom: u.dom || '',
            fonction: u.fonction || '', direction: u.direction || '', email: (u.email || '').trim().toLowerCase()};
  }
  function signature(l){ return JSON.stringify(l.map(versServeur)); }

  /* la liste du serveur s'applique partout (rejeu compris) */
  P.IA.comptes = function(ev){
    var A = P.admin; if(!A || !Array.isArray(ev.comptes)) return;
    var l = ev.comptes.filter(function(c){ return c && c.nom; }).map(versU);
    if(ev.fusion){
      /* tant que l'administrateur n'a rien enregistré : les utilisateurs déjà créés dans l'application
         (sans compte Microsoft) restent, en tête ; il lui suffit de saisir leur adresse */
      var n = function(s){ return String(s || '').replace(/[\s.]/g, '').toLowerCase(); };
      var anciens = A.U().filter(function(u){ return !u.email && !l.some(function(x){ return n(x.nom) === n(u.nom); }); })
        .map(function(u){ return versU(u); });
      l = anciens.concat(l);
    }
    dernier = ev.fusion ? null : signature(l);
    A.remplacer(l);
  };

  var microsoft = function(){ return !!(P.microsoft && P.microsoft()); };
  var gestionnaire = function(){ var c = P.compte && P.compte(); return !!c && (c.role === 'adm' || c.role === 'jur'); };

  /* ---- affichage : adresse du compte Microsoft, « En attente de rôle » ---- */
  function decorer(){
    var A = P.admin, body = document.getElementById('admBody'); if(!A || !body || !microsoft()) return;
    var U = A.U();
    body.querySelectorAll('tr[data-k]').forEach(function(tr){
      var u = U[+tr.dataset.k]; if(!u || tr.querySelector('[data-pont-mail]')) return;
      var ti = tr.querySelector('td.ti');
      if(ti){
        var d = document.createElement('div'); d.setAttribute('data-pont', ''); d.className = 'pont-mail';
        var fixe = ADMINS.indexOf((u.email || '').toLowerCase()) >= 0;
        d.innerHTML = '<input type="email" data-pont-mail placeholder="e-mail Microsoft" value="' + esc(u.email) + '"' + (fixe ? ' disabled title="Administrateur fixé dans la configuration Azure (ADMINS)"' : '') + '>'
          + (!u.role ? '<span class="pont-attente">En attente de rôle</span>' : '');
        ti.appendChild(d);
      }
      var sel = tr.querySelector('select[data-adm="role"]');
      if(sel && !u.role && !sel.querySelector('option[value=""]')){
        var o = document.createElement('option'); o.value = ''; o.textContent = '— à choisir —';
        sel.insertBefore(o, sel.firstChild); sel.value = '';
      }
      if(ADMINS.indexOf((u.email || '').toLowerCase()) >= 0){
        if(sel) sel.disabled = true;
        var x = tr.querySelector('[data-adm-sup]'); if(x) x.style.visibility = 'hidden';
      }
    });
  }
  function surveiller(){
    var body = document.getElementById('admBody'); if(!body) return;
    new MutationObserver(decorer).observe(body, {childList: true});
    decorer();
  }

  /* ---- adresse modifiée dans le tableau ---- */
  document.addEventListener('change', function(e){
    var m = e.target.closest && e.target.closest('[data-pont-mail]'); if(!m || !P.admin) return;
    var tr = m.closest('tr[data-k]'), u = tr && P.admin.U()[+tr.dataset.k]; if(!u) return;
    var v = m.value.trim().toLowerCase();
    if(v && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)){ if(window.__toast) window.__toast('Adresse e-mail invalide.'); m.value = u.email || ''; return; }
    var double = P.admin.U().filter(function(x){ return x !== u && (x.email || '').toLowerCase() === v; })[0];
    if(v && double && double.role){ if(window.__toast) window.__toast('Cette adresse est déjà celle de <b>' + esc(double.nom) + '</b>.'); m.value = u.email || ''; return; }
    u.email = v;
    if(v && double){   /* la personne attendait un rôle : sa ligne « en attente » est remplacée par celle-ci */
      var U0 = P.admin.U(); U0.splice(U0.indexOf(double), 1);
      if(window.__toast) window.__toast('<b>' + esc(u.nom) + '</b> est maintenant relié au compte Microsoft ' + esc(v) + '.');
      P.admin.dessiner();
    }
    planifier();
  }, true);

  /* ---- formulaire « Nouvel utilisateur » : champ adresse Microsoft ---- */
  var emailNouveau = null;
  new MutationObserver(function(){
    var f = document.getElementById('admForm');
    if(!f || !microsoft() || f.querySelector('[data-pont-mailnv]')) return;
    var nom = document.getElementById('admNom'); if(!nom) return;
    var d = document.createElement('div'); d.setAttribute('data-pont', ''); d.className = 'fl'; d.style.cssText = 'flex:1 1 220px';
    d.innerHTML = '<div class="lab">COMPTE MICROSOFT (E-MAIL)</div><input class="inp" type="email" data-pont-mailnv placeholder="prenom.nom@…" style="width:100%;box-sizing:border-box;font:inherit;color:inherit;background:var(--surface)">';
    nom.closest('.fl').insertAdjacentElement('afterend', d);
  }).observe(document.body, {childList: true, subtree: true});
  document.addEventListener('click', function(e){
    if(!e.target.closest || !e.target.closest('#admOk')) return;
    var i = document.querySelector('[data-pont-mailnv]');
    emailNouveau = i ? i.value.trim().toLowerCase() : null;
  }, true);
  document.addEventListener('click', function(e){
    if(!e.target.closest || !e.target.closest('#admOk') || emailNouveau == null || !P.admin) return;
    var U = P.admin.U(), u = U[U.length - 1];
    if(u && u.nouveau && !u.email) u.email = emailNouveau;
    emailNouveau = null;
    decorer();
    planifier();
  });

  /* ---- tout changement de l'administrateur part au serveur ---- */
  var minuterie = null;
  function planifier(){
    if(!microsoft()) return;
    if(minuterie) clearTimeout(minuterie);
    minuterie = (P.vraiSetTimeout || setTimeout)(envoyer, 400);
  }
  function envoyer(){
    minuterie = null;
    var A = P.admin; if(!A || !microsoft() || !gestionnaire() || !P.enSession()) return;
    var U = A.U(), sig = signature(U);
    if(sig === dernier) return;
    dernier = sig;
    fetch('/api/comptes', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({comptes: U.map(versServeur)})})
      .then(function(r){ return r.json().then(function(d){ return {ok: r.ok, d: d}; }); })
      .then(function(x){
        if(!x.ok){ dernier = null; if(window.__toast) window.__toast('<b>Rôles non enregistrés</b> : ' + esc(x.d.erreur || 'erreur du serveur')); }
      })
      .catch(function(){ dernier = null; if(window.__toast) window.__toast('<b>Rôles non enregistrés</b> : le serveur ne répond pas.'); });
  }
  ['change', 'click'].forEach(function(t){
    document.addEventListener(t, function(e){
      if(!microsoft() || !e.target.closest) return;
      if(!e.isTrusted && !e.__pontTest) return;   /* gestes rejoués (autres postes) : c'est leur auteur qui envoie */
      var s8 = document.getElementById('s8');
      if(s8 && s8.classList.contains('on')) planifier();   /* écran Administration ouvert (confirmations comprises) */
    });
  });

  /* administrateurs fixés (ADMINS) : la liste vient du serveur quand un gestionnaire se connecte */
  P.apresRejeu.push(function(){
    if(!microsoft() || !gestionnaire() || adminsLus) return;
    adminsLus = true;
    fetch('/api/comptes', {cache: 'no-store'}).then(function(r){ return r.ok ? r.json() : null; }).then(function(d){
      if(!d) return;
      ADMINS = (d.admins || []).map(function(a){ return String(a).toLowerCase(); });
      var b = document.getElementById('admBody'); if(b) b.querySelectorAll('.pont-mail').forEach(function(x){ x.remove(); });
      decorer();
    }).catch(function(){});
  });

  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', surveiller); else surveiller();
})();

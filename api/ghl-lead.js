const { parseBody, originAllowed, rateLimited, clean, validPhone, validEmail, isJson } = require('./_meta');

// Reçoit la demande d'estimation du formulaire et la place dans GoHighLevel (sous-compte DV Teinte) :
//   1) contact créé ou mis à jour (déduplication par courriel / téléphone)
//   2) opportunité dans le pipeline « Soumissions DV Teinte », étape « Nouveau lead »
//   3) note avec le projet, le résumé des réponses et la campagne
// Aucun message (SMS, courriel) n'est envoyé au client par cette route.
//
// Variables d'environnement Vercel (à créer) :
//   GHL_TOKEN        jeton d'une « Private Integration » GHL (droits : contacts + opportunités, lecture et écriture). SECRET : jamais dans le code.
//   GHL_LOCATION_ID  (facultatif) identifiant du sous-compte, BzCfuEIUrmkmEn9MJgwq par défaut
//   GHL_PIPELINE_ID, GHL_STAGE_ID  (facultatifs) pipeline et étape, valeurs de DV Teinte par défaut
//
// Route publique, donc protégée comme les autres : 405 méthode · 403 origine étrangère · 429 trop d'appels ·
// 415 pas du JSON · 400 données invalides · 503 non configurée · 502 GHL a refusé (le navigateur garde la demande et réessaie)
// · 200 {success:true} enregistré. Jamais de détail interne dans la réponse.

var GHL = 'https://services.leadconnectorhq.com';

async function ghl(token, method, path, body) {
  var res = await fetch(GHL + path, {
    method: method,
    headers: {
      Authorization: 'Bearer ' + token,
      Version: '2021-07-28',
      'Content-Type': 'application/json',
      Accept: 'application/json'
    },
    body: JSON.stringify(body)
  });
  var json = await res.json().catch(function () { return {}; });
  return { ok: res.ok, status: res.status, json: json };
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    res.status(405).json({ success: false });
    return;
  }
  if (!originAllowed(req)) { res.status(403).json({ success: false }); return; }
  if (rateLimited(req, 10, 10 * 60 * 1000, 'ghl')) {
    res.setHeader('Retry-After', '600');
    res.status(429).json({ success: false });
    return;
  }
  if (!isJson(req)) { res.status(415).json({ success: false }); return; }

  var token = process.env.GHL_TOKEN;
  if (!token) { res.status(503).json({ success: false }); return; }
  var locationId = process.env.GHL_LOCATION_ID || 'BzCfuEIUrmkmEn9MJgwq';
  var pipelineId = process.env.GHL_PIPELINE_ID || 'XcvpRQ50DPT0yg2WFoYd';
  var stageId = process.env.GHL_STAGE_ID || '9d920b72-21fb-4810-a04a-e4f0b5ad7f90';

  try {
    var b = parseBody(req);
    var email = validEmail(b.courriel);
    var phone = validPhone(b.telephone);
    if (!email && !phone) { res.status(400).json({ success: false }); return; }

    var prenom = clean(b.prenom, 60);
    var nom = clean(b.nom, 60);
    if (nom === '—') nom = '';
    var projet = clean(b.projet, 40);
    var message = clean(b.message, 1500);
    var campaign = clean(b.campaign, 120), adset = clean(b.adset, 120), ad = clean(b.ad, 120);

    var contactBody = { locationId: locationId, source: 'Site dvteinte.com' };
    if (prenom) contactBody.firstName = prenom;
    if (nom) contactBody.lastName = nom;
    if (email) contactBody.email = email;
    if (phone) contactBody.phone = '+1' + phone;

    var c = await ghl(token, 'POST', '/contacts/upsert', contactBody);
    var contactId = c.ok && c.json && c.json.contact && c.json.contact.id;
    if (!contactId) { res.status(502).json({ success: false }); return; }

    var fullName = (prenom + ' ' + nom).trim() || email || phone;
    var o = await ghl(token, 'POST', '/opportunities/', {
      pipelineId: pipelineId, locationId: locationId, pipelineStageId: stageId,
      name: fullName, status: 'open', contactId: contactId
    });
    // Un client qui renvoie une demande a déjà une opportunité : ce n'est pas une erreur, on ajoute seulement la note.
    var duplicate = !o.ok && o.status === 400 && o.json && o.json.code === 'OPPORTUNITY_NO_DUPLICATE';
    if (!o.ok && !duplicate) { res.status(502).json({ success: false }); return; }

    var text = 'Demande du site dvteinte.com' +
      (projet ? '\nProjet : ' + projet : '') +
      (message ? '\nRéponses : ' + message : '') +
      ((campaign || adset || ad) ? '\nCampagne : ' + (campaign || '—') + ' | Ensemble : ' + (adset || '—') + ' | Annonce : ' + (ad || '—') : '') +
      (duplicate ? "\nNouvelle demande d'un client déjà dans le pipeline." : '');
    var n = await ghl(token, 'POST', '/contacts/' + encodeURIComponent(contactId) + '/notes', { body: text });
    if (!n.ok) { res.status(502).json({ success: false }); return; }

    res.status(200).json({ success: true });
  } catch (e) {
    res.status(500).json({ success: false });
  }
};

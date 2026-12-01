const {
  parseBody, originAllowed, rateLimited, validateIdentity, clean, isJson
} = require('./_meta');

// Envoie chaque demande du formulaire dans GoHighLevel (GHL), avec la pub Meta d'origine
// (Campagne / Ad set / Pub) dans trois champs personnalisés du contact.
// Le contact est créé ou mis à jour (« upsert ») : jamais de doublon pour un même courriel ou téléphone.
//
// Variables d'environnement Vercel :
//   GHL_PRIVATE_TOKEN   jeton d'intégration privée GHL (Paramètres > Intégrations privées), portée contacts.write
//   GHL_LOCATION_ID     identifiant du sous-compte DV Teinte Inc. (8jWlGkgsRsxt5v4xwC8R)
// Sans ces variables, la route répond 503 et le reste du formulaire fonctionne normalement.
//
//   405 mauvaise méthode · 403 origine étrangère · 429 trop d'appels · 415 pas du JSON
//   400 données invalides · 503 non configurée · 502 GHL a refusé · 200 traité

// Champs personnalisés créés dans GHL le 1er déc. 2026 (identifiants publics, pas des secrets).
var FIELD_CAMPAIGN = 'C98JLX53KPg7jvTLPKoj';  // Pub - Campagne
var FIELD_ADSET = '7DePsAOBEvj60eg3c6lo';     // Pub - Ad set
var FIELD_AD = 'uf0o4q06IYmh38m2FBl6';        // Pub - Nom de la pub
var SOURCES = ['landing-residentiel', 'landing-commercial'];
var LOCATION_RE = /^[A-Za-z0-9]{10,40}$/;

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    res.status(405).json({ success: false });
    return;
  }
  if (!originAllowed(req)) {
    res.status(403).json({ success: false });
    return;
  }
  if (rateLimited(req, 15, 10 * 60 * 1000, 'ghl')) {
    res.setHeader('Retry-After', '600');
    res.status(429).json({ success: false });
    return;
  }
  if (!isJson(req)) {
    res.status(415).json({ success: false });
    return;
  }

  var token = process.env.GHL_PRIVATE_TOKEN;
  var locationId = process.env.GHL_LOCATION_ID;
  if (!token || !locationId || !LOCATION_RE.test(locationId)) {
    res.status(503).json({ success: false });
    return;
  }

  try {
    var body = parseBody(req);
    var identity = validateIdentity(body);
    if (!identity) {
      res.status(400).json({ success: false });
      return;
    }

    var campaign = clean(body.campaign, 120);
    var adset = clean(body.adset, 120);
    var ad = clean(body.ad, 120);
    var source = SOURCES.indexOf(body.source) > -1 ? body.source : 'landing-residentiel';

    var contact = { locationId: locationId, source: source, tags: ['site-web'] };
    if (identity.firstName) contact.firstName = identity.firstName;
    if (identity.lastName) contact.lastName = identity.lastName;
    if (identity.email) contact.email = identity.email;
    if (identity.phone) contact.phone = '+1' + identity.phone;

    // La pub d'origine : seulement si le visiteur vient d'une pub (sinon on n'écrase rien).
    var fields = [];
    if (campaign) fields.push({ id: FIELD_CAMPAIGN, field_value: campaign });
    if (adset) fields.push({ id: FIELD_ADSET, field_value: adset });
    if (ad) fields.push({ id: FIELD_AD, field_value: ad });
    if (fields.length) {
      contact.customFields = fields;
      contact.tags.push('pub-meta');
    }

    var ghlRes = await fetch('https://services.leadconnectorhq.com/contacts/upsert', {
      method: 'POST',
      headers: {
        'Authorization': 'Bearer ' + token,
        'Version': '2021-07-28',
        'Content-Type': 'application/json',
        'Accept': 'application/json'
      },
      body: JSON.stringify(contact)
    });

    if (!ghlRes.ok) {
      var detail = await ghlRes.json().catch(function () { return {}; });
      // Journal serveur seulement (jamais le jeton, jamais renvoyé au navigateur).
      console.error('GHL upsert refusé', ghlRes.status, detail && detail.message);
      res.status(502).json({ success: false });
      return;
    }
    res.status(200).json({ success: true });
  } catch (e) {
    console.error('GHL upsert erreur', e && e.message);
    res.status(502).json({ success: false });
  }
};

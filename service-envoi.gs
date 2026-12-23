/**
 * Service d'envoi des fiches inventaire (Google Apps Script).
 * À installer sur une adresse Gmail créée exprès, pas sur une adresse personnelle.
 *
 * SEULE LIGNE À MODIFIER : le code d'accès des animateurs (8 caractères minimum).
 * Ne l'écrivez jamais sur GitHub.
 */
const CODE = 'A-CHANGER';

const MAX_DESTINATAIRES = 4;
const MAX_IMAGES = 13;

function doPost(e) {
  try {
    return repondre(envoyer(JSON.parse(e.postData.contents)));
  } catch (err) {
    console.error(err);
    return repondre({ ok: false, erreur: 'technique' });
  }
}

function doGet() {
  return repondre({ ok: true, service: 'inventaire', pret: codePret() });
}

function codePret() {
  return CODE !== 'A-CHANGER' && CODE.length >= 8;
}

function envoyer(d) {
  if (!codePret()) return { ok: false, erreur: 'configuration' };
  const verrou = LockService.getScriptLock();
  verrou.waitLock(30000);
  try {
    const cache = CacheService.getScriptCache();
    const essais = Number(cache.get('essais') || 0);
    if (essais >= 20) return { ok: false, erreur: 'bloque' };
    if (String(d.code || '') !== CODE) {
      cache.put('essais', String(essais + 1), 900);
      return { ok: false, erreur: 'code' };
    }

    // Même fiche renvoyée après une coupure de réseau : ne pas l'envoyer deux fois.
    const cle = 'fiche-' + String(d.id || '').replace(/[^a-z0-9-]/gi, '').slice(0, 60);
    if (cle !== 'fiche-' && cache.get(cle)) return { ok: true, deja: true };

    const to = (Array.isArray(d.to) ? d.to : []).map(String);
    if (!to.length || to.length > MAX_DESTINATAIRES || !to.every(a => /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(a))) {
      return { ok: false, erreur: 'adresse' };
    }
    if (MailApp.getRemainingDailyQuota() < to.length) return { ok: false, erreur: 'quota' };

    const texte = String(d.texte || '').slice(0, 20000);
    const images = (Array.isArray(d.images) ? d.images : []).slice(0, MAX_IMAGES);
    const inlineImages = {};
    images.forEach((im, i) => {
      inlineImages['img' + i] = Utilities.newBlob(Utilities.base64Decode(im.data), 'image/jpeg', nom(im.nom, 'image-' + i + '.jpg'));
    });
    const options = { name: 'Inventaire véhicules', htmlBody: enHtml(texte, images), inlineImages: inlineImages };
    if (d.pdf && d.pdf.data) {
      options.attachments = [Utilities.newBlob(Utilities.base64Decode(d.pdf.data), 'application/pdf', nom(d.pdf.nom, 'fiche.pdf'))];
    }
    const objet = String(d.objet || 'Fiche inventaire').replace(/[\r\n]+/g, ' ').slice(0, 200);
    MailApp.sendEmail(to.join(','), objet, texte, options);
    if (cle !== 'fiche-') cache.put(cle, '1', 21600);
    return { ok: true };
  } finally {
    verrou.releaseLock();
  }
}

// Texte du mail, puis les images les unes sous les autres.
function enHtml(texte, images) {
  const blocs = texte.split('\n\n').map(b => '<p>' + b.split('\n').map(echapper).join('<br>') + '</p>');
  const vues = images.map((im, i) => '<p><img src="cid:img' + i + '" style="max-width:100%;width:560px;height:auto" alt=""></p>');
  return '<div style="font:15px/1.5 Arial,sans-serif">' + blocs.join('') + vues.join('') + '</div>';
}

function echapper(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function nom(n, defaut) {
  return String(n || defaut).replace(/[^\w .-]/g, '-').slice(0, 80);
}

function repondre(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

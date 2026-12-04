const https = require('https');
const fs = require('fs');

// Fallback-prisir um ein kelda ikki svarar (dagford 27/11/2026)
const KNOWN = {
  thomsen: { gassoil: '11.95', diesel: null, bensin: null, date: '01/12/2026' },
  magn: { gassoil: '12.900', diesel: '15.56', bensin: '14.69', date: '28/11/2026' },
  effo: { gassoil: '12.650', diesel: '15.27', bensin: '14.38', date: '04/12/2026' }
};

const EN_MONTHS = ['january','february','march','april','may','june','july','august','september','october','november','december'];
const FO_MONTHS = ['januar','februar','mars','aprÃ­l','mai','juni','juli','august','september','oktober','november','desember'];

function pad(n) { return String(n).padStart(2, '0'); }
function sane(v) { return typeof v === 'number' && isFinite(v) && v >= 5 && v <= 25; }

function get(url, depth) {
  depth = depth || 0;
  return new Promise(function (resolve) {
    const opts = { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36', 'Accept': 'text/html,application/xhtml+xml' } };
    const req = https.get(url, opts, function (res) {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && depth < 5) {
        res.resume();
        resolve(get(new URL(res.headers.location, url).toString(), depth + 1));
        return;
      }
      let data = '';
      res.setEncoding('utf8');
      res.on('data', function (c) { data += c; });
      res.on('end', function () { resolve(data); });
    });
    req.on('error', function () { resolve(null); });
    req.setTimeout(30000, function () { req.destroy(); resolve(null); });
  });
}

function stripTags(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ');
}

// Magn: Webflow CMS-listi, nyggjasta blokkin fyrst.
async function scrapeMagn() {
  const html = await get('https://www.magn.fo/oljuprisir');
  if (!html) return null;
  const idx = [];
  const re = /pricing_component/g;
  let m;
  while ((m = re.exec(html)) !== null && idx.length < 2) idx.push(m.index);
  if (!idx.length) return null;
  const block = html.slice(idx[0], idx.length > 1 ? idx[1] : idx[0] + 9000);
  function num(label) {
    // Label matchar sum forskoytan: Magn skrivar "Bensin 95 E10", ikki bert "Bensin".
    const re = new RegExp('>\\s*' + label + '[^<]*<');
    const ml = re.exec(block);
    if (!ml) return null;
    const mm = block.slice(ml.index).match(/(?:pricing_number|text-size-small)[^>]*>([\d.]+)</);
    return mm ? parseFloat(mm[1]) : null;
  }
  const g = num('Gassolja'), d = num('Diesel'), b = num('Bensin');
  if (!sane(g) || !sane(d) || !sane(b)) return null;
  let date = null;
  const dm = block.match(/>\s*(\d{1,2})\s*\.?\s*<[\s\S]{0,200}?>\s*([A-Za-z]{3,9})\s*<[\s\S]{0,200}?>\s*(20\d\d)\s*</);
  if (dm) {
    const mi = EN_MONTHS.indexOf(dm[2].toLowerCase());
    if (mi >= 0) date = pad(dm[1]) + '/' + pad(mi + 1) + '/' + dm[3];
  }
  return { gassoil: g.toFixed(3), diesel: d.toFixed(2), bensin: b.toFixed(2), date: date || KNOWN.magn.date };
}

// Effo: gassolja er skrivaÃ° sum kr fyri 1000 L.
async function scrapeEffo() {
  const html = await get('https://www.effo.fo/prisir/');
    const faroeToNum = s => parseFloat(String(s).replace(/\./g,'').replace(',','.'));
  const mB = html.match(/<td>\s*Bensin 95 E10\s*<\/td>\s*<td>\s*([\d.,]+)\s*KR/i);
  const mD = html.match(/<td>\s*Diesel\s*<\/td>\s*<td>\s*([\d.,]+)\s*KR/i);
  const mG = html.match(/<td>\s*Gassolja\s*<\/td>\s*<td>\s*([\d.,]+)\s*KR/i);
  let b = mB ? faroeToNum(mB[1]) : null;
  let d = mD ? faroeToNum(mD[1]) : null;
  let g = mG ? faroeToNum(mG[1]) : null;
  if (g != null && g > 100) g = g / 1000;
  const MONTHS = {januar:1,februar:2,mars:3,"apríl":4,april:4,mai:5,juni:6,juli:7,august:8,september:9,septembur:9,oktober:10,november:11,desember:12,desembur:12};
  const dm = html.match(/(\d{1,2})\.\s*(januar|februar|mars|apríl|april|mai|juni|juli|august|septembur|september|oktober|november|desembur|desember)\s*(20\d\d)/i);
  let date = (typeof KNOWN!=="undefined" && KNOWN.effo && KNOWN.effo.date) || null;
  if (dm) { const mo = MONTHS[dm[2].toLowerCase()]; if (mo) date = String(dm[1]).padStart(2,"0") + "/" + String(mo).padStart(2,"0") + "/" + dm[3]; }
  const ok = v => typeof v === "number" && isFinite(v) && v >= 5 && v <= 25;
  if (!ok(g) || !ok(d) || !ok(b)) return KNOWN.effo;
  return { gassoil: g.toFixed(3), diesel: d.toFixed(2), bensin: b.toFixed(2), date: date };
}

async function scrapeThomsen() {
  const html = await get('https://thomsen.fo/oljuprisur');
  if (!html) return null;
  const t = stripTags(html);
  const mm = t.match(/(\d{2})\/(\d{2})\/(20\d\d)\s+([\d,]+)\s*kr\/L/i);
  if (!mm) return null;
  const g = parseFloat(mm[4].replace(',', '.'));
  if (!sane(g)) return null;
  return { gassoil: g.toFixed(2), diesel: null, bensin: null, date: mm[1] + '/' + mm[2] + '/' + mm[3] };
}

async function main() {
  const r = await Promise.all([scrapeThomsen(), scrapeMagn(), scrapeEffo()]);
  const thomsen = r[0] || KNOWN.thomsen;
  const magn = r[1] || KNOWN.magn;
  const effo = r[2] || KNOWN.effo;
  console.log('thomsen:', r[0] ? 'scraped' : 'FALLBACK', JSON.stringify(thomsen));
  console.log('magn:', r[1] ? 'scraped' : 'FALLBACK', JSON.stringify(magn));
  console.log('effo:', r[2] ? 'scraped' : 'FALLBACK', JSON.stringify(effo));

  const prices = {
    sources: [
      { source: 'Thomsen', gassoil: thomsen.gassoil, diesel: thomsen.diesel, bensin: thomsen.bensin, updatedAt: thomsen.date },
      { source: 'Magn', gassoil: magn.gassoil, diesel: magn.diesel, bensin: magn.bensin, updatedAt: magn.date },
      { source: 'Effo', gassoil: effo.gassoil, diesel: effo.diesel, bensin: effo.bensin, updatedAt: effo.date }
    ],
    updatedAt: new Date().toISOString()
  };
  fs.writeFileSync('prices-override.json', JSON.stringify(prices, null, 2) + '\n');

  let hist = [];
  try {
    const raw = JSON.parse(fs.readFileSync('price-history.json', 'utf8'));
    if (Array.isArray(raw)) hist = raw;
  } catch (e) { hist = []; }
  const now = new Date();
  const day = now.toISOString().slice(0, 10);
  const entry = {
    date: day,
    prices: {
      effo: { bensin: effo.bensin, diesel: effo.diesel, gassoil: effo.gassoil },
      magn: { bensin: magn.bensin, diesel: magn.diesel, gassoil: magn.gassoil },
      thomsen: { bensin: thomsen.bensin, diesel: thomsen.diesel, gassoil: thomsen.gassoil }
    },
    time: now.toISOString()
  };
  const at = hist.findIndex(function (h) { return h && h.date === day; });
  if (at >= 0) hist[at] = entry; else hist.push(entry);
  hist.sort(function (a, b) { return a.date < b.date ? -1 : (a.date > b.date ? 1 : 0); });
  fs.writeFileSync('price-history.json', JSON.stringify(hist, null, 2) + '\n');
  console.log('OK: prisir og sogu dagford');
}

main();

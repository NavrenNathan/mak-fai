// Feed the Lion — shared backend logic.
// Uses Stripe's REST API directly (no npm packages). Stripe is the only
// record of gifts: every succeeded PaymentIntent tagged app=feed-the-lion
// (from the in-page Apple Pay / Google Pay button or from Stripe Checkout)
// counts toward the shared total and the live feed.

export const APP = 'feed-the-lion';
const TIERS = { '8': 8, '18': 18, '28': 28, '88': 88, '188': 188 };

const env = (k, d = '') => (globalThis.process?.env?.[k] ?? d);
const STRIPE = () => env('STRIPE_API_BASE', 'https://api.stripe.com/v1');

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  });

export const fail = (e) => {
  const status = e instanceof HttpError ? e.status : 500;
  if (status >= 500) console.error(e);
  return json({ error: status >= 500 && !(e instanceof HttpError) ? 'Something went wrong' : e.message }, status);
};

async function stripe(method, path, params) {
  const key = env('STRIPE_SECRET_KEY');
  if (!key) throw new HttpError(500, 'Server is missing STRIPE_SECRET_KEY');
  let url = STRIPE() + path;
  const init = { method, headers: { authorization: 'Bearer ' + key } };
  if (params) {
    const body = new URLSearchParams(params);
    if (method === 'GET') url += '?' + body;
    else { init.body = body; init.headers['content-type'] = 'application/x-www-form-urlencoded'; }
  }
  const r = await fetch(url, init);
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    console.error('Stripe error', r.status, data?.error?.message);
    throw new HttpError(502, 'Payment service error' + (data?.error?.message ? ': ' + data.error.message : ''));
  }
  return data;
}

// Names show on every phone, so keep them short and plain.
export function cleanName(v) {
  let n = String(v ?? '').normalize('NFKC').replace(/<[^>]*>/g, '').replace(/[\u0000-\u001f\u007f-\u009f<>]/g, '').replace(/\s+/g, ' ').trim();
  if (/https?:|www\.|\.com\b/i.test(n)) n = '';
  const blocked = env('BLOCKED_WORDS').toLowerCase().split(',').map(s => s.trim()).filter(Boolean);
  if (blocked.some(w => n.toLowerCase().includes(w))) n = '';
  return [...n].slice(0, 20).join('');
}

export function cleanEmail(v) {
  const e = String(v ?? '').trim();
  return e.length <= 120 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? e : '';
}

export function priceFor(tier, amount) {
  const t = String(tier);
  if (TIERS[t]) return { tier: t, dollars: TIERS[t] };
  if (t !== 'other') throw new HttpError(400, 'Unknown amount');
  const max = Number(env('MAX_GIFT', '5000'));
  const d = Math.round(Number(amount));
  if (!(d >= 1 && d <= max)) throw new HttpError(400, `Enter an amount from $1 to $${max.toLocaleString()}`);
  return { tier: 'other', dollars: d };
}

const shortId = (id) => String(id).slice(-24);

// POST /api/checkout  {tier, amount?, name?, email?}  ->  {url}
export async function createCheckout(req) {
  if (req.method !== 'POST') throw new HttpError(405, 'Use POST');
  const b = await req.json().catch(() => { throw new HttpError(400, 'Bad request'); });
  const { tier, dollars } = priceFor(b.tier, b.amount);
  const name = cleanName(b.name);
  const email = cleanEmail(b.email);
  const origin = env('SITE_URL') || new URL(req.url).origin;
  const back = /^\/[A-Za-z0-9\-_/.]*$/.test(String(b.path || '')) && !/\.\.|\/\//.test(String(b.path)) ? String(b.path) : '/';
  const label = dollars >= 188 ? 'Gold lai si' : 'Red lai si';
  const p = {
    mode: 'payment',
    submit_type: 'donate',
    'line_items[0][quantity]': '1',
    'line_items[0][price_data][currency]': 'usd',
    'line_items[0][price_data][unit_amount]': String(dollars * 100),
    'line_items[0][price_data][product_data][name]': `${label} for Mak Fai · $${dollars}`,
    'line_items[0][price_data][product_data][description]': 'Feed the Lion donation to Mak Fai Lion Dance, a 501(c)(3) nonprofit.',
    'metadata[app]': APP,
    'metadata[tier]': tier,
    'metadata[name]': name,
    'payment_intent_data[description]': `Feed the Lion · $${dollars}${name ? ' · ' + name : ''}`,
    'payment_intent_data[metadata][app]': APP,
    'payment_intent_data[metadata][tier]': tier,
    'payment_intent_data[metadata][name]': name,
    success_url: origin + back + '?paid={CHECKOUT_SESSION_ID}',
    cancel_url: origin + back + '?canceled=1',
  };
  const ev = env('EVENT_ID');
  if (ev) { p['metadata[event]'] = ev; p['payment_intent_data[metadata][event]'] = ev; }
  if (email) { p.customer_email = email; p['payment_intent_data[receipt_email]'] = email; }
  const s = await stripe('POST', '/checkout/sessions', p);
  return json({ url: s.url });
}

// POST /api/intent  {tier, amount?, name?, email?}  ->  {secret, id}
// Used by the Apple Pay / Google Pay button inside the game's pop-up.
export async function createIntent(req) {
  if (req.method !== 'POST') throw new HttpError(405, 'Use POST');
  const b = await req.json().catch(() => { throw new HttpError(400, 'Bad request'); });
  const { tier, dollars } = priceFor(b.tier, b.amount);
  const name = cleanName(b.name);
  const email = cleanEmail(b.email);
  const p = {
    amount: String(dollars * 100),
    currency: 'usd',
    'payment_method_types[]': 'card', // card covers Apple Pay and Google Pay
    description: `Feed the Lion · $${dollars}${name ? ' · ' + name : ''}`,
    'metadata[app]': APP,
    'metadata[tier]': tier,
    'metadata[name]': name,
  };
  const ev = env('EVENT_ID');
  if (ev) p['metadata[event]'] = ev;
  if (email) p.receipt_email = email;
  const pi = await stripe('POST', '/payment_intents', p);
  return json({ secret: pi.client_secret, id: shortId(pi.id) });
}

// GET /api/config  ->  {pk}  (the publishable key is public by design)
export async function config() {
  return json({ pk: env('STRIPE_PUBLISHABLE_KEY') });
}

// GET /api/confirm?session_id=cs_... or pi_...  ->  {paid, amount, tier, name, id}
export async function confirm(req) {
  const id = new URL(req.url).searchParams.get('session_id') || '';
  if (/^pi_[A-Za-z0-9]{10,200}$/.test(id)) {
    const pi = await stripe('GET', '/payment_intents/' + id);
    if (pi?.metadata?.app !== APP) throw new HttpError(404, 'Not a Feed the Lion gift');
    return json({
      paid: pi.status === 'succeeded',
      amount: Math.round((pi.amount_received || pi.amount || 0) / 100),
      tier: pi.metadata.tier || 'other',
      name: pi.metadata.name || '',
      id: shortId(pi.id),
    });
  }
  if (!/^cs_(test|live)_[A-Za-z0-9]{10,200}$/.test(id)) throw new HttpError(400, 'Bad session id');
  const s = await stripe('GET', '/checkout/sessions/' + id);
  if (s?.metadata?.app !== APP) throw new HttpError(404, 'Not a Feed the Lion gift');
  return json({
    paid: s.payment_status === 'paid',
    amount: Math.round((s.amount_total || 0) / 100),
    tier: s.metadata.tier || 'other',
    name: s.metadata.name || '',
    id: shortId(s.payment_intent || s.id),
  });
}

// "Today" is the Pacific calendar day: the total, the lai si count and the
// board all start again from zero at 12:00 a.m. Pacific (PST or PDT).
const TZ = 'America/Los_Angeles';
const tzParts = (ms) => Object.fromEntries(
  new Intl.DateTimeFormat('en-US', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
export function pacificDay(ms = Date.now()) {
  const p = tzParts(ms);
  return `${p.year}-${p.month}-${p.day}`;
}
// Unix seconds of the most recent Pacific midnight. Midnight is UTC-8 in
// winter and UTC-7 in summer; try both and keep the one that lands on 00:00.
export function pacificMidnight(ms = Date.now()) {
  const p = tzParts(ms);
  for (const off of [8, 7]) {
    const t = Date.UTC(+p.year, +p.month - 1, +p.day, off);
    const q = tzParts(t);
    if (q.hour === '00' && q.minute === '00' && `${q.year}-${q.month}-${q.day}` === `${p.year}-${p.month}-${p.day}`) return t / 1000;
  }
  return Math.floor(ms / 1000) - (+p.hour * 3600 + +p.minute * 60); // unreachable fallback
}

// GET /api/gifts  ->  {app, day, total, count, recent:[{id,n,a,tier,t}]}
// Only gifts made since the last Pacific midnight are counted.
let cache = { at: 0, day: '', data: null };
export async function gifts() {
  const day = pacificDay();
  if (cache.data && cache.day === day && Date.now() - cache.at < 3000) return json(cache.data, 200, cdn());
  const ev = env('EVENT_ID');
  const start = env('EVENT_START'); // optional ISO date: never count gifts before this
  const since = Math.max(start ? Math.floor(new Date(start).getTime() / 1000) : 0, pacificMidnight());
  const all = [];
  let after = '';
  for (let page = 0; page < 40; page++) {
    const p = { limit: '100' };
    if (since) p['created[gte]'] = String(since);
    if (after) p.starting_after = after;
    const r = await stripe('GET', '/payment_intents', p);
    for (const s of r.data || []) {
      if (s.metadata?.app !== APP || s.status !== 'succeeded') continue;
      if (ev && s.metadata.event !== ev) continue;
      all.push({ id: shortId(s.id), n: s.metadata.name || '', a: Math.round((s.amount_received || 0) / 100), tier: s.metadata.tier || 'other', t: s.created });
    }
    if (!r.has_more || !r.data?.length) break;
    after = r.data[r.data.length - 1].id;
  }
  all.sort((x, y) => y.t - x.t);
  const data = {
    app: APP,
    day,
    total: all.reduce((n, g) => n + g.a, 0),
    count: all.length,
    recent: all.slice(0, 20),
  };
  cache = { at: Date.now(), day, data };
  return json(data, 200, cdn());
}
const cdn = () => ({ 'cache-control': 'public, max-age=0, must-revalidate', 'netlify-cdn-cache-control': 'public, s-maxage=3, stale-while-revalidate=10' });

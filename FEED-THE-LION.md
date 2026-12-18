# Feed the Lion

Kept from the installer kit (`feed-the-lion-kit/`), which has been removed now
that the game is installed. This is the reference for the Stripe setup, the
environment variables and the one-time Apple Pay step.

**As installed on this site:**

| Thing | Where it is |
|---|---|
| The game | `portal-hybrid/FeedTheLion/` -> `https://makfai.org/FeedTheLion/` |
| The five endpoints | `portal-hybrid/netlify/functions/feed-the-lion-*.mjs` -> `/api/feed-the-lion/*` |
| Shared Stripe logic | `portal-hybrid/netlify/lib/feed-the-lion-core.mjs` |
| CSP + Permissions-Policy exception | `portal-hybrid/netlify.toml`, scoped to `/FeedTheLion/*` |
| Link to it | the "Feed the Lion" band on `portal-hybrid/donate.html` |

The URL is `/FeedTheLion/`, not the kit's default `/feed-the-lion/` (Vincent's
choice). Netlify paths are case-sensitive, so the capitals matter; a 301 in
`netlify.toml` keeps the old lowercase spelling working.

Donors drag a lai si into the 3D lion's mouth, pay with Apple Pay, Google Pay
or card through Stripe, and the lion swallows the lai si and does its move.
No npm packages are needed -- the backend calls Stripe's API directly.

## Local changes to the kit

The kit is otherwise byte-for-byte as shipped -- `lion3d.js`, `lion-model.js`
and every `.webp` are untouched (SHA256 verified). **`index.html` has one
local change**, so re-apply it if the kit is ever updated:

**The lion handoff.** As shipped, the drawn SVG lion painted immediately and
was swapped for the 3D lion once `lion-model.js` finished loading. Measured
time the drawn lion was on screen: ~0.3s local, ~2.0s on 4G, ~10.6s on 3G.
Because the two lions look nothing alike, that read as the lion changing
identity mid-load. (Parallel `modulepreload` was tried and gains ~5% -- the
wait is 1.6 MB of bandwidth, not request ordering.)

Now `#stage` carries a `data-lion` attribute:

| Value | Meaning |
|---|---|
| `loading` | set by an inline script before first paint; hides both lions, shows the `#lionLoad` dots |
| `three` | the 3D lion loaded; the canvas fades in over 0.5s |
| `svg` | no WebGL, a load error, or a download still stuck after 20s -- the drawn lion is revealed and the game plays through its SVG code paths |

The drawn lion is now a true fallback rather than a first paint. `data-lion`
is only ever set by script, so with JavaScript off the page behaves exactly
as the kit shipped it. The fade and the dots both have a
`prefers-reduced-motion` path.

## How payments work

- **Apple Pay and Google Pay** open right on top of the game. The donor double-clicks to pay and the lion eats the lai si straight away.
- **Card** goes to Stripe's checkout page. When the donor comes back, the game confirms the payment and then plays the animation.
- Stripe is the only record of gifts, so there's no database. Each paid gift is tagged `app = feed-the-lion`, and the game totals those gifts for the live total and donor board.

## Setup

### 1. Stripe keys

1. In the Mak Fai Stripe Dashboard, go to **Developers → API keys**.
2. Create a **restricted key** with two permissions: **Checkout Sessions → Write** and **PaymentIntents → Write**. This is the secret key.
3. Copy the **publishable key** (`pk_…`). It's meant to be public.
4. Start in **test mode**, and switch both keys to live on event day.
5. Under **Settings → Payment methods**, make sure Apple Pay and Google Pay are on.

### 2. Environment variables (in Netlify: Site configuration → Environment variables)

| Name | Value |
|---|---|
| `STRIPE_SECRET_KEY` | The restricted key from step 1 |
| `STRIPE_PUBLISHABLE_KEY` | The publishable key |

Never put the secret key in any file in the project.

Optional:

| Name | What it does |
|---|---|
| `EVENT_START` | Only count gifts after this time, e.g. `2027-02-06T17:00:00-08:00`, so the total starts at $0 for an event |
| `EVENT_ID` | A tag like `cny-2027`. New gifts get it, and only tagged gifts are counted |
| `MAX_GIFT` | Largest "Other" amount. Default 5000 |
| `BLOCKED_WORDS` | Comma-separated words. A donor name containing any of them shows as "Anonymous" |
| `SITE_URL` | Forces the address Stripe returns to, e.g. `https://makfai.org` |

### 3. Turn on in-game Apple Pay (one time, after the site is live)

1. In Stripe, open **Settings → Payment methods → Payment method domains**.
2. Click **Add a new domain** and enter the site's domain. Stripe verifies it with Apple for you.
3. Do it in test mode and again in live mode.

Until then the game still works, and Apple Pay and Google Pay go through Stripe's checkout page instead.

### 4. The QR code on desktop

On screens 1000px and wider, the game shows a QR code on the left that opens the game on a phone, and the live total and donor board on the right. The QR code points at the page's own address. To point it somewhere else, such as a short link, add this to the `<head>` of `portal-hybrid/FeedTheLion/index.html`:

```html
<meta name="feed-url" content="https://makfai.org/FeedTheLion/">
```

### 5. Test

1. Run `netlify dev` in the project and open `http://localhost:8888/FeedTheLion/` (with the trailing slash).
2. Pick a lai si, drag it into the lion's mouth, and tap **Card**.
3. Pay with Stripe's test card `4242 4242 4242 4242`, any future date and any CVC.
4. You'll come back to the game, the lion swallows the lai si, and the total and board update.

## Good to know

- Link to the game as `/FeedTheLion/` with the trailing slash. The game's images load relative to that address.
- Without the backend (for example when you open the HTML file directly), the game runs in demo mode and takes no payments.
- Donor names show on everyone's screen. They're limited to 20 characters, HTML is stripped and web links are dropped.
- Donors who enter an email get Stripe's receipt. Turn on **Settings → Customer emails → Successful payments** in Stripe if it's off.

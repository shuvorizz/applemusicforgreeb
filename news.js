// Real news from RSS feeds, fetched through your Cloudflare Worker (see worker.js)
const WORKER_URL = 'https://gentle-brook-c3f3.humbleshuv.workers.dev';

const google = (category, q) => ({
  category, url: `https://news.google.com/rss/search?q=${q}&hl=en-IN&gl=IN&ceid=IN:en`
});
const FEEDS = [
  google('Delhi', 'Delhi+when:1d'), google('Delhi', 'Delhi+NCR+when:1d'),
  google('Education', 'CBSE+board+exam+when:7d'), google('Education', 'NCERT+education+when:7d'),
  google('Social', 'Instagram+new+features'), google('Social', 'YouTube+updates'),
  google('Social', 'WhatsApp+updates'),
  { category: 'Delhi', name: 'Hindustan Times', url: 'https://www.hindustantimes.com/feeds/rss/cities/delhi-news/rssfeed.xml' },
  { category: 'Social', name: 'YouTube Blog', official: true, url: 'https://blog.youtube/rss/' },
  { category: 'Social', name: 'Meta', official: true, url: 'https://about.fb.com/news/feed/' }
];

const $ = (id) => document.getElementById(id);
const list = $('news-list');
const status = $('news-status');
let items = [];
let tab = 'All';
let index = 0;
let pausedUntil = 0;

const text = (html) => new DOMParser().parseFromString(html || '', 'text/html').body.textContent.trim();
const ago = (ms) => {
  const min = Math.max(0, Math.round((Date.now() - ms) / 60000));
  if (min < 60) return `${min}m ago`;
  return min < 1440 ? `${Math.round(min / 60)}h ago` : `${Math.round(min / 1440)}d ago`;
};

function parse(xml, feed) {
  const doc = new DOMParser().parseFromString(xml, 'text/xml');
  return [...doc.querySelectorAll('item, entry')].map((n) => {
    const get = (s) => n.querySelector(s)?.textContent?.trim() || '';
    const source = get('source');
    let title = text(get('title'));
    if (source && title.endsWith(` - ${source}`)) title = title.slice(0, -(source.length + 3));
    const link = n.querySelector('link')?.getAttribute('href') || get('link');
    const time = Date.parse(get('pubDate') || get('published') || get('updated'));
    const description = text(get('description') || get('summary'));
    return {
      title, link, time,
      description: description === title ? '' : description.slice(0, 200),
      image: n.querySelector('enclosure[type^="image"], media\\:content')?.getAttribute('url') || '',
      publisher: source || feed.name || '',
      category: feed.category,
      official: Boolean(feed.official)
    };
  }).filter((a) => a.title && /^https:/.test(a.link) && a.publisher && !Number.isNaN(a.time));
}

async function load() {
  if (!WORKER_URL) { status.textContent = 'Add your Worker link in news.js'; return; }
  const results = await Promise.allSettled(FEEDS.map(async (feed) => {
    const res = await fetch(`${WORKER_URL}?url=${encodeURIComponent(feed.url)}`);
    if (!res.ok) throw new Error(res.status);
    return parse(await res.text(), feed);
  }));
  const seen = new Set();
  const fresh = results.flatMap((r) => (r.status === 'fulfilled' ? r.value : []))
    .sort((a, b) => b.time - a.time)
    .filter((a) => {
      const key = a.title.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 60);
      return !seen.has(key) && seen.add(key);
    })
    .slice(0, 60);
  const why = results.find((r) => r.status === 'rejected')?.reason?.message || 'no articles in the feeds, check worker code';
  if (fresh.length) {
    items = fresh;
    try { localStorage.setItem('news-cache', JSON.stringify({ at: Date.now(), items })); } catch {}
    status.textContent = '';
  } else {
    status.textContent = items.length ? 'Offline. Showing saved news' : `News unavailable (${why})`;
  }
  render();
}

function render() {
  list.replaceChildren();
  const shown = items.filter((a) => tab === 'All' || a.category === tab);
  if (!shown.length) {
    for (let i = 0; i < 3; i += 1) list.append(Object.assign(document.createElement('div'), { className: 'news-skeleton' }));
    return;
  }
  shown.forEach((a) => {
    const row = document.createElement('a');
    row.className = 'news-item';
    row.href = a.link; row.target = '_blank'; row.rel = 'noopener noreferrer';
    const title = Object.assign(document.createElement('span'), { className: 'news-title', textContent: a.title });
    const meta = Object.assign(document.createElement('small'), {
      textContent: `${a.publisher} · ${ago(a.time)} · ${a.category} · ${a.official ? 'Official' : 'Media'}`
    });
    if (a.description) row.title = a.description;
    if (a.image) {
      const img = Object.assign(document.createElement('img'), { src: a.image, alt: '', loading: 'lazy' });
      row.append(img);
    }
    row.append(title, meta);
    list.append(row);
  });
  index = 0;
  list.scrollTop = 0;
}

['All', 'Delhi', 'Education', 'Social'].forEach((name) => {
  const b = Object.assign(document.createElement('button'), { type: 'button', textContent: name });
  b.className = name === tab ? 'is-active' : '';
  b.onclick = () => {
    tab = name;
    $('news-tabs').querySelectorAll('button').forEach((x) => x.classList.toggle('is-active', x === b));
    render();
  };
  $('news-tabs').append(b);
});

// Auto-scroll for an always-on screen; touching or scrolling pauses it
['pointerdown', 'wheel', 'touchstart'].forEach((e) => list.addEventListener(e, () => { pausedUntil = Date.now() + 30000; }, { passive: true }));
setInterval(() => {
  const rows = list.querySelectorAll('.news-item');
  if (Date.now() < pausedUntil || rows.length < 2) return;
  index = (index + 1) % rows.length;
  list.scrollTo({ top: rows[index].offsetTop - list.offsetTop, behavior: 'smooth' });
}, 7000);

try { items = JSON.parse(localStorage.getItem('news-cache'))?.items || []; } catch {}
render();
load();
setInterval(load, 20 * 60 * 1000);

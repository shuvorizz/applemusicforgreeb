// Cloudflare Worker: a small CORS proxy that only fetches the news feeds you allow
const ALLOWED = ['news.google.com', 'www.hindustantimes.com', 'blog.youtube', 'about.fb.com'];

export default {
  async fetch(request) {
    const cors = { 'Access-Control-Allow-Origin': '*' };
    const target = new URL(request.url).searchParams.get('url');
    let url;
    try { url = new URL(target); } catch { return new Response('Bad url', { status: 400, headers: cors }); }
    if (url.protocol !== 'https:' || !ALLOWED.includes(url.hostname)) {
      return new Response('Not allowed', { status: 403, headers: cors });
    }
    const upstream = await fetch(url, {
      headers: { 'User-Agent': 'LyricsPlayerNews/1.0' },
      cf: { cacheTtl: 900, cacheEverything: true }
    });
    return new Response(upstream.body, {
      status: upstream.status,
      headers: { ...cors, 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=900' }
    });
  }
};

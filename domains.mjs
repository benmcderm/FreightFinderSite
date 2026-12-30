// Preserve signed-in broker sessions and the existing Firebase origin.
// Only redirect recognized aliases, leaving Replit previews and localhost alone.
const publicHosts = new Set(['freightfinder.app', 'rigrange.app', 'rigrange.com']);
export function redirectFor(authority, target) {
  const host = (authority || '').split(':')[0].toLowerCase();
  if (!publicHosts.has(host) || !target.startsWith('/')) return null;
  const url = new URL('https://rigrange.com' + target);
  const { pathname, search } = url;
  if (/^\/post-a-load(?:\/index\.html|\/)?$/.test(pathname)) {
    return host === 'freightfinder.app' ? null :
      { status: 307, to: 'https://freightfinder.app/post-a-load/' + search };
  }
  if (host === 'rigrange.com') return null;
  // Old tabs and the broker app still fetch same-origin scripts and templates.
  if (host === 'freightfinder.app' && /\.[^/]+$/.test(pathname) &&
      !pathname.endsWith('.html') && !['/sitemap.xml', '/robots.txt'].includes(pathname)) return null;
  return { status: 308, to: 'https://rigrange.com' + pathname + search };
}

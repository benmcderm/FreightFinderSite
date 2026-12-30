import { test } from 'node:test';
import assert from 'node:assert/strict';
import { redirectFor } from '../domains.mjs';

test('aliases retain paths and campaign parameters on the primary website', () => {
  for (const host of ['freightfinder.app', 'rigrange.app', 'RIGRANGE.APP:443']) {
    for (const path of ['/', '/privacy/', '/support/?from=app&v=a%2Fb', '/sitemap.xml', '/terms/index.html']) {
      assert.deepEqual(redirectFor(host, path), {status: 308, to: 'https://rigrange.com' + path});
    }
  }
  for (const host of ['rigrange.com','localhost:5000','example.replit.app', undefined]) {
    assert.equal(redirectFor(host, '/'), null);
  }
  assert.equal(new URL(redirectFor('rigrange.app', '//alt.example/path').to).hostname, 'rigrange.com');
});

test('broker pages keep their original sign-in origin and local assets', () => {
  for (const host of ['rigrange.app', 'rigrange.com']) {
    for (const path of ['/post-a-load', '/post-a-load/', '/post-a-load/index.html']) {
      assert.deepEqual(redirectFor(host, path + '?view=manage'),
        { status: 307, to: 'https://freightfinder.app/post-a-load/?view=manage' });
    }
  }
  for (const path of ['/post-a-load/', '/places-2026.json', '/assets/broker.js', '/site.css?v=rr1', '/img/rigrange.svg', '/loads.xlsx']) {
    assert.equal(redirectFor('freightfinder.app', path), null);
  }
});

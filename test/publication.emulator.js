import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails } from '@firebase/rules-unit-testing';
import { serverTimestamp } from 'firebase/database';
import { changes, company, draft, localDay } from '../post-a-load/model.js';
import { referenceKey } from '../post-a-load/spreadsheet.js';

test(
  'private submissions, approval, atomic publication, edits and removal',
  { timeout: 60000 },
  async (t) => {
    const env = await initializeTestEnvironment({
      projectId: 'demo-freight-finder-default-rtdb',
      database: {
        host: '127.0.0.1',
        port: 9299,
        rules: readFileSync(process.env.BROKER_RULES, 'utf8'),
      },
    });
    t.after(() => env.cleanup());
    await env.clearDatabase();
    const account = (uid, email_verified = true) =>
      env
        .authenticatedContext(uid, { email: uid + '@example.test', email_verified })
        .database()
        .ref();
    const owner = account('owner'),
      a = account('alice'),
      b = account('bob');
    const reader = env.unauthenticatedContext().database().ref();
    await env.withSecurityRulesDisabled(async (c) =>
      c.database().ref('brokerReviewEmail').set('owner@example.test'),
    );
    const places = { 'Austin, TX': [30.2, -97.7], 'Dallas, TX': [32.7, -96.8] };
    const profile = company(
      { company: 'Test Dispatch', phone: '5125550123', role: 'broker', mc: 'MC-123' },
      'alice@example.test',
    );
    const post = {
      ...draft(
        {
          origin: 'Austin, TX',
          destination: 'Dallas, TX',
          pickup: localDay(),
          trailer: 'Dry Van',
          pounds: '42000',
          usd: '',
        },
        places,
      ),
      reference: 'test1',
    };
    const key = await referenceKey('alice', 'test1'),
      path = 'brokerPosts/alice/' + key;
    const get = async (root, p) => (await root.child(p).once('value')).val();
    const write = (overrides = {}) =>
      changes({ uid: 'alice', key, profile, post, places, stamp: serverTimestamp(), ...overrides });
    const initial = { ...write(), 'brokerProfiles/alice': profile };
    assert.equal(await get(owner, 'brokerReviewEmail'), 'owner@example.test');
    await assertFails(account('alice', false).update(initial));
    await a.update(initial);
    assert.equal(await get(reader, 'loads'), null);
    assert.equal((await get(owner, 'brokerProfiles/alice')).state, 'pending');
    await assertFails(b.child('brokerPosts/alice').once('value'));
    await assertFails(reader.child('brokerProfiles').once('value'));
    await assertFails(a.child('brokerProfiles/alice/state').set('approved'));
    const prior = await get(a, path);
    const approved = { ...profile, state: 'approved' };
    const publication = () => write({ profile: approved, prior });
    await assertFails(a.update(publication()));
    await owner.child('brokerProfiles/alice/state').set('approved');
    assert.equal(await get(reader, 'loads'), null);
    await a.update(publication());
    const live = await get(reader, 'loads/' + key);
    assert.equal(live.status, 'available');
    assert.equal(live.contact_phone, profile.phone);
    for (const k of ['reference', 'mc', 'email', 'uid']) assert.ok(!(k in live));
    await assertFails(b.child('loads/' + key).remove());
    const edit = write({
      profile: approved,
      prior: await get(a, path),
      post: { ...post, rate: 1200 },
    });
    await a.update(edit);
    assert.equal((await get(reader, 'loads/' + key)).rate, 1200);
    const batch = {};
    for (let i = 0; i < 100; i++) {
      const reference = 'bulk-' + i;
      Object.assign(
        batch,
        write({
          profile: approved,
          key: await referenceKey('alice', reference),
          post: { ...post, reference },
        }),
      );
    }
    const badKey = Object.keys(batch).find((k) => k.startsWith('loads/'));
    await assertFails(a.update({ ...batch, [badKey]: { ...batch[badKey], weight: -10 } }));
    assert.equal(Object.keys(await get(reader, 'loads')).length, 1);
    await a.update(batch);
    assert.equal(Object.keys(await get(reader, 'loads')).length, 101);
    await assertFails(a.update(batch));
    await a.update({
      [path + '/state']: 'covered',
      [path + '/updated']: serverTimestamp(),
      ['loads/' + key]: null,
    });
    assert.equal(await get(reader, 'loads/' + key), null);
    const block = { 'brokerProfiles/alice/state': 'blocked' };
    for (const k of Object.keys(await get(reader, 'loads'))) {
      block['loads/' + k] = null;
      block['brokerPosts/alice/' + k + '/state'] = 'covered';
      block['brokerPosts/alice/' + k + '/updated'] = serverTimestamp();
    }
    await owner.update(block);
    assert.equal(await get(reader, 'loads'), null);
    await assertFails(
      a.update(write({ profile: approved, key: await referenceKey('alice', 'more') })),
    );
  },
);

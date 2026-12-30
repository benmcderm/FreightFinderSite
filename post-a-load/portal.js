import { initializeApp } from 'firebase/app';
import {
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  sendEmailVerification,
  signOut,
  connectAuthEmulator,
} from 'firebase/auth';
import {
  getDatabase,
  ref,
  get,
  update,
  onValue,
  push,
  increment,
  serverTimestamp,
  connectDatabaseEmulator,
} from 'firebase/database';
import config from '../firebase-web.json';
import { localDay, draft, company, equipment, changes } from './model.js';
import { readFile, validateSheet, referenceKey } from './spreadsheet.js';

const local = import.meta.env.DEV && import.meta.env.VITE_BROKER_EMULATORS === '1';
const app = initializeApp(
  local
    ? {
        ...config,
        projectId: 'demo-freight-finder',
        apiKey: 'demo-key',
        databaseURL: 'https://demo-freight-finder-default-rtdb.firebaseio.com',
      }
    : config,
);
const auth = getAuth(app),
  db = getDatabase(app);
if (local) {
  connectAuthEmulator(auth, 'http://127.0.0.1:9298', { disableWarnings: true });
  connectDatabaseEmulator(db, '127.0.0.1', 9299);
}
const $ = (id) => document.getElementById(id);
const val = (id) => $(id).value.trim();
const show = (id, yes) => {
  $(id).hidden = !yes;
};
function node(tag, text, cls) {
  const el = document.createElement(tag);
  if (text) el.textContent = text;
  if (cls) el.className = cls;
  return el;
}
function event(name) {
  if (local || !['freightfinder.app', 'www.freightfinder.app'].includes(location.hostname)) return;
  const day = new Date().toISOString().slice(0, 10);
  update(ref(db, 'analytics/daily/' + day), { ['broker_' + name]: increment(1) }).catch(() => {});
}
function notice(text, error = false) {
  $('notice').textContent = text;
  $('notice').classList.toggle('error', error);
  show('notice', !!text);
  if (text) $('notice').focus();
}
const messages = {
  'auth/email-already-in-use': 'This email already has an account. Sign in or reset your password.',
  'auth/invalid-credential': 'Check your email and password or reset your password.',
  'auth/invalid-login-credentials': 'Check your email and password or reset your password.',
  'auth/wrong-password': 'Check your email and password or reset your password.',
  'auth/user-not-found': 'Check your email and password or create an account.',
  'auth/weak-password': 'Please choose a longer password.',
  'auth/too-many-requests': 'Too many requests. Wait a few minutes before trying again.',
  'auth/network-request-failed': 'Check your connection and try again.',
};
function failure(e) {
  const message =
    messages[e.code] ||
    (e.code || /permission.denied/i.test(e.message)
      ? 'Could not complete that request. Refresh My loads to check your account status and try again.'
      : e.message);
  notice(message, true);
}
function action(button, fn) {
  return async (ev) => {
    ev?.preventDefault();
    if (button.disabled) return;
    button.disabled = true;
    notice('');
    try {
      await fn();
    } catch (e) {
      failure(e);
    } finally {
      button.disabled = false;
      if (button === $('submitPosts')) button.disabled = !$('consent').checked;
    }
  };
}
function bind(id, fn) {
  $(id).onclick = action($(id), fn);
}
function task(parent, text, fn) {
  const button = node('button', text, 'secondary');
  button.type = 'button';
  button.onclick = action(button, fn);
  parent.append(button);
}

let active = 'composer',
  mode = 'single',
  register = false,
  editing = null;
let queuedKeys = [],
  plans = [],
  batch = [],
  profile = null,
  proposed = null,
  posts = {},
  user = null,
  subscriptions = [];
const verified = () => user?.emailVerified;
function panel(id) {
  active = id;
  for (const name of ['composer', 'profile', 'authPanel', 'desk', 'confirm'])
    show(name, id === name);
  show('summary', id !== 'desk');
  show('manage', verified() && id !== 'desk');
  notice('');
  window.scrollTo({ top: 0, behavior: 'instant' });
}
function method(name) {
  mode = name;
  $('one').setAttribute('aria-pressed', String(name === 'single'));
  $('many').setAttribute('aria-pressed', String(name === 'batch'));
  show('single', name === 'single');
  show('batch', name === 'batch');
}
function resetEditor() {
  loading++;
  queuedKeys = [];
  editing = null;
  plans = [];
  batch = [];
  proposed = null;
  $('single').reset();
  $('file').value = '';
  $('sheetResult').replaceChildren();
  show('reviewBatch', false);
  $('many').disabled = false;
  $('formTitle').textContent = 'Route & pickup';
  method('single');
}
bind('one', () => method('single'));
bind('many', () => method('batch'));
bind('newPost', () => {
  resetEditor();
  panel('composer');
});
bind('manage', () => {
  plans = [];
  panel('desk');
});
for (const el of document.querySelectorAll('.back'))
  el.onclick = () => {
    if (queuedKeys.length) {
      resetEditor();
      panel('desk');
    } else panel('composer');
  };
$('pickup').min = localDay();
$('pickup').max = new Date(Date.parse(localDay()) + 60 * 86400000).toISOString().slice(0, 10);
for (const label of equipment) $('trailer').add(new Option(label, label));
$('types').textContent = equipment.join(', ');

let places, lookup;
async function ready() {
  if (!places) {
    const response = await fetch('/places-2026.json');
    if (!response.ok)
      throw new Error('Cannot load the city list. Check your connection and try again.');
    places = await response.json();
    lookup = new Map(Object.keys(places).map((k) => [k.toLowerCase().replaceAll('.', ''), k]));
  }
  return places;
}
ready().catch(failure);
for (const side of ['origin', 'destination']) {
  $(side).oninput = async () => {
    try {
      await ready();
      const query = val(side).toLowerCase().replaceAll('.', '').split(/, */);
      const list = $(side + 'List');
      list.replaceChildren();
      if (!query[0]) return;
      const matches = [];
      for (const [key, label] of lookup) {
        if (
          key.startsWith(query[0]) &&
          (!query[1] || key.endsWith(', ' + query[1]) || key.slice(-2).startsWith(query[1]))
        ) {
          matches.push(label);
        }
      }
      for (const label of matches.sort((a, b) => a.length - b.length).slice(0, 40))
        list.append(new Option(label));
    } catch (e) {
      failure(e);
    }
  };
  $(side).onchange = () => {
    const match = lookup?.get(val(side).toLowerCase().replaceAll('.', ''));
    if (match) $(side).value = match;
  };
}
function renderPost(p, label) {
  const row = node('div', null, 'record');
  if (label) row.append(node('small', label));
  row.append(node('h3', p.origin + ' → ' + p.destination));
  const money = p.rate ? '$' + p.rate.toLocaleString('en-US') : 'Call for rate';
  const date = new Date(p.pickup_date).toISOString().slice(0, 10);
  row.append(
    node(
      'p',
      [
        date,
        p.equipment,
        Math.round(p.weight * 1000).toLocaleString('en-US') + ' lb',
        money,
        p.reference,
      ]
        .filter(Boolean)
        .join(' · '),
    ),
  );
  return row;
}
let loading = 0;
async function upload(file) {
  if (!file) return;
  const version = ++loading;
  event('file_selected');
  batch = [];
  plans = [];
  show('reviewBatch', false);
  notice('');
  const result = $('sheetResult');
  result.textContent = 'Checking the file…';
  try {
    const [rows, locations] = await Promise.all([readFile(file), ready()]);
    if (version !== loading) return;
    const checked = validateSheet(
      rows,
      locations,
      Object.values(posts)
        .map((p) => p.reference)
        .filter(Boolean),
    );
    const errors = checked.filter((r) => r.error);
    result.replaceChildren(
      node(
        'p',
        errors.length
          ? 'Fix ' +
              errors.length +
              ' of ' +
              checked.length +
              ' rows and upload again. Nothing was submitted.'
          : checked.length + ' rows ready for review.',
      ),
    );
    for (const { line, post, error } of checked)
      result.append(
        error ? node('p', 'Row ' + line + ' — ' + error, 'bad') : renderPost(post, 'Row ' + line),
      );
    if (errors.length) {
      event('file_error');
      return;
    }
    batch = checked.map((r) => r.post);
    show('reviewBatch', true);
  } catch (e) {
    if (version !== loading) return;
    result.textContent =
      e.message?.startsWith('Missing columns') ||
      /^(Please |Include |Use only |Select |Check the CSV)/.test(e.message)
        ? e.message
        : 'Unable to read this file. Use the blank template and save it as CSV or XLSX.';
    event('file_error');
  }
}
$('file').onchange = (e) => {
  upload(e.target.files[0]);
  e.target.value = '';
};
$('drop').ondragover = (e) => {
  e.preventDefault();
  $('drop').classList.add('hover');
};
$('drop').ondragleave = () => $('drop').classList.remove('hover');
$('drop').ondrop = (e) => {
  e.preventDefault();
  $('drop').classList.remove('hover');
  upload(e.dataTransfer.files[0]);
};
$('single').onsubmit = action($('review'), async () => {
  await ready();
  const post = draft(
    Object.fromEntries(
      ['origin', 'destination', 'pickup', 'trailer', 'pounds', 'usd'].map((id) => [id, val(id)]),
    ),
    places,
  );
  if (editing && posts[editing]?.reference) post.reference = posts[editing].reference;
  plans = [post];
  event('single_review');
  advance();
});
bind('reviewBatch', () => {
  plans = batch;
  event('file_review');
  advance();
});
function authScreen(create) {
  register = create;
  panel('authPanel');
  const waiting = !!user && !verified();
  show('verify', waiting);
  show('authForm', !waiting);
  $('authTitle').textContent = waiting
    ? 'Verify your work email'
    : create
      ? 'Create your free account'
      : 'Sign in';
  $('authIntro').textContent = waiting
    ? 'Open the verification link in your email, then return here.'
    : create
      ? 'Use a work email for company verification.'
      : `Use your existing ${$('authIntro').dataset.brand} account to manage postings.`;
  $('verifyText').textContent = user?.email || '';
  $('authAction').textContent = create ? 'Create account' : 'Sign in';
  $('authToggle').textContent = create ? 'Have an account? Sign in' : 'Create a free account';
  $('password').autocomplete = create ? 'new-password' : 'current-password';
  $('password').minLength = create ? 8 : 1;
  show('reset', !create);
}
function advance() {
  if (!verified()) return authScreen(!user);
  if (!plans.length) return panel('desk');
  const dispatch = profile || proposed;
  if (!dispatch) return panel('profile');
  if (
    !editing &&
    !queuedKeys.length &&
    plans.some(
      (p) =>
        p.reference &&
        Object.values(posts).some(
          (old) => old.reference?.toLowerCase() === p.reference.toLowerCase(),
        ),
    )
  ) {
    panel('composer');
    throw new Error(
      'A reference already exists in My loads. Edit the existing post or upload a corrected file.',
    );
  }
  if (dispatch.state === 'blocked') {
    panel('desk');
    throw new Error('Posting is paused for this company. Contact support.');
  }
  reviewedState = dispatch.state;
  show('changeDetails', !profile);
  panel('confirm');
  $('reviewRows').replaceChildren(...plans.map((p) => renderPost(p)));
  $('contactPreview').textContent = dispatch.company + ' · ' + dispatch.phone;
  const live = dispatch.state === 'approved';
  $('approvalHint').textContent = live
    ? 'Your approved company can publish these details immediately.'
    : 'Private until your company is approved. Return to My loads after approval to publish.';
  $('consent').checked = false;
  $('submitPosts').disabled = true;
  $('submitPosts').textContent = live
    ? editing
      ? 'Publish changes'
      : 'Publish ' + plans.length + ' load' + (plans.length === 1 ? '' : 's')
    : 'Submit for review';
}
$('role').onchange = () => {
  const broker = val('role') === 'broker';
  show('mcLabel', broker);
  $('mc').required = broker;
  if (!broker) $('mc').value = '';
};
$('profile').onsubmit = action($('profile').querySelector('button'), () => {
  proposed = company(
    Object.fromEntries(['company', 'phone', 'mc', 'role'].map((id) => [id, val(id)])),
    user.email,
  );
  advance();
});
$('consent').onchange = () => {
  $('submitPosts').disabled = !$('consent').checked;
};
bind('account', async () => {
  if (!user) return authScreen(false);
  await signOut(auth);
});
bind('authToggle', () => authScreen(!register));
bind('reset', async () => {
  if (!$('email').reportValidity()) return;
  await sendPasswordResetEmail(auth, val('email'));
  notice('If you have an account, check your email for a reset link.');
});
$('authForm').onsubmit = action($('authAction'), async () => {
  const create = register;
  const sign = create ? createUserWithEmailAndPassword : signInWithEmailAndPassword;
  const result = await sign(auth, val('email'), $('password').value);
  $('password').value = '';
  if (!result.user.emailVerified) {
    await sendEmailVerification(result.user);
    notice('Verification email sent. Check your inbox and spam folder.');
  }
});
bind('resend', async () => {
  await sendEmailVerification(user);
  notice('Verification email sent.');
});
bind('confirmed', async () => {
  await user.reload();
  if (!user.emailVerified)
    throw new Error('Email is still unverified. Open the link in your inbox first.');
  await user.getIdToken(true);
  await loadAccount(user);
});

let allProfiles = {},
  allPosts = {},
  generation = 0,
  reviewedState;
function clearAccount() {
  for (const unsub of subscriptions) unsub();
  subscriptions = [];
  profile = null;
  posts = {};
  allProfiles = {};
  allPosts = {};
  show('moderate', false);
  for (const id of ['myPosts', 'reviews', 'reviewRows', 'profileState', 'contactPreview'])
    $(id).replaceChildren();
}
async function loadAccount(account) {
  const current = ++generation;
  clearAccount();
  if (user && user.uid !== account?.uid) {
    resetEditor();
    $('profile').reset();
    $('role').onchange();
    panel('composer');
  }
  user = account;
  $('account').textContent = account ? 'Sign out' : 'Sign in';
  if (!account) {
    show('manage', false);
    if (active === 'desk' || active === 'confirm' || active === 'profile') {
      resetEditor();
      panel('composer');
    }
    return;
  }
  if (!verified()) return authScreen(false);
  const uid = user.uid;
  const home = ref(db, 'brokerProfiles/' + uid),
    mine = ref(db, 'brokerPosts/' + uid);
  const [business, records, moderator] = await Promise.all([
    get(home),
    get(mine),
    get(ref(db, 'brokerReviewEmail')).catch(() => null),
  ]);
  if (current !== generation) return;
  profile = business.val();
  posts = records.val() || {};
  function watch(path, set, render) {
    subscriptions.push(
      onValue(
        path,
        (s) => {
          if (current !== generation) return;
          set(s.val());
          render();
        },
        failure,
      ),
    );
  }
  watch(
    home,
    (v) => {
      profile = v;
    },
    renderDesk,
  );
  watch(
    mine,
    (v) => {
      posts = v || {};
    },
    renderDesk,
  );
  if (moderator?.val() === user.email) {
    show('moderate', true);
    watch(
      ref(db, 'brokerProfiles'),
      (v) => {
        allProfiles = v || {};
      },
      renderReviews,
    );
    watch(
      ref(db, 'brokerPosts'),
      (v) => {
        allPosts = v || {};
      },
      renderReviews,
    );
  }
  renderDesk();
  if (active === 'authPanel' || plans.length) advance();
  else show('manage', true);
}
onAuthStateChanged(auth, (account) => {
  loadAccount(account).catch(failure);
});
bind('changeDetails', () => panel('profile'));
bind('submitPosts', async () => {
  if (!verified() || !plans.length || !$('consent').checked) return;
  const uid = user.uid,
    dispatch = profile || proposed;
  if (!dispatch || dispatch.state !== reviewedState || dispatch.state === 'blocked') {
    advance();
    return;
  }
  const writes = {},
    count = plans.length,
    live = dispatch.state === 'approved';
  if (!profile) writes['brokerProfiles/' + uid] = dispatch;
  await ready();
  for (const [i, post] of plans.entries()) {
    if (post.pickup_date < Date.parse(localDay()))
      throw new Error('A pickup date has passed. Edit your load list and review again.');
    const existing = editing || queuedKeys[i];
    const key =
      existing ||
      (post.reference
        ? await referenceKey(uid, post.reference)
        : 'direct-' + push(ref(db, 'brokerPosts/' + uid)).key);
    const prior = posts[key];
    if (
      (!existing && prior) ||
      (existing && !prior) ||
      (queuedKeys.length && (prior?.state !== 'pending' || prior.updated !== post.updated)) ||
      prior?.state === 'covered'
    )
      throw new Error('This reference or listing changed. Check My loads and try again.');
    Object.assign(
      writes,
      changes({ uid, key, profile: dispatch, post, prior, places, stamp: serverTimestamp() }),
    );
  }
  if (uid !== user?.uid || !$('consent').checked || active !== 'confirm') return;
  await update(ref(db), writes);
  event((mode === 'batch' ? 'file' : 'single') + (live ? '_published' : '_pending'));
  resetEditor();
  panel('desk');
  notice(
    count +
      (count === 1 ? ' load' : ' loads') +
      (live
        ? ' published. Mark freight covered once booked.'
        : ' saved privately for review. Check My loads for company approval.'),
  );
});
function edit(key, p) {
  resetEditor();
  editing = key;
  $('many').disabled = true;
  $('formTitle').textContent = 'Edit load' + (p.reference ? ' · ' + p.reference : '');
  $('origin').value = p.origin;
  $('destination').value = p.destination;
  $('pickup').value = new Date(p.pickup_date).toISOString().slice(0, 10);
  $('trailer').value = p.equipment;
  $('pounds').value = Math.round(p.weight * 1000);
  $('usd').value = p.rate || '';
  panel('composer');
}
function closeWrites(uid, key, p) {
  const path = 'brokerPosts/' + uid + '/' + key;
  const writes = { [path + '/state']: 'covered', [path + '/updated']: serverTimestamp() };
  if (p.state === 'live') writes['loads/' + key] = null;
  return writes;
}
async function cover(uid, key, p) {
  if (
    !window.confirm(
      'Close ' +
        p.origin +
        ' → ' +
        p.destination +
        ' and remove it from the board? This cannot be undone.',
    )
  )
    return;
  await update(ref(db), closeWrites(uid, key, p));
  event('covered');
  notice('Listing closed.');
}
function renderDesk() {
  const status = {
    pending: 'In review. Check back here to publish after approval.',
    approved: 'Approved for direct publishing.',
    blocked: 'Posting paused. Contact support for help.',
  };
  $('profileState').textContent = profile
    ? [profile.company, profile.phone, status[profile.state]].join(' · ')
    : 'Post your first load to submit your company for review.';
  const list = $('myPosts');
  list.replaceChildren();
  const readyToPost = [];
  for (const [key, p] of Object.entries(posts).sort((a, b) => b[1].updated - a[1].updated)) {
    const past = p.pickup_date < Date.parse(localDay());
    const label =
      p.state === 'covered'
        ? 'Closed'
        : past
          ? 'Pickup passed'
          : p.state === 'live'
            ? 'Published'
            : profile?.state === 'approved'
              ? 'Ready to publish'
              : 'In review';
    const row = renderPost(p, label);
    if (p.state !== 'covered') {
      if (profile?.state !== 'blocked')
        task(row, label === 'Ready to publish' ? 'Review & publish' : 'Edit', () => edit(key, p));
      if (label === 'Ready to publish') readyToPost.push([key, p]);
      task(row, p.state === 'live' ? 'Mark covered' : 'Withdraw', () => cover(user.uid, key, p));
    }
    list.append(row);
  }
  if (readyToPost.length > 1) {
    readyToPost.splice(100);
    const actions = node('div');
    task(actions, 'Review ' + readyToPost.length + ' ready loads', () => {
      resetEditor();
      queuedKeys = readyToPost.map(([key]) => key);
      plans = readyToPost.map(([, p]) => p);
      mode = 'batch';
      advance();
    });
    list.prepend(actions);
  }
}
async function moderate(uid, company, state) {
  if (
    !window.confirm(
      (state === 'approved'
        ? 'Allow direct publication for '
        : 'Pause posting and close live loads for ') +
        company.company +
        '?',
    )
  )
    return;
  const writes = { ['brokerProfiles/' + uid + '/state']: state };
  if (state === 'blocked') {
    for (const [key, p] of Object.entries(allPosts[uid] || {}))
      if (p.state === 'live') Object.assign(writes, closeWrites(uid, key, p));
  }
  await update(ref(db), writes);
  notice(
    state === 'approved'
      ? 'Company approved. Its team can now publish from My loads.'
      : 'Posting paused and current loads closed.',
  );
}
function renderReviews() {
  const list = $('reviews');
  list.replaceChildren();
  for (const [uid, c] of Object.entries(allProfiles).sort(
    (a, b) => Number(b[1].state === 'pending') - Number(a[1].state === 'pending'),
  )) {
    const row = node('div', null, 'record');
    row.append(
      node('small', c.state),
      node('h3', c.company),
      node('p', [c.role, c.mc ? 'MC ' + c.mc : '', c.email, c.phone].filter(Boolean).join(' · ')),
    );
    const details = node('details');
    const entries = Object.entries(allPosts[uid] || {}).filter(([, p]) => p.state !== 'covered');
    details.append(node('summary', 'Inspect ' + entries.length + ' open submissions'));
    for (const [key, p] of entries) {
      const item = renderPost(p, p.state);
      task(item, 'Close listing', () => cover(uid, key, p));
      details.append(item);
    }
    row.append(details);
    if (c.state !== 'approved') task(row, 'Approve company', () => moderate(uid, c, 'approved'));
    if (c.state !== 'blocked') task(row, 'Pause posting', () => moderate(uid, c, 'blocked'));
    list.append(row);
  }
  if (!list.children.length) list.textContent = 'No companies to review yet.';
}
event('portal_view');

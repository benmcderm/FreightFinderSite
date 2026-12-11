export const equipment = [
  'Dry Van',
  'Flatbed',
  'Reefer',
  'Step Deck',
  'Power Only',
  'Hopper',
  'Box Truck',
  'Hotshot',
  'Tanker',
  'RGN',
  'Other',
];
const DAY = 86400000;
export function localDay(d = new Date()) {
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}
export function geo(lat, lng) {
  let out = '',
    code = 0;
  const lo = [-180, -90],
    hi = [180, 90],
    point = [lng, lat];
  for (let i = 0; i < 20; i++) {
    const axis = i % 2,
      mid = (lo[axis] + hi[axis]) / 2;
    const high = point[axis] >= mid;
    (high ? lo : hi)[axis] = mid;
    code = code * 2 + Number(high);
    if (i % 5 === 4) {
      out += '0123456789bcdefghjkmnpqrstuvwxyz'[code];
      code = 0;
    }
  }
  return out;
}
function expect(test, message) {
  if (!test) throw new Error(message);
}
export function company(values, email) {
  const phone = values.phone.replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
  const name = values.company.trim().replace(/\s+/g, ' ');
  const mc = values.mc.trim().replace(/^MC[- ]?/i, '');
  expect(name.length >= 2 && name.length <= 90, 'Enter the full business name.');
  expect(/^[2-9]\d{2}[2-9]\d{6}$/.test(phone), 'Enter a 10-digit dispatch number with area code.');
  expect(values.role === 'shipper' || values.role === 'broker', 'Choose broker or shipper.');
  expect(
    /^\d{1,9}$/.test(mc) || (values.role === 'shipper' && !mc),
    'Enter your broker MC number.',
  );
  return { company: name, phone, email, role: values.role, mc: mc || '', state: 'pending' };
}
export function draft(values, places, today = localDay()) {
  const { origin, destination, pickup, trailer, pounds, usd } = values;
  expect(
    Object.hasOwn(places, origin) && Object.hasOwn(places, destination),
    'Select both cities from the suggestions.',
  );
  expect(origin !== destination, 'Choose a different delivery city.');
  const pickup_date = Date.parse(pickup);
  expect(
    /^\d{4}-\d\d-\d\d$/.test(pickup) &&
      Number.isFinite(pickup_date) &&
      new Date(pickup_date).toISOString().slice(0, 10) === pickup &&
      pickup >= today &&
      pickup_date <= Date.parse(today) + 60 * DAY,
    'Choose a pickup in the next 60 days, including today.',
  );
  expect(equipment.includes(trailer), 'Choose the equipment required.');
  expect(
    /^\d+$/.test(pounds) && +pounds > 0 && +pounds <= 250000,
    'Enter a weight between 1 and 250,000 lb.',
  );
  expect(
    !usd || (/^\d+(\.\d{1,2})?$/.test(usd) && +usd > 0 && +usd <= 1000000),
    'Enter the total rate in dollars, or leave it blank.',
  );
  return {
    origin,
    destination,
    pickup_date,
    equipment: trailer,
    weight: Number(pounds) / 1000,
    rate: Number(usd) || 0,
  };
}
export function publicLoad(post, profile, places, createdAt) {
  expect(profile.state === 'approved', 'Your company needs approval first.');
  const fields = {};
  for (const side of ['origin', 'destination']) {
    const label = post[side];
    expect(Object.hasOwn(places, label), 'Select a city from the suggestions.');
    const [latitude, longitude] = places[label];
    fields[side] = label;
    fields[side + '_city'] = label.slice(0, -4);
    fields[side + '_state'] = label.slice(-2);
    fields[side + '_location'] = { latitude, longitude };
  }
  const location = fields.origin_location;
  return {
    ...fields,
    location,
    geohash: geo(location.latitude, location.longitude),
    status: 'available',
    created_at: createdAt,
    source: 'Direct',
    company_name: profile.company,
    contact_phone: profile.phone,
    pickup_date: post.pickup_date,
    equipment: post.equipment,
    weight: post.weight,
    rate: post.rate,
  };
}

// A single database update keeps the private status and the public listing together.
export function changes({ uid, key, profile, post, prior, places, stamp, cover = false }) {
  const path = 'brokerPosts/' + uid + '/' + key;
  const state = cover ? 'covered' : profile.state === 'approved' ? 'live' : 'pending';
  const created = prior?.created || stamp;
  const data = { ...post, created, updated: stamp, state, consent: true };
  const writes = { [path]: data };
  if (!prior) writes['brokerOwners/' + key] = uid;
  if (state === 'live') {
    data.published = prior?.published || stamp;
    writes['loads/' + key] = publicLoad(data, profile, places, data.published);
  } else if (prior?.state === 'live') {
    writes['loads/' + key] = null;
  }
  return writes;
}

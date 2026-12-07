export const statuses = {
  draft: 'Utkast', submitted: 'CFP sendt', accepted: 'Godkjent',
  rejected: 'Avvist', completed: 'Gjennomført',
};
export const owners = { me: 'Jeg ordner', organizer: 'Arrangøren ordner', none: 'Ikke nødvendig' };

export function emptyTalk() {
  return {
    id: '', title: '', event: '', location: '', date: '', deadline: '', duration: 30,
    status: 'submitted', flightOwner: 'me', flightBooked: false,
    hotelOwner: 'me', hotelBooked: false, reimbursement: 'pending', notes: '',
  };
}

/** @param {string[]} titles */
export function uniqueTitles(titles) {
  const seen = new Set();
  return titles.map(title => title.trim()).filter(title => {
    const key = title.toLocaleLowerCase('nb-NO');
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function validateTitles(value) {
  return Array.isArray(value)
    && value.every(title => typeof title === 'string' && title.trim().length > 0 && title.trim().length <= 200)
    && uniqueTitles(value).length === value.length;
}

/**
 * Accept old backups, deriving their catalog once. An explicitly saved catalog
 * remains independent of submissions, including when a title has been removed.
 * @returns {{ version: number, talks: ReturnType<typeof emptyTalk>[], titles: string[] }}
 */
export function readPlannerData(value) {
  if (Array.isArray(value) && validateTalks(value)) {
    const titles = uniqueTitles(value.map(talk => talk.title));
    if (!validateTitles(titles)) throw new Error('Invalid catalog');
    return { version: 2, talks: value, titles };
  }
  if (value && value.version === 2 && validateTalks(value.talks) && validateTitles(value.titles)) {
    return { version: 2, talks: value.talks, titles: uniqueTitles(value.titles) };
  }
  throw new Error('Invalid planner data');
}

/**
 * Each selected title becomes its own submission, with independent status and logistics.
 * @param {ReturnType<typeof emptyTalk>} details
 * @param {string[]} titles
 */
export function createSubmissions(details, titles) {
  const submissions = uniqueTitles(titles).map(title => ({
    ...details, id: crypto.randomUUID(), title, event: details.event.trim(),
  }));
  if (!submissions.length || !validateTalks(submissions)) {
    throw new Error('Invalid submissions');
  }
  return submissions;
}

export function tasksFor(talk) {
  const tasks = [];
  if (talk.status === 'accepted') {
    if (talk.flightOwner !== 'none' && !talk.flightBooked)
      tasks.push({ kind: 'flight', label: talk.flightOwner === 'me' ? 'Bestill flybilletter' : 'Avklar fly med arrangøren' });
    if (talk.hotelOwner !== 'none' && !talk.hotelBooked)
      tasks.push({ kind: 'hotel', label: talk.hotelOwner === 'me' ? 'Bestill hotell' : 'Avklar hotell med arrangøren' });
  }
  if (talk.status === 'completed' && talk.reimbursement === 'pending')
    tasks.push({ kind: 'reimbursement', label: 'Send inn refusjon' });
  return tasks;
}

/**
 * @param {ReturnType<typeof emptyTalk>[]} talks
 * @param {string} view
 * @param {string} [status]
 * @param {string} [search]
 */
export function submissionsForView(talks, view, status = 'all', search = '') {
  const query = search.trim().toLocaleLowerCase('nb-NO');
  return talks.filter(talk => {
    const inView = view === 'archive' ? ['completed', 'rejected'].includes(talk.status)
      : view === 'travel' ? ['accepted', 'completed'].includes(talk.status)
      : view === 'talks' ? talk.status !== 'completed'
      : !['completed', 'rejected'].includes(talk.status);
    return inView && (status === 'all' || talk.status === status)
      && `${talk.title} ${talk.event} ${talk.location}`.toLocaleLowerCase('nb-NO').includes(query);
  }).sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999'));
}

export function validateTalks(value) {
  if (!Array.isArray(value)) return false;
  const ids = new Set();
  return value.every(t => {
    if (!t || typeof t !== 'object' || typeof t.id !== 'string' || !t.id || ids.has(t.id)) return false;
    ids.add(t.id);
    return ['title', 'event', 'location', 'date', 'deadline', 'notes'].every(k => typeof t[k] === 'string')
      && t.title.trim().length > 0 && t.event.trim().length > 0
      && ['date', 'deadline'].every(k => t[k] === '' || /^\d{4}-\d{2}-\d{2}$/.test(t[k]) && !Number.isNaN(Date.parse(t[k])) && new Date(t[k]).toISOString().slice(0, 10) === t[k])
      && typeof t.duration === 'number' && Number.isInteger(t.duration) && t.duration >= 1 && t.duration <= 480
      && Object.hasOwn(statuses, t.status) && Object.hasOwn(owners, t.flightOwner) && Object.hasOwn(owners, t.hotelOwner)
      && typeof t.flightBooked === 'boolean' && typeof t.hotelBooked === 'boolean'
      && ['pending', 'sent', 'none'].includes(t.reimbursement);
  });
}

export function demoTalks() {
  const year = new Date().getFullYear();
  return [
    { ...emptyTalk(), id: crypto.randomUUID(), title: 'Små komponenter. Store muligheter.', event: 'Nordic.js', location: 'Stockholm, Sverige', date: `${year + 1}-02-12`, duration: 45, status: 'accepted', flightBooked: true, hotelOwner: 'organizer' },
    { ...emptyTalk(), id: crypto.randomUUID(), title: 'En mer tilgjengelig web, én detalj av gangen', event: 'Booster Conference', location: 'Bergen, Norge', date: `${year + 1}-03-17`, duration: 30, status: 'submitted' },
    { ...emptyTalk(), id: crypto.randomUUID(), title: 'Fra idé til Svelte', event: 'JavaZone', location: 'Oslo, Norge', date: `${year + 1}-09-08`, duration: 45, status: 'draft', deadline: `${year + 1}-03-01` },
    { ...emptyTalk(), id: crypto.randomUUID(), title: 'CSS som tåler å vokse', event: 'Webdagene', location: 'Oslo, Norge', date: `${year}-10-22`, duration: 30, status: 'completed', flightOwner: 'none', hotelOwner: 'none' },
  ];
}

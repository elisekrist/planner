import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyTalk, tasksFor, validateTalks, demoTalks, uniqueTitles, createSubmissions, readPlannerData, validateTitles, submissionsForView } from './planner.js';

const talk = (overrides = {}) => ({ ...emptyTalk(), id: 'talk-1', title: 'Et foredrag', event: 'En konferanse', ...overrides });

test('CFP-er og utkast gir ikke premature reiseoppgaver', () => {
  for (const status of ['draft', 'submitted', 'rejected']) assert.deepEqual(tasksFor(talk({ status })), []);
});
test('godkjente foredrag viser reiseoppgaver med riktig ansvar', () => {
  const tasks = tasksFor(talk({ status: 'accepted', hotelOwner: 'organizer' }));
  assert.deepEqual(tasks.map(t => t.kind), ['flight', 'hotel']);
  assert.equal(tasks[1].label, 'Avklar hotell med arrangøren');
});
test('bestilte og unødvendige reiser gir ingen oppgaver', () => {
  assert.deepEqual(tasksFor(talk({ status: 'accepted', flightBooked: true, hotelOwner: 'none' })), []);
});
test('refusjonsoppgaven vises etter foredraget og forsvinner når den er sendt', () => {
  assert.deepEqual(tasksFor(talk({ status: 'completed' })).map(t => t.kind), ['reimbursement']);
  for (const reimbursement of ['sent', 'none']) assert.deepEqual(tasksFor(talk({ status: 'completed', reimbursement })), []);
});
test('gyldige sikkerhetskopier og eksempeldata godtas', () => {
  assert.equal(validateTalks([]), true);
  assert.equal(validateTalks([talk()]), true);
  assert.equal(validateTalks(demoTalks()), true);
});
test('import avviser dupliserte ID-er og manglende felt', () => {
  assert.equal(validateTalks([talk(), talk()]), false);
  assert.equal(validateTalks([{ title: 'Ufullstendig' }]), false);
  assert.equal(validateTalks([talk({ id: '' })]), false);
  assert.equal(validateTalks({ talks: [] }), false);
});
test('import avviser ugyldige statuser, ansvar og verdityper', () => {
  for (const overrides of [{ status: 'unknown' }, { status: 'toString' }, { flightOwner: 'unknown' }, { hotelBooked: 'true' }, { reimbursement: 'paid' }, { title: ' ' }, { duration: 0 }, { duration: 481 }, { duration: 1.5 }]) {
    assert.equal(validateTalks([talk(overrides)]), false, JSON.stringify(overrides));
  }
});
test('import avviser ugyldige kalenderdatoer', () => {
  for (const date of ['2026-02-30', '2026-13-01', 'ikke en dato', '2026-2-1']) assert.equal(validateTalks([talk({ date })]), false);
  assert.equal(validateTalks([talk({ date: '2028-02-29' })]), true);
});

test('flere avkryssede foredrag lagres som egne innsendinger til samme arrangement', () => {
  const details = talk({ title: '', event: ' JavaZone ', date: '2027-09-08' });
  const submissions = createSubmissions(details, ['Once..', 'Lets break some wcag rules']);
  assert.deepEqual(submissions.map(t => t.title), ['Once..', 'Lets break some wcag rules']);
  assert.equal(new Set(submissions.map(t => t.id)).size, 2);
  assert.ok(submissions.every(t => t.event === 'JavaZone' && t.date === details.date && t.status === 'submitted'));
  assert.equal(validateTalks(JSON.parse(JSON.stringify(submissions))), true);
  assert.equal(details.title, '');
  assert.equal(details.event, ' JavaZone ');
});

test('status og bestillinger for én innsending endrer ikke de andre', () => {
  const submissions = createSubmissions(talk(), ['Once..', 'Lets break some wcag rules']);
  submissions[0].status = 'accepted';
  submissions[0].flightBooked = true;
  assert.equal(submissions[1].status, 'submitted');
  assert.equal(submissions[1].flightBooked, false);
  assert.deepEqual(tasksFor(submissions[1]), []);
});

test('valglisten og innsendingene fjerner tomme og dupliserte titler', () => {
  assert.deepEqual(uniqueTitles([' Once.. ', 'once..', '', '  ', 'Lets break some wcag rules']), ['Once..', 'Lets break some wcag rules']);
  assert.equal(createSubmissions(talk(), ['Once..', ' once.. ']).length, 1);
});

test('innsending med manglende valg eller ugyldige detaljer avvises samlet', () => {
  assert.throws(() => createSubmissions(talk(), []));
  assert.throws(() => createSubmissions(talk(), ['  ']));
  assert.throws(() => createSubmissions(talk({ event: ' ' }), ['Once..', 'Lets break some wcag rules']));
  assert.throws(() => createSubmissions(talk({ duration: 0 }), ['Once..']));
});

test('gamle sikkerhetskopier får en foredragsliste uten dupliserte titler', () => {
  const previous = [talk(), talk({ id: 'talk-2', title: 'et foredrag' })];
  const migrated = readPlannerData(previous);
  assert.equal(migrated.version, 2);
  assert.deepEqual(migrated.titles, ['Et foredrag']);
  assert.deepEqual(migrated.talks, previous);
});

test('nye foredrag kan lagres uten noen innsendinger', () => {
  const data = { version: 2, talks: [], titles: ['Once..', 'Lets break some wcag rules'] };
  assert.deepEqual(readPlannerData(JSON.parse(JSON.stringify(data))), data);
});

test('fjerning fra foredragslisten bevares ved ny lasting uten å slette innsendinger', () => {
  const data = { version: 2, talks: [talk({ title: 'Once..' })], titles: [] };
  const restored = readPlannerData(JSON.parse(JSON.stringify(data)));
  assert.deepEqual(restored.titles, []);
  assert.equal(restored.talks[0].title, 'Once..');
  assert.equal(restored.talks[0].status, 'submitted');
});

test('en tom lagret foredragsliste fylles ikke automatisk med eksempeltitler', () => {
  assert.deepEqual(readPlannerData({ version: 2, talks: [], titles: [] }).titles, []);
});

test('ugyldige og dupliserte katalogtitler avvises', () => {
  for (const titles of [null, {}, [null], [''], ['  '], ['a'.repeat(201)], ['Once..', ' once.. ']]) {
    assert.equal(validateTitles(titles), false);
    assert.throws(() => readPlannerData({ version: 2, talks: [], titles }));
  }
  assert.equal(validateTitles([' Once.. ']), true);
  assert.deepEqual(readPlannerData({ version: 2, talks: [], titles: [' Once.. '] }).titles, ['Once..']);
});

test('sikkerhetskopier må ha gyldig versjon og gyldige innsendinger', () => {
  for (const data of [null, {}, { version: 3, talks: [], titles: [] }, { version: 2, talks: [{}], titles: [] }, { version: 2, talks: [] }]) {
    assert.throws(() => readPlannerData(data));
  }
});

test('et avvist foredrag arkiveres uten å påvirke andre innsendinger til samme arrangement', () => {
  const submissions = createSubmissions(talk(), ['Once..', 'Lets break some wcag rules']);
  submissions[0].status = 'rejected';
  submissions[1].status = 'accepted';
  assert.deepEqual(submissionsForView(submissions, 'overview').map(t => t.id), [submissions[1].id]);
  assert.deepEqual(submissionsForView(submissions, 'travel').map(t => t.id), [submissions[1].id]);
  assert.deepEqual(submissionsForView(submissions, 'archive', 'rejected').map(t => t.id), [submissions[0].id]);
  assert.deepEqual(submissionsForView(submissions, 'talks', 'rejected', ' once.. ').map(t => t.id), [submissions[0].id]);
  assert.equal(submissionsForView(submissions, 'talks').length, 2);
  assert.deepEqual(tasksFor(submissions[0]), []);
  assert.equal(submissions[1].status, 'accepted');
});

test('en avvist innsending kan gjenåpnes og kommer tilbake til aktive innsendinger', () => {
  const reopened = { ...talk({ status: 'rejected' }), status: 'submitted' };
  assert.equal(submissionsForView([reopened], 'archive').length, 0);
  assert.equal(submissionsForView([reopened], 'overview').length, 1);
  assert.equal(submissionsForView([reopened], 'talks', 'submitted').length, 1);
  assert.deepEqual(tasksFor(reopened), []);
});

test('avviste innsendinger og foredragslisten bevares i sikkerhetskopier', () => {
  const data = { version: 2, titles: ['Once..'], talks: [talk({ title: 'Once..', status: 'rejected', notes: 'Tilbakemelding fra arrangør' })] };
  const restored = readPlannerData(JSON.parse(JSON.stringify(data)));
  assert.deepEqual(restored, data);
  assert.equal(submissionsForView(restored.talks, 'archive', 'rejected', 'En konferanse').length, 1);
});

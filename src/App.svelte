<script lang="ts">
  import { onMount } from 'svelte';
  import { CloudPlanner, newToken, validToken, linkFor } from './lib/cloud.js';
  import { LayoutDashboard, Mic2, Plane, Archive, Plus, Search, ArrowUpRight, ArrowRight, MapPin, Clock3, Hotel, Check, X, Download, Upload, CalendarDays, CircleHelp, Trash2, FileText, Wallet, Sparkles, Heart } from 'lucide-svelte';
  import { emptyTalk, tasksFor, statuses, owners, demoTalks, validateTalks, uniqueTitles, createSubmissions, readPlannerData, submissionsForView } from './lib/planner.js';

  type Talk = ReturnType<typeof emptyTalk>;
  type View = 'overview' | 'talks' | 'catalog' | 'travel' | 'archive';
  const storageKey = 'podium-talks-v1';
  let notice = $state('');
  const initialData = load();
  let talks = $state<Talk[]>(initialData.talks);
  let catalog = $state<string[]>(initialData.titles);
  let view = $state<View>('overview');
  let search = $state('');
  let filter = $state('all');
  let form = $state<Talk>(emptyTalk());
  let dialog: HTMLDialogElement;
  let importInput: HTMLInputElement;
  let formError = $state('');
  let demoMode = $state(loadDemoMode());
  let localData = $state(initialData);
  let localWasDemo = $state(loadDemoMode());
  let cloudToken = $state('');
  let cloudStatus = $state('local');
  let cloudLoaded = $state(false);
  let backupFailed = $state(false);
  let linkVisible = $state(false);
  let privateLink = $state('');
  let cloud: CloudPlanner | undefined;
  const cloudLabels: Record<string, string> = {
    local: 'Lagres i denne nettleseren', loading: 'Henter fra skyen …',
    ready: 'Lagret i skyen', saving: 'Lagrer i skyen …',
    offline: 'Ingen kontakt med skyen', conflict: 'Endringer må avklares', invalid: 'Lenken er ugyldig',
  };
  let canEdit = $derived(!cloudToken || (cloudLoaded && cloudStatus !== 'invalid'));

  onMount(() => {
    const params = new URLSearchParams(location.hash.slice(1));
    let savedToken = '';
    try { savedToken = localStorage.getItem('podium-cloud-token') || ''; } catch { /* Link still works. */ }
    const token = params.has('podium') ? params.get('podium') || '' : savedToken;
    if (token && validToken(token)) void connectCloud(token);
    else if (params.has('podium')) { cloudToken = 'invalid'; cloudStatus = 'invalid'; }
    const refresh = () => { if (document.visibilityState === 'visible' && !dialog?.open) void cloud?.refresh(); };
    const interval = setInterval(refresh, 15000);
    window.addEventListener('focus', refresh);
    window.addEventListener('online', refresh);
    document.addEventListener('visibilitychange', refresh);
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (cloud?.dirty) { event.preventDefault(); event.returnValue = ''; }
    };
    window.addEventListener('beforeunload', beforeUnload);
    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('online', refresh);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('beforeunload', beforeUnload);
    };
  });

  async function connectCloud(token: string, create = false) {
    cloudToken = token;
    cloudLoaded = false;
    cloudStatus = 'loading';
    try { localStorage.setItem('podium-cloud-token', token); } catch { /* Keep URL as recovery. */ }
    privateLink = linkFor(token, location.href);
    history.replaceState(null, '', privateLink);
    cloud = new CloudPlanner(token, {
      storage: {
        getItem: (key: string) => localStorage.getItem(key),
        setItem: (key: string, value: string) => localStorage.setItem(key, value),
      },
      onChange: (state: { status: string; data: ReturnType<typeof readPlannerData> | null; backupFailed: boolean }) => {
        cloudStatus = state.status;
        backupFailed = state.backupFailed;
        if (state.data) {
          talks = state.data.talks;
          catalog = state.data.titles;
          cloudLoaded = true;
          demoMode = false;
        }
      },
    });
    await cloud.connect(create);
    if (create && cloudStatus === 'ready') linkVisible = true;
  }
  function createCloud() { void connectCloud(newToken(), true); }
  async function copyLink() {
    linkVisible = true;
    try { await navigator.clipboard.writeText(privateLink); notice = 'Lenken er kopiert. Åpne den i den andre nettleseren.'; }
    catch { notice = 'Kopier den hemmelige lenken fra feltet.'; }
  }
  function transferLocal() {
    if ((talks.length || catalog.length) && !confirm('Erstatte skylisten med listen fra denne nettleseren? Eksporter gjerne en sikkerhetskopi først.')) return;
    persist(localData.talks, localData.titles);
  }
  let selectedTitles = $state<string[]>([]);
  let newTitle = $state('');
  let titleError = $state('');
  let visibleTitles = $derived(catalog.filter(title => title.toLocaleLowerCase('nb-NO').includes(search.toLocaleLowerCase('nb-NO'))));

  function loadDemoMode() {
    try { return localStorage.getItem('podium-demo') === 'true'; }
    catch { return false; }
  }

  function load(): ReturnType<typeof readPlannerData> {
    try {
      const raw = localStorage.getItem(storageKey);
      if (!raw) return { version: 2, talks: [], titles: [] };
      return readPlannerData(JSON.parse(raw));
    } catch {
      notice = 'Kunne ikke lese lagrede data. Prøv å importere en sikkerhetskopi. Eksisterende data er ikke endret.';
      return { version: 2, talks: [], titles: [] };
    }
  }
  function persist(next: Talk[], nextTitles: string[] = catalog) {
    if (cloudToken) {
      if (!cloud?.update({ version: 2, talks: next, titles: nextTitles })) {
        notice = 'Vent til skylisten er hentet før du endrer den. Ved feil kan du prøve å hente den på nytt.';
        return false;
      }
      return true;
    }
    try {
      localStorage.setItem(storageKey, JSON.stringify({ version: 2, talks: next, titles: nextTitles }));
      talks = next;
      catalog = nextTitles;
      localData = { version: 2, talks: next, titles: nextTitles };
      notice = '';
      return true;
    } catch {
      notice = 'Kunne ikke lagre. Nettleserens lagring kan være full eller blokkert. Eksporter en sikkerhetskopi før du lukker siden.';
      talks = next;
      catalog = nextTitles;
      return false;
    }
  }
  function navigate(next: View) { view = next; filter = 'all'; search = ''; newTitle = ''; titleError = ''; }
  function edit(talk?: Talk) {
    if (!canEdit) return;
    form = talk ? { ...talk } : emptyTalk();
    formError = '';
    selectedTitles = [];
    newTitle = '';
    titleError = '';
    dialog.showModal();
  }
  function addTitle() {
    const title = newTitle.trim();
    if (!title || title.length > 200) { titleError = 'Skriv en tittel (maks 200 tegn).'; return; }
    if (catalog.some(option => option.toLocaleLowerCase('nb-NO') === title.toLocaleLowerCase('nb-NO'))) {
      titleError = 'Foredraget finnes allerede.'; return;
    }
    persist(talks, uniqueTitles([...catalog, title]));
    newTitle = '';
    titleError = '';
  }
  function removeTitle(title: string) {
    if (!confirm(`Fjerne «${title}» fra Mine foredrag? Eksisterende innsendinger beholdes.`)) return;
    persist(talks, catalog.filter(value => value !== title));
    selectedTitles = selectedTitles.filter(value => value !== title);
  }
  function manageTitles() {
    dialog.close();
    navigate('catalog');
  }
  function save(event: SubmitEvent) {
    event.preventDefault();
    saveForm();
  }
  function saveForm(decision = '') {
    if (form.id) {
      const status = ['rejected', 'submitted'].includes(decision) ? decision : form.status;
      const saved = { ...form, status, title: form.title.trim(), event: form.event.trim() };
      if (!validateTalks([saved])) { formError = 'Sjekk tittel, arrangement og varighet.'; return; }
      persist(talks.map(t => t.id === form.id ? saved : t));
      if (saved.status === 'rejected') { navigate('archive'); filter = 'rejected'; }
      else if (view === 'archive' && saved.status !== 'completed') { navigate('talks'); filter = saved.status; }
    } else {
      if (!selectedTitles.length) { formError = 'Velg minst ett foredrag.'; return; }
      try {
        const submissions = createSubmissions(form, selectedTitles);
        persist([...talks, ...submissions]);
      } catch { formError = 'Sjekk arrangement, varighet og datoer.'; return; }
    }
    dialog.close();
  }
  function remove() {
    if (confirm(`Vil du slette «${form.title}»? Dette kan ikke angres.`)) {
      persist(talks.filter(t => t.id !== form.id)); dialog.close();
    }
  }
  function exportData() {
    const url = URL.createObjectURL(new Blob([JSON.stringify({ version: 2, talks, titles: catalog }, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a'); a.href = url; a.download = `podium-${new Date().toISOString().slice(0, 10)}.json`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function importData(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0]; if (!file) return;
    try {
      const data = readPlannerData(JSON.parse(await file.text()));
      if ((talks.length || catalog.length) && !confirm('Import erstatter foredragslisten og alle innsendingene. Vil du fortsette?')) return;
      persist(data.talks, data.titles); setDemo(false);
    } catch { notice = 'Filen kunne ikke importeres. Velg en gyldig JSON-sikkerhetskopi fra Podium.'; }
    finally { input.value = ''; }
  }
  function setDemo(value: boolean) {
    demoMode = value;
    if (!cloudToken) localWasDemo = value;
    try { localStorage.setItem('podium-demo', String(value)); } catch { /* Main save reports storage errors. */ }
  }
  function startDemo() { if (cloudToken) return; persist(demoTalks()); setDemo(true); }
  function clearDemo() {
    if (confirm('Vil du slette alle foredragene i eksempeloversikten og starte på nytt?')) { persist([]); setDemo(false); }
  }
  function completeTask(talk: Talk, kind: string) {
    persist(talks.map(t => t.id !== talk.id ? t : { ...t, ...(kind === 'flight' ? { flightBooked: true } : kind === 'hotel' ? { hotelBooked: true } : { reimbursement: 'sent' }) }));
  }
  const statusLabel = (key: string) => statuses[key as keyof typeof statuses];
  const formatDate = (value: string, options: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' }) => value ? new Date(`${value}T12:00:00`).toLocaleDateString('nb-NO', options) : 'Dato ikke satt';
  const today = new Date().toLocaleDateString('sv-SE');
  let active = $derived(talks.filter(t => !['completed', 'rejected'].includes(t.status)));
  let accepted = $derived(talks.filter(t => t.status === 'accepted'));
  let pending = $derived(talks.filter(t => t.status === 'submitted'));
  let tasks = $derived(talks.flatMap(talk => tasksFor(talk).map(task => ({ ...task, talk }))));
  let upcoming = $derived(accepted.filter(t => t.date && t.date >= today).sort((a, b) => a.date.localeCompare(b.date))[0]);
  let deadlines = $derived(talks.filter(t => t.status === 'draft' && t.deadline && t.deadline >= today).sort((a, b) => a.deadline.localeCompare(b.deadline)));
  let visible = $derived(submissionsForView(talks, view, filter, search));
  let heading = $derived(({ overview: 'Oversikt', talks: 'Innsendinger', catalog: 'Mine foredrag', travel: 'Reise og opphold', archive: 'Arkiv' })[view]);
</script>

<div class="planner">
  <aside class="sidebar" aria-label="Hovedmeny">
    <a class="brand" href="/" onclick={(e) => { e.preventDefault(); navigate('overview'); }} aria-label="Podium – til oversikten"><span class="brand__mark"><span></span><span></span><span></span></span>podium<span class="brand__dot">.</span></a>
    <nav class="sidebar__nav">
      {#each [{ id: 'overview', label: 'Oversikt', icon: LayoutDashboard }, { id: 'catalog', label: 'Mine foredrag', icon: Mic2 }, { id: 'talks', label: 'Innsendinger', icon: FileText }, { id: 'travel', label: 'Reise og opphold', icon: Plane }, { id: 'archive', label: 'Arkiv', icon: Archive }] as item}
        <button class="sidebar__link" class:sidebar__link--active={view === item.id} aria-current={view === item.id ? 'page' : undefined} onclick={() => navigate(item.id as View)}><item.icon size={19} strokeWidth={1.7} />{item.label}{#if item.id === 'talks'}<span class="sidebar__count">{active.length}</span>{/if}</button>
      {/each}
    </nav>
    <div class="sidebar__footer"><span class="sidebar__storage-dot"></span><span aria-live="polite">{cloudLabels[cloudStatus]}</span><button class="sidebar__backup" onclick={exportData} title="Eksporter sikkerhetskopi" aria-label="Eksporter sikkerhetskopi"><Download size={16} /></button></div>
  </aside>

  <main class="workspace">
    <div class="workspace__content">
      {#if notice}<div class="notice" role="alert"><CircleHelp size={20} /><span>{notice}</span><button aria-label="Lukk melding" onclick={() => notice = ''}><X size={18} /></button></div>{/if}
      {#if demoMode}<div class="demo-banner"><span><Sparkles size={16} /> Eksempeldata</span><button onclick={clearDemo}>Slett eksempeldata <ArrowRight size={14} /></button></div>{/if}
      <section class="page-heading"><div><h1>{heading}</h1></div>{#if view !== 'catalog'}<button class="button button--primary" disabled={!canEdit} onclick={() => edit()}><Plus size={18} />Ny innsending</button>{/if}</section>

      {#if view === 'catalog'}
        <section class="talk-section" aria-label="Mine foredrag">
          <div class="section-heading section-heading--talks"><span class="section-heading__count">{catalog.length} foredrag</span><div class="section-heading__actions"><button class="icon-button" title="Importer sikkerhetskopi" aria-label="Importer sikkerhetskopi" onclick={() => importInput.click()}><Upload size={17} /></button><button class="icon-button" title="Eksporter sikkerhetskopi" aria-label="Eksporter sikkerhetskopi" onclick={exportData}><Download size={17} /></button></div></div>
          <form class="catalog__form" onsubmit={(event) => { event.preventDefault(); if (canEdit) addTitle(); }}>
            <label class="field">Tittel<input required maxlength="200" bind:value={newTitle} aria-invalid={titleError ? 'true' : undefined} aria-describedby={titleError ? 'catalog-error' : undefined} /></label>
            <button class="button button--primary" type="submit" disabled={!canEdit}><Plus size={17} />Legg til</button>
          </form>
          {#if titleError}<p id="catalog-error" class="catalog__error" role="alert">{titleError}</p>{/if}
          {#if catalog.length}
            <div class="catalog__search"><label class="search"><Search size={16} /><input aria-label="Søk i mine foredrag" placeholder="Søk i foredrag …" bind:value={search} /></label></div>
          {/if}
          <ul class="catalog__list">
            {#each visibleTitles as title (title)}
              <li class="catalog__item"><Mic2 size={18} aria-hidden="true" /><span>{title}</span><button class="icon-button" type="button" aria-label={`Fjern ${title} fra Mine foredrag`} title="Fjern foredrag" onclick={() => removeTitle(title)}><Trash2 size={17} /></button></li>
            {/each}
          </ul>
          {#if !visibleTitles.length}<div class="empty-state"><h3>{search ? 'Ingen treff' : 'Ingen foredrag ennå'}</h3></div>{/if}
        </section>
      {:else}

      {#if view === 'overview'}
        <section class="stats" aria-label="Nøkkeltall">
          {#each [{ label: 'Aktive foredrag', value: active.length, icon: Mic2, color: 'rose' }, { label: 'Godkjente', value: accepted.length, icon: Check, color: 'lilac' }, { label: 'Venter på svar', value: pending.length, icon: Clock3, color: 'yellow' }, { label: 'Praktiske oppgaver', value: tasks.length, icon: FileText, color: 'purple' }] as stat}
            <div class="stat stat--{stat.color}"><div class="stat__top"><span>{stat.label}</span><span class="stat__icon stat__icon--{stat.color}"><stat.icon size={18} strokeWidth={1.7} /></span></div><strong class="stat__value">{stat.value.toString().padStart(2, '0')}</strong></div>
          {/each}
        </section>
        <div class="overview-grid">
          <section class="next-talk"><div class="next-talk__intro"><span class="eyebrow">NESTE FOREDRAG</span><span class="next-talk__spark" aria-hidden="true"><Heart size={48} strokeWidth={1.4} fill="var(--lilac)" /></span></div>{#if upcoming}<div class="next-talk__event">{upcoming.event}</div><h2>{upcoming.title}</h2><div class="next-talk__meta"><span><CalendarDays size={15} />{formatDate(upcoming.date)}</span><span><MapPin size={15} />{upcoming.location || 'Sted ikke satt'}</span><span><Clock3 size={15} />{upcoming.duration} min</span></div><button class="next-talk__link" onclick={() => edit(upcoming)}>Se foredraget <ArrowUpRight size={19} /></button>{:else}<h2>Ingen planlagt</h2>{/if}</section>
          <section class="task-panel"><div class="section-heading"><h2>Oppgaver <span>{tasks.length}</span></h2></div>{#if tasks.length}<div class="task-panel__list">{#each tasks.slice(0, 4) as task}<div class="task"><button class="task__check" aria-label={`Fullfør: ${task.label} – ${task.talk.event}`} onclick={() => completeTask(task.talk, task.kind)}><Check size={13} /></button><button class="task__text" onclick={() => edit(task.talk)}><strong>{task.label}</strong><span>{task.talk.event}</span></button><ArrowUpRight size={15} /></div>{/each}</div>{#if tasks.length > 4}<button class="text-button" onclick={() => navigate('travel')}>Se alle oppgavene <ArrowRight size={14} /></button>{/if}{:else}<div class="task-panel__empty"><span><Check size={24} strokeWidth={1.5} /></span><h3>Ingen oppgaver</h3></div>{/if}</section>
        </div>
      {/if}

      <section class="talk-section" aria-label="Foredragsoversikt">
        <div class="section-heading section-heading--talks"><div>{#if view === 'overview'}<h2>Foredrag <span>{visible.length}</span></h2>{:else}<span class="section-heading__count">{visible.length} foredrag</span>{/if}</div><div class="section-heading__actions"><button class="icon-button" title="Importer sikkerhetskopi" aria-label="Importer sikkerhetskopi" onclick={() => importInput.click()}><Upload size={17} /></button><button class="icon-button" title="Eksporter sikkerhetskopi" aria-label="Eksporter sikkerhetskopi" onclick={exportData}><Download size={17} /></button></div></div>
        <div class="toolbar"><div class="tabs" aria-label="Filtrer på status">{#each (view === 'archive' ? ['all', 'completed', 'rejected'] : view === 'travel' ? ['all', 'accepted', 'completed'] : view === 'talks' ? ['all', 'accepted', 'submitted', 'draft', 'rejected'] : ['all', 'accepted', 'submitted', 'draft']) as status}<button class="tabs__tab" class:tabs__tab--active={filter === status} aria-pressed={filter === status} onclick={() => filter = status}>{status === 'all' ? 'Alle' : statusLabel(status)}</button>{/each}</div><label class="search"><Search size={16} /><input aria-label="Søk etter foredrag, konferanse eller sted" placeholder="Søk i foredrag …" bind:value={search} />{#if search}<button aria-label="Tøm søk" onclick={() => search = ''}><X size={14} /></button>{/if}</label></div>
        {#if visible.length}
          <div class="talk-list">{#each visible as talk (talk.id)}<button class="talk-card" onclick={() => edit(talk)}><div class="talk-card__date">{#if talk.date}<span>{formatDate(talk.date, { month: 'short' }).replace('.', '')}</span><strong>{new Date(`${talk.date}T12:00:00`).getDate()}</strong>{:else}<CalendarDays size={22} /><span>Udatert</span>{/if}</div><div class="talk-card__body"><div class="talk-card__event">{talk.event}<span class="status status--{talk.status}"><span></span>{statusLabel(talk.status)}</span></div><h3>{talk.title}</h3><div class="talk-card__meta"><span><MapPin size={13} />{talk.location || 'Sted ikke satt'}</span><span><Clock3 size={13} />{talk.duration} min</span>{#if talk.date}<span class="talk-card__year">{talk.date.slice(0, 4)}</span>{/if}</div></div><div class="talk-card__logistics">{#if ['accepted', 'completed'].includes(talk.status)}<span class="logistic" class:logistic--done={talk.flightBooked || talk.flightOwner === 'none'}><Plane size={15} />{talk.flightOwner === 'none' ? 'Fly ikke nødvendig' : talk.flightBooked ? 'Fly i orden' : 'Fly gjenstår'}</span><span class="logistic" class:logistic--done={talk.hotelBooked || talk.hotelOwner === 'none'}><Hotel size={15} />{talk.hotelOwner === 'none' ? 'Hotell ikke nødvendig' : talk.hotelBooked ? 'Hotell i orden' : 'Hotell gjenstår'}</span>{#if talk.status === 'completed'}<span class="logistic" class:logistic--done={talk.reimbursement !== 'pending'}><Wallet size={15} />{talk.reimbursement === 'sent' ? 'Refusjon sendt' : talk.reimbursement === 'none' ? 'Ingen refusjon' : 'Refusjon gjenstår'}</span>{/if}{:else if talk.status === 'draft' && talk.deadline}<span class="talk-card__deadline">CFP-frist {formatDate(talk.deadline)}</span>{/if}</div><ArrowUpRight class="talk-card__arrow" size={20} strokeWidth={1.5} /></button>{/each}</div>
        {:else}<div class="empty-state"><span class="empty-state__icon"><Mic2 size={27} strokeWidth={1.4} /></span><h3>{search || filter !== 'all' ? 'Ingen foredrag matcher søket' : view === 'archive' ? 'Arkivet er tomt' : view === 'travel' ? 'Ingen reiser' : 'Ingen foredrag ennå'}</h3>{#if talks.length === 0 && view === 'overview' && !cloudToken}<div class="empty-state__actions"><button class="text-button" onclick={startDemo}>Vis eksempeldata <ArrowRight size={15} /></button></div>{/if}</div>{/if}
      </section>
      {#if view === 'overview' && deadlines.length}<section class="deadline-panel"><CalendarDays size={20} /><div><h2>CFP-frister <span>({deadlines.length})</span></h2></div><div class="deadline-panel__items">{#each deadlines as talk}<button onclick={() => edit(talk)}>{talk.event}<span>{formatDate(talk.deadline)}</span><ArrowUpRight size={16} /></button>{/each}</div></section>{/if}
      {/if}
      <section class="sync-panel" aria-label="Skylagring">
        <div class="sync-panel__heading"><strong aria-live="polite">{cloudLabels[cloudStatus]}</strong>
          {#if !cloudToken}<button class="button button--secondary" onclick={createCloud}>Lagre i skyen</button>
          {:else if cloudLoaded}<button class="button button--secondary" onclick={copyLink}>Kopier hemmelig lenke</button>{/if}
        </div>
        {#if !cloudToken}<p>Få samme foredrag, innsendinger og reiseplaner i flere nettlesere med en hemmelig lenke.</p>{/if}
        {#if cloudStatus === 'offline'}<p>Kunne ikke nå skylagringen. Nye endringer er ikke bekreftet lagret i skyen.</p><button class="text-button" onclick={() => cloud?.refresh()}>Prøv igjen</button>{/if}
        {#if cloudStatus === 'invalid'}<p>Åpne den opprinnelige hemmelige lenken for å hente listen din.</p><button class="text-button" onclick={createCloud}>Opprett en ny, tom skyliste</button>{/if}
        {#if cloudStatus === 'conflict'}<p>Listen er endret i en annen nettleser. Dine endringer er beholdt her. Du kan eksportere dem før du velger hvilken versjon som skal lagres.</p><div class="sync-panel__actions"><button class="button button--secondary" onclick={() => { if (confirm('Forkaste endringene her og hente skylisten?')) cloud?.resolve(false); }}>Hent skylisten</button><button class="button button--secondary" onclick={() => { if (confirm('Erstatte skylisten med endringene her?')) cloud?.resolve(true); }}>Behold mine endringer</button><button class="text-button" onclick={exportData}>Eksporter mine endringer</button></div>{/if}
        {#if backupFailed}<p role="alert">Kunne ikke lagre en lokal reserve. Eksporter ulagrede endringer før du lukker siden.</p>{/if}
        {#if cloudLoaded && (localData.talks.length || localData.titles.length) && !localWasDemo}
          <div class="sync-panel__transfer"><p>Det finnes også en lokal liste i denne nettleseren.</p><button class="text-button" disabled={!canEdit || cloudStatus === 'conflict'} onclick={transferLocal}>Overfør den lokale listen til skyen</button></div>
        {/if}
        {#if linkVisible && privateLink}<label class="field">Hemmelig lenke<input readonly value={privateLink} onclick={(event) => event.currentTarget.select()} /></label><p>Ta vare på lenken. Alle som har den, kan lese og endre listen. Bruk samme lenke i den andre nettleseren.</p>{/if}
      </section>
    </div>
  </main>
</div>

<input class="file-input" type="file" accept="application/json,.json" bind:this={importInput} onchange={importData} aria-label="Velg sikkerhetskopi" tabindex="-1" />

<dialog class="editor" aria-labelledby="editor-title" bind:this={dialog}>
  <form class="editor__form" onsubmit={save}>
    <header class="editor__header"><div><h2 id="editor-title">{form.id ? 'Rediger foredrag' : 'Ny innsending'}</h2></div><button type="button" class="icon-button" aria-label="Lukk" onclick={() => dialog.close()}><X size={21} /></button></header>
    <div class="editor__content">
      {#if formError}<p class="editor__error" role="alert">{formError}</p>{/if}
      {#if form.id}
        <label class="field">Tittel <span class="field__required">*</span><input required maxlength="200" bind:value={form.title} /></label>
      {:else}
        <fieldset class="submission-picker">
          <legend>Foredrag <span class="field__required">*</span></legend>
          <div class="submission-picker__options">
            {#each catalog as title (title)}
              <label class="submission-picker__option" class:submission-picker__option--selected={selectedTitles.includes(title)}>
                <input type="checkbox" value={title} bind:group={selectedTitles} />
                <span>{title}</span>
              </label>
            {/each}
          </div>
          {#if !catalog.length}<p class="submission-picker__empty">Legg til foredrag før du registrerer en innsending.</p>{/if}
          <button type="button" class="text-button" onclick={manageTitles}>Mine foredrag <ArrowRight size={15} /></button>
        </fieldset>
      {/if}
      <div class="form-grid"><label class="field">Arrangement <span class="field__required">*</span><input required maxlength="150" bind:value={form.event} /></label><label class="field">Sted<input maxlength="150" placeholder="By, land" bind:value={form.location} /></label></div>
      <div class="form-grid"><label class="field">Status<select bind:value={form.status}>{#each Object.entries(statuses) as [key, label]}<option value={key}>{label}</option>{/each}</select></label><label class="field">Varighet (min) <span class="field__required">*</span><input type="number" min="1" max="480" required bind:value={form.duration} /></label></div>
      {#if form.id && form.status === 'submitted'}
        <div class="submission-decision"><button class="button button--danger" type="button" onclick={(event) => { if (event.currentTarget.form?.reportValidity()) saveForm('rejected'); }}><X size={16} />Marker som avvist</button></div>
      {:else if form.id && form.status === 'rejected'}
        <div class="submission-decision"><button class="button button--secondary" type="button" onclick={(event) => { if (event.currentTarget.form?.reportValidity()) saveForm('submitted'); }}><ArrowRight size={16} />Gjenåpne innsending</button></div>
      {/if}
      <div class="form-grid"><label class="field">Dato<input type="date" bind:value={form.date} /></label><label class="field">CFP-frist<input type="date" bind:value={form.deadline} /></label></div>
      <fieldset class="travel-fields"><legend><Plane size={17} /> Reise og opphold</legend><div class="form-grid"><label class="field">Hvem ordner fly?<select bind:value={form.flightOwner}>{#each Object.entries(owners) as [key, label]}<option value={key}>{label}</option>{/each}</select></label><label class="field">Hvem ordner hotell?<select bind:value={form.hotelOwner}>{#each Object.entries(owners) as [key, label]}<option value={key}>{label}</option>{/each}</select></label></div><div class="form-grid"><label class="checkbox" class:checkbox--disabled={form.flightOwner === 'none'}><input type="checkbox" disabled={form.flightOwner === 'none'} bind:checked={form.flightBooked} />Flybilletter er i orden</label><label class="checkbox" class:checkbox--disabled={form.hotelOwner === 'none'}><input type="checkbox" disabled={form.hotelOwner === 'none'} bind:checked={form.hotelBooked} />Hotell er i orden</label></div></fieldset>
      <label class="field">Refusjon av utgifter<select bind:value={form.reimbursement}><option value="pending">Ikke sendt inn</option><option value="sent">Sendt inn</option><option value="none">Ikke aktuelt</option></select></label>
      <label class="field">Notater<textarea rows="3" maxlength="5000" bind:value={form.notes}></textarea></label>
    </div>
    <footer class="editor__footer">{#if form.id}<button class="button button--danger" type="button" onclick={remove}><Trash2 size={16} />Slett</button>{/if}<div class="editor__buttons"><button type="button" class="button button--secondary" onclick={() => dialog.close()}>Avbryt</button><button class="button button--primary" type="submit"><Check size={16} />{!form.id && selectedTitles.length > 1 ? `Lagre ${selectedTitles.length} innsendinger` : 'Lagre foredrag'}</button></div></footer>
  </form>
</dialog>

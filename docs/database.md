# Database for Podium

Podium kan lagre foredrag, innsendinger, reiseplaner og notater i Supabase uten
innlogging. En hemmelig lenke gir lese- og skrivetilgang til én liste.

Prosjekt: `planner` (`rspeaseranysfmtynece`, `eu-west-1`).
API-funksjon: `https://rspeaseranysfmtynece.supabase.co/functions/v1/planner-link`.
Backend er publisert. Frontendendringene ligger i dette prosjektet og må bygges
og publiseres på vanlig måte når appen skal brukes fra en offentlig nettadresse.

## Bruk skylagringen

1. Åpne appen i nettleseren der du allerede har foredragene dine.
2. Trykk **Lagre i skyen**. Det opprettes en ny, tom skyliste og en hemmelig lenke.
3. Trykk **Overfør den lokale listen til skyen** hvis du vil flytte eksisterende
   foredrag og innsendinger. En eksisterende skyliste erstattes bare etter bekreftelse.
4. Vent til statusen viser **Lagret i skyen**.
5. Trykk **Kopier hemmelig lenke**, ta vare på den og åpne samme lenke i en annen
   nettleser. Bruk appens publiserte adresse hvis lenken skal virke på andre enheter;
   en localhost-lenke peker på maskinen der den åpnes.

Alle som har lenken, kan lese og endre listen. Lenken er eneste nøkkel; det finnes
ingen kontobasert gjenoppretting. Den opprinnelige lokale listen beholdes som reserve.
Eksempeldata overføres ikke automatisk. JSON-import og -eksport fungerer også med
skylisten.

Endringer sendes automatisk til skyen. Appen henter nye data ved fokus, når nettet
kommer tilbake og hvert 15. sekund mens siden er synlig. Henting utsettes mens en
innsending redigeres. Det brukes polling, ikke Realtime.

## Tilgang og datamodell

Migreringene er kjørt i prosjektet og har samme versjoner som lokale filer:

- `20261207150701_planner.sql`: opprinnelig modell med `planner_owner` og
  `planner_state`, for eventuell senere innlogging. Ingen eier er tildelt.
- `20261208075058_planner_link.sql`: `planner_link_state` for lenkebasert tilgang.

`planner_link_state` inneholder en SHA-256-hash av en tilfeldig 256-bits nøkkel,
plandata i versjon 2 av Podiums JSON-format, `revision` og `updated_at`.
Foredrag og titler lagres samlet i én atomisk oppdatering.

Tabellen har RLS aktivert. `anon`, `authenticated` og `PUBLIC` har ingen
rettigheter. Ingen nettleserpolicy er opprettet: bare serverrollen kan lese,
opprette og oppdatere rader. Supabase Advisor viser derfor den forventede
[INFO-merknaden RLS Enabled No Policy](https://supabase.com/docs/guides/database/database-linter?lint=0008_rls_enabled_no_policy).
Ytelseskontrollen ga ingen merknader.

Edge Function-koden ligger i `supabase/functions/planner-link/index.ts`. Den
validerer nøkkelen fra `x-planner-token` og slår bare opp raden med tilhørende
hash. `verify_jwt` er deaktivert fordi funksjonen gjør sin egen autentisering.
Servernøkkelen hentes fra Supabases miljøvariabler (`SUPABASE_SECRET_KEYS`, med
reserve i `SUPABASE_SERVICE_ROLE_KEY`) og sendes aldri til nettleseren.

Nøkkelen ligger i URL-fragmentet `#podium=…`, som ikke sendes i HTTP-adressen til
webserveren. Den huskes også lokalt i nettleseren. API-kall sender den i en header;
verken nøkkel eller plandata logges av funksjonskoden. Svar bruker `Cache-Control:
no-store`. Lenken skal aldri legges i kildekode eller eksempelfiler.

API-kontrakt:

- `POST`: opprett en tom liste for en ny, klientgenerert nøkkel.
- `GET`: hent listen. Ukjent nøkkel gir 404, manglende/feilformatert nøkkel gir 401.
- `PUT`: send `{ data, revision }`. Innholdet valideres med samme `readPlannerData`
  som i appen. Maksimal forespørselsstørrelse er 1 MB.
- Revisjonen må stemme for at oppdateringen skal lykkes. Triggeren øker den.
  Utdatert revisjon gir 409 med siste skyliste, uten å overskrive den.

Ved lekket lenke kan en administrator tilbakekalle tilgangen ved å slette den
aktuelle hash-raden. Ta først en sikkerhetskopi og opprett en ny liste hvis dataene
skal beholdes. Det finnes foreløpig ingen knapp for nøkkelbytte i appen.

## Feil og samtidige endringer

`src/lib/cloud.js` sender oppdateringer sekvensielt. Lokale endringer som kommer
mens en lagring pågår, sendes etterpå med den nye revisjonen. Det brukes aldri
ubetinget upsert.

Ulagrede endringer mellomlagres separat for hver lenke, sammen med baserevisjonen.
Ved omlasting leses skyen først. Et gammelt utkast kan ikke automatisk overskrive
en nyere skyliste. Ved konflikt velger brukeren **Hent skylisten** eller
**Behold mine endringer**, med bekreftelse. Utkastet kan eksporteres før valget.
Nettverksfeil vises som manglende kontakt, og ulagrede endringer gir varsel ved
lukking. Hvis lokal mellomlagring feiler, vises beskjed om å eksportere.

## Verifisering 8. desember 2026

- 31 automatiske tester bestod, inkludert raske påfølgende lagringer, konflikt,
  nettverksfeil, gjenoppretting av utkast og forsinkede lesesvar.
- Svelte/TypeScript-kontroll bestod uten feil eller advarsler.
- Publisert Edge Function ble testet med to uavhengige klienter: oppretting,
  lagring og henting av både innsendinger og titler, konflikt og valg av skyliste.
- API-et avviste ukjente nøkler og ugyldige plandata. CORS og `no-store` ble kontrollert.
- Databaserettighetene bekreftet at nettleserroller ikke kan lese eller skrive i
  lenketabellen. Testlisten ble slettet etterpå.
- Visuell nettlesertest kunne ikke kjøres fordi ingen nettleser var tilgjengelig.

En nettleserfeil i klientens `fetch`-kall ble rettet etter den første utrullingen.
Standardfunksjonen bindes nå til `globalThis`; tidligere kunne nettleseren avvise
kallet med `Illegal invocation` før forespørselen ble sendt. En regresjonstest
med samme mottakerkrav feilet før rettingen og består etterpå. Påbegynt
oppretting huskes også gjennom omlasting, slik at et mistet svar kan hentes inn.

## Senere innlogging

Den opprinnelige eiermodellen ligger fortsatt i databasen, men brukes ikke av
lenkelagringen. Ved innføring av innlogging må lenkedata overføres eksplisitt til
eiermodellen og gamle lenker tilbakekalles. Ingen Auth-bruker eller
registreringsinnstilling er opprettet/endret som del av lenkeintegrasjonen.

Kilder: [Edge Function secrets](https://supabase.com/docs/guides/functions/secrets),
[API keys](https://supabase.com/docs/guides/getting-started/api-keys) og
[Row Level Security](https://supabase.com/docs/guides/database/postgres/row-level-security).

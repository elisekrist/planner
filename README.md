# Podium

En personlig foredragsplanlegger bygget med **Svelte 5, TypeScript og vanlig CSS med BEM-navngiving**. Norsk grensesnitt med retrostil inspirert av `../frkfrontend_onepager`: rosa og lilla pasteller, pikseloverskrifter, vinduslister, tydelige rammer og skarpe skygger. Tilpasset mobil og større skjermer.

## Kjør lokalt

Du trenger Node.js 22 og npm.

```sh
npm install
npm run dev
```

Åpne adressen Vite viser i terminalen, vanligvis `http://127.0.0.1:5173`.

```sh
npm run check   # Svelte- og TypeScript-kontroll
npm test        # Tester oppgavelogikk og validering av import
npm run build  # Produksjonsbygg i dist/
npm run preview
```

## Funksjoner

- Opprett, rediger og slett foredrag med tittel, konferanse, sted, dato, CFP-frist, lengde og notater.
- Følg statusene utkast, CFP sendt, godkjent, avvist og gjennomført.
- Bruk **Marker som avvist** i en innsendt CFP for å lagre avslaget og åpne **Arkiv → Avvist**. Avviste innsendinger kan også filtreres under **Innsendinger**. De teller ikke som aktive foredrag og gir ingen reise- eller refusjonsoppgaver. **Gjenåpne innsending** setter status tilbake til CFP sendt.
- Legg til, søk etter og fjern titler i fanen **Mine foredrag**. Listen lagres separat fra innsendingene. Fjerning av en tittel påvirker ikke tidligere innsendinger.
- Bruk **Ny innsending** og kryss av ett eller flere foredrag fra listen. Hvert valgt foredrag får en egen innsending med uavhengig status, reise og refusjon.
- Angi om du eller arrangøren ordner fly og hotell, eller om dette ikke trengs. Merk hver bestilling som i orden.
- Registrer om refusjon av utgifter er sendt eller ikke er aktuelt.
- Se kommende godkjente foredrag, praktiske oppgaver og kommende CFP-frister.
- Søk etter foredrag, konferanse og sted, og filtrer på status.
- Gjennomførte og avviste foredrag finnes i arkivet. Reiseoversikten inkluderer godkjente og gjennomførte foredrag.
- Eksporter og importer JSON-sikkerhetskopier fra knappene over foredragslisten. Eksport inkluderer både Mine foredrag og innsendingene. Import valideres og krever bekreftelse før eksisterende data erstattes. Gamle sikkerhetskopier med bare innsendinger støttes; titlene hentes da fra innsendingene.
- Prøv eksempeldata fra tomtilstanden. Eksempeldata er tydelig merket og kan tømmes fra banneret. Tømming sletter alle foredrag i eksempeloversikten, inkludert egne tillegg.

## Lagring

Trykk **Lagre i skyen** for å lagre foredrag, innsendinger og reiseplaner i Supabase. Overfør den lokale listen med knappen som vises, og åpne den hemmelige lenken i andre nettlesere for å se samme data. Endringer lagres automatisk; statusen viser når de er bekreftet lagret. Alle som har lenken, kan lese og endre listen. Ta vare på den.

Før skylagring aktiveres, lagres data bare i nettleserens `localStorage`. Den lokale listen beholdes som reserve etter overføring. Eksporter regelmessig en sikkerhetskopi, som også inkluderer notater. [docs/database.md](docs/database.md) beskriver lenketilgang, publisering og testresultater.

## Struktur og CSS

- `src/App.svelte`: grensesnitt, redigering og lokal lagring.
- `src/lib/cloud.js`: skylagring, utkast og konfliktkontroll.
- `supabase/functions/planner-link/index.ts`: API med autentisering via hemmelig lenke.
- `src/app.css`: responsiv CSS med BEM, for eksempel `talk-card`, `talk-card__date` og `logistic--done`. Farger og skrifter styres av CSS-variabler øverst i filen.
- `src/lib/planner.js`: datamodell, oppgavelogikk, importvalidering og eksempeldata.
- `src/lib/planner.test.js`: tester som kjører direkte med Node, uten installerte pakker.

Ikoner kommer fra Lucide. Open Sans og Press Start 2P hentes fra Google Fonts når nettverket tillater det. Silkscreen er kopiert fra referanseprosjektet til `public/fonts/silkscreen.ttf` og brukes som lokal reserve for pikseloverskrifter.

## Verifisering i oppsettsmiljøet

Logikktestene inkluderer skylagring, samtidige endringer og gjenoppretting etter nettverksfeil. Den publiserte Supabase-funksjonen er testet med to uavhengige klienter. Utseendet er ikke verifisert i nettleser; se [databaseveiledningen](docs/database.md) for detaljer.

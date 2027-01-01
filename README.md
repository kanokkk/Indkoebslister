# AI Indkøb

En dansk indkøbsliste med login, delte lister og AI-hjælp. Siden hostes som statiske filer på GitHub Pages; Supabase leverer login, database, adgangskontrol og e-mailinvitationer.

## Opsætning af Supabase

1. Opret et Supabase-projekt.
2. Kør SQL-filerne i `supabase/migrations/` i rækkefølge i Supabase SQL Editor. Hvis databasen allerede er installeret, kør de efterfølgende migrationer for antal og afkrydsning i Supabase SQL Editor.
3. I Supabase **Authentication → URL Configuration**, angiv `https://kanokkk.github.io/Indkoebslister/` som Site URL, og tillad præcis samme URL under Redirect URLs. Konto-bekræftelseslinks sender brugeren tilbage til appen på denne sti; brug ikke kun `https://kanokkk.github.io`, da det giver en 404.
4. Kopiér projektets Project URL og publishable/anon key fra API-indstillingerne ind i `supabase-config.js`. Denne nøgle er beregnet til klienten; læg aldrig `service_role`-nøglen i filen.
5. Installér Supabase CLI, log ind, og link projektet. Udrul Edge Functions:

   ```sh
   supabase login
   supabase link --project-ref DIT_PROJECT_REF
   supabase functions deploy invite-list-member
   supabase functions deploy search-weekly-offers
   ```

   Edge Function bruger projektets `SUPABASE_URL`, `SUPABASE_ANON_KEY` og `SUPABASE_SERVICE_ROLE_KEY` som server-side secrets. Læg aldrig service-role-nøglen i frontend eller GitHub.
6. Slå e-mailbekræftelse til efter behov, og konfigurér SMTP under **Authentication → SMTP Settings**, så invitationsmails kan leveres pålideligt.
7. Push filerne til `main`. Hver bruger, der opretter en konto, får automatisk sin egen indkøbsliste og administratorrollen på den. Administratoren kan invitere brugere via e-mail fra listen.

RLS-politikkerne begrænser listelæsning og ændringer til medlemmer af den pågældende liste. Kun administratorer kan invitere brugere; Edge Function kontrollerer rollen server-side, før den bruger service-role-adgang.

## Tilbudsjæger

Tilbudsjægeren bruger den uofficielle eTilbudsavis/Tjek API til at søge på ikke-afkrydsede varer inden for den valgte radius. Den grupperer det bedste fund per vare og butik og viser kun tilbud, hvis gyldighed overlapper den aktuelle uge. Browserens placering bruges kun til søgningen og sendes til `search-weekly-offers`; søgeforespørgsler sendes videre til eTilbudsavis. API'et er udokumenteret og kan ændres uden varsel.

Implementeringen er inspireret af dataformatet og søgeparametrene i [macokay/hacs-etilbudsavis](https://github.com/macokay/hacs-etilbudsavis), en separat MIT-licenseret Home Assistant-integration.

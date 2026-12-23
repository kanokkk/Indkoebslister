# AI Indkøb

En dansk indkøbsliste med login, delte lister og AI-hjælp. Siden hostes som statiske filer på GitHub Pages; Supabase leverer login, database, adgangskontrol og e-mailinvitationer.

## Opsætning af Supabase

1. Opret et Supabase-projekt.
2. Kør SQL-filerne i `supabase/migrations/` i rækkefølge i Supabase SQL Editor. Hvis det oprindelige databaseskema allerede er installeret, kør den nye migration `20261223121500_add_grocery_item_count.sql`.
3. I Supabase **Authentication → URL Configuration**, angiv `https://kanokkk.github.io/Indkoebslister/` som Site URL, og tillad samme URL under Redirect URLs.
4. Kopiér projektets Project URL og publishable/anon key fra API-indstillingerne ind i `supabase-config.js`. Denne nøgle er beregnet til klienten; læg aldrig `service_role`-nøglen i filen.
5. Installér Supabase CLI, log ind, og link projektet. Udrul derefter invitationsfunktionen:

   ```sh
   supabase login
   supabase link --project-ref DIT_PROJECT_REF
   supabase functions deploy invite-list-member
   ```

   Edge Function bruger projektets `SUPABASE_URL`, `SUPABASE_ANON_KEY` og `SUPABASE_SERVICE_ROLE_KEY` som server-side secrets. Læg aldrig service-role-nøglen i frontend eller GitHub.
6. Slå e-mailbekræftelse til efter behov, og konfigurér SMTP under **Authentication → SMTP Settings**, så invitationsmails kan leveres pålideligt.
7. Push filerne til `main`. Hver bruger, der opretter en konto, får automatisk sin egen indkøbsliste og administratorrollen på den. Administratoren kan invitere brugere via e-mail fra listen.

RLS-politikkerne begrænser listelæsning og ændringer til medlemmer af den pågældende liste. Kun administratorer kan invitere brugere; Edge Function kontrollerer rollen server-side, før den bruger service-role-adgang.

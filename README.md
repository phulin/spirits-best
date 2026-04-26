# spirits-best

Pairwise spirits ranker. SolidJS + Cloudflare Workers + D1.

See [PLAN.md](./PLAN.md) for the design.

## First-time setup

```bash
npm install

# Create the D1 database, then paste the returned database_id into wrangler.toml.
npx wrangler d1 create spirits-best

# Generate the initial migration from the Drizzle schema.
npm run db:generate

# Apply migrations to the local dev D1.
npm run db:migrate:local
```

## Develop

```bash
npm run dev
```

Vite serves the SolidJS app and runs the Worker in-process via
`@cloudflare/vite-plugin`. API routes live under `/api/*`; everything
else is the SPA.

## Deploy

```bash
npm run db:migrate:remote
npm run deploy
```

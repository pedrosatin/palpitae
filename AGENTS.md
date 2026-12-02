# Instruções para agentes

## Arquitetura e Ponteiros

- **API backend**: `api/` — Cloudflare Worker (Hono + D1 SQLite + Vitest).
- **Frontend web**: `web/` — React 19 + Vite SPA (SSR prerender + Vitest + Playwright).
- **Documentação de domínio**: `docs/` (`architecture/`, `security.md`, `observability.md`).
- **Grafo de conhecimento**: `graphify-out/GRAPH_REPORT.md`.
- **Design**: antes de criar ou mudar UI, leia `DESIGN.md` (motion, toque, cor, dados extremos).
- **CSS dado como morto**: antes de apagar, rode `web/tests/e2e/extreme-data.spec.ts`. A regra `.inviteBody` parecia sem uso e segurava o layout a 320 px (#840, voltou em d89baf10).

## Comandos canônicos

```bash
# Na raiz:
npm run check        # Executa lint (oxlint), typecheck (tsc) e testes (api + web)
npm run lint         # oxlint api web
npm run typecheck    # tsc api + web
npm test             # vitest em api/ e web/

# Desenvolvimento e testes isolados:
npm --prefix api test
npm --prefix web test
```

## Agent skills

### Issue tracker
Local tracking in Markdown files under `.scratch/<feature>/`.
Interactive dashboard at `.scratch/index.html`.

### Domain docs
Single-context convention (`docs/`).

### delete-comment
Limpeza de comentários com ratchet: `.agents/skills/delete-comment/SKILL.md`.
Checker: `npm run check:comments` (baseline `comments-baseline.json`).

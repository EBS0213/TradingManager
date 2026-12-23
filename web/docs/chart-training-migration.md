# Chart training integration

- `/` → new HOME with four trader portraits and training entry.
- `/training` → TRAINING, placed immediately next to HOME in the existing navigation.
- `/index` → the previous HOME market index/ranking screen; its data functions remain intact.
- Existing screener and account navigation remain in `public/screener/app.html`.
- Training assets and price data live in `public/training/`. Both frames share the existing `tm_theme` light/dark preference. Canvas colors redraw on theme change. The frame is viewport-sized so dialogs remain reachable.
- Training APIs use `/api/training/*`, the existing TradingManager account, and PostgreSQL. The three `tm_training_*` tables are created idempotently without changing existing tables. Guest quota updates and run insertion are atomic in one SQL statement.
- Signed-in records are recomputed server-side against the original run, risk events and observed OHLCV. Guest sessions can be saved in the browser and imported into an account after signing in; they do not enter the ranking.
- Old ChatGPT Sites browser storage and accounts are a different origin/identity system and are not automatically migrated. The original site remains available.

Validation: `node --test tests/*.test.mjs`; `node tests/browser.cjs <deployment-url>` (browser automation runtime required). The browser test uses Vercel CLI-issued protection cookies only for protected staging hosts. Cookie files and `.env*` must never be committed or published.

The default DB credentials are protected on Vercel; local visual checks alone cannot verify DB operations. Stage production with `--skip-domain`, verify guest creation/quotas and UI behavior, then promote the tested deployment.

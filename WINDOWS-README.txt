TradingManager — Windows edition

1. Install Python 3.12, Node.js 22+, and PostgreSQL 17 or 18.
2. Extract the complete ZIP into a writable permanent folder.
3. Run Install-Windows.cmd (normal user; do not run from inside the ZIP).
4. Open the TradingManager desktop shortcut or Start-Windows.cmd.
5. Keep the launcher window open. Press Ctrl+C in that window to stop.

Updating
- The app shows a notice when a new version is ready. Settings > Program update installs it.
- First update of an older version: stop the app with Ctrl+C, copy the installed folder as a backup,
  extract the new ZIP somewhere else, and run Update-Windows.cmd from the new folder.
  Do not extract the new ZIP over the installed folder: leftover old files can break the installation.

Personal records stay in data/postgres. Secrets stay in web/.env.local.
Never upload these folders/files when sharing the program.

The chatbot uses your local Ollama and model. No developer API keys are included.
API keys are optional. See docs/API_KEYS.md (Korean) for what each value is and where to get it.

This is an installation-script/source bundle, not a self-contained EXE.
See README.md for Korean instructions and prerequisites.

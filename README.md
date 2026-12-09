# fr-cards

Semi-automatic Anki card builder for French (A1+) from book scans. See [DESIGN.md](./DESIGN.md) for architecture.

## Quick start

```sh
pnpm install
cp .env.example .env   # fill in API keys

# Make sure Anki is running with AnkiConnect installed (plugin code 2055492159).
pnpm dev setup         # creates DB, deck, note types

# Manual flow (no OCR):
pnpm dev add -l chat -p noun -g m -s "Le chat dort." -t кот --source "test"
pnpm dev enrich        # adds audio (and images if REPLICATE_API_TOKEN set)
pnpm dev push          # uploads to Anki and triggers AnkiWeb sync

# OCR flow (needs OPENROUTER_API_KEY, or the `claude` CLI in PATH):
# --book puts the new cards into the "Français::Vocabulaire::Alter Ego A1" subdeck
pnpm dev ingest scans/page-42.jpg --book "Alter Ego A1" --source "Alter Ego A1, p.42"
# a .txt file (e.g. text copied from a PDF chapter) is read as text instead of an image
pnpm dev ingest scans/chapter-1.txt --book "Rémi" --source "Rémi, ch. 1"
pnpm dev review        # picks up the most recent batch
pnpm dev enrich
pnpm dev push

pnpm dev status
```

## Build a binary

```sh
pnpm build
node dist/cli/index.js status
```

## Tests

```sh
pnpm test
```

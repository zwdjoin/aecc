# Core SQLite backup and recovery commands

The `core:db` command provides an offline recovery path for an AECC Core SQLite file:

```sh
npm run core:db -- backup --database .data/core.sqlite --destination .data/backups/core-20261229.sqlite
npm run core:db -- verify --database .data/backups/core-20261229.sqlite
npm run core:db -- restore --backup .data/backups/core-20261229.sqlite --destination .data/core-restored.sqlite
```

The destination parent directory must already exist. Create a private backup directory first, for example `mkdir -m 700 -p .data/backups`.

`backup` uses SQLite's online backup API and refuses to overwrite an existing target or SQLite sidecar. It opens Core through the current `CoreDatabase` migration path, so pending current migrations may be applied before the snapshot is made.

`verify` checks SQLite integrity, foreign keys, contiguous migration history, and that every recorded migration name and checksum matches this AECC build. It accepts older, valid Core schemas that this build can upgrade and rejects unknown newer schemas or checksum drift.

`restore` requires AECC to be stopped. It copies the backup to a private temporary file, validates and upgrades that copy with the current migrations, then atomically publishes it at a path that did not previously exist. It never replaces the source backup or an existing database. The restored database has mode `0600`; its temporary directory has mode `0700` and is removed on success or failure.

After restore, keep the original database and backup. Point `AECC_CORE_DATABASE_PATH` at the new file when starting the Core-enabled server. Do not point a running server at the restore destination. This command is for Core SQLite files; it does not migrate legacy JSON project data or complete production identity, authorization, Workspace isolation, or macOS release validation.

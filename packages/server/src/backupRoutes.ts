/**
 * HTTP API for backups and folder sync (Settings > Backup and sync). Admin only:
 * a backup holds the whole library and a restore can replace it.
 */
import { createReadStream, createWriteStream, existsSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import type { Readable } from 'node:stream';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Role } from '@hosanna/core';
import type { Principal } from './auth.js';
import { BackupError, backupName, writeBackup, type BackupManager, type RestoreMode, type RestoreResult } from './backup.js';
import { cloudFolderSuggestions, SyncError, type FolderSync } from './sync.js';
import type { LibraryParts } from './records.js';

/** Native file dialogs and folder opening, offered by the desktop shell (null when headless). */
export interface HostDialogs {
  pickFolder(title: string): Promise<string | null>;
  saveFile(defaultName: string, title: string): Promise<string | null>;
  openFile(title: string): Promise<string | null>;
  openFolder?(path: string): void;
}

interface Ctx {
  app: FastifyInstance;
  parts: LibraryParts;
  backups: BackupManager;
  sync: FolderSync;
  appVersion: string;
  dialogs: () => HostDialogs | null;
  require: (req: FastifyRequest, reply: FastifyReply, roles: Role[]) => Principal | null;
  restored: (r: RestoreResult) => void;
}

const ADMIN: Role[] = ['admin'];
const MODES: RestoreMode[] = ['merge', 'replace'];
const BACKUP_TYPE = 'application/x-hosanna-backup';

export function registerBackupRoutes(ctx: Ctx): void {
  const { app, backups, sync } = ctx;

  const fail = (reply: FastifyReply, err: unknown) => {
    if (err instanceof BackupError) return reply.code(err.code === 'not-found' ? 404 : err.code === 'busy' ? 409 : 400).send({ error: err.code });
    if (err instanceof SyncError) return reply.code(err.code === 'busy' ? 409 : 400).send({ error: err.code, count: err.count });
    return reply.code(500).send({ error: 'failed', message: err instanceof Error ? err.message : String(err) });
  };

  const restore = async (reply: FastifyReply, file: string, mode: unknown) => {
    if (!MODES.includes(mode as RestoreMode)) return reply.code(400).send({ error: 'bad-request' });
    try {
      const r = await backups.restore(file, mode as RestoreMode);
      ctx.restored(r);
      return r;
    } catch (err) {
      return fail(reply, err);
    }
  };

  // ---- backups ------------------------------------------------------------

  app.get('/api/backup', async (req, reply) => {
    if (!ctx.require(req, reply, ADMIN)) return;
    return {
      settings: backups.settings,
      dir: backups.dir,
      folderMissing: backups.folderMissing,
      files: await backups.listDetailed(),
      lastError: backups.lastError,
      canDialog: !!ctx.dialogs(),
      canOpenFolder: !!ctx.dialogs()?.openFolder,
    };
  });

  app.put<{ Body: { auto?: boolean; everyHours?: number; keep?: number; folder?: string } }>('/api/backup/settings', async (req, reply) => {
    if (!ctx.require(req, reply, ADMIN)) return;
    const b = req.body ?? {};
    if (typeof b.folder === 'string' && b.folder.trim() && !existsSync(b.folder.trim())) return reply.code(400).send({ error: 'folder-missing' });
    return backups.saveSettings(b);
  });

  // Make a backup in the backup folder.
  app.post<{ Body: { videos?: boolean } }>('/api/backup/create', async (req, reply) => {
    if (!ctx.require(req, reply, ADMIN)) return;
    try {
      const made = await backups.create('manual', { videos: req.body?.videos !== false });
      return { name: made.name, manifest: made.manifest };
    } catch (err) {
      return fail(reply, err);
    }
  });

  // Desktop: "Save a backup file…" with the system's save dialog (a USB stick, say).
  app.post<{ Body: { videos?: boolean; title?: string } }>('/api/backup/save-as', async (req, reply) => {
    if (!ctx.require(req, reply, ADMIN)) return;
    const d = ctx.dialogs();
    if (!d) return reply.code(409).send({ error: 'no-dialogs' });
    const path = await d.saveFile(backupName('manual'), req.body?.title ?? 'Save backup');
    if (!path) return { cancelled: true };
    try {
      const manifest = await writeBackup(ctx.parts, path, { videos: req.body?.videos !== false, app: ctx.appVersion });
      return { path, manifest };
    } catch (err) {
      return fail(reply, err);
    }
  });

  app.get<{ Params: { name: string } }>('/api/backup/files/:name', async (req, reply) => {
    if (!ctx.require(req, reply, ADMIN)) return;
    try {
      const path = backups.pathOf(req.params.name);
      return reply
        .header('content-type', BACKUP_TYPE)
        .header('content-length', statSync(path).size)
        .header('content-disposition', `attachment; filename*=UTF-8''${encodeURIComponent(req.params.name)}`)
        .send(createReadStream(path));
    } catch (err) {
      return fail(reply, err);
    }
  });

  app.delete<{ Params: { name: string } }>('/api/backup/files/:name', async (req, reply) => {
    if (!ctx.require(req, reply, ADMIN)) return;
    try {
      backups.delete(req.params.name);
      return { ok: true };
    } catch (err) {
      return fail(reply, err);
    }
  });

  app.post<{ Params: { name: string }; Body: { mode?: string } }>('/api/backup/files/:name/restore', async (req, reply) => {
    if (!ctx.require(req, reply, ADMIN)) return;
    let path: string;
    try {
      path = backups.pathOf(req.params.name);
    } catch (err) {
      return fail(reply, err);
    }
    return restore(reply, path, req.body?.mode);
  });

  // Desktop: pick a backup file anywhere with the system's open dialog.
  app.post<{ Body: { mode?: string; title?: string } }>('/api/backup/restore-dialog', async (req, reply) => {
    if (!ctx.require(req, reply, ADMIN)) return;
    const d = ctx.dialogs();
    if (!d) return reply.code(409).send({ error: 'no-dialogs' });
    if (!MODES.includes(req.body?.mode as RestoreMode)) return reply.code(400).send({ error: 'bad-request' });
    const path = await d.openFile(req.body?.title ?? 'Restore backup');
    if (!path) return { cancelled: true };
    return restore(reply, path, req.body?.mode);
  });

  // Browser (or a phone): upload the backup file itself.
  app.register(async (scoped) => {
    // The Bible importer reads octet-stream bodies into memory; a backup streams instead.
    if (scoped.hasContentTypeParser('application/octet-stream')) scoped.removeContentTypeParser('application/octet-stream');
    scoped.addContentTypeParser([BACKUP_TYPE, 'application/zip', 'application/octet-stream'], (_req, payload, done) => done(null, payload));
    scoped.post<{ Querystring: { mode?: string } }>('/api/backup/restore-upload', async (req, reply) => {
      if (!ctx.require(req, reply, ADMIN)) {
        (req.body as Readable | undefined)?.resume?.();
        return;
      }
      const dir = mkdtempSync(join(tmpdir(), 'hosanna-upload-'));
      try {
        const file = join(dir, 'upload.hosanna');
        await pipeline(req.body as Readable, createWriteStream(file));
        return await restore(reply, file, req.query.mode);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });
  });

  app.post('/api/backup/pick-folder', async (req, reply) => {
    if (!ctx.require(req, reply, ADMIN)) return;
    const d = ctx.dialogs();
    if (!d) return reply.code(409).send({ error: 'no-dialogs' });
    const path = await d.pickFolder('Backup folder');
    if (!path) return { cancelled: true };
    return backups.saveSettings({ folder: path });
  });

  app.post('/api/backup/open-folder', async (req, reply) => {
    if (!ctx.require(req, reply, ADMIN)) return;
    ctx.dialogs()?.openFolder?.(backups.dir);
    return { ok: !!ctx.dialogs()?.openFolder };
  });

  // ---- folder sync ---------------------------------------------------------

  const syncInfo = () => ({ ...sync.status(), suggestions: cloudFolderSuggestions(), canDialog: !!ctx.dialogs() });

  app.get('/api/sync', async (req, reply) => {
    if (!ctx.require(req, reply, ADMIN)) return;
    return syncInfo();
  });

  /** Set the folder (empty string turns sync off), automatic sync and this computer's name. */
  app.put<{ Body: { folder?: string; auto?: boolean; name?: string } }>('/api/sync', async (req, reply) => {
    if (!ctx.require(req, reply, ADMIN)) return;
    const b = req.body ?? {};
    if (typeof b.folder === 'string' && b.folder.trim() && !existsSync(b.folder.trim())) return reply.code(400).send({ error: 'folder-missing' });
    const s = sync.configure(b);
    // Sync straight away with a new folder, so the person sees it work.
    if (typeof b.folder === 'string' && s.folder) await sync.run().catch(() => {});
    return syncInfo();
  });

  app.post('/api/sync/pick-folder', async (req, reply) => {
    if (!ctx.require(req, reply, ADMIN)) return;
    const d = ctx.dialogs();
    if (!d) return reply.code(409).send({ error: 'no-dialogs' });
    const path = await d.pickFolder('Sync folder');
    if (!path) return { ...syncInfo(), cancelled: true };
    sync.configure({ folder: path });
    await sync.run().catch(() => {});
    return syncInfo();
  });

  app.post<{ Body: { force?: boolean } }>('/api/sync/now', async (req, reply) => {
    if (!ctx.require(req, reply, ADMIN)) return;
    try {
      const result = await sync.run({ force: req.body?.force === true });
      return { ...syncInfo(), result };
    } catch (err) {
      if (err instanceof SyncError) return reply.code(err.code === 'busy' ? 409 : 400).send({ error: err.code, count: err.count, status: syncInfo() });
      return fail(reply, err);
    }
  });

  app.post('/api/sync/open-folder', async (req, reply) => {
    if (!ctx.require(req, reply, ADMIN)) return;
    const root = sync.status().root;
    if (root && existsSync(root)) ctx.dialogs()?.openFolder?.(root);
    return { ok: !!ctx.dialogs()?.openFolder };
  });
}

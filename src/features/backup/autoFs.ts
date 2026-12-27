/**
 * The phone's own folder for automatic backups, behind the small interface autoBackup.ts writes through.
 *
 * Files go in the app's Documents directory, not the cache: the cache is what Android clears when storage runs low, and
 * a backup that Android deletes to make room for a photo is not a backup. Each file is written under `.part` and
 * renamed only when the whole thing is on the disk, so a kill halfway leaves a `.part` that is cleaned up and never a
 * short `.qyb` that looks like a complete backup.
 */
import { Directory, Filesystem } from '@capacitor/filesystem';
import { AUTO_DIR, type AutoBackupFs } from './autoBackup';
import { fromBase64, toBase64 } from './crypto';

export function documentsAutoFs(): AutoBackupFs {
  const directory = Directory.Documents;
  return {
    async writeFile(name: string, bytes: Uint8Array): Promise<void> {
      const path = AUTO_DIR + '/' + name;
      const part = path + '.part';
      await Filesystem.writeFile({ path: part, data: toBase64(bytes), directory, recursive: true });
      try {
        await Filesystem.rename({ from: part, to: path, directory, toDirectory: directory });
      } catch (error) {
        // The part is litter, not a backup: it goes, and the failure is reported upward.
        try {
          await Filesystem.deleteFile({ path: part, directory });
        } catch {
          /* nothing more to do: the rename already failed */
        }
        throw error;
      }
    },
    async list(): Promise<readonly string[]> {
      try {
        const result = await Filesystem.readdir({ path: AUTO_DIR, directory });
        return result.files.map((file) => file.name);
      } catch {
        // A folder that does not exist yet is an empty folder, not a failure.
        return [];
      }
    },
    async remove(name: string): Promise<void> {
      await Filesystem.deleteFile({ path: AUTO_DIR + '/' + name, directory });
    },
    async readFile(name: string): Promise<Uint8Array> {
      const result = await Filesystem.readFile({ path: AUTO_DIR + '/' + name, directory });
      if (typeof result.data !== 'string') throw new Error('the file came back in an unexpected shape');
      return fromBase64(result.data);
    },
  };
}

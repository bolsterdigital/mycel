// Behaves like the tenant-scoped video repository, including references from old revisions.
import { allBlocks } from '../../../content/blocks.js';
import type { VideoAudio, VideoAudioRepository, VideoRepository } from '../../../media/ports.js';
import type { TenantStore } from '../store.js';

export function memoryVideos(store: TenantStore): VideoRepository {
  return {
    async get(id) {
      return store.videos.get(id) ?? null;
    },
    async list() {
      return [...store.videos.values()].filter((row) => !row.trashedAt);
    },
    async insert(row) {
      store.videos.set(row.id, row);
    },
    async update(id, patch) {
      const row = store.videos.get(id);
      if (row) store.videos.set(id, { ...row, ...patch });
    },
    async upload(id) {
      return store.videoUploads.get(id) ?? null;
    },
    async byUploadKey(key) {
      return [...store.videoUploads.values()].find((row) => row.uploadKey === key) ?? null;
    },
    async saveUpload(row) {
      store.videoUploads.set(row.videoId, row);
    },
    async usage(except) {
      const uploads = [...store.videoUploads.values()].filter((row) => row.videoId !== except);
      return {
        storageBytes: uploads.reduce((sum, row) => sum + row.storageBytes, 0),
        durationSeconds: uploads.reduce((sum, row) => sum + row.durationSeconds, 0),
      };
    },
    async used(id) {
      const trees = [
        ...[...store.revisions.values()].map((revision) => revision.document.blocks),
        ...[...store.patterns.values()].map((pattern) => pattern.blocks),
      ];
      return trees.some((blocks) =>
        allBlocks(blocks).some((block) => block.type === 'video' && block.props.videoId === id)
      );
    },
  };
}

export function memoryVideoAudio(store: TenantStore): VideoAudioRepository {
  const same = (a: VideoAudio, b: Pick<VideoAudio, 'sourceVersion' | 'profile'>) =>
    a.sourceVersion === b.sourceVersion && a.profile === b.profile;
  return {
    async of(videoId) {
      return store.videoAudio.filter((row) => row.videoId === videoId);
    },
    async save(audio) {
      store.videoAudio = store.videoAudio.filter(
        (row) => row.videoId !== audio.videoId || !same(row, audio)
      );
      store.videoAudio.push(audio);
    },
    async removeOthers(videoId, keep) {
      const gone = store.videoAudio.filter((row) => row.videoId === videoId && !same(row, keep));
      store.videoAudio = store.videoAudio.filter((row) => !gone.includes(row));
      return gone.flatMap((row) => row.fileId ?? []);
    },
    async owed(profile) {
      return [...store.videos.values()]
        .filter(
          (v) => v.hasSource && !v.trashedAt && store.videoUploads.get(v.id)?.state === 'ready'
        )
        .map((video) => ({
          video,
          row: store.videoAudio.find(
            (a) =>
              a.videoId === video.id && same(a, { sourceVersion: video.sourceVersion, profile })
          ),
        }))
        .filter(({ row }) => !row || row.state === 'over-limit')
        .sort((a, b) => +!!a.row - +!!b.row || +a.video.createdAt - +b.video.createdAt)
        .map(({ video, row }) => ({
          videoId: video.id,
          sourceVersion: video.sourceVersion,
          bytes: row?.bytes ?? null,
        }));
    },
    async fileIds() {
      return store.videoAudio.flatMap((row) => row.fileId ?? []);
    },
  };
}

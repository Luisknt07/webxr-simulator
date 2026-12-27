// Preserve browser-managed, immutable Blob storage. Fold every 16 parts into
// one native Blob instead of retaining one JS object per second or copying
// the entire recording into a single ArrayBuffer at download time.
export default class RecordingBuffer {
    constructor(BlobClass) {
        this.Blob = BlobClass;
        this.levels = [];
        this.size = 0;
        this.type = '';
    }
    append(part) {
        if (!part.size) return;
        if (!this.size) this.type = part.type;
        this.size += part.size;
        for (let i = 0; ; i++) {
            const level = this.levels[i] ??= [];
            level.push(part);
            if (level.length < 16) return;
            part = new this.Blob(level);
            level.length = 0;
        }
    }
    finish(type) {
        // Higher levels contain older groups, each already chronological.
        const parts = this.levels.slice().reverse().flat();
        const blob = new this.Blob(parts, {type});
        if (blob.size !== this.size) throw Error('No se guardaron todos los fragmentos.');
        return blob;
    }
}

// The feed is chronological. Newly arrived photos get the next open slots,
// then the display continues its interrupted pass through the older photos.
export class Playlist {
  photos = new Map();
  arrivals = [];
  remaining = [];
  shuffle = true;
  last = null;

  sync(feed) {
    const next = new Map(feed.map(photo => [photo.id, photo]));
    const added = [...next.keys()].filter(id => !this.photos.has(id));
    if (!this.photos.size && added.length) {
      this.arrivals = [added.pop()]; // Start on the most recent upload.
      this.remaining = this.order(added);
    } else {
      this.arrivals = this.arrivals.filter(id => next.has(id)).concat(added);
      this.remaining = this.remaining.filter(id => next.has(id));
    }
    this.photos = next;
  }

  setShuffle(value) {
    this.shuffle = value;
    this.remaining = this.order(this.remaining);
  }

  order(ids) {
    if (!this.shuffle) return ids.sort();
    for (let i = ids.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [ids[i], ids[j]] = [ids[j], ids[i]];
    }
    return ids;
  }

  next() {
    if (!this.photos.size) return null;
    if (!this.arrivals.length && !this.remaining.length) {
      this.remaining = this.order([...this.photos.keys()]);
      if (this.remaining.length > 1 && this.remaining[0] === this.last) {
        this.remaining.push(this.remaining.shift());
      }
    }
    this.last = this.arrivals.shift() ?? this.remaining.shift();
    return this.photos.get(this.last);
  }
}

import type { Entry } from "./paseoClient";
type Page = { items: Entry[]; cursor: unknown };
export class History {
  private start: Entry[] = [];
  private cursor: unknown;
  private reading = false;
  observe(e: Entry) {
    if (this.start.length < 3 && e.role !== "permission") this.start.push(e);
  }
  async older(fetch: (cursor?: unknown) => Promise<Page>) {
    if (this.reading || !this.start.length) return;
    this.reading = true;
    try {
      if (this.cursor === null) return { older: [], more: false };
      const anchors = this.start.map((e) => JSON.stringify(e));
      let cursor: unknown = this.cursor;
      let items: Entry[] = [];
      // The CLI live tail and first SDK page can straddle new events. Join
      // them by matching the original leading entries, then use SDK cursors.
      for (let n = 0; n < 12; n++) {
        const page = await fetch(cursor);
        if (
          page.cursor &&
          JSON.stringify(page.cursor) === JSON.stringify(cursor)
        )
          throw Error("Stale history cursor");
        cursor = page.cursor ?? null;
        items = page.items.concat(items);
        if (this.cursor === undefined) {
          const index = items.findIndex((_, i) =>
            anchors.every((a, j) => a === JSON.stringify(items[i + j])),
          );
          if (index < 0) {
            if (cursor) continue;
            throw Error("History changed");
          }
          items = items.slice(0, index);
        }
        if (items.length || !cursor) {
          this.cursor = cursor;
          return { older: items, more: !!cursor };
        }
      }
      throw Error("History changed");
    } finally {
      this.reading = false;
    }
  }
}

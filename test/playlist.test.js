import { test } from "node:test";
import assert from "node:assert/strict";
import { Playlist } from "../public/booth/playlist.js";

const feed = (...ids) => ids.map(id => ({ id }));

test("an empty display starts with the newest photo and handles a single photo", () => {
  const list = new Playlist();
  list.sync([]);
  assert.equal(list.next(), null);
  list.sync(feed("a"));
  assert.equal(list.next().id, "a");
  assert.equal(list.next().id, "a");
  list.sync([]);
  assert.equal(list.next(), null);
});

test("new arrivals take priority once, in order, then the rotation resumes", () => {
  const list = new Playlist();
  list.setShuffle(false);
  list.sync(feed("a", "b", "c"));
  assert.equal(list.next().id, "c");
  list.sync(feed("a", "b", "c", "d"));
  list.sync(feed("a", "b", "c", "d", "e"));
  assert.deepEqual(Array.from({ length: 4 }, () => list.next().id), ["d", "e", "a", "b"]);
});

test("shuffle visits each photo once per pass and avoids boundary repeats", () => {
  const list = new Playlist();
  const ids = ["a", "b", "c", "d"];
  list.sync(feed(...ids));
  let last;
  for (let pass = 0; pass < 25; pass++) {
    const cycle = ids.map(() => list.next().id);
    assert.notEqual(cycle[0], last);
    last = cycle.at(-1);
    assert.deepEqual(cycle.sort(), ids);
  }
});

test("a removed item drops out of both queues", () => {
  const list = new Playlist();
  list.sync(feed("a", "b", "c"));
  list.next();
  list.sync(feed("a", "b", "c", "d"));
  list.sync(feed("b", "c"));
  assert.equal(list.next().id, "b");
  assert.equal(list.next().id, "c");
});

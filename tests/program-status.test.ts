import assert from "node:assert/strict";
import { test } from "node:test";
import { programStatusClear, programStatusReport, programStatusSet } from "../src/program-status.ts";

const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64");
const tty = () => {
	const writes: string[] = [];
	return { isTTY: true, write: (chunk: string) => (writes.push(chunk), true), writes };
};

test("a report is OSC 7501 with the pairs in order, closed by ST", () => {
	assert.equal(
		programStatusReport({ state: "idle", id: "mox", app: "mox", title: "mox", msg: "·MOX· 10:30 x" }),
		`\x1b]7501;state=idle:id=mox:app=mox:title=${b64("mox")}:msg=${b64("·MOX· 10:30 x")}\x1b\\`,
	);
	assert.equal(programStatusReport({ state: "working" }), "\x1b]7501;state=working\x1b\\");
	assert.equal(programStatusReport({ state: "clear", id: "mox" }), "\x1b]7501;state=clear:id=mox\x1b\\");
});

test("an unknown state, a bad id or a bad app gives no report", () => {
	assert.equal(programStatusReport({ state: "sleeping" as never }), null);
	for (const id of ["", "a b", "a//b", "a:b", "a;b", "x".repeat(33), "a/b/c/d/e/f/g/h/i", `${"a".repeat(32)}/${"b".repeat(32)}/${"c".repeat(32)}/${"d".repeat(32)}/e`]) {
		assert.equal(programStatusReport({ state: "idle", id }), null, id);
	}
	assert.equal(programStatusReport({ state: "idle", app: "no good" }), null);
	assert.equal(programStatusReport({ state: "idle", app: "x".repeat(33) }), null);
	assert.equal(programStatusReport({ state: "idle", id: "a/b/c/d/e/f/g/h" })?.includes("id=a/b/c/d/e/f/g/h"), true);
});

test("control characters are dropped from title and msg; an empty text leaves the key out", () => {
	const r = programStatusReport({ state: "idle", title: "a\tb\nc\x1b\x7f\x85d", msg: "\n\t" });
	assert.equal(r, `\x1b]7501;state=idle:title=${b64("abcd")}\x1b\\`);
});

test("title is cut at 192 bytes and msg at 2048, on a character boundary", () => {
	const title = programStatusReport({ state: "idle", title: "é".repeat(200) })!;
	assert.equal(title, `\x1b]7501;state=idle:title=${b64("é".repeat(96))}\x1b\\`);
	const msg = programStatusReport({ state: "idle", msg: "a".repeat(3000) })!;
	assert.equal(msg, `\x1b]7501;state=idle:msg=${b64("a".repeat(2048))}\x1b\\`);
	assert.equal(programStatusReport({ state: "idle", msg: "€".repeat(1000) }), `\x1b]7501;state=idle:msg=${b64("€".repeat(682))}\x1b\\`);
});

test("the largest legal report fits in 4096 bytes", () => {
	const id = ["a".repeat(32), "b".repeat(32), "c".repeat(32), "d".repeat(29)].join("/");
	const full = programStatusReport({ state: "idle", id, app: "x".repeat(32), title: "t".repeat(192), msg: "m".repeat(2048) });
	assert.ok(full !== null && Buffer.byteLength(full) <= 4096);
	assert.equal(full.includes("msg=" + b64("m".repeat(2048))), true);
});

test("set and clear write exactly one report to a TTY", () => {
	const s = tty();
	assert.equal(programStatusSet({ state: "idle", id: "mox", app: "mox", title: "mox", msg: "x" }, s), true);
	assert.equal(programStatusClear("mox", s), true);
	assert.deepEqual(s.writes, [`\x1b]7501;state=idle:id=mox:app=mox:title=${b64("mox")}:msg=${b64("x")}\x1b\\`, "\x1b]7501;state=clear:id=mox\x1b\\"]);
});

test("nothing is written when the stream is not a TTY or the report is invalid", () => {
	const s = { isTTY: false, writes: [] as string[], write(c: string) { this.writes.push(c); } };
	assert.equal(programStatusSet({ state: "idle", id: "mox" }, s), false);
	assert.equal(programStatusClear("mox", s), false);
	assert.equal(programStatusSet({ state: "idle", id: "mox" }, { write: () => assert.fail("no isTTY") }), false);
	const t = tty();
	assert.equal(programStatusSet({ state: "idle", id: "bad id" }, t), false);
	assert.equal(programStatusClear("bad id", t), false);
	assert.deepEqual([s.writes, t.writes], [[], []]);
});

test("a stream that throws never throws out", () => {
	assert.equal(programStatusSet({ state: "idle" }, { isTTY: true, write: () => { throw new Error("EPIPE"); } }), false);
});

// The cue marker as OSC 7501 (src/wire.ts with src/program-status.ts): the only report pi-mox makes to the terminal.
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { test } from "node:test";
import { programStatusReport } from "../src/program-status.ts";
import { registerMox } from "../src/wire.ts";
import { at } from "./helpers.ts";

function setup(tty = true) {
	let t = at(8, 24);
	let handle = 0;
	const timers = new Map<number, { fireAt: number; fn: () => void }>();
	const commands = new Map<string, any>();
	const tools = new Map<string, any>();
	const events = new Map<string, (event: unknown, ctx: unknown) => unknown>();
	const osc: string[] = [];
	const pi = {
		registerCommand: (name: string, command: unknown) => void commands.set(name, command),
		registerTool: (tool: { name: string }) => void tools.set(tool.name, tool),
		registerMessageRenderer: () => {},
		on: (event: string, fn: (event: unknown, ctx: unknown) => unknown) => void events.set(event, fn),
		sendMessage: () => {},
	};
	registerMox(pi as never, {
		Text: class {} as never,
		now: () => t,
		timers: {
			setTimer: (fn, ms) => {
				timers.set(++handle, { fireAt: t + ms, fn });
				return handle;
			},
			clearTimer: (h) => void timers.delete(h as number),
		},
		status: { isTTY: tty, write: (chunk: string) => (osc.push(chunk), true) },
	});
	const ctx = { hasUI: true, ui: { notify: () => {}, setStatus: () => {} } };
	const advance = (ms: number) => {
		const end = t + ms;
		for (;;) {
			const due = [...timers.entries()].filter(([, x]) => x.fireAt <= end).sort((a, b) => a[1].fireAt - b[1].fireAt)[0];
			if (!due) break;
			timers.delete(due[0]);
			t = Math.max(t, due[1].fireAt);
			due[1].fn();
		}
		t = Math.max(t, end);
	};
	const flush = () => new Promise((resolve) => setImmediate(resolve));
	return { commands, tools, events, ctx, osc, timers, advance, flush };
}

const idle = (msg: string) => programStatusReport({ state: "idle", id: "mox", app: "mox", title: "mox", msg })!;
const CLEAR = "\x1b]7501;state=clear:id=mox\x1b\\";

test("OSC 7501: the next cue is an idle child record `mox` with the footer's marker text as msg; clearing it clears the record", async () => {
	const s = setup();
	await s.events.get("session_start")!({}, s.ctx);
	assert.deepEqual(s.osc, []);
	await s.commands.get("mox").handler("14:00 corre la suite", s.ctx);
	await s.commands.get("mox").handler("10:30 revisar\n  PR", s.ctx);
	assert.deepEqual(s.osc, [idle("·MOX· 14:00 corre la suite"), idle("·MOX· 10:30 revisar PR")]);
	assert.equal(s.osc[0], `\x1b]7501;state=idle:id=mox:app=mox:title=${Buffer.from("mox").toString("base64")}:msg=${Buffer.from("·MOX· 14:00 corre la suite").toString("base64")}\x1b\\`);
	await s.commands.get("mox").handler("cancel I", s.ctx);
	await s.commands.get("mox").handler("cancel II", s.ctx);
	assert.equal(s.osc.at(-1), CLEAR);
	assert.equal(s.osc.length, 3);
});

test("OSC 7501: session_shutdown clears the record", async () => {
	const s = setup();
	await s.events.get("session_start")!({}, s.ctx);
	await s.commands.get("mox").handler("10:30 x", s.ctx);
	await s.events.get("session_shutdown")!({}, s.ctx);
	assert.deepEqual(s.osc, [idle("·MOX· 10:30 x"), CLEAR]);
});

test("OSC 7501 writes nothing when the stream is not a TTY", async () => {
	const s = setup(false);
	await s.events.get("session_start")!({}, s.ctx);
	await s.commands.get("mox").handler("10:30 x", s.ctx);
	await s.events.get("session_shutdown")!({}, s.ctx);
	assert.deepEqual(s.osc, []);
});

test("in a Herdr pane and a herdr-app terminal, only OSC 7501 is written: no Herdr socket, no hc, no refresh timer", async () => {
	const root = mkdtempSync(join(tmpdir(), "pi-mox-only-7501-"));
	// A named pipe on Windows, where a socket cannot be a file.
	const socket = process.platform === "win32" ? `\\\\.\\pipe\\${basename(root)}` : join(root, "herdr.sock");
	let connections = 0;
	const server = createServer((conn) => (connections++, conn.end()));
	await new Promise<void>((resolve) => server.listen(socket, resolve));
	writeFileSync(join(root, "hc"), `#!/bin/sh\ntouch '${join(root, "ran")}'\n`);
	chmodSync(join(root, "hc"), 0o755);
	const saved = { ...process.env };
	Object.assign(process.env, { PATH: `${root}:${process.env.PATH}`, HERDR_ENV: "1", HERDR_PANE_ID: "p1", HERDR_SOCKET_PATH: socket, HC_TERMINAL_ID: "t1" });
	try {
		const s = setup();
		await s.events.get("session_start")!({}, s.ctx);
		await s.commands.get("mox").handler("10:30 x", s.ctx);
		assert.equal(s.timers.size, 1, "only the cue's own timer");
		s.advance(30_000);
		await s.events.get("session_shutdown")!({}, s.ctx);
		await new Promise((resolve) => setTimeout(resolve, 100));
		assert.deepEqual(s.osc, [idle("·MOX· 10:30 x"), CLEAR]);
		assert.equal(connections, 0);
		assert.equal(existsSync(join(root, "ran")), false);
	} finally {
		for (const name of Object.keys(process.env)) if (!(name in saved)) delete process.env[name];
		Object.assign(process.env, saved);
		await new Promise<void>((resolve) => server.close(() => resolve()));
	}
});

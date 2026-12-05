import assert from "node:assert/strict";
import { test } from "node:test";
import { createHerdrPublisher, herdrAppTerminal, herdrPane, herdrReport } from "../src/herdr.ts";
import { programStatusReport } from "../src/program-status.ts";
import { registerMox } from "../src/wire.ts";
import { at } from "./helpers.ts";

const H = 60 * 60_000;

test("herdrPane needs HERDR_ENV=1, a pane id and a socket; herdrAppTerminal needs HC_TERMINAL_ID", () => {
	assert.deepEqual(herdrPane({ HERDR_ENV: "1", HERDR_PANE_ID: "p1", HERDR_SOCKET_PATH: "/s" }), { pane: "p1", socket: "/s" });
	assert.equal(herdrPane({ HERDR_PANE_ID: "p1", HERDR_SOCKET_PATH: "/s" }), null);
	assert.equal(herdrPane({ HERDR_ENV: "1", HERDR_SOCKET_PATH: "/s" }), null);
	assert.deepEqual(herdrAppTerminal({ HC_TERMINAL_ID: " t9 " }), { terminal: "t9" });
	assert.equal(herdrAppTerminal({}), null);
});

test("herdrReport sets the $mox token with a TTL, and clears it without one", () => {
	assert.deepEqual(herdrReport("p1", "·MOX· 10:30 x"), {
		method: "pane.report_metadata",
		params: { pane_id: "p1", source: "pi-mox", tokens: { mox: "·MOX· 10:30 x" }, ttl_ms: 30_000 },
	});
	assert.deepEqual(herdrReport("p1", null), { method: "pane.report_metadata", params: { pane_id: "p1", source: "pi-mox", tokens: { mox: null } } });
});

test("the publisher reports changes, refreshes an unchanged value, and retries a failed report", async () => {
	let t = 0;
	const sent: (string | null)[] = [];
	let ok = true;
	const p = createHerdrPublisher({ send: async (v) => (sent.push(v), ok), now: () => t, refreshMs: 10_000 });
	p.update("a");
	await p.idle();
	p.update("a");
	await p.idle();
	assert.deepEqual(sent, ["a"]);
	t = 10_000;
	p.update("a");
	await p.idle();
	assert.deepEqual(sent, ["a", "a"]);
	ok = false;
	p.update(null);
	await p.idle();
	ok = true;
	p.update(null);
	await p.idle();
	assert.deepEqual(sent, ["a", "a", null, null]);
});

function setup(env: Record<string, string>, tty = true) {
	let t = at(8, 24);
	let handle = 0;
	const timers = new Map<number, { fireAt: number; fn: () => void }>();
	const commands = new Map<string, any>();
	const tools = new Map<string, any>();
	const events = new Map<string, (event: unknown, ctx: unknown) => unknown>();
	const pane: (string | null)[] = [];
	const app: (string | null)[] = [];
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
		env,
		status: { isTTY: tty, write: (chunk: string) => (osc.push(chunk), true) },
		herdrSend: { pane: async (v) => (pane.push(v), true), app: async (v) => (app.push(v), true) },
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
	return { commands, tools, events, ctx, pane, app, osc, timers, advance, flush };
}

const BOTH = { HERDR_ENV: "1", HERDR_PANE_ID: "p1", HERDR_SOCKET_PATH: "/s", HC_TERMINAL_ID: "t1" };

test("in Herdr the marker shows the next cue, plain: ·MOX· <time> <preview>, in the pane token and the app label", async () => {
	const s = setup(BOTH);
	await s.events.get("session_start")!({}, s.ctx);
	await s.commands.get("mox").handler("14:00 corre la suite", s.ctx);
	await s.flush();
	await s.commands.get("mox").handler("10:30 revisar\n  PR", s.ctx);
	await s.flush();
	assert.deepEqual(s.pane, ["·MOX· 14:00 corre la suite", "·MOX· 10:30 revisar PR"]);
	assert.deepEqual(s.app, ["·MOX· 14:00 corre la suite", "·MOX· 10:30 revisar PR"]);
	s.advance(2 * H + 6 * 60_000);
	await s.flush();
	assert.equal(s.pane.at(-1), "·MOX· 14:00 corre la suite");
	assert.equal(s.app.at(-1), "·MOX· 14:00 corre la suite");
	await s.commands.get("mox").handler("cancel I", s.ctx);
	await s.flush();
	assert.equal(s.pane.at(-1), null);
	assert.equal(s.app.at(-1), null);
});

test("a cue the agent scheduled is marked (agent) in the pane token and the app label", async () => {
	const s = setup(BOTH);
	await s.events.get("session_start")!({}, s.ctx);
	await s.tools.get("mox").execute("call-1", { action: "schedule", time: "10:30", message: "continúa con T3" }, undefined, undefined, s.ctx);
	await s.flush();
	assert.deepEqual(s.pane, ["·MOX· 10:30 continúa con T3 (agent)"]);
	assert.deepEqual(s.app, ["·MOX· 10:30 continúa con T3 (agent)"]);
});

test("the pane token is reported again every 10 seconds while a cue waits; the app label is not", async () => {
	const s = setup(BOTH);
	await s.events.get("session_start")!({}, s.ctx);
	await s.commands.get("mox").handler("10:30 x", s.ctx);
	await s.flush();
	s.advance(10_000);
	await s.flush();
	s.advance(10_000);
	await s.flush();
	assert.deepEqual(s.pane, ["·MOX· 10:30 x", "·MOX· 10:30 x", "·MOX· 10:30 x"]);
	assert.deepEqual(s.app, ["·MOX· 10:30 x"]);
});

test("session_shutdown clears the marker and leaves no timer", async () => {
	const s = setup(BOTH);
	await s.events.get("session_start")!({}, s.ctx);
	await s.commands.get("mox").handler("10:30 x", s.ctx);
	await s.flush();
	await s.events.get("session_shutdown")!({}, s.ctx);
	await s.flush();
	assert.equal(s.pane.at(-1), null);
	assert.equal(s.app.at(-1), null);
	assert.equal(s.timers.size, 0);
});

test("outside Herdr nothing is reported and no refresh timer is set", async () => {
	const s = setup({});
	await s.events.get("session_start")!({}, s.ctx);
	await s.commands.get("mox").handler("10:30 x", s.ctx);
	await s.flush();
	assert.deepEqual(s.pane, []);
	assert.deepEqual(s.app, []);
	assert.equal(s.timers.size, 1);
});

const idle = (msg: string) => programStatusReport({ state: "idle", id: "mox", app: "mox", title: "mox", msg })!;
const CLEAR = "\x1b]7501;state=clear:id=mox\x1b\\";

test("OSC 7501: the next cue is an idle child record `mox` with the Herdr label as msg; clearing it clears the record", async () => {
	const s = setup({});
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
	const s = setup({});
	await s.events.get("session_start")!({}, s.ctx);
	await s.commands.get("mox").handler("10:30 x", s.ctx);
	await s.events.get("session_shutdown")!({}, s.ctx);
	assert.deepEqual(s.osc, [idle("·MOX· 10:30 x"), CLEAR]);
});

test("OSC 7501 is not emitted again on Herdr refresh ticks, and is not tied to Herdr", async () => {
	const s = setup(BOTH);
	await s.events.get("session_start")!({}, s.ctx);
	await s.commands.get("mox").handler("10:30 x", s.ctx);
	await s.flush();
	for (let i = 0; i < 3; i++) {
		s.advance(10_000);
		await s.flush();
	}
	assert.equal(s.pane.length, 4);
	assert.deepEqual(s.osc, [idle("·MOX· 10:30 x")]);
	const o = setup({});
	await o.commands.get("mox").handler("10:30 x", o.ctx);
	assert.equal(o.osc.length, 1);
});

test("OSC 7501 writes nothing when the stream is not a TTY, and Herdr is reported as before", async () => {
	const s = setup(BOTH, false);
	await s.events.get("session_start")!({}, s.ctx);
	await s.commands.get("mox").handler("10:30 x", s.ctx);
	await s.events.get("session_shutdown")!({}, s.ctx);
	await s.flush();
	assert.deepEqual(s.osc, []);
	assert.deepEqual(s.pane, ["·MOX· 10:30 x", null]);
	assert.deepEqual(s.app, ["·MOX· 10:30 x", null]);
});

// Program Status Protocol (OSC 7501, draft rev 0.4, https://www.superlogical.com/rex/docs/build/program-status):
// tells the terminal what a program is doing. Terminal-agnostic: unknown OSCs are ignored, so no detection is needed.
export type ProgramState = "idle" | "working" | "done" | "blocked" | "error" | "clear";
export type ProgramStatus = { state: ProgramState; id?: string; app?: string; title?: string; msg?: string };
export type StatusStream = { isTTY?: boolean; write(chunk: string): unknown };

const STATES = new Set<string>(["idle", "working", "done", "blocked", "error", "clear"]);
const SEGMENT = /^[A-Za-z0-9_.+-]{1,32}$/;
const MAX_MSG = 2048;
const MAX_TITLE = 192;
const MAX_REPORT = 4096;
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/g;

function validId(id: string): boolean {
	const segments = id.split("/");
	return Buffer.byteLength(id) <= 128 && segments.length <= 8 && segments.every((segment) => SEGMENT.test(segment));
}

/** Base64 of the text without control characters, cut to `max` bytes on a character boundary. */
function text(value: string, max: number): string {
	let out = "";
	let bytes = 0;
	for (const ch of value.replace(CONTROL, "")) {
		bytes += Buffer.byteLength(ch);
		if (bytes > max) break;
		out += ch;
	}
	return Buffer.from(out, "utf8").toString("base64");
}

/** The OSC 7501 report for a status, or null when the state, id or app is invalid or the report is too long. */
export function programStatusReport({ state, id, app, title, msg }: ProgramStatus): string | null {
	if (!STATES.has(state)) return null;
	if (id !== undefined && !validId(id)) return null;
	if (app !== undefined && !SEGMENT.test(app)) return null;
	const pairs = [`state=${state}`];
	if (id !== undefined) pairs.push(`id=${id}`);
	if (app !== undefined) pairs.push(`app=${app}`);
	const t = title === undefined ? "" : text(title, MAX_TITLE);
	if (t) pairs.push(`title=${t}`);
	const m = msg === undefined ? "" : text(msg, MAX_MSG);
	if (m) pairs.push(`msg=${m}`);
	const report = `\x1b]7501;${pairs.join(":")}\x1b\\`;
	return Buffer.byteLength(report) <= MAX_REPORT ? report : null;
}

/** One write, only to a TTY; never throws. */
function emit(report: string | null, stream: StatusStream): boolean {
	if (report === null || !stream.isTTY) return false;
	try {
		stream.write(report);
		return true;
	} catch {
		return false;
	}
}

/** Sets a record; true when the report was written. */
export function programStatusSet(status: ProgramStatus, stream: StatusStream = process.stdout): boolean {
	return emit(programStatusReport(status), stream);
}

/** Clears the record `id` and every record beneath it. */
export function programStatusClear(id: string, stream: StatusStream = process.stdout): boolean {
	return emit(programStatusReport({ state: "clear", id }), stream);
}

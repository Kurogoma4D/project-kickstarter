import { spawn, spawnSync } from 'node:child_process';
import readline from 'node:readline';

/** Runs a command to completion and returns its status and output. */
export function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, ...opts });
  if (r.error) return { status: 127, stdout: '', stderr: String(r.error.message) };
  return { status: r.status ?? 1, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
}

/**
 * A long-running process that speaks the conformance protocol: one JSON request per line on
 * stdin and one JSON response per line on stdout, answered in order.
 */
export class JsonLinesClient {
  constructor(argv, opts = {}) {
    this.argv = argv;
    this.child = spawn(argv[0], argv.slice(1), { stdio: ['pipe', 'pipe', 'pipe'], ...opts });
    this.pending = [];
    this.stderr = '';
    this.exited = null;
    this.child.stderr.on('data', (d) => {
      this.stderr = (this.stderr + d.toString()).slice(-8000);
    });
    this.child.on('exit', (code) => {
      this.exited = code ?? 1;
      for (const p of this.pending.splice(0)) {
        p.reject(new Error(`${argv.join(' ')} exited with ${this.exited}: ${this.stderr.trim()}`));
      }
    });
    this.child.on('error', (e) => {
      this.exited = 127;
      for (const p of this.pending.splice(0)) p.reject(e);
    });
    readline.createInterface({ input: this.child.stdout }).on('line', (line) => {
      const p = this.pending.shift();
      if (!p) return;
      try {
        p.resolve(JSON.parse(line));
      } catch {
        p.reject(new Error(`${argv.join(' ')} answered with invalid JSON: ${line.slice(0, 200)}`));
      }
    });
  }

  request(obj) {
    if (this.exited !== null) {
      return Promise.reject(new Error(`${this.argv.join(' ')} is not running: ${this.stderr.trim()}`));
    }
    return new Promise((resolve, reject) => {
      this.pending.push({ resolve, reject });
      this.child.stdin.write(JSON.stringify(obj) + '\n');
    });
  }

  close() {
    if (this.exited === null) this.child.stdin.end();
  }
}

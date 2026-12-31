// Local process-group supervisor. The parent owns the lease and the IPC channel.
// Loss of the parent or its lease heartbeat stops the entire execution group.
import { spawn } from 'node:child_process';

let child;
let deadline = 0;
let stopping = false;
let finished = false;
let timer;

function stop() {
  if (stopping || finished) return;
  stopping = true;
  clearInterval(timer);
  try { process.kill(-process.pid, 'SIGTERM'); } catch { /* group already gone */ }
  setTimeout(() => {
    try { process.kill(-process.pid, 'SIGKILL'); } catch { process.exit(1); }
  }, 750);
}

process.on('SIGTERM', stop);
process.on('SIGINT', stop);
process.on('disconnect', stop);
process.on('message', message => {
  if (!message || typeof message !== 'object' || stopping) return;
  if (message.type === 'renew' && child && Number.isSafeInteger(message.deadline) && message.deadline > deadline) {
    deadline = message.deadline;
    return;
  }
  if (message.type !== 'start' || child || typeof message.executable !== 'string' ||
      !Array.isArray(message.args) || message.args.some(value => typeof value !== 'string') ||
      !Number.isSafeInteger(message.deadline) || message.deadline <= Date.now() + 1000) {
    stop();
    return;
  }
  deadline = message.deadline;
  timer = setInterval(() => { if (Date.now() >= deadline - 1000) stop(); }, 100);
  try {
    child = spawn(message.executable, message.args, {cwd: process.cwd(), env: process.env, stdio: ['pipe','pipe','pipe'], shell: false});
    process.stdin.pipe(child.stdin);
    child.stdin.on('error', () => {});
    child.stdout.pipe(process.stdout);
    child.stderr.pipe(process.stderr);
    child.once('error', () => {
      finished = true;
      clearInterval(timer);
      process.stderr.write('Codex process could not be started.\n');
      process.exitCode = 127;
      if (process.connected) process.disconnect();
    });
    child.once('close', (code, signal) => {
      if (stopping) return;
      finished = true;
      clearInterval(timer);
      process.exitCode = code ?? (signal ? 1 : 127);
      if (process.connected) process.disconnect();
    });
  } catch {
    finished = true;
    clearInterval(timer);
    process.exitCode = 127;
    if (process.connected) process.disconnect();
  }
});

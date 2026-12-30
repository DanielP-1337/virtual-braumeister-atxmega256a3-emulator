import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline';

const root = fileURLToPath(new URL('../../',import.meta.url));
export async function start(t) {
  const probe = createServer().listen(0,'127.0.0.1');
  await once(probe,'listening');
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  return launch(t,port);
}

async function launch(t,port) {
  const child = spawn(process.env.PYTHON || 'python',['scripts/knx/server.py','--port',String(port)],
    {cwd:root,stdio:['ignore','pipe','inherit']});
  t.after(() => { child.kill('SIGKILL'); });
  async function restart() {
    const stopped = once(child,'exit');
    child.kill('SIGKILL');
    await stopped;
    return launch(t,port);
  }
  const lines = createInterface({input:child.stdout});
  const [line] = await once(lines,'line',{signal:AbortSignal.timeout(6000)});
  const token = line.split(' ').at(-1);
  const url = 'http://127.0.0.1:'+port;
  for (let attempt=0; attempt<50; attempt++) {
    try { if ((await fetch(url)).ok) return {url,token,restart}; } catch {}
    await new Promise(resolve => setTimeout(resolve,30));
  }
  throw Error('Server did not start');
}

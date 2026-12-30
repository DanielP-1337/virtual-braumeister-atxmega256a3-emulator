import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline';

const root = fileURLToPath(new URL('../../',import.meta.url));
export async function start(t, serverProgram) {
  const probe = createServer().listen(0,'127.0.0.1');
  await once(probe,'listening');
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  return launch(t,port,serverProgram);
}

async function launch(t,port,serverProgram) {
  const args = serverProgram ? ['-I','-B','-u','-','127.0.0.1',String(port)]
    : ['scripts/knx/server.py','--port',String(port)];
  const child = spawn(process.env.PYTHON || 'python',args,
    {cwd:root,stdio:[serverProgram ? 'pipe' : 'ignore','pipe','inherit']});
  if (serverProgram) child.stdin.end(serverProgram);
  t.after(() => { child.kill('SIGKILL'); });
  async function restart() {
    const stopped = once(child,'exit');
    child.kill('SIGKILL');
    await stopped;
    return launch(t,port,serverProgram);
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

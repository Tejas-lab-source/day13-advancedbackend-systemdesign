// Stops and starts the REAL containers, through Docker's own local API.
// Docker gives full control of the machine to anyone who can use this socket,
// so this belongs in a demo on your laptop and never on a public server.
import { request } from 'node:http';

export interface Container {
  id: string;
  name: string; // the service name, for example "payment"
  state: string; // "running", "exited", ...
  statusText: string; // for example "Exited (137) 3 seconds ago"
}

function callDocker(method: string, path: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const req = request({ socketPath: '/var/run/docker.sock', method, path }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => (body += chunk));
      res.on('end', () => {
        // 304 means "already in that state", which is fine.
        if ((res.statusCode ?? 500) < 400) resolve(body);
        else reject(new Error(`Docker answered ${res.statusCode}: ${body}`));
      });
    });
    req.on('error', reject);
    req.end();
  });
}

/**
 * Finds services by label. So a new service shows up here by itself,
 * and the dashboard has no list of service names to edit.
 */
export async function listContainers(project: string): Promise<Container[]> {
  const filters = JSON.stringify({ label: ['demo.service', `com.docker.compose.project=${project}`] });
  const body = await callDocker('GET', `/containers/json?all=1&filters=${encodeURIComponent(filters)}`);
  const containers = JSON.parse(body) as { Id: string; State: string; Status: string; Labels: Record<string, string> }[];
  return containers
    .sort((a, b) => Number(a.Labels['demo.order']) - Number(b.Labels['demo.order']))
    .map((c) => ({
      id: c.Id,
      name: c.Labels['com.docker.compose.service'] ?? '',
      state: c.State,
      statusText: c.Status,
    }));
}

export async function switchContainer(project: string, name: string, action: 'start' | 'stop') {
  const container = (await listContainers(project)).find((c) => c.name === name);
  if (!container) throw new Error(`no service called ${name}`);
  await callDocker('POST', `/containers/${container.id}/${action}${action === 'stop' ? '?t=10' : ''}`);
}

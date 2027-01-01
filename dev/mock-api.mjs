// A stand-in for the MedicBot API, to work on the page without the bot: `npm run mock`, and `npm run dev:mock` next to it.
// Everything is made up and forgotten when it stops. Options: --busy (others play sounds all the time), --guest (may not add
// sounds), --slow (every answer takes a second), --logged-out,
// --alone (no common server).
import { createServer } from 'node:http';

const port = Number(process.env.MOCK_PORT ?? 4010);
const has = option => process.argv.includes(`--${option}`);
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

const starts = ['abi', 'yok', 'hadi', 'bir dakika', 'kaptan', 'ulan', 'the', 'my', 'alo', 'şimdi', 'ne', 'çok', 'ışık', 'İzmir', 'wait', 'no', 'just'];
const middles = ['ne yaptın', 'olmaz ki', 'gidelim artık', 'bana bak', 'chicken', 'big drum', 'güzel kardeşim', 'çay var mı', 'run away', 'zurna', 'düğün'];
const ends = ['', '', '', 'ya', 'lan', 'remix', 'full', '2', '3', 'dedi ve gitti', 'please stop right now', 'diye bağırdı bütün mahalle duydu herkes sustu'];
const tags = ['karadeniz', 'old films', 'games', 'çay ocağı', 'office', 'football', 'songs', 'maç', 'radyo', 'f1'];
let random = 7;
const next = n => (random = (random * 48271) % 2147483647) % n;
const tracks = new Map();
for (let i = 0; tracks.size < 1500; i++) {
  const name = `${starts[next(starts.length)]} ${middles[next(middles.length)]} ${ends[next(ends.length)]}`.toLocaleLowerCase('tr').trim();
  const taken = [...tracks.values()].some(t => t.name === name);
  const id = (0x65000000 + i).toString(16) + '0000000000000000';
  tracks.set(id, {
    id, name: taken ? `${name} ${i}` : name, aliases: i % 90 ? [] : ['another name'], tags: next(2) ? [] : [tags[Math.min(next(10), next(10))]],
    isFavorite: next(14) === 0, canEdit: next(4) === 0, canDelete: next(4) === 0, isGlobal: next(2) === 0, seconds: 0.4 + next(40) / 10,
  });
}
const shares = new Map();
const recents = [...tracks.keys()].slice(40, 75);
const files = new Map();
let balance = 48210;
let added = 0;

function tone(track) {
  const rate = 22050;
  const count = Math.floor(rate * track.seconds);
  const wav = Buffer.alloc(44 + count * 2);
  wav.write('RIFF', 0); wav.writeUInt32LE(36 + count * 2, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22); wav.writeUInt32LE(rate, 24); wav.writeUInt32LE(rate * 2, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34);
  wav.write('data', 36); wav.writeUInt32LE(count * 2, 40);
  const pitch = 180 + (parseInt(track.id.slice(4, 8), 16) % 400);
  for (let i = 0; i < count; i++) {
    const beat = Math.exp(-((i / rate) % 0.35) * 9);
    wav.writeInt16LE(Math.round(Math.sin((i / rate) * pitch * 2 * Math.PI) * beat * 9000), 44 + i * 2);
  }
  return wav;
}

// SignalR over long polling, just enough for the live updates.
const polls = new Map();
const broadcast = (target, ...args) => {
  for (const poll of polls.values()) {
    poll.queue.push(JSON.stringify({ type: 1, target, arguments: args }) + '\x1e');
    poll.flush?.();
  }
};
if (has('busy')) setInterval(() => broadcast('ReceiveRecentPlay', [...tracks.keys()][next(1500)]), 3000);

const person = {
  id: '1', name: 'Test Person', avatarUrl: null, canAdd: !has('guest'), isOwner: !has('guest'),
  guilds: has('alone') ? [] : [{ id: '100', name: 'Mahalle', iconUrl: null, isInVoice: true }, { id: '200', name: 'Oyun gecesi', iconUrl: null, isInVoice: false }],
};
const dto = ({ seconds, ...track }) => track;
const stored = text => text.toLocaleLowerCase('tr').trim();

async function answer(request, url, body) {
  const { pathname: path, searchParams: query } = url;
  const route = `${request.method} ${path}`;
  const id = path.split('/')[2];
  const form = async () => new Response(body, { headers: { 'content-type': request.headers['content-type'] } }).formData();
  const nameTaken = (name, except) => [...tracks.values()].some(t => t.id !== except && t.name === name);
  const sound = track => {
    const file = files.get(track.id);
    return [200, file?.data ?? tone(track), {
      'content-type': file?.type ?? 'audio/wav',
      ...(query.has('download') && { 'content-disposition': `attachment; filename="sound.wav"; filename*=UTF-8''${encodeURIComponent(track.name)}.wav` }),
    }];
  };

  if (path.startsWith('/PlaybackHub')) return hub(request, path, query, body);
  if (has('logged-out') && !path.startsWith('/s/')) return [401, ''];
  if (route === 'GET /User/@me') return [200, person];
  if (route === 'GET /User/@me/Balance') return [200, balance += 1];
  if (route === 'GET /User/@me/Shares') return [200, [...shares.values()].reverse()];
  if (path.startsWith('/User/@me/Favorites/')) {
    tracks.get(path.split('/')[4]).isFavorite = request.method === 'POST';
    return [200, ''];
  }
  if (route === 'GET /Audio') return [200, [...tracks.values()].map(dto)];
  if (route === 'GET /Audio/Recents') return [200, recents.flatMap((r, i) => tracks.has(r) ? { audioTrackDto: dto(tracks.get(r)), order: 1000 - i } : [])];
  if (route === 'GET /Audio/Frequent') return [200, [...tracks.values()].slice(100, 124).map(dto)];
  if (path.startsWith('/Audio/Play/')) {
    const track = tracks.get(query.get('audioNameOrId'));
    if (!track) return [404, 'No track was found.'];
    if (track.name.startsWith('yok')) return [403, 'You do not have enough points for this sound.'];
    balance -= 120;
    setTimeout(() => broadcast('ReceiveRecentPlay', track.id), 150);
    return [200, 120];
  }
  if (route === 'POST /Audio') {
    const data = await form();
    const file = data.get('file');
    const name = stored(data.get('name'));
    await wait(400);
    if (nameTaken(name)) return [409, `A sound with the name "${name}" already exists.`];
    if (name.includes('bozuk')) return [415, 'This file is not a sound, or its format is not supported.'];
    const track = {
      id: (Date.now() * 1000 + added++).toString(16).padStart(24, '0'), name, aliases: data.getAll('aliases').map(stored), tags: data.getAll('tags').map(stored),
      isFavorite: false, canEdit: true, canDelete: true, seconds: 1,
    };
    tracks.set(track.id, track);
    files.set(track.id, { data: Buffer.from(await file.arrayBuffer()), type: file.type || 'application/octet-stream' });
    console.log(`added "${name}" (${file.name}, ${file.type}, ${file.size} bytes) aliases=${track.aliases} tags=${track.tags}`);
    broadcast('ReceiveTracksChanged');
    return [201, dto(track)];
  }
  if (path.startsWith('/Share/') && request.method === 'DELETE') return shares.delete(id) ? [204, ''] : [404, 'This link does not exist.'];
  if (path.startsWith('/s/')) {
    const shared = shares.get(id);
    const track = shared && tracks.get(shared.trackId);
    if (!track) return [404, 'This link does not work any more.'];
    return path.endsWith('/audio') ? sound(track) : [200, `<h1>${track.name}</h1><audio controls src="${id}/audio"></audio>`, { 'content-type': 'text/html' }];
  }

  const track = tracks.get(id);
  if (!track) return [404, 'No track was found.'];
  if (path.endsWith('/Share')) {
    const code = [...shares.values()].find(s => s.trackId === id)?.code ?? `k7Xp${shares.size.toString(36).padStart(4, 'a')}`;
    const share = { code, url: `http://127.0.0.1:3100/s/${code}`, trackId: id, trackName: track.name, createdAt: new Date().toISOString() };
    shares.set(code, share);
    return [200, share];
  }
  if (path.endsWith('/Details')) {
    const data = await form();
    const name = stored(data.get('name'));
    if (nameTaken(name, id)) return [409, `A sound with the name "${name}" already exists.`];
    Object.assign(track, { name, aliases: data.getAll('aliases').map(stored), tags: data.getAll('tags').map(stored), ...(data.has('isGlobal') && { isGlobal: data.get('isGlobal') === 'true' }) });
    broadcast('ReceiveTracksChanged');
    return [200, dto(track)];
  }
  if (request.method === 'DELETE') {
    tracks.delete(id);
    broadcast('ReceiveTracksChanged');
    return [204, ''];
  }
  return sound(track);
}

async function hub(request, path, query, body) {
  if (path.endsWith('/negotiate')) {
    const token = Math.random().toString(36).slice(2);
    return [200, { connectionId: token, connectionToken: token, negotiateVersion: 1, availableTransports: [{ transport: 'LongPolling', transferFormats: ['Text'] }] }];
  }
  const token = query.get('id');
  if (!polls.has(token)) polls.set(token, { queue: [] });
  const poll = polls.get(token);
  if (request.method === 'DELETE') { polls.delete(token); return [202, '']; }
  if (request.method === 'POST') {
    if (body.toString().includes('"protocol"')) { poll.queue.push('{}\x1e'); poll.flush?.(); }
    return [200, ''];
  }
  if (!poll.started) { poll.started = true; return [200, '']; }
  if (poll.queue.length === 0) await new Promise(resolve => { poll.flush = resolve; setTimeout(resolve, 20000); });
  return [200, poll.queue.splice(0).join('') || '{"type":6}\x1e'];
}

createServer(async (request, response) => {
  const url = new URL(request.url, 'http://mock');
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  if (has('slow') && !url.pathname.startsWith('/PlaybackHub')) await wait(1000);
  let [status, content, headers = {}] = await answer(request, url, Buffer.concat(chunks)).catch(error => [500, String(error?.stack)]);
  if (typeof content === 'object' && !Buffer.isBuffer(content) || typeof content === 'number') {
    content = JSON.stringify(content);
    headers = { 'content-type': 'application/json', ...headers };
  }
  const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.range ?? '');
  if (Buffer.isBuffer(content) && range) {
    const start = Number(range[1]);
    const end = range[2] ? Math.min(Number(range[2]), content.length - 1) : content.length - 1;
    headers = { ...headers, 'content-range': `bytes ${start}-${end}/${content.length}` };
    status = 206;
    content = content.subarray(start, end + 1);
  }
  response.writeHead(status, { 'accept-ranges': 'bytes', ...headers });
  response.end(status === 204 ? undefined : content);
}).listen(port, '127.0.0.1', () => console.log(`Mock API on http://127.0.0.1:${port}`));

// Stand-in for Yuvomi's /api.js with invented data. For the local test page only, never installed.
// Tests can use window.__writes, __gets, __deny, __off, __lock, __db and __notes.
window.__longnote = new URLSearchParams(location.search).has('long') ? '\n'+Array.from({length:25},(_,i)=>'Line '+(i+1)).join('\n') : '';
const d = new Date(); const pad = n => String(n).padStart(2,'0');
const k = (o=0) => { const x = new Date(d); x.setDate(x.getDate()+o); return `${x.getFullYear()}-${pad(x.getMonth()+1)}-${pad(x.getDate())}`; };
const U = { 1:{id:1,display_name:'Anna',color:'#2563EB'}, 2:{id:2,display_name:'Ben',color:'#A21CAF'}, 3:{id:3,display_name:'Cleo',color:'#F59E0B'}, 4:{id:4,display_name:'Dora',color:'#15803D'}, 99:{id:99,display_name:'Tablet',color:'#EC4899'} };
// Anna and Cleo have a profile picture (drawn here), the others none. ?pictures=broken: pictures no browser can read
const portrait = (sky, skin, hair) => { const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
  const disc = (color, x, y, r, r2 = r) => { g.fillStyle = color; g.beginPath(); g.ellipse(x, y, r, r2, 0, 0, 7); g.fill(); };
  g.fillStyle = sky; g.fillRect(0, 0, 256, 256); disc(hair, 128, 112, 78, 84); disc(hair, 128, 256, 104, 62); disc(skin, 128, 128, 56, 64); disc('#1C1917', 108, 122, 7); disc('#1C1917', 148, 122, 7);
  g.strokeStyle = '#1C1917'; g.lineWidth = 6; g.beginPath(); g.arc(128, 142, 22, .3, 2.84); g.stroke(); return c.toDataURL('image/png'); };
const broken = new URLSearchParams(location.search).get('pictures') === 'broken';
const PICS = { 1: portrait('#BFDBFE', '#F2C9A5', '#7C2D12'), 3: portrait('#FDE68A', '#B77B52', '#292524') };
const users = Object.values(U).map(u => ({ id:u.id, display_name:u.display_name, avatar_color:u.color, avatar_data: PICS[u.id] ? (broken ? 'data:image/png;base64,AAAA' : PICS[u.id]) : null }));
const au = (...ids) => ids.map(i => U[i]);
const db = {
  events: [ { id:50, title:'School holidays', start_datetime:k(-1), end_datetime:k(8), all_day:0, assigned_users:[] },
    { id:1, title:'Lantern walk', start_datetime:`${k()}T09:30`, end_datetime:`${k()}T10:30`, all_day:0, location:'Village square', description:'Meet at the fire station.\nDress warmly, bring lanterns.\nTakes about 90 minutes.'+window.__longnote, has_reminder:1, assigned_users:au(1,3) },
    { id:2, title:'Farmers’ market', start_datetime:`${k()}T11:00`, end_datetime:`${k()}T12:00`, all_day:0, assigned_users:[] },
    { id:3, title:'Coffee with Grandma', start_datetime:`${k()}T15:00`, end_datetime:`${k()}T17:00`, all_day:0, assigned_users:au(1,2) },
    { id:4, title:'Choir evening', start_datetime:`${k()}T19:30`, end_datetime:`${k()}T23:00`, all_day:0, assigned_users:au(1) },
    { id:5, title:'Bank holiday', start_datetime:k(1), end_datetime:k(1), all_day:1, assigned_users:[] },
    { id:6, title:'Brunch, then the zoo', start_datetime:`${k(1)}T10:30`, end_datetime:`${k(1)}T12:30`, all_day:0, recurrence_rule:'FREQ=WEEKLY;INTERVAL=1', is_recurring_instance:1, assigned_users:au(3,4,2,1) },
    { id:7, title:'Swimming', start_datetime:`${k(1)}T16:00`, end_datetime:`${k(1)}T17:00`, all_day:0, assigned_users:au(2) },
    { id:8, title:'Birthday Aunt Rosa', start_datetime:k(1), end_datetime:k(1), all_day:1, birthday_name:'Aunt Rosa', assigned_users:[] },
  ],
  tasks: [
    { id:11, title:'Fix the bike light', status:'open', due_date:k(-2), assigned_users:au(1) },
    { id:12, title:'Wrap the presents', status:'open', due_date:k(), assigned_users:au(2) },
    { id:13, title:'Empty the dishwasher', status:'open', due_date:k(), assigned_users:au(1,2) },
    { id:14, title:'Tidy up the toys', status:'in_progress', due_date:k(), due_time:'18:00:00', assigned_users:au(3) },
    { id:15, title:'Return library books', status:'open', due_date:k(2), assigned_users:au(1) },
    { id:16, title:'Take out the glass', status:'open', due_date:k(4), assigned_users:[] },
    { id:17, title:'Service the boiler', status:'open', due_date:k(30), assigned_users:au(1) },
    { id:18, title:'Already done', status:'done', due_date:k(), assigned_users:au(1) },
    { id:19, title:'Print photos', status:'open', due_date:null, assigned_users:au(2) },
  ],
  items: ['Milk','Bread','Apples','Oats','Coffee','Butter','Cheese'].map((n,i) => ({ id:100+i, list_id:7, name:n, quantity: n==='Apples'?'1 kg':null, is_checked:0 })),
};
// Shopping: what was added before, newest first
const HISTORY = [['Milk','Dairy','2 l'],['Mustard','Pantry',null],['Muesli','Pantry',null],['Mushrooms','Vegetables','250 g'],['Mozzarella','Dairy',null],['Mineral water','Drinks','1 crate'],['Melon','Fruit',null],['Marmalade','Gone',null]].map(([name, category, quantity]) => ({ name, category, quantity }));
window.__writes = []; window.__gets = [];
// Notes survive a reload, as they do on the server
const N = { get: () => JSON.parse(localStorage.getItem('mock.notes') || '[]'), set: (v) => localStorage.setItem('mock.notes', JSON.stringify(v)) };
const deny = (p) => { if ((window.__deny || []).some((x) => p.startsWith(x))) throw Object.assign(new Error('forbidden'), { status: 403 }); if (window.__off) throw Object.assign(new Error('offline'), {}); };
const expand = (p) => { const u = new URL('http://x' + p), f = u.searchParams.get('from'), t = u.searchParams.get('to'), out = []; const step = { DAILY: [0,1], WEEKLY: [0,7], MONTHLY: [1,0], YEARLY: [12,0] };
  for (const e of db.events) { const m = /FREQ=(\w+)/.exec(e.recurrence_rule || ''); if (!m || e.id < 500) { out.push(e); continue; }
    const s = e.start_datetime, b = new Date(s.slice(0,10)+'T12:00'); for (let i = 0; i < 500; i++) { const x = new Date(b); x.setMonth(x.getMonth()+step[m[1]][0]*i); x.setDate(x.getDate()+step[m[1]][1]*i); const key = `${x.getFullYear()}-${pad(x.getMonth()+1)}-${pad(x.getDate())}`; if (key > t) break; if (key >= f) out.push({ ...e, start_datetime: key + s.slice(10), end_datetime: key + String(e.end_datetime||s).slice(10), series_id: e.id }); } } return out; };
const delay = (v) => new Promise(r => setTimeout(() => r(v), window.__delay || 30));
export const api = {
  get: async (p) => {
    const path = p.split('?')[0]; deny(path);
    if (path === '/notes') { window.__gets.push(p); return delay({ data: N.get() }); }
    if (/^\/calendar\/\d+$/.test(path)) { window.__gets.push(p); const e = db.events.find((x) => x.id == path.split('/')[2]); if (e) return delay({ data: e }); throw Object.assign(new Error('nf'), { status: 404 }); }
    if (path === '/auth/me') return delay({ user: U[99] });
    if (path === '/dashboard') return delay({ users,
      birthdays:[ { name:'Aunt Rosa', next_age:64, days_until:1, next_date:k(1), year_unknown:0, kind:'birthday' }, { name:'Max', next_age:4, days_until:3, next_date:k(3), year_unknown:0, kind:'birthday' }, { name:'Uncle Fred', next_age:70, days_until:9, next_date:k(9), year_unknown:0, kind:'birthday' } ],
      wastePickups:[ { date_key:k(2), type_name:'Packaging', type_color:'#EAB308' }, { date_key:k(10), type_name:'Organic', type_color:'#92400E' }, { date_key:k(14), type_name:'General', type_color:'#57534E' }, { date_key:k(-1), type_name:'Old', type_color:'#000' } ] });
    window.__gets = window.__gets || []; window.__gets.push(p);
    if (path === '/waste/occurrences') return delay({ data:[ {date_key:k(0),type_name:'Packaging',type_color:'#EAB308'},{date_key:k(2),type_name:'Garden',type_color:'#22C55E'},{date_key:k(6),type_name:'Organic',type_color:'#A16207'},{date_key:k(8),type_name:'Paper',type_color:'#3B82F6'} ] });
    if (path === '/birthdays') { const b=(o,y)=>`${y}-${k(o).slice(5)}`; return delay({ data: window.__bd || [
      {name:'Aunt Rosa',birth_date:b(1,1962),year_unknown:0},{name:'Max',birth_date:b(3,2022),year_unknown:0},{name:'Uncle Fred',birth_date:b(9,1956),year_unknown:0},
      {name:'Grandma Elsie',birth_date:b(-1,1950),year_unknown:0},{name:'Mark',birth_date:b(4,2000),year_unknown:1},{name:'Tim',birth_date:b(7,2000),year_unknown:1},{name:'Two days ago',birth_date:b(-2,1990),year_unknown:0} ] }); }
    if (path === '/calendar') return delay({ data: expand(p) });
    if (path === '/tasks') return delay({ data: db.tasks });
    if (path === '/weather' && window.__noWeather) return delay({ data: null, reason: 'not_configured' });
    if (path === '/weather') return delay({ data: { current:{temp:3.2,icon:'cloud',desc:'wmo.3'}, today:{date:k(),temp_min:1,temp_max:5,icon:'cloud'}, forecast:[{date:k(),temp_min:1,temp_max:5,icon:'cloud'},{date:k(1),temp_min:2,temp_max:6,icon:'cloud-sun',desc:'wmo.2'},{date:k(2),temp_min:0,temp_max:4,icon:'cloud-rain',desc:'wmo.61'},{date:k(3),temp_min:-1,temp_max:3,icon:'cloud-snow',desc:'wmo.71'},{date:k(4),temp_min:1,temp_max:5,icon:'sun',desc:'wmo.0'}] } });
    if (path === '/shopping' && window.__noLists) return delay({ data: [] });
    if (path === '/shopping') return delay({ data:[{ id:7, name:'Groceries', accepts_new_items:1 }, ...(new URLSearchParams(location.search).has('lists') ? [{ id:8, name:'Hardware store', accepts_new_items:1 }] : [])] });
    if (path === '/shopping/suggestions') { const q = (new URLSearchParams(p.split('?')[1]).get('q') || '').trim().toLowerCase(); return delay({ data: q ? HISTORY.filter((h) => h.name.toLowerCase().startsWith(q)).slice(0, 8) : [] }); }
    if (path === '/shopping/8/items') return delay({ data: [{ id:200, list_id:8, name:'Wall plugs', is_checked:0 }] });
    if (path === '/shopping/7/items') return delay({ data: db.items });
    throw Object.assign(new Error('not found '+p), { status:404 });
  },
  post: async (p, b) => { deny(p); window.__writes.push(['POST', p, b]);
    if (p === '/notes') { const l = N.get(); const n = { id: 900 + l.length, created_by: 99, ...b }; N.set([...l, n]); return delay({ data: n }); }
    if (p === '/shopping/7/items' && b.category === 'Gone') throw Object.assign(new Error('category'), { status: 400 });
    if (p === '/shopping/7/items') db.items.unshift({ id:Date.now(), list_id:7, name:b.name, is_checked:0 });
    if (p === '/calendar') { const id = 500 + db.events.length; db.events.push({ id, ...b, assigned_users:(b.assigned_to||[]).map(i=>U[i]) }); return delay({ data:{ id } }); }
    if (p === '/tasks') db.tasks.push({ id:600+db.tasks.length, status:'open', ...b, assigned_users:(b.assigned_to||[]).map(i=>U[i]) });
    return delay({ data:{} }); },
  put: async (p, b) => { deny(p); window.__writes.push(['PUT', p, b]);
    if (p.startsWith('/notes/')) { if (window.__lock) throw Object.assign(new Error('x'), { status:403 }); N.set(N.get().map((n) => n.id == p.split('/')[2] ? { ...n, ...b } : n)); } return delay({}); },
  patch: async (p, b, o) => { window.__writes.push(['PATCH', p, b, o||null]);
    const m = p.match(/^\/tasks\/(\d+)\/status/); if (m) db.tasks.find(t => t.id == m[1]).status = b.status;
    const s = p.match(/^\/shopping\/items\/(\d+)/); if (s) db.items.find(i => i.id == s[1]).is_checked = 1;
    return delay({ data:{} }); },
};

window.__db = db; window.__users = users; window.__notes = N;

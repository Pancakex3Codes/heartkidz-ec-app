"use strict";
(() => {
    const win = window;
    const tg = win.Telegram?.WebApp;
    const AREAS = ['EC Preps', 'Service Team', 'Worship Team', 'Preacher Support', 'Operations Team'];
    const PAGES = {
        week: ['This week', '<path d="M4 6h2M4 12h2M4 18h2M10 6h10M10 12h10M10 18h10"/>'],
        mine: ['My tasks', '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-5 4-7 8-7s7 2 8 7"/>'],
        hand: ['Handover', '<path d="M4 8h15l-4-4M20 16H5l4 4"/>'],
        end: ['Weekend', '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 2v5M16 2v5"/>'],
    };
    const MESSAGES = [['service', 'Service team'], ['ops', 'Ops'], ['preachers', 'Preachers'], ['planning', 'Planning team'], ['writeups', 'Segment leaders: write-ups']];
    const $ = (id) => document.getElementById(id);
    const field = (id) => ($(id)?.value ?? '').trim();
    const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
    const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('');
    const date = (ymd, add = 0) => { const d = new Date(ymd + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + add); return d; };
    const ymd = (d) => d.toISOString().slice(0, 10);
    const shift = (s, n) => ymd(date(s, n));
    const weekday = (s) => date(s).toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' });
    const nice = (d, o = { day: 'numeric', month: 'long' }) => d.toLocaleDateString('en-GB', { ...o, timeZone: 'UTC' });
    let data;
    let page = 'week';
    let team = 'sat';
    let list = 'weekday';
    let hideDone = false;
    let message = 'service';
    let drafts = {};
    let opened = {};
    let loadedAt = 0;
    async function call(action, body = {}, week = data?.week) {
        const stop = new AbortController();
        const timer = setTimeout(() => stop.abort(), 45000);
        try {
            const r = await fetch(win.EC_API_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ initData: tg?.initData, action, data: { ...body, weekId: week } }), signal: stop.signal });
            return await r.json();
        }
        catch {
            return { ok: false, code: 'network', message: 'Could not connect. Check your internet and try again.' };
        }
        finally {
            clearTimeout(timer);
        }
    }
    let queue = Promise.resolve();
    let waiting = 0;
    function send(action, body, after) {
        waiting++;
        const week = data.week;
        const job = queue.then(async () => {
            const r = await call(action, body, week);
            waiting--;
            if (r.ok) {
                if (!waiting && data.week === week) {
                    data = r.data;
                    loadedAt = Date.now();
                    draw();
                }
                after?.(r);
            }
            else {
                toast(r.message || 'Not saved. Please try again.');
                if (!waiting && !(await refresh()))
                    screen('Could not save', 'Your last change may not be saved. Check your internet and try again.', true);
            }
            return r.ok;
        });
        queue = job.catch(() => undefined);
        return job;
    }
    async function openWeek(week) {
        $('main').innerHTML = '<p class="center" role="status">Opening…</p>';
        const r = await queue.then(() => call('load', {}, week));
        if (r.ok) {
            data = r.data;
            loadedAt = Date.now();
        }
        else
            toast(r.message || 'Please try again.');
        draw();
    }
    async function refresh() {
        const week = data.week;
        const r = await call('load');
        if (r.ok && !waiting && data.week === week) {
            data = r.data;
            loadedAt = Date.now();
            draw();
            if (data.week < data.current)
                await openWeek(data.current);
        }
        return r.ok;
    }
    async function start() {
        screen('Opening…');
        const r = await call('load', {}, undefined);
        if (!r.ok) {
            if (r.code === 'pending')
                return screen('Waiting for approval', 'Your request was sent. Try again once you have been approved.', true);
            return screen('Could not open the app', r.message, true);
        }
        data = r.data;
        loadedAt = Date.now();
        const coming = data.teams.filter((t) => !t.off && t.date >= data.today).sort((a, b) => a.date.localeCompare(b.date));
        team = (coming.find((t) => t.duty.includes(data.me)) ?? coming[0] ?? data.teams[0]).id;
        if (data.today >= now().date)
            list = 'weekend';
        draw();
    }
    function screen(title, text = '', retry = false) {
        $('header').hidden = $('nav').hidden = true;
        $('main').innerHTML = `<div class="center" role="status"><h1>${esc(title)}</h1><p class="mute">${esc(text)}</p>${retry ? '<button class="main" data-a="retry">Try again</button>' : ''}</div>`;
    }
    const now = () => data.teams.find((t) => t.id === team) ?? data.teams[0];
    const teamOf = (t) => data.teams.find((x) => x.id === t.team) ?? now();
    const label = (t) => t.name + (t.special || t.name !== t.base ? '' : ' team');
    const isLate = (t) => !t.done && t.date < data.today;
    const byDone = (a, b) => Number(!!a.done) - Number(!!b.done);
    const find = (id) => data.tasks.find((t) => t.id === id);
    const onDuty = (scope) => data.teams.some((t) => t.scope === scope && t.duty.includes(data.me));
    const serviceName = (scope) => (scope === data.week ? 'This weekend' : scope === shift(data.week, 7) ? 'Next weekend' : data.teams.find((t) => t.scope === scope)?.name ?? '');
    const listNames = (t) => (t.special ? [['weekday', 'Preparation'], ['weekend', 'Service day']] : [['weekday', 'Weekday'], ['weekend', 'Weekend']]);
    const options = (o, at) => o.map(([v, l]) => `<option value="${esc(v)}"${v === at ? ' selected' : ''}>${esc(l)}</option>`).join('');
    const seg = (action, at, o, name) => `<div class="seg" role="group" aria-label="${name}">${o.map(([v, l]) => `<button data-a="${action}" data-v="${esc(v)}" aria-pressed="${v === at}">${esc(l)}</button>`).join('')}</div>`;
    function row(t, full = false) {
        const info = [isLate(t) ? '<span class="late">Late</span>' : '', full ? `<span class="tag">${esc(teamOf(t).name)}</span>` : '', full ? nice(date(t.date), { weekday: 'short', day: 'numeric', month: 'short' }) : '', full && t.list === 'weekend' ? 'Service day' : '', t.due ? 'By ' + esc(t.due) : '', t.done ? 'Done by ' + esc(t.done) : t.who ? esc(t.who) : 'Not taken', t.added ? 'Added this week' : ''].filter(Boolean);
        return `<div class="task${t.done ? ' done' : ''}"><button class="tick" role="checkbox" aria-checked="${!!t.done}" aria-label="${esc(t.task)}" data-a="tick" data-v="${esc(t.id)}"><i></i></button>
      <button class="open" data-a="edit" data-v="${esc(t.id)}"><b>${esc(t.task)}</b><small>${info.join(' · ')}</small>${t.remark ? `<small>“${esc(t.remark)}”</small>` : ''}</button>
      ${!t.who && !t.done ? `<button class="take" data-a="take" data-v="${esc(t.id)}" aria-label="Take: ${esc(t.task)}">Take</button>` : ''}</div>`;
    }
    function section(key, title, tasks, isOpen, today = false) {
        const left = tasks.filter((t) => !t.done);
        const done = tasks.filter((t) => t.done);
        if (!left.length)
            key += '|done';
        const areas = [...new Set(left.map((t) => t.area))].sort((a, b) => (AREAS.indexOf(a) + 1 || 9) - (AREAS.indexOf(b) + 1 || 9));
        const body = list === 'weekday' ? areas.map((a) => `<h3>${esc(a)}</h3>` + left.filter((t) => t.area === a).map((t) => row(t)).join('')).join('') : left.map((t) => row(t)).join('');
        const late = left.filter(isLate).length;
        return `<details data-key="${esc(key)}"${opened[key] ?? isOpen ? ' open' : ''}${left.length ? '' : ' class="finished"'}><summary>${esc(title)}${today ? '<em>Today</em>' : ''}<span>${!left.length ? 'All done' : late ? `<span class="late">${late} late</span>` : left.length + ' left'}</span></summary>${body}${done.length && !hideDone ? `<h3>Done</h3>${done.map((t) => row(t)).join('')}` : ''}</details>`;
    }
    const pages = {
        week() {
            const k = now();
            if (k.off)
                return `<h2>No ${esc(k.name)} service this week</h2><p class="mute">Its tasks and reminders are hidden.</p><button class="alt" data-a="service">Change this</button>`;
            const all = data.tasks.filter((t) => t.team === team && t.list === list);
            const done = all.filter((t) => t.done).length;
            const free = all.filter((t) => !t.done && !t.who).length;
            const late = all.filter(isLate).length;
            const names = list === 'weekday' ? [...new Set(all.map((t) => t.date))].sort() : [...new Set(all.map((t) => t.area))];
            const groups = names.map((n) => ({ n, tasks: all.filter((t) => (list === 'weekday' ? t.date : t.area) === n) }));
            groups.sort((a, b) => Number(a.tasks.every((t) => t.done)) - Number(b.tasks.every((t) => t.done)));
            const title = (n) => (list === 'weekend' ? n : k.special ? nice(date(n), { weekday: 'short', day: 'numeric', month: 'short' }) : weekday(n));
            const openFirst = groups.find((g) => g.n === data.today)?.n ?? groups[0]?.n;
            return seg('list', list, listNames(k), 'Checklist')
                + `<div class="sum"><b>${all.length - done}</b><span>left to do<br><span class="mute">${done} of ${all.length} done${free ? `, ${free} not taken` : ''}${late ? `, ${late} late` : ''}</span></span><div class="bar"><i data-w="${all.length ? done / all.length * 100 : 0}"></i></div></div>`
                + (all.length ? '' : '<p class="mute">No tasks yet.</p>')
                + groups.map((g) => section([k.scope, team, list, g.n].join('|'), title(g.n), g.tasks, g.n === openFirst && g.tasks.some((t) => !t.done), g.n === data.today)).join('')
                + `<button class="main" data-a="add">Add a task</button><div class="two"><button class="alt" data-a="hide">${hideDone ? 'Show done tasks' : 'Hide done tasks'}</button><button class="alt" data-a="clear">Clear list</button></div>`;
        },
        mine() {
            const order = (a, b) => a.date.localeCompare(b.date);
            const mine = data.tasks.filter((t) => t.who === data.me).sort((a, b) => byDone(a, b) || order(a, b));
            const others = data.tasks.filter((t) => t.team === team && t.who !== data.me && !t.done && (t.list === 'weekday' || data.today >= teamOf(t).date)).sort(order);
            const part = (title, note, tasks, none) => `<h2>${title}</h2>${note ? `<p class="mute">${note}</p>` : ''}${tasks.map((t) => row(t, true)).join('') || `<p class="mute">${none}</p>`}`;
            return part('Yours', 'From every team you are helping.', mine, 'Nothing on your list. Take one below to help.')
                + part('Not taken', `Anyone can take these. ${esc(label(now()))}.`, others.filter((t) => !t.who), 'Everything has been taken.')
                + part('Others are doing', 'Help out and tick it off. It will show that you did it.', others.filter((t) => t.who), 'Nothing left.');
        },
        hand() {
            const scopes = [...new Set([data.week, ...data.teams.map((x) => x.scope)])].filter((s) => s === data.week || data.followUps.some((f) => f.scope === s));
            const follow = (scope) => {
                const on = onDuty(scope);
                const all = data.followUps.filter((f) => f.scope === scope).sort((a, b) => Number(!!a.done) - Number(!!b.done));
                return `<h2>Follow-ups for ${esc(scope === data.week ? 'this weekend' : serviceName(scope))}</h2><p class="mute">${on ? 'For the ECs on duty to settle before service.' : 'Only the ECs on duty can tick these.'}</p>`
                    + (all.map((f) => `<div class="task${f.done ? ' done' : ''}"><button class="tick" role="checkbox" aria-checked="${!!f.done}" aria-label="${esc(f.text)}" data-a="follow" data-v="${esc(f.id)}"${on ? '' : ' disabled'}><i></i></button><div class="open"><b>${esc(f.text)}</b>${f.done ? `<small>Done by ${esc(f.done)}</small>` : ''}</div></div>`).join('') || '<p class="mute">No follow-ups.</p>');
            };
            return scopes.map(follow).join('')
                + '<button class="main" data-a="handover">Write a handover</button><h2>Handovers</h2><p class="mute">Every EC can read these.</p>'
                + (data.handovers.map((h) => `<div class="card"><b>${esc(h.name)}, ${nice(date(h.date))}</b> <span class="mute">by ${esc(h.by)}</span>${[['Wow story', h.wow], ['What changed', h.changed], ['What to fix', h.fix], ['Logistics', h.logistics]].filter((x) => x[1]).map((x) => `<h3>${x[0]}</h3><p>${esc(x[1])}</p>`).join('')}</div>`).join('') || '<p class="mute">No handovers yet.</p>');
        },
        end() {
            const k = now();
            const g = k.group;
            const link = (x, name) => `<button class="link" data-a="link" data-v="${x}"${k.links[x] ? '' : ' disabled'}>${name}<span>${k.links[x] ? 'Open' : 'Not added'}</span></button>`;
            const day = `<h2>Service days</h2><button class="alt" data-a="service">Edit ${esc(k.name)}</button><button class="alt" data-a="newservice">Add a service day</button><p class="mute">For Children’s Day, Christmas and other special services.</p>`;
            if (k.off)
                return `<h2>No ${esc(k.name)} service this week</h2>${day}`;
            return `<h2>On duty, ${esc(k.name)}</h2><p class="mute">Tap to choose.</p><div class="chips">${data.people.map((p) => `<button data-a="duty" data-v="${esc(p)}" aria-pressed="${k.duty.includes(p)}">${esc(p)}</button>`).join('')}</div>`
                + `<h2>Links</h2>${link('oos', 'OOS')}${link('ops', 'Ops folder')}${link('writeups', 'Write-ups')}<button class="alt" data-a="links">Edit links</button>`
                + '<h2>EC group</h2>' + (g
                ? `<p class="mute">${esc(g.name)}. ${g.closed ? 'Closed, so it is read-only.' : 'Closes on ' + nice(date(g.closes)) + '.'}</p>${g.invite && !g.closed ? '<button class="alt" data-a="join">Open the group</button>' : ''}`
                : `<p class="mute">${k.special ? 'Its own group, just for this team.' : 'One group for the Saturday and Sunday teams.'} The bot closes it ${data.closeDays} days after the last service.</p><button class="alt" data-a="group">Create the group</button>`)
                + `<h2>Draft a message</h2><label for="msg">Which group?</label><select id="msg">${options(MESSAGES, message)}</select><label for="draft">Message</label><textarea id="draft">${esc(drafts[draftKey()] ?? draft())}</textarea><button class="main" data-a="copy">Copy message</button><button class="alt" data-a="redraft">Start the message again</button>` + day;
        },
    };
    const draftKey = () => [now().scope, team, message].join('|');
    function draft() {
        const k = now();
        const when = (k.name === k.base ? '' : k.name + ', ') + nice(date(k.date), { weekday: 'long', day: 'numeric', month: 'long' });
        const ecs = k.duty.join(' and ') || '(choose who is on duty)';
        const { oos, ops, writeups } = k.links;
        const preps = k.special ? 'Service preps' : 'Thursday preps';
        const by = k.special ? nice(date(k.date, -3), { weekday: 'long', day: 'numeric', month: 'long' }) : 'Wednesday';
        const o = 'OOS: ' + (oos || '(add the link)');
        const f = 'Ops folder: ' + (ops || '(add the link)');
        const w = 'Write-ups: ' + (writeups || '(add the link)');
        return {
            service: `Hi team! We are serving together on ${when}.\n\nECs: ${ecs}\n${o}\n\n${preps}: (time and place)\nPlease let us know if you can make it.\n\nExcited to serve with everyone!`,
            ops: `Hi everyone! For Heartkidz on ${when}:\n\nECs: ${ecs}\n${o}\n${f}\n${w}\n\nWe will update the sermons, write-ups and games requests here. Could you share who is serving for your ministry? Thank you!`,
            preachers: `Hi! Thank you for preaching on ${when}. We are your ECs, ${ecs}.\n\nCould you let us know:\n1. What time will you arrive?\n2. Do you need food?\n3. When should the worship team come up for altar call?\n4. Is there an object lesson or act?\n\nPlease send us your sermon when it is ready. Thank you!`,
            planning: `Hi all! Planning for ${when}.\n\nECs: ${ecs}\n${o}\n\nCould we confirm the service direction, and the time and place for ${preps === 'Thursday preps' ? preps : 'service preps'}?`,
            writeups: `Hi! For your segment on ${when}, please add your write-up here by ${by} night, so that Ops has time to prepare the slides.\n\n${w}\n\nIf you need more time, just let us know. Thank you!`,
        }[message];
    }
    function draw() {
        const active = document.activeElement;
        const focus = active?.id ? '#' + active.id : active?.dataset.a ? `[data-a="${active.dataset.a}"]${active.dataset.v ? `[data-v="${CSS.escape(active.dataset.v)}"]` : ''}` : '';
        const k = now();
        team = k.id;
        document.body.className = k.special ? 'special' : k.id;
        try {
            tg?.setHeaderColor?.(k.special ? '#0b6e69' : team === 'sat' ? '#c92a3f' : '#1f5fd0');
        }
        catch { }
        const sat = date(data.week);
        const sun = date(data.week, 1);
        const weeks = Math.round((+sat - +date(data.current)) / 604800000);
        const dates = nice(sat, sat.getUTCMonth() === sun.getUTCMonth() ? { day: 'numeric' } : undefined) + ' and ' + nice(sun);
        $('header').innerHTML = `<div><div class="week"><button data-a="move" data-v="-1" aria-label="Week before"${weeks <= 0 ? ' disabled' : ''}>‹</button><span>${dates}${weeks ? '' : ', this weekend'}</span><button data-a="move" data-v="1" aria-label="Week after"${weeks >= 4 ? ' disabled' : ''}>›</button></div><h1>${PAGES[page][0]}</h1>${seg('team', team, data.teams.map((t) => [t.id, data.teams.length > 2 ? t.name : label(t)]), 'Team')}${k.special ? `<p>${esc(k.name)}: ${nice(date(k.date), { weekday: 'long', day: 'numeric', month: 'long' })}</p>` : ''}</div>`;
        document.querySelector('header .seg [aria-pressed=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        $('nav').innerHTML = Object.keys(PAGES).map((p) => `<button data-a="page" data-v="${p}"${p === page ? ' aria-current="page"' : ''}><svg viewBox="0 0 24 24" aria-hidden="true">${PAGES[p][1]}</svg>${PAGES[p][0]}</button>`).join('');
        $('main').innerHTML = pages[page]();
        document.querySelectorAll('[data-w]').forEach((e) => { e.style.width = e.dataset.w + '%'; });
        $('header').hidden = $('nav').hidden = false;
        if (focus && !dialog().open)
            document.querySelector(focus)?.focus({ preventScroll: true });
    }
    const dialog = () => $('dialog');
    function show(html) { dialog().innerHTML = html; if (!dialog().open)
        dialog().showModal(); dialog().scrollTop = 0; }
    const cancel = '<button type="button" class="alt" data-a="shut">Cancel</button>';
    let toastTimer = 0;
    let undo = null;
    function toast(text, back = null) {
        clearTimeout(toastTimer);
        undo = back;
        $('toast').innerHTML = `<span>${esc(text)}</span>${back ? '<button data-a="undo">Undo</button>' : ''}`;
        $('toast').hidden = false;
        toastTimer = window.setTimeout(() => { $('toast').hidden = true; }, 6000);
    }
    function taskForm(t) {
        const own = !t || t.added;
        const k = t ? teamOf(t) : now();
        const last = shift(k.date, -1);
        const first = shift(data.week, -5);
        const pick = t?.date ?? (data.today > last ? last : !k.special && data.today < first ? first : data.today);
        const days = [];
        for (let d = first; d <= last && !k.special; d = shift(d, 1))
            days.push([d, weekday(d)]);
        const canMove = (t?.list ?? list) === 'weekday' && (own || k.special);
        const dayBox = !canMove ? '' : `<div><label for="t-date">${k.special ? 'Date' : 'Day'}</label>${k.special ? `<input id="t-date" type="date" required max="${last}" value="${pick}">` : `<select id="t-date">${options(days, pick)}</select>`}</div>`;
        const areaBox = t || list === 'weekend' ? '' : `<div><label for="t-area">Area</label><select id="t-area">${options(AREAS.map((a) => [a, a]), AREAS[0])}</select></div>`;
        return `<h2>${t ? esc(own ? 'Edit task' : t.task) : 'Add a task'}</h2>${t?.notes ? `<p class="mute">${esc(t.notes)}</p>` : ''}<form id="task-form" data-v="${esc(t?.id ?? '')}">
      ${own ? `<label for="t-task">Task</label><input id="t-task" required maxlength="150" value="${esc(t?.task)}">` : ''}
      <div class="two">${dayBox}${areaBox}</div>
      <label for="t-who">Who</label><select id="t-who">${options([['', 'Not taken'], ...[...new Set([...data.people, t?.who ?? ''])].filter(Boolean).map((p) => [p, p])], t?.who ?? '')}</select>
      <label for="t-remark">Remark</label><textarea id="t-remark" maxlength="300" placeholder="For example, waiting for the sermon">${esc(t?.remark)}</textarea>
      <button class="main">Save</button></form>${t && (t.added || k.special) ? `<button class="alt" data-a="remove" data-v="${esc(t.id)}">Remove task</button>` : ''}${cancel}`;
    }
    function setDone(t, done) {
        if (done && !t.who)
            t.who = data.me;
        t.done = done ? data.me : '';
        draw();
        void send('task', { id: t.id, done });
    }
    const actions = {
        retry: () => void start(),
        page(v) { page = v; draw(); scrollTo(0, 0); },
        team(v) { team = v; draw(); },
        list(v) { list = v; draw(); },
        hide() { hideDone = !hideDone; draw(); },
        shut() { dialog().close(); },
        move(v) { void openWeek(shift(data.week, 7 * Number(v))); },
        tick(v) {
            const t = find(v);
            const before = t.who;
            const done = !t.done;
            setDone(t, done);
            toast(done ? 'Done. Moved to the bottom' : 'Marked as not done', () => {
                const x = find(v);
                setDone(x, !done);
                if (done && !before) {
                    x.who = '';
                    draw();
                    void send('task', { id: v, who: '' });
                }
            });
        },
        take(v) {
            const set = (who) => { find(v).who = who; draw(); void send('task', { id: v, who }); };
            set(data.me);
            toast('Added to your tasks', () => set(''));
        },
        edit(v) { show(taskForm(find(v))); },
        add() { show(taskForm()); },
        remove(v) {
            data.tasks = data.tasks.filter((t) => t.id !== v);
            dialog().close();
            draw();
            void send('remove', { id: v });
            toast('Task removed', () => void send('remove', { id: v, undo: true }));
        },
        clear() {
            show(`<h2>Clear this list?</h2><p>This clears the ${esc(label(now()))}’s ${list === 'weekend' ? 'service day' : 'preparation'} list for everyone.</p><button class="main" data-a="wipe" data-v="ticks">Clear ticks only</button><button class="alt" data-a="wipe" data-v="all">Start fresh: also clear names, remarks and added tasks${now().special ? ', and bring back removed tasks' : ''}</button>${cancel}`);
        },
        wipe(v) {
            const all = v === 'all';
            data.tasks = data.tasks.filter((t) => !(all && t.added && t.team === team && t.list === list));
            data.tasks.filter((t) => t.team === team && t.list === list).forEach((t) => { t.done = ''; if (all)
                t.who = t.remark = ''; });
            dialog().close();
            draw();
            void send('clear', { team, list, all }, (r) => toast('List cleared', () => void send('undoClear', { undo: r.extra?.undo })));
        },
        undo() { const u = undo; undo = null; $('toast').hidden = true; u?.(); },
        follow(v) {
            const f = data.followUps.find((x) => x.id === v);
            f.done = f.done ? '' : data.me;
            draw();
            void send('follow', { id: v, done: !!f.done });
        },
        handover() {
            const k = now();
            const next = [...data.teams.filter((t) => !t.off && t.id !== k.id).map((t) => ({ scope: t.scope, date: t.date })), { scope: shift(data.week, 7), date: shift(data.week, 7) }].filter((x) => x.date > k.date).sort((a, b) => a.date.localeCompare(b.date));
            const to = [...new Set([next[0].scope, data.week, shift(data.week, 7), ...data.teams.map((t) => t.scope)])];
            const box = (id, l) => `<label for="${id}">${l}</label><textarea id="${id}" maxlength="1500"></textarea>`;
            show(`<h2>Write a handover</h2><p class="mute">${esc(label(now()))}, ${nice(date(now().date))}</p><form id="handover-form" data-v="${newId()}">${box('h-wow', 'Wow story')}${box('h-changed', 'What changed')}${box('h-fix', 'What to fix')}${box('h-logistics', 'Logistics')}${box('h-follow', 'Follow-ups, one on each line')}<label for="h-for">Follow-ups are for</label><select id="h-for">${options(to.map((s) => [s, serviceName(s)]), next[0].scope)}</select><button class="main">Share with all ECs</button></form>${cancel}`);
        },
        duty(v) {
            const k = now();
            k.duty = k.duty.includes(v) ? k.duty.filter((x) => x !== v) : [...k.duty, v];
            draw();
            void send('duty', { team, names: k.duty });
        },
        link(v) {
            const url = now().links[v];
            if (tg)
                tg.openLink(url);
        },
        links() {
            const box = (id, l, v) => `<label for="${id}">${l}</label><input id="${id}" type="url" inputmode="url" pattern="https://.+" title="Starts with https://" placeholder="https://" value="${esc(v)}">`;
            show(`<h2>Links</h2><p class="mute">${now().special ? esc(now().name) : 'Shared by the Saturday and Sunday teams'}</p><form id="links-form">${box('l-oos', 'OOS', now().links.oos)}${box('l-ops', 'Ops folder', now().links.ops)}${box('l-writeups', 'Write-ups', now().links.writeups)}<button class="main">Save</button></form>${cancel}`);
        },
        join() { const g = now().group; if (g)
            tg?.openTelegramLink(g.invite); },
        group() {
            const both = [...new Set(data.teams.filter((t) => t.scope === now().scope && !t.off).flatMap((t) => t.duty))];
            const can = !!tg?.requestChat && tg.isVersionAtLeast('9.6');
            show(`<h2>Create the group</h2>${both.length ? `<p>The bot sends the join link to ${esc(both.join(', '))}.</p>` : '<p>Choose who is on duty first, so the bot knows who to invite.</p>'}`
                + (can ? `<p class="mute">Telegram opens next. Choose “create a new group” and confirm. The bot renames it for you.</p><button class="main" data-a="makegroup"${both.length ? '' : ' disabled'}>Create group</button>`
                    : `<p>Your Telegram app is too old for the one-tap way. Update it, or create a group yourself, add the bot as an admin and send /connect${now().special ? ' ' + esc(now().name) : ''} there.</p>`) + cancel);
        },
        async makegroup() {
            show('<p class="center" role="status">Getting Telegram ready…</p>');
            const k = now();
            const r = await call('groupStart', { team: k.id });
            dialog().close();
            if (!r.ok)
                return toast(r.message || 'Please try again.');
            tg.requestChat(r.data.button, (sent) => {
                if (!sent)
                    return toast('No group was created.');
                toast('Setting up the group…');
                void send('groupCheck', { team: k.id }, (x) => toast(x.data.teams.find((t) => t.id === k.id)?.group ? 'The group is ready' : 'The bot is still setting it up. Check again in a minute.'));
            });
        },
        async copy() {
            const box = $('draft');
            try {
                await navigator.clipboard.writeText(box.value);
                toast('Message copied');
            }
            catch {
                box.select();
                toast(document.execCommand('copy') ? 'Message copied' : 'Press and hold the message to copy it');
            }
        },
        newservice() {
            show(`<h2>Add a service day</h2><form id="service-form" data-v="${newId()}"><label for="s-name">Name</label><input id="s-name" required maxlength="30" placeholder="For example, Children’s Day"><label for="s-date">Date</label><input id="s-date" type="date" required min="${data.today}" max="${shift(data.today, 180)}"><label for="s-base">Start from</label><select id="s-base">${options([['Saturday', 'Saturday checklist'], ['Sunday', 'Sunday checklist'], ['Blank', 'Blank list']], 'Saturday')}</select><p class="mute">Preparation days count back from the date. You can change any of them later.</p><button class="main">Add</button></form>${cancel}`);
        },
        service() {
            const k = now();
            show(`<h2>Edit ${esc(k.name)}</h2><form id="service-form" data-team="${esc(k.id)}"><label for="s-name">Name</label><input id="s-name" required maxlength="30" value="${esc(k.name)}">${k.special
                ? `<label for="s-date">Date</label><input id="s-date" type="date" required value="${k.date}"><p class="mute">If you move the date, the preparation dates move too.</p>`
                : `<p class="mute">You can rename it for this week, such as Christmas.</p><label class="check"><input id="s-off" type="checkbox"${k.off ? ' checked' : ''}>No ${esc(k.base)} service this week</label>`}<button class="main">Save</button></form>${k.special ? '<button class="alt" data-a="removeservice">Remove this service day</button>' : ''}${cancel}`);
        },
        removeservice() {
            const k = now();
            show(`<h2>Remove ${esc(k.name)}?</h2><p>Its tasks will no longer show for anyone.${k.group ? ' Its Telegram group stays until it closes.' : ''}</p><button class="main" data-a="reallyremove" data-v="${esc(k.id)}">Remove</button>${cancel}`);
        },
        reallyremove(v) {
            dialog().close();
            void send('removeService', { team: v }, () => toast('Service day removed', () => void send('removeService', { team: v, undo: true })));
        },
        redraft() { delete drafts[draftKey()]; draw(); },
    };
    document.addEventListener('click', (e) => {
        const b = e.target.closest('[data-a]');
        if (b)
            actions[b.dataset.a](b.dataset.v ?? '');
        else if (e.target === dialog())
            dialog().close();
    });
    document.addEventListener('toggle', (e) => {
        const d = e.target;
        if (d.dataset?.key)
            opened[d.dataset.key] = d.open;
    }, true);
    document.addEventListener('change', (e) => {
        const s = e.target;
        if (s.id === 'msg') {
            message = s.value;
            draw();
        }
    });
    document.addEventListener('input', (e) => {
        const b = e.target;
        if (b.id === 'draft')
            drafts[draftKey()] = b.value;
    });
    document.addEventListener('submit', async (e) => {
        e.preventDefault();
        const form = e.target;
        if (form.id === 'task-form') {
            const v = { task: field('t-task'), who: field('t-who'), remark: field('t-remark') };
            const t = form.dataset.v ? find(form.dataset.v) : null;
            if (t) {
                const change = { who: v.who, remark: v.remark, ...(t.added ? { task: v.task } : {}), ...($('t-date') ? { date: field('t-date') } : {}) };
                Object.assign(t, change);
                void send('task', { id: t.id, ...change }, () => toast('Saved'));
            }
            else {
                const id = newId();
                const extra = { team, list, date: field('t-date') || now().date, area: field('t-area') || 'Added' };
                data.tasks.push({ id: (now().special ? team + '/' : '') + 'NEW-' + id, due: '', notes: '', done: '', added: true, ...v, ...extra });
                void send('add', { newId: id, ...v, ...extra }, () => toast('Task added'));
            }
            dialog().close();
            draw();
            return;
        }
        const button = form.querySelector('.main');
        button.disabled = true;
        const ok = form.id === 'service-form'
            ? form.dataset.team
                ? await send('editService', { team: form.dataset.team, name: field('s-name'), date: field('s-date'), off: !!$('s-off')?.checked }, () => toast('Saved'))
                : await send('addService', { newId: form.dataset.v, name: field('s-name'), date: field('s-date'), base: field('s-base') }, () => { team = 'S-' + form.dataset.v; list = 'weekday'; draw(); toast('Service day added. Choose who is on duty.'); })
            : form.id === 'links-form'
                ? await send('links', { team, oos: field('l-oos'), ops: field('l-ops'), writeups: field('l-writeups') }, () => toast('Links saved'))
                : await send('handover', { newId: form.dataset.v, team, wow: field('h-wow'), changed: field('h-changed'), fix: field('h-fix'), logistics: field('h-logistics'), followUps: field('h-follow').split('\n'), followFor: field('h-for') }, () => toast('Handover shared'));
        if (ok)
            dialog().close();
        else
            button.disabled = false;
    });
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden && data && !waiting && !dialog().open && Date.now() - loadedAt > 30000)
            void refresh();
    });
    const theme = () => { if (tg)
        document.documentElement.dataset.theme = tg.colorScheme; };
    theme();
    if (!tg?.initData)
        screen('Open this from Telegram', 'The EC app works inside Telegram only.');
    else {
        tg.ready();
        tg.expand();
        tg.onEvent('themeChanged', theme);
        void start();
    }
})();

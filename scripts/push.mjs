// إرسال إشعارات MKG: آية اليوم في ميعاد الأمين العام، وتنبيه الأمين العام بالطلبات الجديدة،
// وتنبيه خدام الترانيم والكورال بطلبات الترانيم. كل جهاز بيوصله الإشعار بلغة التطبيق اللي اختارها (عربي أو إنجليزي).
// بيشتغل من GitHub Actions كل كام دقيقة، ومفتاح الإرسال محفوظ كسرّ في GitHub (FIREBASE_SA) ومش موجود في الكود.
import { readFileSync } from 'node:fs';
import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';

const SA = process.env.FIREBASE_SA;
if (!SA) { console.log('FIREBASE_SA secret is not set yet – nothing to do.'); process.exit(0); }
initializeApp({ credential: cert(JSON.parse(SA)) });
const db = getFirestore();
const fcm = getMessaging();
const APP = 'https://mpkg-riyadh.github.io/app/';
const TZ = 'Asia/Riyadh';

const VOTD = [[43,3,16],[19,23,1],[50,4,13],[20,3,5],[40,11,28],[23,41,10],[45,8,28],[19,46,1],[43,14,6],[24,29,11],[58,13,8],[40,6,33],[19,119,105],[62,4,8],[46,13,4],[43,15,5],[19,27,1],[47,12,9],[40,5,8],[50,4,6],[19,37,5],[60,5,7],[23,40,31],[43,11,25],[19,91,1],[51,3,14],[33,6,8],[49,2,8],[40,28,20],[42,1,37],[19,34,8]];
const AR = n => String(n).replace(/\d/g, d => '٠١٢٣٤٥٦٧٨٩'[d]);
const BK_EN = ["Genesis","Exodus","Leviticus","Numbers","Deuteronomy","Joshua","Judges","Ruth","1 Samuel","2 Samuel","1 Kings","2 Kings","1 Chronicles","2 Chronicles","Ezra","Nehemiah","Esther","Job","Psalms","Proverbs","Ecclesiastes","Song of Songs","Isaiah","Jeremiah","Lamentations","Ezekiel","Daniel","Hosea","Joel","Amos","Obadiah","Jonah","Micah","Nahum","Habakkuk","Zephaniah","Haggai","Zechariah","Malachi","Matthew","Mark","Luke","John","Acts","Romans","1 Corinthians","2 Corinthians","Galatians","Ephesians","Philippians","Colossians","1 Thessalonians","2 Thessalonians","1 Timothy","2 Timothy","Titus","Philemon","Hebrews","James","1 Peter","2 Peter","1 John","2 John","3 John","Jude","Revelation"];

const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  .formatToParts(new Date()).map(p => [p.type, p.value]));
const today = `${parts.year}-${parts.month}-${parts.day}`;
const nowMin = (+parts.hour) * 60 + (+parts.minute);
const doy = Math.round((Date.UTC(+parts.year, +parts.month - 1, +parts.day) - Date.UTC(+parts.year, 0, 0)) / 864e5);

const getV = async id => (await db.doc('pub/' + id).get()).data()?.v ?? null;
const stateRef = db.doc('meta/push');
const state = (await stateRef.get()).data() || {};

// الأعضاء المفعّلين وأجهزتهم
const hasR = (u, r) => u.role === r || (u.xs || []).includes(r);
// نسخة محفوظة من الأعضاء وأجهزتهم (meta/roster) بدل ما نقرا الكل في كل تشغيل، علشان نفضل جوه الحد المجاني لـ Firestore.
// بتتحدّث لما التطبيق يعلّم إن عضو أو جهاز اتغير (dirty/r)، أو كل ٦ ساعات احتياطي.
const PICK = ['name', 'role', 'status', 'cls', 'xs', 'xc', 'xg', 'group', 'kc', 'pm', 'sk', 'created'];
const rosterRef = db.doc('meta/roster');
const dirtyDoc = await db.doc('dirty/r').get();
const dirtyAt = dirtyDoc.exists && dirtyDoc.data().at?.toMillis ? dirtyDoc.data().at.toMillis() : 0;
let roster = (await rosterRef.get()).data();
// فحص رخيص (قراءة واحدة لكل عدّ): لو عدد الأجهزة أو طلبات التسجيل المعلّقة اتغير، نحدّث القايمة فوراً
let changed = false;
if (roster && roster.users && roster.toks) {
  const [nt, np] = await Promise.all([db.collection('tokens').count().get(), db.collection('users').where('status', '==', 'pending').count().get()]);
  changed = nt.data().count !== Object.keys(roster.toks).length || np.data().count !== Object.values(roster.users).filter(u => u.status === 'pending').length;
}
if (!roster || roster.ver !== 2 || !roster.users || !roster.toks || changed || dirtyAt >= roster.at || Date.now() - roster.at > 6 * 3600e3) {
  const at = Date.now(), U = {}, T = {};
  (await db.collection('users').get()).forEach(d => { const x = d.data(), o = {}; for (const k of PICK) if (x[k] !== undefined) o[k] = x[k]; U[d.id] = o; });
  (await db.collection('tokens').get()).forEach(d => { const x = d.data(); T[d.id] = { h: x.h, l: x.l === 'en' ? 'en' : 'ar', m: x.m === true }; });
  roster = { ver: 2, at, users: U, toks: T };
  await rosterRef.set(roster);
  console.log(`roster refreshed: ${Object.keys(U).length} users, ${Object.keys(T).length} devices`);
}
const users = roster.users;
const toks = []; for (const [t, x] of Object.entries(roster.toks)) { const u = users[x.h]; if (u && u.status === 'active') toks.push({ t, u, h: x.h, l: x.l, m: x.m }); }
const deadToks = [];
console.log(`today=${today} ${parts.hour}:${parts.minute} riyadh, active devices=${toks.length}`);

// يبعت لكل لغة رسالتها: msg = { ar: {...}, en: {...} }
async function sendL(list, msg) {
  let n = 0;
  for (const l of ['ar', 'en']) { const sub = list.filter(x => x.l === l); if (sub.length) n += await send(sub, { ...msg[l], lang: l }); }
  return n;
}
async function send(list, data) {
  let ok = 0;
  for (let i = 0; i < list.length; i += 500) {
    const chunk = list.slice(i, i + 500);
    const r = await fcm.sendEachForMulticast({ tokens: chunk.map(x => x.t), data, webpush: { headers: { Urgency: 'high', TTL: '43200' } } });
    ok += r.successCount;
    await Promise.all(r.responses.map((x, j) => {
      const code = x.error?.code || '';
      if (/registration-token-not-registered|invalid-registration-token|invalid-argument/.test(code)) { deadToks.push(chunk[j].t); return db.doc('tokens/' + chunk[j].t).delete().catch(() => {}); }
    }));
  }
  return ok;
}

const patch = {};

// ١) آية اليوم
const cfg = (await getV('cfg')) || {};
const [h, m] = String(cfg.sendTime || '07:00').split(':').map(Number);
if (state.verseDate !== today && nowMin >= h * 60 + m) {
  const ov = await getV('votd');
  const [b, c, v] = ov && ov.date === today ? ov.ref : VOTD[doy % VOTD.length];
  const books = JSON.parse(readFileSync('books.json', 'utf8'));
  const text = JSON.parse(readFileSync(`b/${b}.json`, 'utf8'))[c - 1][v - 1];
  const ref = `${books[b - 1].name} ${AR(c)}: ${AR(v)}`;
  let textEn = ''; try { textEn = JSON.parse(readFileSync(`e/${b}.json`, 'utf8'))[c - 1][v - 1] || ''; } catch (e) {}
  const refEn = `${BK_EN[b - 1]} ${c}:${v}`;
  const n = await sendL(toks, {
    ar: { title: 'آية اليوم 🙏', body: `${text}\n(${ref})`, link: APP + '#home', tag: 'votd' },
    en: { title: 'Verse of the day 🙏', body: textEn ? `${textEn}\n(${refEn})` : `${text}\n(${refEn})`, link: APP + '#home', tag: 'votd' },
  });
  console.log(`verse sent to ${n}/${toks.length}: ${ref}`);
  patch.verseDate = today;
}

// ١ب) تذكير أسبوعي باشتراك الأسرة: يوم الجمعة بعد ميعاد الآية، كل عضو لوحده بالشهور اللي عليه بس
{
  const wd = new Intl.DateTimeFormat('en-US', { timeZone: TZ, weekday: 'short' }).format(new Date());
  if (wd === 'Fri' && state.duesDay !== today && nowMin >= h * 60 + m) {
    const dc = { start: '2027-01', ...((await getV('dues')) || {}) };
    const [Y, M] = today.split('-').map(Number);
    const months = []; for (let i = 11; i >= 0; i--) { const d = new Date(Date.UTC(Y, M - 1 - i, 1)); months.push(d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0')); }
    const MON = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
    const MON_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    // الاشتراك بالوحدة: أسرة (زوج وزوجة) أو عازب. dues/{رأس} = {t, m, p} و dues/{عضو تاني} = {u: رأس}
    const dues = {}; (await db.collection('dues').get()).forEach(d => dues[d.id] = d.data());
    const ok = u => u && u.status === 'active' && u.role !== 'kid';
    let people = 0, devs = 0;
    // الوحدات: كل وثيقة رأس (أسرة أو عازب من ملف الأسرة أو اتضافت) + أي عضو مسجّل مش داخل في وحدة
    const units = [], cov = new Set();
    for (const [h, d] of Object.entries(dues)) { if (d.u || !(d.n || d.m || d.t)) continue; const m = d.m || [h]; m.forEach(x => cov.add(x)); units.push({ h, d, m }); }
    for (const [h, d] of Object.entries(dues)) if (d.u) cov.add(h);
    for (const [h, u] of Object.entries(users)) if (ok(u) && !cov.has(h)) units.push({ h, d: {}, m: [h] });
    for (const { h: uh, d: d0, m } of units) {
      const mem = m.filter(x => ok(users[x]));
      if (!mem.length) continue;
      const u = users[mem[0]];
      const p = d0.p || {}, fam = (d0.t || (((u.kc || []).length || (u.kids || []).length) ? 'f' : 's')) === 'f';
      const cr = mem.map(x => String(users[x]?.created || '').slice(0, 7)).filter(Boolean).sort()[0] || dc.start;
      const from = d0.n ? dc.start : (cr > dc.start ? cr : dc.start);
      const un = months.filter(k => k >= from && !p[k]);
      if (!un.length) continue;
      const mine = toks.filter(x => mem.includes(x.h)); if (!mine.length) continue;
      const ar = un.map(k => MON[+k.slice(5) - 1] + ' ' + AR(+k.slice(0, 4))), en = un.map(k => MON_EN[+k.slice(5) - 1] + ' ' + k.slice(0, 4));
      const wA = fam ? 'اشتراك الأسرة' : 'اشتراكك', wE = fam ? 'The family subscription' : 'Your subscription';
      devs += await sendL(mine, {
        ar: { title: '💳 تذكير بالاشتراك الشهري', body: un.length === 1 ? `${wA} لشهر ${ar[0]} لسه مااتسجلش إنه مدفوع.` : `${wA} عليه ${AR(un.length)} شهور: ${ar.join('، ')}.`, link: APP + '#home', tag: 'dues' },
        en: { title: '💳 Monthly subscription reminder', body: un.length === 1 ? `${wE} for ${en[0]} hasn't been marked as paid yet.` : `${wE} has ${un.length} months due: ${en.join(', ')}.`, link: APP + '#home', tag: 'dues' },
      });
      people++;
    }
    console.log(`dues reminders: ${people} units, ${devs} devices`);
    patch.duesDay = today;
  }
}

// ٢) طلبات جديدة للأمين العام
const pend = Object.entries(users).filter(([, u]) => u.status === 'pending');
const resets = (await db.collection('resets').get()).docs;
const prayers = (await db.collection('prayers').get()).docs;
const seen = state.seen || { u: [], r: [], p: [] };
const nu = pend.filter(([id]) => !seen.u.includes(id)), nr = resets.filter(d => !seen.r.includes(d.id)), np = prayers.filter(d => !seen.p.includes(d.id));
const lines = [], linesEn = [];
if (nu.length) { lines.push((nu.length === 1 ? 'طلب تسجيل جديد: ' : `${AR(nu.length)} طلبات تسجيل جديدة: `) + nu.map(([, u]) => u.name).join('، ')); linesEn.push((nu.length === 1 ? 'New registration request: ' : `${nu.length} new registration requests: `) + nu.map(([, u]) => u.name).join(', ')); }
if (nr.length) { lines.push((nr.length === 1 ? 'طلب إلغاء رقم سري' : `${AR(nr.length)} طلبات إلغاء رقم سري`)); linesEn.push(nr.length === 1 ? 'PIN reset request' : `${nr.length} PIN reset requests`); }
if (np.length) { const who = np.map(d => d.data().name || '').filter(Boolean); lines.push((np.length === 1 ? 'طلب صلاة جديد' : `${AR(np.length)} طلبات صلاة جديدة`) + ': ' + who.join('، ')); linesEn.push((np.length === 1 ? 'New prayer request' : `${np.length} new prayer requests`) + ': ' + who.join(', ')); }
// المسؤول يوصله كل حاجة، والأمين العام يوصله اللي يخص صلاحياته بس
const may = (u, p) => u.role === 'admin' || (u.role === 'sec' && (u.pm || []).includes(p));
const reqParts = [
  [nu.length, 'reg', lines.find(x => x.includes('تسجيل')), linesEn.find(x => x.includes('registration'))],
  [nr.length, 'roles', lines.find(x => x.includes('رقم سري')), linesEn.find(x => x.includes('PIN'))],
  [np.length, 'pray', lines.find(x => x.includes('صلاة')), linesEn.find(x => x.includes('prayer'))],
].filter(x => x[0]);
if (reqParts.length) {
  let sent = 0, cand = 0;
  for (const tk of toks) {
    const mine = reqParts.filter(([, p]) => may(tk.u, p));
    if (!mine.length) continue;
    cand++;
    sent += await sendL([tk], {
      ar: { title: 'MKG – طلبات جديدة', body: mine.map(x => x[2]).join('\n'), link: APP + '#settings', tag: 'requests' },
      en: { title: 'MKG – New requests', body: mine.map(x => x[3]).join('\n'), link: APP + '#settings', tag: 'requests' },
    });
  }
  console.log(`admin alert sent to ${sent}/${cand}: ${linesEn.join(' | ')}`);
}

// ٣) طلبات الترانيم لخدام الترانيم والكورال
// آخر أسبوعين بس – الطلبات القديمة اتبلّغت قبل كده
const hymns = (await db.collection('hymnReq').where('at', '>', new Date(Date.now() - 14 * 864e5).toISOString()).get()).docs;
const seenH = state.seen?.h;
const nh = seenH ? hymns.filter(d => !seenH.includes(d.id)) : [];
if (nh.length) {
  const ch = toks.filter(x => hasR(x.u, 'ch'));
  const t = nh.map(d => d.data()).map(x => `«${x.t}» – ${x.name || ''}`);
  const n = await sendL(ch, {
    ar: { title: nh.length === 1 ? '🎵 طلب ترنيمة جديد' : `🎵 ${AR(nh.length)} طلبات ترانيم جديدة`, body: t.join('\n'), link: APP + '#family', tag: 'hymns' },
    en: { title: nh.length === 1 ? '🎵 New hymn request' : `🎵 ${nh.length} new hymn requests`, body: t.join('\n').replace(/[«»]/g, '"'), link: APP + '#family', tag: 'hymns' },
  });
  console.log(`hymn alert sent to ${n}/${ch.length}`);
}
// ٤) طلبات تسجيل مدارس الأحد لأمين الخدمة
const nsk = nu.filter(([, u]) => u.sk);
if (nsk.length) {
  const sh = toks.filter(x => hasR(x.u, 'ssh'));
  const names = nsk.map(([, u]) => u.name);
  const n = await sendL(sh, {
    ar: { title: '🧒 طلبات تسجيل مدارس الأحد', body: names.join('، '), link: APP + '#school', tag: 'skreq' },
    en: { title: '🧒 Sunday School registration requests', body: names.join(', '), link: APP + '#school', tag: 'skreq' },
  });
  console.log(`ssh alert sent to ${n}/${sh.length}`);
}

// ٥) رسايل محادثات الفصول و«فصل الخدام» وشاتات خدام الترانيم والاجتماع والافتقاد، وقناة «تنبيهات الأسرة» لكل غير الأطفال
const CLS = { h: 'فصل الملائكة', p1: 'أولى وتانية ابتدائي', p3: 'تالتة ورابعة ابتدائي', p5: 'خامسة وسادسة ابتدائي', e: 'إعدادي', s: 'ثانوي', u: 'جامعة وخريجين', staff: 'فصل الخدام', sch: 'خدام الترانيم والكورال', smt: 'خدام الاجتماع', svs: 'خدام الافتقاد', ann: 'تنبيهات الأسرة' };
const CLS_EN = { h: 'Angels class', p1: 'Grades 1–2', p3: 'Grades 3–4', p5: 'Grades 5–6', e: 'Middle school', s: 'High school', u: 'University & graduates', staff: 'Servants’ room', sch: 'Hymns & choir servants', smt: 'Meeting servants', svs: 'Visitation servants', ann: 'Family announcements' };
// المسؤول والأمين العام بيوصلهم إشعارات كل الشاتات
const inClass = (u, c) => (u.role === 'admin' || u.role === 'sec') ? true : c === 'ann' ? u.role !== 'kid' : c === 'staff' ? (hasR(u, 'ss') || hasR(u, 'ssh'))
  : c === 'sch' ? (hasR(u, 'ch') || hasR(u, 'ssh')) : c === 'smt' ? (hasR(u, 'mt') || hasR(u, 'ssh')) : c === 'svs' ? (hasR(u, 'visit') || hasR(u, 'ssh'))
  : (hasR(u, 'ssh') || ((u.role === 'ss' || u.role === 'kid') && u.cls === c) || ((u.xs || []).includes('ss') && u.xc === c) || (u.kc || []).includes(c));
if (!state.ccAt) patch.ccAt = new Date().toISOString();
else {
  const msgs = (await db.collection('cchat').where('at', '>', state.ccAt).get()).docs.map(d => d.data());
  if (msgs.length) {
    patch.ccAt = msgs.reduce((m, x) => x.at > m ? x.at : m, state.ccAt);
    const byC = {}; msgs.sort((a, b) => a.at.localeCompare(b.at)).forEach(x => (byC[x.c] ??= []).push(x));
    for (const [c, L] of Object.entries(byC)) {
      const last = L.slice(-3).map(x => `${x.name}${x.as ? ' (' + x.as + ')' : ''}: ${x.t || (x.th ? '📷' : x.loc ? '📍' : '')}`.slice(0, 160));
      const senders = new Set(L.map(x => x.by));
      const to = toks.filter(x => inClass(x.u, c) && !(senders.size === 1 && senders.has(x.h)));
      const n = await sendL(to, {
        ar: { title: `${c === 'ann' ? '📢' : '💬'} ${CLS[c] || c}` + (L.length > 1 ? ` – ${AR(L.length)} ${c === 'ann' ? 'تنبيهات' : 'رسايل'} جديدة` : ''), body: last.join('\n'), link: APP + '#room-' + c, tag: c === 'ann' ? 'ann-' + L[L.length - 1].at : 'cc-' + c },
        en: { title: `${c === 'ann' ? '📢' : '💬'} ${CLS_EN[c] || c}` + (L.length > 1 ? ` – ${L.length} new ${c === 'ann' ? 'announcements' : 'messages'}` : ''), body: last.join('\n'), link: APP + '#room-' + c, tag: c === 'ann' ? 'ann-' + L[L.length - 1].at : 'cc-' + c },
      });
      console.log(`class chat ${c}: ${L.length} msgs → ${n}/${to.length}`);
    }
  }
}

// ٨) شات مارمينا والبابا كيرلس: إشعار مجمّع لكل غير الأطفال (إلا اللي كاتم)، والإعلانات توصل للكل
if (!state.gAt) patch.gAt = new Date().toISOString();
else {
  const msgs = (await db.collection('gchat').where('at', '>', state.gAt).get()).docs.map(d => d.data())
    .sort((a, b) => a.at.localeCompare(b.at));
  if (msgs.length) {
    patch.gAt = msgs[msgs.length - 1].at;
    const what = (x, l) => x.t ? x.t : x.th ? (l === 'en' ? '📷 Photo' : '📷 صورة') : x.loc ? (l === 'en' ? '📍 Location' : '📍 موقع') : '';
    const line = (x, l) => `${x.name}: ${what(x, l)}`.slice(0, 160);
    const chatters = toks.filter(x => x.u.role !== 'kid');
    const anns = msgs.filter(x => x.ann === true), rest = msgs.filter(x => x.ann !== true);
    for (const a of anns) {
      const to = chatters.filter(x => x.h !== a.by);
      const n = await sendL(to, {
        ar: { title: '📣 إعلان في شات الأسرة', body: line(a, 'ar'), link: APP + '#chat', tag: 'gann-' + a.at },
        en: { title: '📣 Announcement in family chat', body: line(a, 'en'), link: APP + '#chat', tag: 'gann-' + a.at },
      });
      console.log(`chat announcement → ${n}/${to.length}`);
    }
    if (rest.length) {
      const senders = new Set(rest.map(x => x.by));
      const to = chatters.filter(x => !x.m && !(senders.size === 1 && senders.has(x.h)));
      const n = await sendL(to, {
        ar: { title: '💬 ' + (rest.length > 1 ? `${AR(rest.length)} رسايل جديدة في شات الأسرة` : 'رسالة جديدة في شات الأسرة'), body: rest.slice(-3).map(x => line(x, 'ar')).join('\n'), link: APP + '#chat', tag: 'gchat' },
        en: { title: '💬 ' + (rest.length > 1 ? `${rest.length} new messages in family chat` : 'New message in family chat'), body: rest.slice(-3).map(x => line(x, 'en')).join('\n'), link: APP + '#chat', tag: 'gchat' },
      });
      console.log(`general chat: ${rest.length} msgs → ${n}/${to.length}`);
    }
  }
}

patch.seen = { u: pend.map(([id]) => id), r: resets.map(d => d.id), p: prayers.map(d => d.id), h: hymns.map(d => d.id) };
patch.lastRun = new Date().toISOString();
await stateRef.set(patch, { merge: true });
if (deadToks.length) { for (const t of deadToks) delete roster.toks[t]; await rosterRef.set(roster); }

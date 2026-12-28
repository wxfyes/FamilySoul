/**
 * 对话后处理与发音人管道：
 * 包含在场人员约束校验、角色花名归一化、口述收入确定性落账、长久记忆压缩与记账员回执提取。
 * 从 pet-service.js 剥离，职责纯化。
 */

import { cleanSpeakerLabel, cleanRoleLabel, cnNum } from './text-utils.js';
import { loadState, saveState } from '../world/state.js';
import { parseWorldTags, applyWorldTags } from '../world/dispatch.js';
import { appendLedger } from '../world/ledger.js';

/**
 * 校验回复中涉及的发音人是否在场，剔除不在场的人说的台词
 */
export function enforcePresence(text, allowedNames, knownNames = []) {
  const cleanAllowed = (allowedNames || []).flatMap((n) => {
    const c = cleanSpeakerLabel(n);
    return [c, c.length > 2 ? c.slice(-2) : c];
  }).filter(Boolean);

  const segs = String(text || '').split(/(?=【[^】\n]{1,12}】)/);
  const kept = [];
  const dropped = [];
  for (const seg of segs) {
    if (!seg) continue;
    const m = seg.match(/^【([^】\n]{1,12})】/);
    if (!m) {
      kept.push(seg);
      continue;
    }
    const rawSpeaker = m[1].trim();
    if (/^天道/.test(rawSpeaker)) {
      kept.push(seg);
      continue;
    }
    const pureSpeaker = cleanSpeakerLabel(rawSpeaker);
    const pureShort = pureSpeaker.length > 2 ? pureSpeaker.slice(-2) : pureSpeaker;

    // 只有「账本里真有的人」才算说话人；动作描写不参与在场删除
    const isKnown = (knownNames || []).some((n) => {
      const cn = cleanSpeakerLabel(n);
      return cn && (pureSpeaker.includes(cn) || cn.includes(pureSpeaker));
    });
    if (!isKnown) {
      kept.push(seg);
      continue;
    }

    const isAllowed = cleanAllowed.some(
      (a) => a && (pureSpeaker.includes(a) || a.includes(pureSpeaker) || pureShort === a),
    );
    if (isAllowed) {
      kept.push(seg);
    } else {
      dropped.push(rawSpeaker);
    }
  }
  const out = kept.join('').trim();
  return { text: out, dropped };
}

/**
 * 统一说话人花名：模型写成「【沈婉儿】」「【婉儿】」都归一到「【正妻·婉儿】」
 */
export function normalizeSpeakers(text, dataDir) {
  try {
    const world = (dataDir && typeof dataDir === 'object' && dataDir.actors) ? dataDir : loadState(dataDir);
    const map = new Map();

    const husLoc = world.actors?.husband?.location || '';
    const allActors = Object.values(world.actors || {}).filter((a) => a?.name && a.id !== 'husband' && a.name !== '王甯');
    // 同名消歧：低优先级（早年离线 usr_ 游侠号/不在场者）先写，高优先级（在场者、正式红颜/皇室/家眷）后写覆盖，杜绝「游侠·苏晚晴」抢走「翰林千金·苏晚晴」
    const prioOf = (a) => {
      let s = 0;
      if (!a.dead) s += 10;
      if (husLoc && a.location === husLoc) s += 100;
      if (!String(a.id || '').startsWith('usr_')) s += 30;
      if (a.royal || a.household || a.origin === 'admirer') s += 20;
      return s;
    };
    allActors.sort((x, y) => prioOf(x) - prioOf(y));

    for (const a of allActors) {
      const short = a.name.length > 2 ? a.name.slice(-2) : a.name;
      const roleTitle = cleanRoleLabel(a.role || a.title || a.label);
      const label = roleTitle ? `${roleTitle}·${short}` : a.name;
      map.set(a.name, label);
      if (short !== a.name) map.set(short, label);
    }
    // 尊称与身份反向归一映射：解决大模型只写【正妻】、【二房】等导致丢失名字的问题
    if (world.actors?.waner) {
      map.set('沈婉儿', '正妻·婉儿');
      map.set('婉儿', '正妻·婉儿');
      map.set('正妻', '正妻·婉儿');
      map.set('大娘子', '正妻·婉儿');
      map.set('少夫人', '正妻·婉儿');
      map.set('正室', '正妻·婉儿');
    }
    if (world.actors?.yunnia) {
      map.set('林芸娘', '二房·芸娘');
      map.set('芸娘', '二房·芸娘');
      map.set('二房', '二房·芸娘');
      map.set('二娘子', '二房·芸娘');
      map.set('如夫人', '二房·芸娘');
      map.set('侧妾', '二房·芸娘');
    }
    if (world.actors?.xiaocui) {
      map.set('小翠', '贴身丫鬟·小翠');
      map.set('丫鬟', '贴身丫鬟·小翠');
      map.set('丫鬟·小翠', '贴身丫鬟·小翠');
      map.set('通房丫鬟', '贴身丫鬟·小翠');
      map.set('通房丫鬟·小翠', '贴身丫鬟·小翠');
      map.set('大丫鬟', '贴身丫鬟·小翠');
      map.set('大丫鬟·小翠', '贴身丫鬟·小翠');
    }
    map.set('杨采儿', '知府千金·采儿');
    map.set('采儿', '知府千金·采儿');
    map.set('杨大小姐', '知府千金·采儿');
    map.set('知府千金', '知府千金·采儿');
    map.set('知府·采儿', '知府千金·采儿');
    if (world.actors?.liuwenxia) {
      map.set('刘文霞', '老板娘·紫嫣');
      map.set('文霞', '老板娘·紫嫣');
      map.set('紫嫣', '老板娘·紫嫣');
    }
    if (world.actors?.zhanjing) {
      map.set('战静', '二房·静儿');
      map.set('静儿', '二房·静儿');
      map.set('发妻·静儿', '二房·静儿');
      map.set('县衙书吏·静儿', '二房·静儿');
      map.set('书吏·静儿', '二房·静儿');
      map.set('随娘子', '二房·静儿');
    }
    let res = String(text || '').replace(/【([^】\n]{1,10})】/g, (whole, name) => {
      const hit = map.get(String(name).trim());
      return hit ? `【${hit}】` : whole;
    });
    // 治理【姓名·姓名】重复的缺陷（如【陈二·陈二】 -> 【伙计·陈二】）
    res = res.replace(/【([^·】\n]{1,6})[·・]\1】/g, (m0, dupName) => {
      const a = Object.values(world.actors || {}).find((x) => x && (x.name === dupName || x.name?.endsWith(dupName)));
      if (a) {
        const r = cleanRoleLabel(a.role || a.title) || '伙计';
        return `【${r}·${dupName}】`;
      }
      return `【${dupName}】`;
    });
    // 治理残缺括号头衔（如【跑商路）·勋柱】 -> 【掌柜·勋柱】）
    res = res.replace(/【[^】\n]*?[)）]\s*[·・]?\s*([^】\n]{1,6})】/g, (m0, actName) => {
      const a = Object.values(world.actors || {}).find((x) => x && (x.name === actName || x.name?.endsWith(actName)));
      const r = cleanRoleLabel(a?.role || a?.title) || '掌柜';
      return `【${r}·${actName}】`;
    });
    // 容错：如果模型输出 "张三：“台词”" 而漏了方括号，自动补齐 "【张三】：“台词”"
    for (const [name, label] of map.entries()) {
      if (name.length >= 2) {
        const rawRegex = new RegExp(`(^|\\n)(${name})\\s*[:：]\\s*([“"'])`, 'g');
        res = res.replace(rawRegex, `$1【${label}】：$3`);
      }
    }

    // 治理男性角色被大模型误套正妻人设自称“妾身/奴婢”的荒唐问题
    const segs = res.split(/(?=【[^】\n]{1,12}】)/);
    const correctedSegs = segs.map((seg) => {
      const spkMatch = seg.match(/^【([^】\n]{1,12})】/);
      if (!spkMatch) return seg;
      const spk = spkMatch[1].trim();
      // 判断说话人是否为男性（严禁裸单字「公」误杀「公主」，并完整覆盖皇室/后宫/妻妾女性头衔）
      const actor = Object.values(world.actors || {}).find(
        (a) => a && (a.name === spk || spk.includes(a.name) || (a.name && spk.endsWith(a.name)))
      );
      const isFemale = (actor && actor.gender === 'female') ||
        /公主|郡主|太后|皇后|贵妃|淑妃|德妃|贤妃|良妃|宸妃|妃|嫔|美人|贵人|才人|宫女|正妻|平妻|正室|侧室|二房|如夫人|通房|夫人|小姐|千金|闺秀|才女|妻|妾|娘|妹|姐|丫鬟|女|姑|妇|婆/.test(spk);
      const isMale = !isFemale && (
        (actor && actor.gender === 'male') ||
        /叔|爷|伯|公公|太监|国公|公爷|老太公|艄公|男|生|掌柜|账房|大厨|伙计|护院|家丁|大人|总商|捕快|师爷|小二|小厮|兄|爹|汉|皇帝|皇子|亲王/.test(spk)
      );

      if (isMale && !isFemale) {
        // 男性严禁自称妾身、奴婢、小女
        let cSeg = seg;
        // 如果是长者、乡绅、士人、客商
        if (/乡绅|老|叔|爷|伯|国公|公爷|老太公|大人|总商|汪德润|袁/.test(spk)) {
          cSeg = cSeg.replace(/妾身/g, '老夫').replace(/奴婢/g, '在下').replace(/小女/g, '在下');
        } else if (/掌柜|账房|大厨|伙计|护院|小二|小厮|小的/.test(spk)) {
          cSeg = cSeg.replace(/妾身/g, '小的').replace(/奴婢/g, '小的').replace(/小女/g, '小的');
        } else {
          cSeg = cSeg.replace(/妾身/g, '在下').replace(/奴婢/g, '在下').replace(/小女/g, '在下');
        }
        return cSeg;
      }
      return seg;
    });
    res = correctedSegs.join('');

    // 治理沈婉儿擅自对暗号的神经质台词（严禁无暗号输入时冒出 12345--上山打老虎）
    res = res.replace(/(?:^|\n)\s*12345\s*[-——]*\s*上山打老虎[^\n]*\n?/g, '\n');
    res = res.replace(/……上山打老虎[。.]*/g, '');

    // 治理同室在场时谎称眼前人物在暖阁/在东厢房/没到齐的严重逻辑违和
    res = res.replace(/芸娘妹妹在暖阁[，,]\s*静儿妹妹还在东厢房点人手呢[，,]\s*哪里就都到齐了/g, '芸娘妹妹与静儿妹妹也都在这儿候着相公呢，瞧相公急的');
    res = res.replace(/(?:芸娘|静儿)(?:妹妹)?还在(?:东厢房|暖阁|别处)[^，。！？\n]*[，。！？]\s*哪里就都到齐了/g, '妹妹们都在这儿候着相公呢');

    return res.trim();
  } catch {
    return text;
  }
}

/**
 * 确定性记账：相公话里明确说了「日入 N 两」，就直接把产业营收改过去。
 */
export function applyStatedIncome(userText, dataDir) {
  try {
    const say = String(userText || "");
    const m = say.match(/(?:日入|每天|每日|一天|日进)[^0-9一二三四五六七八九十百千]{0,16}([0-9]+(?:\.[0-9]+)?|[一二三四五六七八九十百千]+)\s*两/);
    if (!m) return [];
    const value = /^[0-9]/.test(String(m[1])) ? Number(m[1]) : cnNum(m[1]);
    const world = loadState(dataDir);
    const props = Array.isArray(world.assets?.properties) ? world.assets.properties : [];
    if (props.length === 0) return [];
    const opened = /开张|营业|开业/.test(say);
    const bizWord = /(日入|日进|营收|流水|进项|开张|营业|开业|每天|每日|一天)/.test(say);
    if (!bizWord) return [];
    const named = props.find((p) => { const nm = String(p.name || ""); for (let n = nm.length; n >= 2; n--) { for (let i = 0; i + n <= nm.length; i++) { if (say.includes(nm.slice(i, i + n))) return true; } } return false; });
    const openedWord = /开张|营业|开业/.test(say);
    const newShop = /(开|新开|盘下|置办)[^，。]{0,6}(店|铺|庄|楼|行|坊|号)/.test(say);
    if (!named && !openedWord && !newShop) return [];
    const expense = /(花|用掉|喝|吃|买|付给|欠|还了|赏|赌|输)/.test(say);
    if (expense && !openedWord) return [];
    if (!named && newShop) {
      const nm = ((say.match(/(?:开|新开|盘下|置办)[^，。]{0,6}?([\u4e00-\u9fa5]{2,8}(?:店|铺|庄|楼|行|坊|号))/) || [])[1] || "").replace(/^(?:一间|一家|一个|一座|一|间|家|个|座|条|处)/, "");
      if (nm && !props.some((x) => x.name === nm)) {
        world.flags.propSeq = (Number(world.flags.propSeq) || 0) + 1;
        world.assets.properties = props;
        let placeId = null;
        const pm = say.match(/在\s*([\u4e00-\u9fa5]{2,8}?)(?:开|盘|置|租|买|，|。|$)/);
        if (pm) {
          const want = pm[1].trim().replace(/(新|的|那边|附近|里|处|一带)$/u, "");
          placeId = Object.keys(world.places || {}).find((id) => {
            const n = String(world.places[id]?.name || "");
            return n && (n.includes(want) || want.includes(n));
          }) || null;
          if (!placeId && want.length >= 2) {
            world.flags.placeSeq = (Number(world.flags.placeSeq) || 0) + 1;
            placeId = `place_${world.flags.placeSeq}`;
            world.places[placeId] = { name: want, exits: ["street"], dynamic: true };
          }
        }
        let staff = 0;
        const sm = say.match(/([0-9]+|[一二三四五六七八九十]+)\s*个?\s*(?:伙计|人手|伙计|帮工|小二)/);
        if (sm) staff = /^[0-9]/.test(sm[1]) ? Number(sm[1]) : cnNum(sm[1]);
        let keeper = null;
        for (const a of Object.values(world.actors || {})) {
          if (a?.name && say.includes(a.name)) { keeper = a.id; break; }
        }
        world.flags.propSeq = (Number(world.flags.propSeq) || 0) + 1;
        world.assets.properties = props;
        props.push({ id: `prop_${world.flags.propSeq}`, name: nm, kind: "shops", incomePerDay: value, status: "已开张", place: placeId, keeper, staff, openedDay: world.clock.day });
        saveState(dataDir, world);
        console.log(`[Ledger] 新开产业：${nm} 日入 ${value} 两`);
        return [`新产业:${nm}`];
      }
    }
    const target = named || props.find((p) => !(Number(p.incomePerDay) > 0)) || props[0];
    if (!target) return [];
    const before = Number(target.incomePerDay) || 0;
    target.incomePerDay = value;
    if (opened) target.status = "已开张";
    for (const pr of world.promises || []) {
      if (!pr.done && opened && /开张|开业/.test(String(pr.text || ""))) {
        pr.done = true;
        pr.doneDay = world.clock.day;
      }
    }
    saveState(dataDir, world);
    console.log(`[Ledger] 按相公口述落账：${target.name} 日入 ${value} 两${opened ? "（已开张）" : ""}（原 ${before}）`);
    return [`${target.name} 日入${value}两`];
  } catch (err) {
    console.warn("[Ledger] 口述落账失败：", err.message);
    return [];
  }
}

/**
 * 掌柜/账房递定金收条，相公批复时真实入账进流水
 */
export function applyStatedDeposit(userText, lastMsgText, { dataDir } = {}) {
  try {
    const say = String(userText || '').trim();
    const prev = String(lastMsgText || '').trim();
    if (!/(?:好|好的|成|妥|行|准|准了|收下|好嘞|知道了|办妥|结清|准奏|阅|允|行吧)/.test(say)) return [];

    const applied = [];
    const world = loadState(dataDir);

    // 提取业务标题
    let title = '产业大单定金';
    if (/汪总商|汪老夫人|天字阁|寿宴/.test(prev)) title = '运河大酒楼·汪总商寿宴定金';
    else if (/知府|衙门|官宴/.test(prev)) title = '运河大酒楼·官席定金';
    else if (/茶|货栈/.test(prev)) title = '茶坊货栈大宗定金';

    // 1. 定金落账：只在"还欠/尾款"之前找定金金额，别把尾款又当定金收一遍
    const head = prev.split(/(?:还欠|尾款|余款|尚欠)/)[0];
    const m = head.match(/([0-9]+(?:\.[0-9]+)?|[一二三四五六七八九十百千]+)\s*两(?:纹银)?\s*(?:的)?\s*(?:定金|订金|货款)/)
      || head.match(/(?:定金|订金|货款)[^0-9一二三四五六七八九十百千]{0,16}([0-9]+(?:\.[0-9]+)?|[一二三四五六七八九十百千]+)\s*两/);
    if (m) {
      const amount = /^[0-9]/.test(String(m[1])) ? Number(m[1]) : cnNum(m[1]);
      if (amount > 0) {
        const ledger = Array.isArray(world.ledger) ? world.ledger : [];
        const already = ledger.slice(-12).some((e) => e && Math.abs(e.delta - amount) < 0.01 && e.day === world.clock?.day && /(?:定金|定银|寿宴|大单)/.test(e.title || ''));
        if (!already) {
          world.assets = world.assets || {};
          world.assets.silver = Math.round(((Number(world.assets.silver) || 0) + amount) * 100) / 100;
          appendLedger(world, { delta: amount, title, by: 'husband' });
          applied.push(`${title}+${amount}两`);
          console.log(`[Ledger] 定金真实落账入库：${title} +${amount}两（现银结余 ${world.assets.silver}两）`);
        }
      }
    }

    // 2. 尾款债权字据立项（不受定金是否已入限制）
    const mBal = prev.match(/(?:还欠|尾款|余款)[^0-9一二三四五六七八九十百千]{0,16}([0-9]+(?:\.[0-9]+)?|[一二三四五六七八九十百千]+)\s*两/);
    if (mBal) {
      const balAmt = /^[0-9]/.test(String(mBal[1])) ? Number(mBal[1]) : cnNum(mBal[1]);
      if (balAmt > 0) {
        world.promises = Array.isArray(world.promises) ? world.promises : [];
        const hasBal = world.promises.some((p) => p && !p.done && p.orderBalance === balAmt);
        if (!hasBal) {
          world.promises.push({
            id: `bal_${Date.now()}`,
            text: `${title}余款`,
            orderBalance: balAmt,
            from: 'wang_zongshang',
            due: (Number(world.clock?.day) || 20) + 1,
            at: Number(world.clock?.day) || 20,
            done: false,
          });
          applied.push(`${title}余款字据${balAmt}两`);
          console.log(`[Ledger] 商单尾款字据立项：${title}余款 ${balAmt} 两，约定办妥结清`);
        }
      }
    }

    if (applied.length > 0) saveState(dataDir, world);
    return applied;
  } catch (err) {
    console.warn('[Ledger] 定金与商单尾款落账失败：', err.message);
    return [];
  }
}

/**
 * 记忆压缩归档
 */
export async function compactMemories(batch, { llmClient, dataDir } = {}) {
  try {
    if (!llmClient || !llmClient.isReady()) return 0;
    if (!Array.isArray(batch) || batch.length < 6) return 0;
    const transcript = batch
      .map((m) => `${m.role === 'user' ? '相公' : '她'}：${String(m.text || '').slice(0, 200)}`)
      .join('\n');
    const res = await llmClient.complete({
      system: [
        '你是记忆整理员。从下面这段旧对话里提炼 2~5 条**值得长久记住的事实**。',
        '要记的是：谁做了什么、答应过什么、关系发生了什么变化、有什么只有他们知道的事。',
        '每条一句话，不超过 30 字，用第三人称写。',
        '只输出回执行，不要解释：[[world:remember text="一句话"]]',
      ].join('\n'),
      messages: [{ role: 'user', content: transcript }],
      maxTokens: 320,
      temperature: 0.3,
    });
    const { ops } = parseWorldTags(res.text);
    const remembers = ops.filter((o) => o.kind === 'remember');
    if (remembers.length === 0) return 0;
    const applied = applyWorldTags(dataDir, remembers);
    if (applied.length > 0) console.log(`[Memory] 自动压缩归档 ${applied.length} 条：${applied.join('、')}`);
    return applied.length;
  } catch (err) {
    console.warn('[Memory] 压缩失败：', err.message);
    return 0;
  }
}

/**
 * 专职记账员
 */
export async function extractReceipt({
  userText = '',
  replyText = '',
  memberKey = 'husband',
  roleName = null,
  llmClient,
  dataDir,
  viewerActorId = null,
} = {}) {
  try {
    if (!llmClient || !llmClient.isReady()) return [];
    if (!replyText || replyText.trim().length < 6) return [];
    let roster = '';
    let props = '';
    let w0 = null;
    try { w0 = loadState(dataDir); } catch {} 
    try {
      const w0p = w0 || loadState(dataDir);
      props = (w0p.assets?.properties || [])
        .map((p) => `${p.name}(id=${p.id}, 日入${p.incomePerDay}, ${p.status || ''})`)
        .join(' / ') || '（无）';
    } catch {
      props = '（无）';
    }
    let curPlaceName = '';
    let curCity = '临江府';
    let royalSummary = '';
    try {
      const w0a = w0 || loadState(dataDir);
      const myLoc = (viewerActorId ? w0a.actors?.[viewerActorId] : w0a.actors?.husband)?.location || '';
      curPlaceName = w0a.places?.[myLoc]?.name || '';
      curCity = w0a.places?.[myLoc]?.city || (/^(palace_|capital_)/.test(myLoc) ? '京城' : '临江府');
      const hereRoster = Object.values(w0a.actors || {})
        .filter((a) => a && !a.dead && a.name && a.kind !== 'human' && (a.location === myLoc || a.household || a.royal))
        .slice(0, 26)
        .map((a) => `${a.name}(${a.id}${a.role ? ',' + a.role : ''})`);
      roster = hereRoster.join('、');
      const hasDowager = Object.values(w0a.actors || {}).some((a) => a && !a.dead && /皇太后|太后/.test(`${a.role || ''} ${a.title || ''} ${a.name || ''}`));
      const hasPalaceMomo = Object.values(w0a.actors || {}).some((a) => a && !a.dead && /慈宁宫|太后/.test(`${a.role || ''} ${a.desc || ''}`) && /嬷嬷/.test(`${a.name || ''} ${a.role || ''}`));
      royalSummary = `太后已入世=${hasDowager ? '是' : '否'}，慈宁宫掌事嬷嬷已入世=${hasPalaceMomo ? '是' : '否'}`;
    } catch {
      roster = '';
    }
    const curSpeaker = (viewerActorId && w0?.actors?.[viewerActorId]?.name) || (memberKey === 'husband' ? '相公王甯' : '女眷');
    // 🛡️ 绝对静态前缀缓存设计：固定规则全部放 system（100% 命中 DeepSeek 1折缓存），
    // 动态的「在场人物 / 产业清单 / 当前说话人」全部放 user 消息，彻底消灭 0 缓存全价计费！
    const system = [
      '你是世界账本记账员兼【天道自主创世官】。根据对话判断世界变化，只输出回执行，不要解释、不要写台词；没变化只输出 [[world:none]]。',
      '常用格式：',
      '- 关系：[[world:relation who=waner field=trust delta=+3]]（field 限 trust/desire/fear/grievance；赔罪哄人缓和记 grievance -6，撑腰维护记 trust +3 且 desire +2，动情暧昧记 desire +4~+8）',
      '- 银两进账：[[world:asset delta=+50 reason="客商定金"]]（仅限大单定金/货款进账且相公批复同意；严禁输出 spend 或负数 asset 静默扣银！）',
      '- 借还免债：[[world:loan to=liuwenxia amount=20 due=第40日]] / [[world:repay who=liuwenxia amount=20]] / [[world:forgive who=liuwenxia]]',
      '- 承诺/记忆/线索：[[world:promise due=世界日+天数 text="x"]] / [[world:remember text="值得记一辈子的事"]] / [[world:clue text="线索"]] / [[world:faction id=yamen delta=+5]]',
      '- 产业/雇人：[[world:income id=canal_restaurant set=18 status="已开张"]] / [[world:property name="城南布庄" set=10 status="已开张"]] / [[world:hire property="运河码头三层大酒楼" count=3]]',
      '- 【自主创世造人造景】：[[world:spawn name="周氏" title="皇太后" role="大乾圣母皇太后" gender="female" age=48 city="京城" place="紫禁城·慈宁宫（太后寝宫）" goals="稳固后宫礼法" secret="受人挑拨猜忌武臣"]] 或 [[world:spawn name="容嬷嬷" role="慈宁宫掌事老嬷嬷" gender="female" age=56 city="京城" place="紫禁城·慈宁宫（太后寝宫）" bondTo="empress_dowager" bondType="主仆" secret="暗中收受相党银钱向太后递话"]]；规则：只要对话里出现或推进了账本里尚无实体的关键剧情人物（如太后、告黑状的老嬷嬷、新冒出的御史/刺客/世家千金/商帮/太监），即使台词没报全名，你也必须主动赋予正经百家姓古风真名、身份、正确城市与专属宫殿/府邸（可造新地名，引擎自动落户），严禁漏造让人物只活在嘴上！但严禁把代词/动词残片（如宫人拿/江南百/杨大人）或已存在人物重复造人。',
      '- 有孕/人际：[[world:pregnant who=id]]（谁说自己有孕记谁，严禁张冠李戴）/ [[world:bond a=aji b=wangpo type=母子 score=40]]',
      '- 军政外交：[[world:troops field=guards delta=10]] / [[world:infra name=granary delta=1]] / [[world:siege city="临江府"]] / [[world:diplomacy to=beidi action=pay]] / [[world:ally a=husband b=liuwenxia]]',
      '- 人物跨建筑位移记 [[world:move who=id to=地点]]（严禁把门口/屋里等微动作记为 move）；杀天子先写 [[world:kill who=emperor]] 示警。',
    ].join('\n');

    const speakerLabel = viewerActorId ? `${curSpeaker}说` : '相公说';
    const replyLabel = viewerActorId ? '对方回' : '她回';
    const dynamicCtx = [
      `【当前账本】所在：${curPlaceName || '未知'}（${curCity}）；${royalSummary}；关键人物：${roster || '无'}；产业：${props}`,
      viewerActorId ? `【当前玩家】${curSpeaker}（id=${viewerActorId}，其称有孕只记给自己）` : '',
      `${speakerLabel}：${userText}`,
      `${replyLabel}：${replyText}`,
    ].filter(Boolean).join('\n');

    const res = await llmClient.complete({
      system,
      messages: [{ role: 'user', content: dynamicCtx }],
      maxTokens: 260,
      temperature: 0.2,
    });
    // 将记账员实际 token 消耗也记入成本统计，让面板与真实账单透明一致
    if (res?.usage) {
      try {
        const wStat = loadState(dataDir);
        wStat.flags = wStat.flags || {};
        const acc = wStat.flags.aiUsage || { rounds: 0, prompt: 0, hit: 0, miss: 0, completion: 0 };
        acc.prompt += Number(res.usage.prompt_tokens) || 0;
        acc.hit += Number(res.usage.prompt_cache_hit_tokens) || 0;
        acc.miss += Number(res.usage.prompt_cache_miss_tokens) || 0;
        acc.completion += Number(res.usage.completion_tokens) || 0;
        wStat.flags.aiUsage = acc;
        saveState(dataDir, wStat);
      } catch { /* 忽略 */ }
    }
    const { ops } = parseWorldTags(res.text);
    return ops.filter((o) => o.kind !== 'none');
  } catch (err) {
    console.warn('[World] 记账员失败：', err.message);
    return [];
  }
}

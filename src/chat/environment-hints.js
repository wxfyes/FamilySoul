/**
 * 环境实时动态事实构建器（静态规矩已全部迁入 system-prompt.js 静态缓存区以吃满 1 折前缀缓存）：
 * 本模块只输出与当前轮次/场所/话题直接相关的轻量实时动态事实，避免每轮全价重复灌注数千字固定教条。
 */

import { loadState, saveState } from '../world/state.js';
import { priceHint } from '../world/pricing.js';
import { describeRoom } from '../world/room-life.js';
import { personFacts } from '../world/person-facts.js';

const grainPrice = (world, city) => 0.85;
const priceAt = (world, city, item) => 1.2;

export function buildEnvironmentHints({
  dataDir,
  viewerActorId = 'husband',
  profileKey = 'husband',
  selfId = 'husband',
  say = '',
  readHistory = null,
  gate = null,
} = {}) {
  let hints = '';
  const sayStr = String(say || '');
  const w0 = (() => { try { return loadState(dataDir); } catch { return null; } })();
  const me0 = w0 ? (viewerActorId ? w0.actors?.[viewerActorId] : w0.actors?.husband) : null;
  const curLoc = me0?.location || '';
  const curPlaceName = String(w0?.places?.[curLoc]?.name || '');

  // 若相公说到"去某地"，只当商量：告诉天道别写"已经到了"
  try {
    if (/(去|往|到|上|回|进)(一|那|这|[\u4e00-\u9fa5]{2,6}(馆|铺|楼|坊|堂|店|院|阁|局|庄|街|巷|客栈|酒楼|茶坊|衙门))/.test(sayStr)) {
      hints += '（【规矩】相公说要动身只是商量，真正动身由界面点「出门」，本轮勿写"已经到了某处"。）\n';
    }
  } catch { /* 忽略 */ }

  // 仅在涉及钱财/物价/行情/买卖/开铺/账目时注入物价与家底实业明细（省每轮动态 token）
  const askMoneyOrBiz = /(钱|银|两|价|米|盐|茶|丝|铁|买|卖|开张|铺|酒楼|船|窑|兵工|镖|工坊|账|本钱|成本|收入|日入|盈利|家底|雇|月饷)/.test(sayStr);
  if (askMoneyOrBiz && w0) {
    try {
      const cityPx = Object.values(w0.cities || {}).find((c) => c && c.name && curPlaceName.includes(String(c.name).slice(0, 2)))?.name
        || Object.keys(w0.cities || {})[0] || '临江府';
      const g = grainPrice(w0, cityPx);
      hints += `（【物价行情】${priceHint()}；${cityPx}米${g.toFixed(2)}两/石，盐/茶/丝/铁各${priceAt(w0, cityPx, 'salt').toFixed(2)}两。）\n`;

      const silver = Number(w0.assets?.silver || 0);
      const props = Array.isArray(w0.assets?.properties) ? w0.assets.properties.filter(Boolean) : [];
      const dailyIncome = props.reduce((acc, p) => acc + (Number(p.incomePerDay) || 0), 0);
      hints += `（【王家家底】公账现银 ${silver.toFixed(1)} 两，${props.length} 处产业日净入约 ${dailyIncome.toFixed(1)} 两，主母沈婉儿心中有数，勿瞎猜少报。）\n`;
      if (props.length) {
        const summaryList = props.slice(0, 10).map((p) => {
          const mgr = Object.values(w0.actors || {}).find((a) => a && !a.dead && a.work === p.placeId);
          const mgrName = mgr ? mgr.name : (p.keeperName || '相公自掌');
          return `${p.name}(管:${mgrName},日入${Number(p.incomePerDay || 0).toFixed(0)}两)`;
        });
        hints += `（【名下产业】${summaryList.join('；')}）\n`;
      }
    } catch { /* 忽略 */ }
  }

  // 开场入世提示（仅新号第 0 轮）
  try {
    if (typeof readHistory === 'function' && w0) {
      const hist0 = readHistory(profileKey).messages || [];
      if (hist0.length === 0 && /^usr_/.test(String(selfId || ''))) {
        const meF0 = w0.actors?.[selfId] || w0.actors?.husband;
        const here0 = w0.places?.[meF0?.location];
        hints += `（【入世第一面】他刚入世，在「${here0?.name || '自家小院'}」，身怀 ${Number(meF0?.money ?? 2).toFixed(2)} 两碎银；照实写眼前情形，让他自己决定去向。）\n`;
      }
    }
  } catch { /* 忽略 */ }

  // 仅在涉及兵马/打仗/剿匪/军饷/官府/朝堂/京城时注入兵事、匪患与朝廷近况
  const askMilitaryOrCourt = /(兵|军|护院|家丁|剿|匪|寨|仗|攻城|粮|饷|朝廷|国库|皇上|陛下|京城|尚书|首辅|衙门|知府|知县|案|弹劾|天牢)/.test(sayStr)
    || /议事|军机|衙|殿|宫|营|校场|牢/.test(curPlaceName);
  if (askMilitaryOrCourt && w0) {
    try {
      const fj = (w0.factions || {}).wangjia;
      if (fj) {
        const kinds = fj.kinds || {};
        hints += `（【府中兵事】家丁${Number(kinds.guard) || 0}、护院${Number(kinds.retainer) || 0}、营兵${Number(kinds.army) || 0}（共${Number(fj.troops) || 0}人），月饷${(Number(fj.monthlyPay) || 0).toFixed(1)}两，存粮${(Number(fj.grain) || 0).toFixed(1)}石。）\n`;
      }
      const big = Object.values(w0.bandits || {}).filter((b) => b && Number(b.tier) >= 2).slice(0, 2);
      if (big.length) {
        hints += `（【匪患】${big.map((b) => `${b.name}(${b.homeCity},${b.strength}人)`).join('、')}）\n`;
      }
      const tr = w0.court?.treasury || {};
      const sil = Number(tr.silver) || 0;
      const status = sil <= 0 ? '国库已空' : (sil < 300 ? '国库拮据' : '国库尚可');
      hints += `（【朝廷国库】${sil.toFixed(1)}两（${status}））\n`;
    } catch { /* 忽略 */ }
  }

  // 街边摊子（仅在街/巷/市/码头）
  try {
    if (w0 && /街|巷|市|桥头|码头/.test(curPlaceName)) {
      const vendors = Object.values(w0.actors || {}).filter((a) => a && !a.dead && a.stall && a.location === curLoc);
      if (vendors.length) {
        hints += `（【街边摊子】${vendors.map((v) => `${v.name}卖${v.stall.word}(${Number(v.stall.price).toFixed(2)}两)`).join('；')}）\n`;
      }
    }
  } catch { /* 忽略 */ }

  // 相公明令侍寝：引擎把在场妻妾标成"今夜解禁"，不必暗号
  try {
    if (/(服侍|侍寝|要你|陪我睡|开始|继续|上来|宽衣|脱了)/.test(sayStr)) {
      const wT = loadState(dataDir);
      const meT = wT.actors?.[viewerActorId || 'husband'] || wT.actors?.husband;
      const dayT = Number(wT.clock?.day) || 1;
      const marked = [];
      for (const a of Object.values(wT.actors || {})) {
        if (!a || a.dead || a.location !== meT?.location) continue;
        if (!/正妻|如夫人|二房|侧室|妾|通房/.test(String(a.role || ''))) continue;
        a.intimacy = a.intimacy || { level: 0, tone: 0, lastAt: 0, ritual: 'solemn' };
        a.intimacy.ritual = 'unlocked';
        a.intimacy.tone = 3;
        a.intimacy.consentedDay = dayT;
        a.intimacy.lastAt = dayT;
        marked.push(a.name);
      }
      if (marked.length) {
        saveState(dataDir, wT);
        hints += `（【今夜已准】${marked.join('、')}已得相公明令，今夜解禁，放开服侍，不必请示。）\n`;
        console.log(`[Intimacy] 明令解禁：${marked.join('、')}`);
      }
    }
  } catch (err) { console.warn('[Intimacy] 解禁失败：', err.message); }

  // 提亲事件（仅待决时）
  try {
    const of2 = w0?.flags?.allianceOffer;
    if (of2 && of2.status === 'pending') {
      hints += `（【提亲】${of2.familyName}托媒婆欲将${of2.girlName}许为侧室，相公点头便成。）\n`;
    }
  } catch { /* 忽略 */ }

  // 此间陈设（极简版）
  try {
    if (w0) {
      const rd = describeRoom(w0, curLoc);
      if (rd && rd.furnish?.length) {
        hints += `（【此间陈设】${rd.name}：${rd.furnish.slice(0, 6).join('、')}。）\n`;
      }
    }
  } catch { /* 忽略 */ }

  // 在场者底细与习性（只针对真正此刻在场的非家眷/关键人物）
  try {
    if (w0) {
      const others = Object.values(w0.actors || {})
        .filter((a) => a && !a.dead && a.name && a.id !== (me0?.id || 'husband') && a.location === curLoc)
        .slice(0, 4);
      const facts = others
        .map((a) => {
          const t = personFacts(w0, a.id);
          return t ? `${a.name}：${t.replace('【你的底细】', '')}` : '';
        })
        .filter(Boolean);
      if (facts.length) hints += `（【在场者底细】${facts.join(' ／ ')}）\n`;

      const traitLines = others
        .filter((a) => a.traits && Object.keys(a.traits).length)
        .map((a) => `${a.name}：${Object.entries(a.traits).map(([k, v]) => `${k}${v}`).join('、')}`);
      if (traitLines.length) hints += `（【习性】${traitLines.join('；')}）\n`;
    }
  } catch { /* 忽略 */ }

  // 门禁阻力事实
  if (gate && gate.reasons && gate.reasons.length > 0) {
    hints += `（【门禁事实】${gate.reasons.join('；')}，绝不可让不在场者穿墙同行。）\n`;
  }
  if (gate && gate.alternatives && gate.alternatives.length > 0) {
    hints += `（【替代方案】${gate.alternatives.join('；')}）\n`;
  }

  return hints;
}

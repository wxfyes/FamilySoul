/**
 * 聊天里的“世界动作”：买米、赌、走货、叫人、遣人、去某处。
 *
 * 单一入口：聊天流程调用一次，返回要告诉玩家的【提示】。
 * 模型只管说话，这些都不许模型直接改世界。
 */

import { moveActor } from './position.js';
import { buyRice, sellRice, gamble, bribeOfficials, ensureDen, stockOf } from './goods.js';
import { startTradeRun, startNightMarket, drainBizNotices } from './business.js';
import { ensureItems, itemsOf, findItem, giveItem, prepareHouseholdItem, addItem } from './items.js';
import { findTargetActorInText } from './naming.js';
import { hireStaff } from './employment.js';
import { fallbackName } from './migration.js';
import { quellBandits } from './bandits.js';
import { callToArms, spawnMaids } from './warfare.js';
import { actorSeniority } from './turn-target.js';
import { materializeRoom } from './residence.js';
import { applyUnifiedIntents } from './intent-router.js';
import { summonGuards, dismissGuards, dispatchGarrison, reviewTroops, escortFamily, grantDivorce } from './military-dispatch.js';
import { autoResolveMatrimony } from './auto-matrimony.js';
import { syncAutoChronicle } from './auto-chronicle.js';

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

const cn2num = (raw) => {
  const t = String(raw || '').trim();
  if (/^\d+$/.test(t)) return Number(t);
  const d = { 零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
  let total = 0; let cur = 0;
  for (const ch of t) {
    if (d[ch] != null) cur = d[ch];
    else if (ch === '十') { total += (cur || 1) * 10; cur = 0; }
    else if (ch === '百') { total += (cur || 1) * 100; cur = 0; }
  }
  return total + cur;
};

const NUM = '[\\d一二两三四五六七八九十百千]+';

const hallOf = (world) => Object.keys(world.places || {}).find((id) => /议事厅/.test(String(world.places[id]?.name || '')))
  || Object.keys(world.places || {}).find((id) => /中堂|大厅|门厅/.test(String(world.places[id]?.name || '')));

const findByName = (world, name) => {
  const said = String(name || '').trim();
  if (!said) return null;
  return Object.values(world.actors || {}).find((a) => a && !a.dead && a.name
    && (a.name === said || a.name.endsWith(said) || (said.length > 2 && said.endsWith(a.name))));
};

const isOuterStaff = (a) => /家丁|护院|门房|小厮|马夫|车夫|脚夫/.test(String(a?.role || ''));
const isKin = (a) => String(a?.spouse || '') === 'husband' || /正妻|如夫人|二房|侧室|妾|通房|丫鬟|婆子|嬷嬷/.test(String(a?.role || ''));
const homeOf = (a) => a?.home || a?.quarters || null;

/**
 * @returns {string[]} 提示行（不含【提示】前缀）
 */
export function applyChatActions({ world, viewerId = 'husband', sayText = '' }) {
  const notices = [];
  let say = String(sayText || '');
  const me = world.actors?.[viewerId] || world.actors?.husband;
  if (!me) return notices;
  const day = num(world.clock?.day) || 1;

  // 统一意图入口先拆句：招人/调人/约定提醒先办，办完的句子不再交给旧正则重复执行
  try {
    const routed = applyUnifiedIntents({ world, viewerId, sayText: say });
    if (routed.notices.length) notices.push(...routed.notices);
    if (routed.handled.length) say = routed.remainingText;
  } catch (err) {
    console.warn('[Intent] 统一意图失败：', err.message);
  }

  // 暗号赴约：先说对了暗号，人才会来（同时支持历史老暗号与门户敲门唤醒门内亲密屋主）
  let signalTriggered = false;
  for (const s of world.signals || []) {
    if (!s || s.active === false || !s.signal || !say.includes(String(s.signal))) continue;
    if (s.placeId && me.location !== s.placeId) continue;
    const who = world.actors?.[s.actorId];
    if (!who || who.dead) continue;
    const mv = moveActor(world, who.id, me.location, 'world', '暗号赴约');
    if (mv?.ok) {
      s.active = false;
      s.usedAt = { day, hour: num(world.clock?.hour) };
      signalTriggered = true;
      notices.push(`（${who.name}听见暗号，从${s.placeName || '后门'}进来了。）`);
    } else {
      notices.push(`（暗号对上了，${who.name}却没能过来。）`);
    }
  }

  // 若活跃暗号未命中，但相公在门户/后门处敲出老暗号或叩门叫门（如「三短一长」「我来了」「开门」），
  // 自动唤醒一墙之隔（parent 建筑内）的亲密屋主或曾发过密信的约见人出来相迎，绝不吃闭门羹
  if (!signalTriggered) {
    const curPlace = world.places?.[me.location];
    const isGatePlace = Boolean(curPlace && (curPlace.use === 'gate' || /后门|大门|侧门|角门/.test(String(curPlace.name || ''))));
    const isKnockOrOldSig = /(三短一长|敲门|叩门|我来了|开门|在吗|有人吗|出来|暗号)/.test(say)
      || (world.signals || []).some((s) => s && s.signal && say.includes(String(s.signal)) && (!s.placeId || s.placeId === me.location));
    if (isGatePlace && isKnockOrOldSig) {
      const alreadyHere = Object.values(world.actors || {}).some(
        (a) => a && !a.dead && a.id !== me.id && a.location === me.location,
      );
      if (!alreadyHere) {
        // 1. 优先找历史信号绑定在当前门户的当事人
        let host = null;
        const oldSig = [...(world.signals || [])].reverse().find(
          (s) => s && s.actorId && (!s.placeId || s.placeId === me.location),
        );
        if (oldSig && world.actors?.[oldSig.actorId] && !world.actors[oldSig.actorId].dead) {
          host = world.actors[oldSig.actorId];
        }
        // 2. 否则找同一建筑 parent 内（或按地点名前缀如「翟家货栈·后门」→「翟家货栈」反查父建筑）与相公最亲密的屋主/相好
        let parentId = curPlace.parent || '';
        if (!parentId && String(curPlace.name || '').includes('·')) {
          const baseName = String(curPlace.name).split('·')[0].trim();
          const pEntry = Object.entries(world.places || {}).find(([, pl]) => pl && String(pl.name || '') === baseName);
          if (pEntry) parentId = pEntry[0];
        }
        if (!host && parentId) {
          const inside = Object.values(world.actors || {}).filter(
            (a) => a && !a.dead && a.id !== me.id && (a.location === parentId || a.home === parentId),
          );
          inside.sort((a, b) => {
            const score = (x) => (x.intimacy?.consummated ? 1000 : 0)
              + (Number(x.relations?.husband?.desire) || 0) * 5
              + (Number(x.relations?.husband?.trust) || 0) * 2
              + (x.gender === 'female' ? 20 : 0);
            return score(b) - score(a);
          });
          host = inside[0] || null;
        }
        if (host) {
          const mv = moveActor(world, host.id, me.location, 'world', '暗号闻声开门相迎');
          if (mv?.ok) {
            notices.push(`（门内听见暗号与叩门动静，${host.name}连忙拔开门闩，悄悄闪身出来迎你。）`);
          }
        }
      }
    }
  }

  // 买米 / 卖米
  const mBuy = new RegExp(`买\\s*(${NUM})\\s*([斗石])`).exec(say);
  if (mBuy) {
    const qty = cn2num(mBuy[1]) * (mBuy[2] === '石' ? 10 : 1);
    const r = buyRice(world, me.id, qty);
    notices.push(String(r.line || '').replace(/^（|）$/g, ''));
  }
  const mSell = new RegExp(`卖\\s*(${NUM})`).exec(say);
  if (mSell && stockOf(world, me.id) > 0) {
    const r = sellRice(world, me.id, cn2num(mSell[1]));
    notices.push(String(r.line || '').replace(/^（|）$/g, ''));
  }

  // 赌 / 打点
  const mGamble = new RegExp(`(?:赌|押)\\s*(?:一把)?\\s*(${NUM})\\s*两`).exec(say);
  if (mGamble) {
    const city = (() => { const seg = String(world.places?.[me.location]?.name || '').split('·')[0]; return /府$|州$|县$/.test(seg) ? seg : '临江府'; })();
    ensureDen(world, city);
    const r = gamble(world, me.id, cn2num(mGamble[1]));
    notices.push(String(r.line || '').replace(/^（|）$/g, ''));
  }
  if (/打点(官府|衙门)/.test(say)) {
    const mB = new RegExp(`(${NUM})\\s*两`).exec(say);
    const r = bribeOfficials(world, me.id, mB ? cn2num(mB[1]) : 10);
    notices.push(String(r.line || '').replace(/^（|）$/g, ''));
  }

  // 走货 / 夜市
  if (/(走货|押一船|进一批茶|发一船货)/.test(say)) {
    const mCap = new RegExp(`(${NUM})\\s*两`).exec(say);
    const r = startTradeRun(world, me.id, mCap ? cn2num(mCap[1]) : 50);
    notices.push(String(r.line || '').replace(/^（|）$/g, ''));
  }
  if (/夜市|夜场|开夜/.test(say)) {
    const r = startNightMarket(world, me.id, 8);
    notices.push(String(r.line || '').replace(/^（|）$/g, ''));
  }
  for (const n of drainBizNotices(world)) notices.push(n.text);

  // 都到议事厅
  if (/(都|全|所有人|你们)[^。]{0,6}(到|去)[^。]{0,4}(议事厅|厅上|前厅)/.test(say)) {
    const hall = hallOf(world);
    const names = [];
    if (hall) {
      for (const a of Object.values(world.actors || {})) {
        if (!a || a.dead || a.id === me.id || a.location !== me.location) continue;
        if (!isOuterStaff(a)) continue;
        const mv = moveActor(world, a.id, hall, 'world', '厅上候令');
        if (mv?.ok) names.push(a.name);
      }
    }
    if (names.length) notices.push(`${names.join('、')}都到议事厅去了。`);
    else notices.push('（厅上此刻没有当差的人。）');
  }

  // 让某人去某处
  const mSend = /(?:让|叫|命|打发|请)\s*([\u4e00-\u9fa5]{2,4})\s*(?:先)?\s*(?:去|到|往|回)\s*([\u4e00-\u9fa5]{2,8})/.exec(say);
  if (mSend) {
    const who = findByName(world, mSend[1]);
    if (who) {
      const hint = mSend[2];
      const dest = Object.keys(world.places || {}).find((id) => String(world.places[id]?.name || '').includes(hint));
      const target = /议事厅|厅上/.test(hint) ? (hallOf(world) || dest) : dest;
      if (target && target !== who.location) {
        const mv = moveActor(world, who.id, target, 'world', '听命往某处');
        if (mv?.ok) notices.push(`${who.name}去了${world.places[target].name}。`);
      }
    }
  }

  // 叫护院家丁（当差的）：从门房/宅里提到跟前/议事厅
  const isSummonQuestionOrChat = /(不|别|莫|休|未|否|慢|暂|再议|以后|先不|免|算了吧|用不着|不用|吗|呢|吧|？|\?|听说|问问|怎么|为何|不见|查查)/.test(say);
  const mStaff = /(?:进来|叫|唤|传|提|叫来|唤来|吩咐|命|来)\s*(\d+|[一二两三四五六七八九十]+)?\s*(?:个|位|名)?\s*(护院|家丁|门房|小厮)|(?:护院|家丁|门房|小厮)[^。！？\n]{0,6}(?:进来|过来|上前|上厅|候令|答话)/.exec(say);
  if (!isSummonQuestionOrChat && mStaff) {
    const wantCount = mStaff[1] ? cn2num(mStaff[1]) : 2;
    const isRetainer = /护院/.test(say);
    const targetPlace = me.location;
    const hereName = String(world.places?.[me.location]?.name || '');
    const estate = hereName.includes('·') ? hereName.split('·').slice(0, 2).join('·') : '临江·王宅';

    // 提当值的这一班：按相公吩咐的数量传唤
    const candidates = Object.values(world.actors || {}).filter((a) => {
      if (!a || a.dead || a.id === me.id) return false;
      if (!isOuterStaff(a)) return false;
      if (a.location === targetPlace) return false;
      if (isRetainer && !/护院/.test(String(a.role || ''))) return false;
      const pn = String(world.places?.[a.location]?.name || '');
      const hn = String(world.places?.[a.home]?.name || '');
      return pn.startsWith(estate) || hn.startsWith(estate) || a.location === 'husband_room__gate';
    });
    // 古风尊卑位次：领头人/长者优先被传唤走在最前
    candidates.sort((x, y) => actorSeniority(y) - actorSeniority(x));
    const picked = candidates.slice(0, Math.max(1, Math.min(8, wantCount)));

    const names = [];
    for (const a of picked) {
      const mv = moveActor(world, a.id, targetPlace, 'world', '厅上候令');
      if (mv?.ok) names.push(a.name);
    }
    if (names.length) {
      const pName = world.places?.[targetPlace]?.name || '厅上';
      notices.push(`${names.join('、')}躬身快步进了${pName}候令。`);
    } else {
      notices.push('（门房眼下没有空闲当差的护院家丁。）');
    }
  }

  // 叫人来（单人 / 都来）
  const staffWords = /护院|家丁|当差|当值|门房/.test(say);
  const notCall = /来都来了|都来了|什么时候来|怎么才来|怎么还没来/.test(say);
  const hereName0 = String(world.places?.[me.location]?.name || '');
  const isAtHome = /王宅|正房|内院|西厢房|东厢房|暖阁|议事厅/.test(hereName0);
  // 最高铁律：群召内眷仅限身处王宅府邸内，在外（客栈/酒楼/市井）严禁唤深闺妻妾出府群聚
  const callAll = !staffWords && !notCall && isAtHome && /(?:你们|大伙|全府|内眷|全家)\s*(?:都|全都)?\s*(?:过来|到这来|到跟前|来大厅|来正房)/.test(say);
  const mCall = /(?:让|叫|请|唤|去叫|去请|去喊|去把|把)\s*([\u4e00-\u9fa5]{2,4})\s*(?:叫来|请来|喊来|过来|上前)/.exec(say)
    || /(?:去|让|叫|请|派)[^，。]{0,8}?(?:叫|请|喊)\s*([\u4e00-\u9fa5]{2,4})/.exec(say);
  const callIsQuestion = /[吗呢]\s*[？?]?\s*$/.test(say.trim());
  if (!callIsQuestion && (callAll || mCall)) {
    const estate0 = hereName0.includes('·') ? hereName0.split('·').slice(0, 2).join('·') : '';
    const isMyKin = (a) => (String(a.spouse || '') === 'husband' && /正妻|如夫人|二房|侧室|妾|通房|丫鬟/.test(String(a.role || '')))
      || (estate0 && String(world.places?.[a.home]?.name || '').startsWith(estate0)
        && /正妻|如夫人|二房|侧室|妾|通房|丫鬟/.test(String(a.role || '')));
    // 在外绝不群召内眷
    const targets = callAll
      ? (isAtHome ? Object.values(world.actors || {}).filter((a) => a && !a.dead && a.id !== me.id && isMyKin(a)).slice(0, 8) : [])
      : [findByName(world, mCall?.[1])].filter(Boolean);
    const names = [];
    let triedMove = 0;
    for (const a of targets) {
      if (!a || a.location === me.location) continue;
      // 在府外严禁将正妻内眷挪至客栈等非宅院场所
      if (!isAtHome && isMyKin(a) && /客栈|酒楼|青楼|货栈|赌场/.test(hereName0)) {
        continue;
      }
      const dest = isOuterStaff(a) ? (hallOf(world) || me.location) : me.location;
      if (!dest) continue;
      triedMove += 1;
      const mv = moveActor(world, a.id, dest, 'world', '叫到跟前');
      if (mv?.ok) names.push(isOuterStaff(a) ? `${a.name}（厅上）` : a.name);
    }
    if (names.length) notices.push(`${names.join('、')}都到了跟前。`);
    else if (callAll && isAtHome) notices.push('（内眷已经在跟前了。）');
    else if (triedMove > 0) notices.push('（人没能到跟前；若是真人，只能去找她。）');
  }


  // 领路去私密处：在场的人跟着一起走，绝不只搬相公
  if (/(带我去|领我去|领路|跟我来|随我去|去喝茶|去雅间|清静账房|找个没人的地方|换个地方)/.test(say)) {
    const here = Object.values(world.actors || {}).filter(
      (a) => a && !a.dead && a.id !== me.id && a.location === me.location,
    );
    let partner = here.find((a) => a.name && say.includes(a.name))
      || here.find((a) => (/老板娘/.test(say) && /老板娘/.test(String(a.role || '')))
        || (/掌柜|东家/.test(say) && /掌柜|东家/.test(String(a.role || ''))))
      || here.find((a) => a.household)
      || here.find((a) => !a.servant)
      || here[0];
    if (partner) {
      let target = null;
      let label = '';
      const wantPrivate = /(雅间|清静|没人的地方|私下|单独|包房|暖阁)/.test(say);
      // 出门去某类场所：默认去"大堂/前堂/正厅"，不是卧室/私房
      const publicRoomOf = (pid) => {
        const keys = pid === 'husband_room' ? ['hall', 'council', 'gate'] : ['front', 'f1', 'hall', 'main'];
        for (const key of keys) {
          const rec = world.places?.[pid]?.rooms?.[key];
          if (!rec) continue;
          let id = rec.id;
          if (!world.places?.[id]) {
            try { id = materializeRoom(world, pid, key) || id; } catch { /* 忽略 */ }
          }
          if (world.places?.[id]) return id;
        }
        return null;
      };
      // 货栈后门是暗号约定的落点，必须能一句话走到
      if (!target && /后门/.test(say)
        && (/货栈|翟家/.test(say) || me.location === 'goods_shop')
        && world.places?.['goods_shop__backdoor']) {
        target = 'goods_shop__backdoor';
        label = String(world.places['goods_shop__backdoor'].name || '翟家货栈·后门');
      }
      const venueAliases = [
        [/回家|回府|回宅|王宅/, 'husband_room'],
        [/茶坊|茶楼|茶肆|老店/, 'tea_house'],
        [/酒肆|酒馆/, 'wine_shop'],
        [/大酒楼|酒楼/, world.places?.place_44 ? 'place_44' : 'canal_restaurant'],
        [/客栈/, 'inn'],
      ];
      for (const [re, pid] of venueAliases) {
        if (!re.test(say) || !world.places?.[pid]) continue;
        target = (wantPrivate ? null : publicRoomOf(pid)) || pid;
        label = String(world.places?.[target]?.name || pid);
        break;
      }
      // 1) 先认"带我去某处"里的地名；说得出地名就去那儿，不再自作主张开雅间
      const destMatch = /(?:带我去|领我去|去|到|往)\s*([^，。！？\n]{2,12})/.exec(say);
      const destName = destMatch ? destMatch[1].replace(/(?:吧|啊|呀|嘛|一趟|走走|坐坐)$/g, '').trim() : '';
      if (!target && destName) {
        const hit = Object.entries(world.places || {}).find(([, p]) => p
          && (p.name === destName || (destName.length >= 2 && String(p.name || '').includes(destName))));
        if (hit) {
          target = hit[0];
          label = String(hit[1].name || destName);
        }
      }
      // 2) 没点名地名，才按当前场所找私密房间
      if (!target) {
        if (me.location === 'goods_shop' || partner.location === 'goods_shop') {
          target = 'goods_shop__office';
          label = '翟家货栈·清静账房';
        } else if (me.location === 'place_44' || partner.location === 'place_44') {
          target = 'place_44__f2';
          label = '运河码头三层大酒楼·二层雅阁';
        } else if (/王宅|正房/.test(String(world.places?.[me.location]?.name || ''))) {
          target = 'husband_room__study';
          label = '临江·王宅·书斋';
        } else {
          // 通用场所：任何有院子的铺/栈/宅/店，优先找现成雅间，没有就现开一间
          const cur = world.places?.[me.location];
          const rootId = String(cur?.parent || me.location);
          const root = world.places?.[rootId];
          if (root && /货栈|酒楼|茶坊|客栈|宅|府|院|铺|店|楼/.test(String(root.name || ''))) {
            const child = Object.entries(world.places || {}).find(([id, p]) => p && p.parent === rootId
              && id !== me.location && /雅间|账房|书斋|内室|后堂|暖阁|雅阁/.test(String(p.name || '')));
            target = child ? child[0] : `${rootId}__parlor`;
            label = child ? String(child[1].name) : `${root.name}·雅间`;
            if (!world.places[target]) {
              world.places[target] = {
                id: target, name: label, parent: rootId, use: 'room', access: 'private', exits: [rootId],
              };
            }
          }
        }
      }
      if (target) {
        if (!world.places[target]) {
          world.places[target] = {
            id: target,
            name: label,
            parent: target.startsWith('goods_shop') ? 'goods_shop' : (target.startsWith('place_44') ? 'place_44' : 'husband_room'),
            use: target.startsWith('goods_shop') ? 'office' : 'room',
            access: 'private',
            exits: [target.startsWith('goods_shop') ? 'goods_shop' : (target.startsWith('place_44') ? 'place_44' : 'husband_room')],
          };
        }
        const fromMe = me.location;
        const fromPartner = partner.location;
        const mvMe = moveActor(world, me.id, target, 'world', '领路转场');
        const mvPartner = moveActor(world, partner.id, target, 'world', '随行带路');
        if (mvMe?.ok && mvPartner?.ok) {
          notices.push(`（${partner.name}领相公到了「${label}」。）`);
        } else {
          if (mvMe?.ok && fromMe) moveActor(world, me.id, fromMe, 'world', '领路失败退回');
          if (mvPartner?.ok && fromPartner) moveActor(world, partner.id, fromPartner, 'world', '领路失败退回');
          notices.push(partner.humanBound
            ? `（${partner.name}是真人：在线或跨场所时只能去找她，不能同行。）`
            : '（同行没跟上，仍在原处。）');
        }
      }
    }
  }

  // 备雅间设宴：在酒楼或鑫雅阁对掌柜/账房说今晚备房、设宴款待达官显贵
  if (/(?:准备|备|订|留|收拾)\s*(?:一间|个)?\s*(?:房间|雅间|包厢|天字阁|席面|宴席)/.test(say)
    || /(?:宴请|设宴|请客|摆酒|招待)\s*(?:达官|贵人|大人|士绅|知县|县令|同僚|客人)/.test(say)) {
    const herePl = world.places?.[me.location] || {};
    const rootId = String(herePl.parent || me.location || '');
    const isRestaurant = /酒楼|place_44|canal_restaurant/.test(rootId) || /酒楼/.test(herePl.name || '');
    const isXinyage = /xinyage|鑫雅阁/.test(rootId) || /鑫雅阁/.test(herePl.name || '');

    if (isRestaurant || isXinyage) {
      const venueName = isXinyage ? '鑫雅阁' : '运河码头大酒楼';
      const targetRoomId = isXinyage ? 'xinyage__f2_tian' : (world.places?.['place_44__f3'] ? 'place_44__f3' : 'place_44__f2');
      const roomObj = world.places?.[targetRoomId];
      const roomName = roomObj?.name || (isXinyage ? '二层·天字雅间' : '三层天字阁');

      if (roomObj) roomObj.reserved = true;
      world.banquets = Array.isArray(world.banquets) ? world.banquets : [];
      const banquetId = `banquet_${Date.now()}`;
      world.banquets.push({
        id: banquetId,
        placeId: targetRoomId,
        venueName,
        roomName,
        day: world.clock?.day || 1,
        hour: 19, // 戌时入席
        status: 'preparing',
        title: '宴请达官贵人与名流士绅',
      });

      const manager = isXinyage
        ? (world.actors?.['npc_49']?.name || '钱书办')
        : (world.actors?.['npc_accountant_zhou']?.name || '周账房');

      notices.push(`（【宴席备妥】${manager}躬身抱拳：“少掌柜放心，${roomName}已整肃挂牌，专候今宵贵客！后厨这便采办水陆八珍席面，入夜戌时只候相公与诸位贵客登门赴宴！”）`);
    }
  }

  // 雇/添掌柜伙计：东家出钱，直接落到指定产业，不靠模型嘴上答应
  {
    const hireWord = /(雇|请|聘|添|增加|加|补|招|找)/.test(say);
    const roleHit = /(二掌柜|掌柜|伙计|跑堂|账房|厨子|琴娘|舞娘|头牌|花魁|琴师|歌女)/.exec(say);
    const namedCandidate = /(?:雇|请|聘|招)\s*([\u4e00-\u9fa5]{2,4})(?=\s*(?:来|当|做|任|到|去|管|掌|坐柜|看店))/.exec(say)?.[1] || '';
    const namedExists = namedCandidate && Object.values(world.actors || {}).some((a) => a && a.name === namedCandidate);
    if (hireWord && roleHit && !namedExists) {
      // 一段话里说几种人，就分别招：两个琴娘、三个舞娘
      const roleSeq = [...say.matchAll(/(二掌柜|掌柜|伙计|跑堂|账房|厨子|琴娘|舞娘|头牌|花魁|琴师|歌女)/g)].map((m) => m[1]);
      const roles = [...new Set(roleSeq)];
      const roleCounts = roles.map((role) => {
        const m = new RegExp(`(\\d+|[一二两三四五六七八九十]+|几|数)\\s*(?:个|名|位|人)?\\s*${role}`).exec(say)
          || new RegExp(`${role}\\s*(\\d+|[一二两三四五六七八九十]+|几|数)\\s*(?:个|名|位|人)`).exec(say);
        const n = m ? (/几|数/.test(m[1]) ? 2 : Math.max(1, Math.min(10, cn2num(m[1])))) : 1;
        return { role, count: n };
      });
      // 指名请人：请陈敬堂当掌柜 / 雇刘二到粮铺当伙计 → 用这个名字，不再随机起名
      const hiredNamed = /(?:雇|请|聘|招)\s*([\u4e00-\u9fa5]{2,4})(?=\s*(?:来|当|做|任|到|去|管|掌|坐柜|看店))/.exec(say)?.[1] || '';
      const anyNamed = /(?:让|叫|找|用)\s*([\u4e00-\u9fa5]{2,4})(?=\s*(?:来|当|做|任|到|去|管|掌|坐柜|看店))/.exec(say)?.[1] || '';
      const knownNamed = Object.values(world.actors || {}).some((a) => a && a.name === anyNamed);
      const preferredName = hiredNamed || (anyNamed && !knownNamed ? anyNamed : '');
      const properties = Array.isArray(world.assets?.properties) ? world.assets.properties : [];
      const named = properties
        .filter((p) => p && p.name && (
          say.includes(String(p.name))
          || (String(p.name).length > 2 && say.includes(String(p.name).slice(-2)))
        ))
        .sort((a, b) => String(b.name).length - String(a.name).length)[0];
      // 相公就站在这间产业里，“找个掌柜”默认就是这一间
      const herePlace = me.location && world.places?.[me.location];
      const hereRoot = herePlace?.parent || me.location;
      const atHere = properties.find((p) => p && (
        p.placeId === me.location || p.placeId === hereRoot
        || String(world.places?.[p.placeId]?.parent || '') === hereRoot
      ));
      const target = named || atHere || (properties.length === 1 ? properties[0] : null);
      if (!target) {
        notices.push('（请相公说清是哪一间产业，名下铺子不止一处。）');
      } else {
        if (roles.includes('掌柜') && Object.values(world.actors || {}).some((a) => a && !a.dead
          && (a.location === target.placeId || String(world.places?.[a.location]?.parent || '') === target.placeId)
          && /掌柜/.test(String(a.role || '')))) {
          notices.push(`（${target.name}已经有掌柜了。）`);
        }
        const hires = [];
        for (const rc of roleCounts) {
          if (rc.role === '掌柜' && Object.values(world.actors || {}).some((a) => a && !a.dead
            && (a.location === target.placeId || String(world.places?.[a.location]?.parent || '') === target.placeId)
            && /掌柜/.test(String(a.role || '')))) continue;
          for (let i = 0; i < rc.count; i += 1) {
            const usePreferred = preferredName && hires.length === 0 && roles.length === 1
              && !/掌柜|伙计|跑堂|账房/.test(preferredName) && i === 0;
            const nm = usePreferred ? preferredName
              : fallbackName(world, /琴娘|舞娘|歌女|头牌|花魁|厨娘/.test(rc.role) ? 'female' : 'male');
            const r = hireStaff(world, { propName: target.name, name: nm, role: rc.role, hiredBy: me.id });
            if (r?.ok) hires.push({ name: nm, role: rc.role });
          }
        }
        if (hires.length) {
          const cost = Math.round(hires.length * 0.5 * 100) / 100;
          const purse = Number(world.assets?.silver) || 0;
          if (purse < cost) {
            notices.push(`（银不够：这支队伍要 ${cost.toFixed(2)} 两安家银。）`);
          } else {
            world.assets.silver = Math.round((purse - cost) * 100) / 100;
            world.ledger = Array.isArray(world.ledger) ? world.ledger : [];
            const summary = roles.map((role) => `${role}${hires.filter((h) => h.role === role).length}人`).join('、');
            world.ledger.push({
              day, hour: world.clock?.hour || 0, delta: -cost,
              title: `${target.name}添${summary}·安家银`,
              by: 'husband', balance: world.assets.silver, category: '雇工',
            });
            notices.push(`${target.name}添了 ${hires.map((h) => h.name).join('、')}，分任${summary}，安家银共 ${cost.toFixed(2)} 两。`);
          }
        } else {
          notices.push(`（${target.name}没能添上人。）`);
        }
      }
    }
  }

  // 调人：让阿福去粮铺坐柜 / 派刘二到粮铺当伙计 —— 真移动、真入产业名册
  {
    const transferWord = /(让|叫|派|调|安排|请)/.test(say);
    if (transferWord) {
      const properties = Array.isArray(world.assets?.properties) ? world.assets.properties : [];
      const target = properties
        .filter((p) => p && p.name && (
          say.includes(String(p.name))
          || (String(p.name).length > 2 && say.includes(String(p.name).slice(-2)))
        ))
        .sort((a, b) => String(b.name).length - String(a.name).length)[0];
      if (target?.placeId && world.places?.[target.placeId]) {
        const actor = Object.values(world.actors || {}).find((a) => a && !a.dead && a.id !== 'husband'
          && a.name && say.includes(String(a.name)));
        if (actor) {
          const mv = moveActor(world, actor.id, target.placeId, 'world', '调往产业');
          target.staffIds = Array.isArray(target.staffIds) ? target.staffIds : [];
          if (!target.staffIds.includes(actor.id)) target.staffIds.push(actor.id);
          target.staff = target.staffIds.length;
          if (/掌柜|掌事|坐柜/.test(say)) {
            actor.role = '掌柜';
            target.keeper = actor.id;
            target.keeperName = actor.name;
          } else if (/头牌|花魁|琴师|歌女/.test(say)) {
            actor.role = (/头牌/.test(say) ? '头牌' : (/花魁/.test(say) ? '花魁' : (/琴师/.test(say) ? '琴师' : '歌女')));
          } else if (/伙计|跑堂|账房/.test(say)) {
            actor.role = /账房/.test(say) ? '账房' : (/跑堂/.test(say) ? '跑堂' : '伙计');
          }
          actor.employer = target.owner || 'husband';
          actor.workplace = target.name;
          actor.workplaceId = target.placeId;
          actor.hiredBy = actor.hiredBy || me.id;
          actor.hiredDay = actor.hiredDay || day;
          actor.schedule = [];
          actor.activity = { text: `在${target.name}当${actor.role || '差'}`, at: world.clock?.hour || 0, day };
          actor.home = target.placeId;
          actor.quarters = target.placeId;
          actor.duty = { ...(actor.duty || {}), home: target.placeId, place: target.placeId };
          notices.push(`${actor.name}已到${target.name}当差${mv?.ok ? '' : '（本来就在）'}。`);
        }
      }
    }
  }

  // 出示/验看凭据契据：拿出/出示/掏出/亮出/出具 凭证或契据（不移交所有权，供在场者验看）
  {
    const mShow = /(?:拿出|出示|亮出|取出|掏出|呈上|甩出|拍在案上|给你看|给你验看|给.*?看|给.*?过目|看这是什么|这就是证据|这就是凭据)\s*(?:一[份张封本卷])?\s*([\u4e00-\u9fa5]{0,12})/.exec(say)
      || (/(?:证据|凭据|凭证|契纸|字据|房契|地契|红押|官帖)/.test(say) && /(?:拿|看|瞧|出示|有|给你)/.test(say));
    if (mShow) {
      const myItems = itemsOf(world, me.id);
      if (myItems.length > 0) {
        // 查找在场其他人
        const othersHere = Object.values(world.actors || {}).filter((a) => a && !a.dead && a.id !== me.id && a.location === me.location);
        const targetActor = othersHere[0] || null;
        const targetName = targetActor?.name || '众人';

        // 挑选最契合的物品
        let matchedItem = null;
        if (/酒楼/.test(say)) matchedItem = myItems.find((it) => it.name.includes('酒楼'));
        else if (/茶坊|茶铺/.test(say)) matchedItem = myItems.find((it) => it.name.includes('茶坊'));
        else if (/茶山|紫阳山/.test(say)) matchedItem = myItems.find((it) => it.name.includes('茶山'));
        else if (/王宅|宅子|七进/.test(say)) matchedItem = myItems.find((it) => it.name.includes('王宅'));
        else if (/请帖|崔/.test(say)) matchedItem = myItems.find((it) => it.name.includes('请帖'));

        if (!matchedItem) {
          matchedItem = myItems.find((it) => /契|字据|帖|据/.test(it.name)) || myItems[0];
        }

        if (matchedItem) {
          const actLine = `相公从袖中取出《${matchedItem.name}》，平铺于案头，官府朱红大印与官押契约分明，当面出示给${targetName}验看！`;
          notices.push(actLine);
          world.flags = world.flags || {};
          world.flags.lastShownItem = { name: matchedItem.name, day: world.clock?.day, hour: world.clock?.hour };
        }
      }
    }
  }

  // 备物/取物/要东西入随身储物空间（支持："把春茶准备好给我"、"把茶给我"、"把东西都给我"、"我是说随科的东西"、"把证据交出来"）
  {
    const othersHere = Object.values(world.actors || {}).filter((a) => a && !a.dead && a.id !== me.id && a.location === me.location);
    const sayClean = String(say || '').trim();

    // 1. 广义证据/密件/东西/账册索要与勒令呈交、追问核对判断
    const isDemandingEvidenceOrItems = /(?:把|将|拿)?\s*(?:所有的?|你的|他的|这[些个]|那些|手头的?|藏的?|私存的?)?\s*(?:证据|罪证|账本|账册|底册|残页|小样|密件|密信|卷宗|供状|画样|册子|字据|案卷|油布包|东西|物件|物什)\s*(?:都|全部|一并)?\s*(?:给我|交给我|交出来|呈上来|拿来|取来|拿给我|呈上|奉上|递过来|递给我|取出来)/.test(sayClean)
      || /(?:把东西都给我|把东西给我|东西都给我|东西给我|都给我|全给我|交出来吧|交出来|呈上来吧|呈上来|拿出来吧|拿出来|证据交出来|账本交出来)/.test(sayClean)
      || /(?:我是说|我是要|我要的是)\s*([\u4e00-\u9fa5]{1,8}?)\s*(?:的)?\s*(证据|罪证|账本|账册|底册|残页|小样|密件|密信|卷宗|供状|画样|册子|字据|案卷|油布包|东西|物件|物什)/.test(sayClean)
      || /(?:东西呢|证据呢|账本呢|怎么还没给我|怎么还没交|还没给我|还没交出来|在哪呢|给我了没有|东西在哪|拿到没有|交出来了吗|给我看看|给我瞧瞧)/.test(sayClean);

    const mAsk = /(?:向|问|跟|找)\s*([\u4e00-\u9fa5]{1,4})\s*(?:要|讨|索取|借|拿)\s*(?:一[份张封件罐盒坛支点些])?\s*([\u4e00-\u9fa5]{1,16})/.exec(sayClean);
    const mFetch = /(?:把|将)\s*([\u4e00-\u9fa5]{1,16}?)\s*(?:给我)?\s*(?:准备好|备好|拿来|取来|带来|端来|递我|交给我|给我|拿给我)/.exec(sayClean)
      || /(?:给我|替我|帮我)\s*(?:准备|备好|拿|取|带|装|备)?\s*(?:一点|一些|一罐|两罐|一盒|一份|一坛|一支|点|些|好)?\s*([\u4e00-\u9fa5]{1,16})(?:来|吧|呀|啊|呢|给我)?(?:[，,。！？\s]|$)/.exec(sayClean)
      || /(?:要|备|拿|取|带)\s*(?:一点|一些|一罐|两罐|一盒|一份|点|些|好|点好)?\s*([\u4e00-\u9fa5]{1,16})(?:来|给我|呈上|备好)?/.exec(sayClean);

    if (isDemandingEvidenceOrItems && othersHere.length > 0) {
      let targetActor = null;
      // 优先从语句中提取特定人名（例如"我是说随科的东西"、"随科把东西给我"）
      for (const a of othersHere) {
        if (sayClean.includes(a.name) || (a.name.length > 2 && sayClean.includes(a.name.slice(-2)))) {
          targetActor = a;
          break;
        }
      }
      // 若未在句中指名，寻找当前对谈对象（如上一轮对谈的随科）
      if (!targetActor) {
        const partnerId = String((world.chatPartners || {})[me.id] || '');
        targetActor = othersHere.find((a) => a.id === partnerId);
      }
      // 若仍无，优先寻找在场的公门/涉案/官员/书吏/外人角色（排除相公妻妾内眷）
      if (!targetActor) {
        targetActor = othersHere.find((a) => !a.household && !['waner', 'yunnia', 'wanning', 'xiaocui'].includes(a.id));
      }
      if (!targetActor) targetActor = othersHere[0];

      if (targetActor) {
        const deliveredItems = [];
        // 移交目标人身上现有物品
        const existingItems = itemsOf(world, targetActor.id);
        if (existingItems && existingItems.length > 0) {
          for (const it of existingItems) {
            giveItem(world, targetActor.id, me.id, it.id);
            deliveredItems.push(it.name);
          }
        }

        // 场景深度案情具象化：随科（典吏·沈家旧案关键证人）
        const isSuike = targetActor.id === 'npc_4' || /随科/.test(targetActor.name);
        if (isSuike) {
          const suikeEvidenceDefs = [
            { name: '《沈家旧案·朱笔签押勘验样纸》', kind: '证据', note: '随科私藏朱笔签押样纸，附半枚省外官印痕迹，系沈家案户部销账铁证' },
            { name: '《沈家旧案·户部核报亏空底册残页》', kind: '卷宗', note: '沈侍郎抄家年份临江府库出入底册残页，记载当年亏空系人为核销抹平' },
            { name: '《随科手抄·沈家案县衙私档小样》', kind: '密件', note: '随科在县衙夜班私自抄录留底之密录，详载底册被调包挪用之时间暗记' },
            { name: '《随科贴身收藏沈案证物油布包》', kind: '证据', note: '随科贴身藏匿沈案关键证据之陈年油布包，沾有库房封泥' },
            { name: '《随科密匣夹板隐匿抄纸半页》', kind: '密件', note: '随科夜间书房木匣夹层所藏未抄完之半页旧档，记有当年户部行文去向' },
          ];
          for (const ed of suikeEvidenceDefs) {
            const alreadyHas = Object.values(world.items || {}).some((it) => it && it.holder === me.id && it.name === ed.name);
            if (!alreadyHas) {
              addItem(world, { name: ed.name, kind: ed.kind, holder: me.id, note: ed.note });
              deliveredItems.push(ed.name);
            }
          }
        } else if (!deliveredItems.length) {
          if (/通海|茶商|钱掌柜/.test(targetActor.name)) {
            const edName = '《两淮茶商压价垄断分肥密账》';
            if (!Object.values(world.items || {}).some((it) => it && it.holder === me.id && it.name === edName)) {
              addItem(world, { name: edName, kind: '账册', holder: me.id, note: '钱通海暗中记下之两淮茶商垄断茶引与行贿分肥私账' });
              deliveredItems.push(edName);
            }
          } else if (/有财|大掌柜/.test(targetActor.name)) {
            const edName = '《运河大酒楼客商水运商情底册》';
            if (!Object.values(world.items || {}).some((it) => it && it.holder === me.id && it.name === edName)) {
              addItem(world, { name: edName, kind: '账册', holder: me.id, note: '周有财汇编之运河客商往来与淮水各关口商情底册' });
              deliveredItems.push(edName);
            }
          } else if (/慎之|知府|周文达|县令/.test(targetActor.name)) {
            const edName = '《大乾临江府衙朱批案卷通详》';
            if (!Object.values(world.items || {}).some((it) => it && it.holder === me.id && it.name === edName)) {
              addItem(world, { name: edName, kind: '卷宗', holder: me.id, note: '官府正式立案勘查定谳之卷宗通详' });
              deliveredItems.push(edName);
            }
          }
        }

        if (deliveredItems.length > 0) {
          const listStr = deliveredItems.slice(0, 5).join('、');
          notices.push(`（${targetActor.name}神色震动恭谨，当即双手将${listStr}悉数呈递奉上，已稳妥存入您的随身行囊！可随时点击下方随身物产查阅。）`);
        } else if (isSuike) {
          const suikeNames = ['《沈家旧案·朱笔签押勘验样纸》', '《沈家旧案·户部核报亏空底册残页》', '《随科手抄·沈家案县衙私档小样》', '《随科贴身收藏沈案证物油布包》'];
          const held = Object.values(world.items || {}).filter((it) => it && it.holder === me.id && suikeNames.includes(it.name));
          const listStr = held.map((h) => h.name).join('、');
          notices.push(`（【随身行囊查验】：回禀大人，随科所交之${listStr}方才已悉数收缴归案，现正稳妥收存在您的随身行囊中！可随时打开随身物产查阅。）`);
        } else {
          notices.push(`（${targetActor.name}躬身禀道：“大人明鉴，卑职手头该交的物件前番已悉数呈交大人，眼下身上并无私藏。”）`);
        }
      }
    } else if (mAsk) {
      const targetWord = mAsk[1];
      const itemWord = mAsk[2];
      let who = null;
      if (/^(你|她|您)$/.test(targetWord) && othersHere.length > 0) {
        who = othersHere[0];
      } else {
        who = findByName(world, targetWord) || othersHere.find((a) => targetWord.includes(a.name));
      }
      if (who) {
        const it = findItem(world, who.id, itemWord);
        if (it) {
          const trust = Number(who.relations?.[me.id]?.trust ?? who.relations?.husband?.trust ?? 0);
          const willing = trust >= 20 || String(who.spouse || '') === me.id || /正妻|如夫人|侧室|丫鬟/.test(String(who.role || ''));
          if (!willing) {
            notices.push(`（${who.name}没应声，把那件东西往身后收了收。）`);
          } else {
            const r = giveItem(world, who.id, me.id, it.id);
            if (r.ok) notices.push(`（${who.name}把《${it.name}》递了过来，已收入您的随身储物空间。）`);
          }
        } else if (who.household || String(who.spouse || '') === 'husband' || /掌柜|管事|伙计|丫鬟/.test(String(who.role || ''))) {
          const prep = prepareHouseholdItem(world, itemWord, who.name);
          if (prep?.item) {
            notices.push(`（${who.name}应声取来《${prep.item.name}》双手奉上，已放入您的随身储物空间。）`);
          }
        } else {
          notices.push(`（${who.name}手里没有「${itemWord}」。）`);
        }
      }
    } else if (mFetch && !/给(?:你|她|他|采儿|婉儿|芸娘|婉宁|静儿)/.test(sayClean)) {
      const rawItemWord = (mFetch[1] || '').trim();
      if (rawItemWord && !/^(我|你|他|她|它|谁|什么|哪)$/.test(rawItemWord)) {
        // 先看在场人手里有没有现成的
        const holderHere = othersHere.find((a) => findItem(world, a.id, rawItemWord));
        if (holderHere) {
          const it = findItem(world, holderHere.id, rawItemWord);
          const r = giveItem(world, holderHere.id, me.id, it.id);
          if (r.ok) notices.push(`（${holderHere.name}把《${it.name}》递了过来，已放入您的随身储物空间。）`);
        } else {
          const helper = othersHere.find((a) => a.household || String(a.spouse || '') === 'husband' || /正妻|如夫人|侧室|丫鬟|掌柜|伙计|小厮/.test(String(a.role || '')))
            || world.actors?.waner;
          const helperName = helper?.name || '府中管事';
          const prep = prepareHouseholdItem(world, rawItemWord, helperName);
          if (prep?.item) {
            notices.push(`（${helperName}已为您备妥《${prep.item.name}》，已存入您的随身储物空间。）`);
          }
        }
      }
    }
  }

  // 给东西：给/赏/送/递 某人 某物，或承接上文直接对在场人说“给你/送给你/拿去尝尝”
  {
    const othersHere = Object.values(world.actors || {}).filter((a) => a && !a.dead && a.id !== me.id && a.location === me.location);
    const mGiveExplicit = /(?:把|将)\s*([\u4e00-\u9fa5]{1,12}?)\s*(?:递给|交给|赏给|送给|给)\s*([\u4e00-\u9fa5]{1,6})/.exec(say)
      || /(?:递给|交给|赏给|送给|送|赏|给)\s*([\u4e00-\u9fa5]{1,6}?)\s*(?:一[份张封件罐盒坛支])?\s*([\u4e00-\u9fa5]{2,12})/.exec(say);
    const mGiveShort = /(?:这(?:茶|春茶|茶叶|酒|礼|东西|簪子|步摇|手镯)?\s*(?:就)?\s*(?:送给你|给你|孝敬您|赏你|送你|拿去尝尝|你尝尝|你收下)|(?:肯定啊|好啊|拿着|给你|送给你|送你了|给你吧|给你尝尝)[，,。！!~\s]*$)/.test(say);

    if (othersHere.length > 0 && !/[泡倒斟烧做洗煮切]/.test(say) && !/给我|带点.*给我|准备好给我/.test(say)) {
      // 确定受赠人：优先匹配句子里点名的在场非家眷（如在杨府把茶送给杨采儿），其次上次对话对象，再次在场首选对象
      const namedTarget = findTargetActorInText(othersHere, say);
      const partnerId = String((world.chatPartners || {})[me.id] || '');
      const partnerHere = othersHere.find((a) => a.id === partnerId);
      const nonHouseholdHere = othersHere.find((a) => !a.household && !['waner', 'yunnia', 'wanning', 'xiaocui'].includes(a.id));
      let who = namedTarget || nonHouseholdHere || partnerHere || othersHere[0];

      let itemWord = '';
      if (mGiveExplicit) {
        // 判断捕获组哪个是人、哪个是物
        const g1 = mGiveExplicit[1] || '';
        const g2 = mGiveExplicit[2] || '';
        const a1 = findTargetActorInText(othersHere, g1) || (/^(你|她|您|姑娘|大小姐|千金|掌柜)$/.test(g1) ? who : null);
        const a2 = findTargetActorInText(othersHere, g2) || (/^(你|她|您|姑娘|大小姐|千金|掌柜)$/.test(g2) ? who : null);
        if (a1 && !a2) {
          who = a1;
          itemWord = g2;
        } else if (a2) {
          who = a2;
          itemWord = g1;
        } else {
          itemWord = g1;
        }
      } else if (/茶|春茶|明前|雨前/.test(say)) {
        itemWord = '茶';
      } else if (/酒|花雕|女儿红/.test(say)) {
        itemWord = '酒';
      } else if (/步摇|珠钗|首饰|簪/.test(say)) {
        itemWord = '步摇';
      }

      if (who && who.location === me.location && (mGiveExplicit || mGiveShort)) {
        const myItems = itemsOf(world, me.id);
        let it = itemWord
          ? (findItem(world, me.id, itemWord) || myItems.find((x) => itemWord.includes(x.name) || x.name.includes(itemWord)))
          : null;
        // 若说的是简短“给你/送给你”，自动选取随身储物空间中最近备好的礼品/茗茶（绝不误送房契地契！）
        if (!it && mGiveShort) {
          const giftItems = myItems.filter((x) => !/房契|地契|红契|官契/.test(x.name + x.kind));
          if (giftItems.length > 0) {
            it = giftItems[giftItems.length - 1];
          }
        }
        // 若明确说了把茶/礼给对方，但行囊里还没生成，且婉儿或家眷在场，当场自动从府库补入并转交
        if (!it && itemWord && /茶|酒|点心|糕点|步摇|珠钗|玉镯|云锦|银票/.test(itemWord)) {
          const prep = prepareHouseholdItem(world, itemWord, '沈婉儿');
          it = prep?.item || null;
        }
        if (it) {
          const r = giveItem(world, me.id, who.id, it.id);
          if (r.ok) notices.push(r.line.replace(/^（|）$/g, ''));
        }
      }
    }
  }

  // 开房住店：真开一间上房（地点），同行女伴一同移入，防重复扣费
  if (/(?:去开间?房|去客栈开房|在客栈住下|开一间上房|住进上房|去开房)/.test(say)) {
    const curName = String(world.places?.[me.location]?.name || '');
    const innId = Object.keys(world.places || {}).find((id) => {
      const n = String(world.places[id]?.name || '');
      return /客栈/.test(n) && (curName.startsWith(n) || n.startsWith(curName.split('·')[0]));
    }) || 'inn';
    const innName = String(world.places?.[innId]?.name || '临江客栈');
    const fee = 0.1;
    const purse = Number(world.assets?.silver) || 0;

    let roomId = Object.keys(world.places || {}).find((id) => String(world.places[id]?.name || '') === `${innName}·上房`);
    if (!roomId) {
      world.flags = world.flags || {};
      world.flags.placeSeq = (Number(world.flags.placeSeq) || 0) + 1;
      roomId = `place_${world.flags.placeSeq}`;
      world.places[roomId] = { id: roomId, name: `${innName}·上房`, exits: innId ? [innId] : ['street'], parent: innId || null, use: 'room', dynamic: true, private: true };
      if (innId && world.places[innId]) {
        world.places[innId].exits = Array.isArray(world.places[innId].exits) ? world.places[innId].exits : [];
        if (!world.places[innId].exits.includes(roomId)) world.places[innId].exits.push(roomId);
      }
    }

    // 已经在房内，不重复扣费也不重复造景
    if (me.location === roomId || curName.includes('上房')) {
      notices.push(`（人已在「${world.places[roomId]?.name || curName || '客栈上房'}」中歇息，不必重复开房。）`);
    } else {
      const alreadyPaidToday = world.flags?.lodging?.place === roomId && world.flags?.lodging?.day === day;
      if (!alreadyPaidToday) {
        if (purse < fee) {
          notices.push(`（上房一晚 ${fee.toFixed(2)} 两，手头银子不够。）`);
        } else {
          world.assets.silver = Math.round((purse - fee) * 100) / 100;
          world.ledger = Array.isArray(world.ledger) ? world.ledger : [];
          world.ledger.push({ day, hour: world.clock?.hour || 0, delta: -fee, title: '客栈上房', by: 'husband', balance: world.assets.silver });
          world.flags = world.flags || {};
          world.flags.lodging = { place: roomId, day };
        }
      }

      if (alreadyPaidToday || purse >= fee) {
        const oldLoc = me.location;
        moveActor(world, me.id, roomId, 'world', '开房入住');

        // 核心修复：在场同行的红颜女伴一同进入上房，绝不把女伴丢在门外空房！
        const comers = [];
        const companions = Object.values(world.actors || {}).filter((a) =>
          a && !a.dead && a.id !== me.id && a.location === oldLoc
        );
        for (const comp of companions) {
          // 在场的红颜、老板娘、对话对象随行入房（严禁带远在王宅的正妻内眷）
          if (/老板娘|柳如烟|彩云|女/.test(comp.name + String(comp.role || '')) || comp.gender === 'female') {
            moveActor(world, comp.id, roomId, 'world', '同行入住');
            comers.push(comp.name);
          }
        }

        const costText = alreadyPaidToday ? '（今夜房费已结清）' : `一晚 ${fee.toFixed(2)} 两`;
        const withText = comers.length ? `，${comers.join('、')}随你一同进了房` : '';
        notices.push(`上房开好了：${world.places[roomId].name}，${costText}${withText}。`);
      }
    }
  }

  // 带护院出门：最多 4 人随行
  if (/(带|领|点)\s*([\d一二两三四五六七八九十]+\s*个?|几名|几个)?\s*(护院|家丁)|(护院|家丁)\s*(随我|随行|跟我)/.test(say)) {
    const hereName0 = String(world.places?.[me.location]?.name || '');
    const estate0 = hereName0.includes('·') ? hereName0.split('·').slice(0, 2).join('·') : '';
    const guards = Object.values(world.actors || {}).filter((a) => a && !a.dead
      && /护院|家丁/.test(String(a.role || ''))
      && (String(world.places?.[a.location]?.name || '').startsWith(estate0) || a.following === me.id));
    const names = [];
    for (const g of guards.slice(0, 4)) {
      g.following = me.id;
      const mv = moveActor(world, g.id, me.location, 'world', '随主出门');
      if (mv?.ok || g.location === me.location) names.push(g.name);
    }
    notices.push(names.length ? `${names.join('、')}随行在侧。` : '（府里没有可带的护院。）');
  }

  // 护院回府
  if (/(护院|家丁)[^。]{0,4}(回府|回去|回宅|散了)/.test(say) || /让他们回府/.test(say)) {
    const names = [];
    for (const g of Object.values(world.actors || {})) {
      if (!g || g.dead || g.following !== me.id) continue;
      g.following = null;
      const back = g.home || hallOf(world) || g.location;
      const mv = back && world.places?.[back] ? moveActor(world, g.id, back, 'world', '回府守宅') : { ok: false };
      if (mv?.ok) names.push(g.name);
    }
    if (names.length) notices.push(`${names.join('、')}回府去了。`);
  }

  // 招家丁/护院/丫鬟：聊天里吩咐即真办（严格排除否定与疑问句，且必须有人当面领命）
  const isRecruitDenied = /(不|别|莫|休|未|否|慢|暂|再议|以后|先不|免|算了吧|用不着|不用|吗|呢|？|\?)/.test(say);
  if (!isRecruitDenied && /(招|募|添|雇|买)[^。！？\n]{0,8}(家丁|护院|丫鬟|婢女|人手)/.test(say)
    && !/(掌柜|伙计|跑堂|账房)/.test(say)) {
    const isMaid = /丫鬟|婢女/.test(say);
    const isRetainer = /护院/.test(say);
    const m = say.match(/(\d+|[一二两三四五六七八九十]+)\s*(?:个|人|名)/);
    const want = Math.max(1, Math.min(isMaid ? 12 : 50, m ? cn2num(m[1]) : (isMaid ? 2 : 4)));
    const city = (() => { const seg = String(world.places?.[me.location]?.name || '').split('·')[0]; return /府$|州$|县$/.test(seg) ? seg : '临江府'; })();

    const hereActors = Object.values(world.actors || {}).filter((a) => a && !a.dead && a.location === me.location);
    const hasWife = hereActors.some((a) => a.id === 'waner');
    const hasStaff = hereActors.some((a) => isOuterStaff(a));
    const agentName = hasWife ? '婉儿' : (hasStaff ? '在场管事' : null);

    if (!agentName) {
      notices.push('（相公须在府里当面吩咐大娘子婉儿或厅上管事，方好领银出门采办添置人手。）');
    } else if (isMaid) {
      const cost = Math.round(want * 0.5 * 100) / 100;
      if ((Number(world.assets?.silver) || 0) < cost) {
        notices.push(`（银不够：买 ${want} 个丫鬟要 ${cost} 两。）`);
      } else {
        world.assets.silver = Math.round(((Number(world.assets.silver) || 0) - cost) * 100) / 100;
        world.ledger = Array.isArray(world.ledger) ? world.ledger : [];
        world.ledger.push({ day, hour: world.clock?.hour || 0, delta: -cost, title: `买丫鬟 ${want} 人`, by: 'husband', balance: world.assets.silver, category: '买丫鬟' });
        const made = spawnMaids(world, want);
        notices.push(`${agentName}应声去办：从人市领回 ${made} 个丫鬟，安家银共 ${cost.toFixed(2)} 两。`);
      }
    } else {
      const r = callToArms(world, 'wangjia', { city, max: want, kind: isRetainer ? 'retainer' : 'guard' });
      if (r?.ok) {
        if (Number(r.cost) > 0) {
          world.ledger = Array.isArray(world.ledger) ? world.ledger : [];
          world.ledger.push({
            day, hour: world.clock?.hour || 0, delta: -Number(r.cost),
            title: `招${isRetainer ? '护院' : '家丁'} ${r.came} 人·安家银`,
            by: 'husband', balance: world.assets.silver, category: '招兵',
          });
        }
        notices.push(`${agentName}应声去办：一呼百应，${isRetainer ? '护院' : '家丁'}来投 ${r.came} 人，安家银 ${r.cost} 两，本次月饷共 ${r.camePay} 两/月（全军月饷 ${r.armyMonthlyPay ?? r.monthlyPay} 两/月）。`);
      }
      else notices.push(`（${r?.error || '没招成'}）`);
    }
  }

  // 剿匪：与界面「出兵」走同一个权威入口，战果/缴获/降卒/升迁/事件全部一致
  if (/(剿匪|打匪|清剿|平匪)/.test(say)) {
    const city = (() => { const seg = String(world.places?.[me.location]?.name || '').split('·')[0]; return /府$|州$|县$/.test(seg) ? seg : '临江府'; })();
    const bt = world.bandits?.[city] || Object.values(world.bandits || {}).find((x) => x && (
      x.city === city || x.homeCity === city || String(x.id || '').includes(city)
    ) && Number(x.strength) > 0);
    if (!bt) {
      notices.push(`（${city}眼下没有成股的匪患。）`);
    } else {
      const troops = Number(world.factions?.wangjia?.troops) || 0;
      const res = quellBandits(world, bt.id, troops, city);
      if (res?.ok) notices.push(res.text);
      else notices.push(`（${res?.error || '剿匪未成'}）`);
    }
  }

  // ═══ 水陆提督帅府 · 骨干将领与亲军调遣中枢意图拦截 ═══

  // 1. “来人！”随时召集亲兵护卫（10个8个铁甲护卫应声而入）
  const isCallNotTroop = /来都来了|怎么才来|怎么还没来|谁来|人来人往/.test(say);
  if (!isCallNotTroop && /(?:^|[，。！？\s])(?:来人|亲兵(?:何在|听令)?|侍卫(?:何在)?|左右(?:何在)?|戒备|护驾)(?:[！!。？\s]|$)/.test(say)) {
    const r = summonGuards(world);
    if (r?.ok && r.notice) {
      notices.push(r.notice.replace(/^（|）$/g, ''));
    }
  }

  // 1.5 亲兵退下令（“好，退出去吧”、“退下待命”）
  const isGuardDismissCmd = /(?:退出去|退下吧|退下待命|退回外院|回营待命|回值房|退下|退吧)/.test(say);
  const hasGuardHere = Object.values(world.actors || {}).some(
    (a) => a && !a.dead && a.location === me.location && (/亲兵|侍卫|统领|护卫/.test(String(a.role || '')) || a.id.startsWith('general_')),
  );
  if (isGuardDismissCmd && hasGuardHere) {
    const r = dismissGuards(world);
    if (r?.ok && r.notice) {
      notices.push(r.notice.replace(/^（|）$/g, ''));
      world.flags = world.flags || {};
      world.flags.guardsDismissedThisTurn = true;
    }
  }

  // 2. 调兵遣将：派兵看守、封锁、镇压、驻防
  const mGarrison = /(?:(赵雷|周武|陈海平|苏铁|李石头)[，,\s]*)?(?:带|遣|派|调)?\s*(?:(\d+|[一二两三四五六七八九十百]+)\s*(?:个|人|名|名精锐|精兵)?)?\s*(?:去|前往)?\s*(?:看守|把守|守着|守住|围起来|给我围了|封锁|查抄|镇压|驻防|看护)\s*([^\s，。！？]{2,15})/.exec(say)
    || /(?:看守|把守|守住|围起来|封锁|镇压)\s*([^\s，。！？]{2,15})/.exec(say);
  if (mGarrison && !/(吗|呢|？|\?|怎么)/.test(say)) {
    const gName = mGarrison[1] || '赵雷';
    const cStr = mGarrison[2];
    const pTarget = mGarrison[3] || mGarrison[1];
    const cnt = cStr ? cn2num(cStr) : 50;
    if (pTarget && !/大帅|大人|本座|兄弟|弟兄/.test(pTarget)) {
      const r = dispatchGarrison(world, {
        generalName: gName,
        placeTarget: pTarget,
        count: cnt,
        mission: /镇压|查抄/.test(say) ? '镇压' : (/围/.test(say) ? '合围' : '看守'),
      });
      if (r?.ok && r.notice) {
        notices.push(r.notice);
      }
    }
  }

  // 3. “点兵”检阅帅帐兵马大账
  if (/(?:^|[，。！？\s])(?:点兵|点将|检阅兵马|查看兵马|看我有多少兵|调兵遣将)(?:[！!。？\s]|$)/.test(say)) {
    const r = reviewTroops(world);
    if (r?.ok && r.notice) {
      notices.push(r.notice);
    }
  }

  // 4. 家眷随行大令（随我回京 / 回临江）
  const mFamilyMove = /(?:随我|跟我|带家眷|举家|全家|率家眷|带上大家)\s*(?:回京|去京城|进京|迁回京师|回临江|去临江|回府)/.exec(say);
  if (mFamilyMove && !/(吗|呢|？|\?|不|免)/.test(say)) {
    const dest = /京/.test(mFamilyMove[0]) ? '京城' : '临江府';
    const r = escortFamily(world, dest);
    if (r?.ok && r.notice) {
      notices.push(r.notice);
    }
  }

  // 5. 官府和离文书大印立案（准予和离 / 出和离书）
  const mDivorce = /(?:和离书|办和离|准予和离|出和离书|给.*办和离|立和离书|和离官凭)/.test(say);
  if (mDivorce && !/(不准|休想|休得|免谈|吗|呢|？|\?)/.test(say)) {
    const who = /(?:给|准|帮)\s*([\u4e00-\u9fa5]{2,4})\s*(?:办|立)?和离/.exec(say)?.[1]
      || (/静儿|陈静/.test(say) ? '陈静儿' : (/老板娘|翟/.test(say) ? '翟家货栈老板娘' : '陈静儿'));
    const r = grantDivorce(world, who);
    if (r?.ok && r.notice) {
      notices.push(r.notice);
    }
  }

  // 6. 全自动迎娶纳妾与名分落账推演（彻底告别手动打补丁）
  try {
    const matrimonyRes = autoResolveMatrimony(world, { sayText: say });
    if (matrimonyRes?.triggered && matrimonyRes.notice) {
      notices.push(matrimonyRes.notice);
    }
  } catch (err) {
    console.warn('[AutoMatrimony] 迎娶推演异常：', err.message);
  }

  // 7. 全自动大事记智能捕获中枢（官职、产业、大案全自动落盘）
  try {
    syncAutoChronicle(world);
  } catch (err) {
    console.warn('[AutoChronicle] 大事记同步异常：', err.message);
  }

  return notices;
}

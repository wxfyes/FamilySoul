/**
 * 天道回执（World Tags）—— 让「一句话改变命运」真正落账
 *
 * 铁律：**谁发生了什么事，由天道（大模型）自己申报**，引擎只负责记账。
 * 这里不做任何意图识别、不猜、不预设台词，只解析模型主动写出的回执标签：
 *
 *   [[world:relation who=waner field=trust delta=+3]]
 *   [[world:asset delta=-12.5 reason="买茶苗"]]
 *   [[world:promise due=132 text="三日内把酒楼开起来"]]
 *   [[world:spawn name="柳儿" role="邻家浣衣女" goals="赎身;照顾幼弟" secret="被钱通海的人盯着"]]
 *   [[world:move who=qiantonghai to=dock]]
 *   [[world:event text="阿吉报说码头来了新茶商"]]
 */
import { loadState, saveState, appendEvents, nextEvent, round2, forceOf } from './state.js';
import { queueProactive } from './clock.js';
import { propagateMood, easeBonds } from './bonds.js';
import { moveActor } from './position.js';
import { inferAgeFromIdentity, inferMaritalStatus, inferGenderFromIdentity, isOddOrInvalidName } from './persona.js';
import { addMemory } from './memory.js';
import { appendLedger } from './ledger.js';


function clampNum(n, min, max) { return Math.max(min, Math.min(max, Number(n) || 0)); }

const TAG_RE = /\[\[\s*world\s*:\s*([a-zA-Z_]+)([^\]]*?)\]\]/gi;
// 值可以是 "带引号的文本" 或 裸值（waner / +4 / 132）
const ARG_RE = /([a-zA-Z_]+)\s*=\s*(?:"([^"]*)"|([^\s\]]+))/g;

/** 从回复里剥出回执，返回干净正文 + 操作列表 */
export function parseWorldTags(text) {
  const ops = [];
  const clean = String(text || '').replace(TAG_RE, (_m, kind, body) => {
    ops.push({ kind: String(kind).toLowerCase(), args: parseArgs(body) });
    return '';
  });
  return { clean: clean.replace(/\n{3,}/g, '\n\n').trim(), ops };
}

function parseArgs(body) {
  const out = {};
  let m;
  ARG_RE.lastIndex = 0;
  while ((m = ARG_RE.exec(body)) !== null) {
    const key = m[1].toLowerCase();
    const value = m[2] !== undefined ? m[2] : m[3];
    if (value !== undefined) out[key] = value;
  }
  return out;
}

function buildIndex(world) {
  const map = new Map();
  for (const [id, a] of Object.entries(world.actors || {})) {
    map.set(id.toLowerCase(), id);
    if (a?.name) map.set(String(a.name), id);
  }
  return map;
}

function resolveActor(world, who) {
  if (!who) return null;
  const idx = buildIndex(world);
  const key = String(who).trim();
  if (idx.has(key.toLowerCase())) return idx.get(key.toLowerCase());
  if (idx.has(key)) return idx.get(key);
  for (const [name, id] of idx) {
    if (name.includes(key) || key.includes(name)) return id;
  }
  return null;
}

function resolvePlace(world, to) {
  if (!to) return null;
  const raw = String(to).trim();

  // 1. 核心场所收束（子房间/后堂/公堂统归主建筑，杜绝异次元分裂）
  if (/(茶摊|小茶摊|茶棚|县衙茶摊|街边茶摊|县衙前茶摊)/.test(raw)) {
    if (world.places?.tea_stall) return 'tea_stall';
  }
  if (/(县衙|衙门|公堂|后堂|县衙后堂|后院|县衙后院|偏厅|正堂|大堂|衙内)/.test(raw) && !/(牢|狱)/.test(raw)) {
    if (world.places?.yamen) return 'yamen';
  }
  if (/(男牢|男监|大牢|牢房|牢里|大狱|监牢|下狱)/.test(raw)) {
    if (world.places?.jail_male) return 'jail_male';
  }
  if (/(女牢|女监)/.test(raw)) {
    if (world.places?.jail_female) return 'jail_female';
  }
  if (/(青石板|长街|大街|街上|街道|街市|街心|当街)/.test(raw)) {
    if (world.places?.street) return 'street';
  }
  if (/(茶坊|茶肆|茶楼|老店|茶房)/.test(raw)) {
    if (world.places?.tea_house) return 'tea_house';
    if (world.places?.teahouse) return 'teahouse';
  }
  if (/(雅阁|雅间)/.test(raw)) {
    if (world.places?.yage) return 'yage';
    if (world.places?.tea_house) return 'tea_house';
  }
  if (/(大酒楼|三层大酒楼|运河酒楼|运河大酒楼|酒楼雅间|酒楼二楼|酒楼三楼|酒楼)/.test(raw)) {
    if (world.places?.restaurant) return 'restaurant';
  }
  if (/(于家酒肆|紫嫣酒肆|酒肆|小酒馆)/.test(raw)) {
    if (world.places?.jiusi) return 'jiusi';
  }
  if (/(码头|渡口|江边)/.test(raw)) {
    if (world.places?.dock) return 'dock';
  }

  const alias = {
    我房间: 'husband_room', 我的房间: 'husband_room', 正房: 'husband_room', 上房: 'husband_room', 卧房: 'husband_room', 寝室: 'husband_room', 房里: 'husband_room', 我房里: 'husband_room',
    clinic: '医馆', 药铺: '医馆', 药堂: '医馆', 医馆: '医馆',
    workshop: '匠作坊', school: '学堂', dock: 'dock', granary: '粮仓', inn: 'inn',
  };
  const key = alias[raw] && world.places?.[alias[raw]] ? alias[raw] : (alias[raw] || raw);
  if (world.places?.[key]) return key;
  for (const [id, p] of Object.entries(world.places || {})) {
    if (p?.name && (p.name.includes(key) || key.includes(p.name))) return id;
  }
  return null;
}

/** 记账员在后台补登成功时，把本轮的回执标记翻成「有变化」*/
export function markReceiptHit(dataDir) {
  try {
    const world = loadState(dataDir);
    world.flags.receiptHits = (Number(world.flags.receiptHits) || 0) + 1;
    const arr = Array.isArray(world.flags.recentReceipts) ? world.flags.recentReceipts : [];
    if (arr.length > 0) arr[arr.length - 1] = 1;
    world.flags.recentReceipts = arr;
    saveState(dataDir, world);
  } catch {
    /* 忽略 */
  }
}

/** 记录一次回执（用于自检回执率，主人不用看 JSON 也能知道有没有在动）*/
export function recordReceipt(dataDir, hadOps, usage = null) {
  try {
    const world = loadState(dataDir);
    world.flags.receiptRounds = (Number(world.flags.receiptRounds) || 0) + 1;
    world.flags.lastUserMessageAt = Date.now();
    if (hadOps) world.flags.receiptHits = (Number(world.flags.receiptHits) || 0) + 1;

    // 成本计量：命中缓存的部分只按约十分之一计费，所以要看命中率而不是只看字数
    if (usage && typeof usage === 'object') {
      const acc = world.flags.aiUsage || { rounds: 0, prompt: 0, hit: 0, miss: 0, completion: 0 };
      acc.rounds += 1;
      acc.prompt += Number(usage.prompt_tokens) || 0;
      acc.hit += Number(usage.prompt_cache_hit_tokens) || 0;
      acc.miss += Number(usage.prompt_cache_miss_tokens) || 0;
      acc.completion += Number(usage.completion_tokens) || 0;
      world.flags.aiUsage = acc;
    }

    const arr = Array.isArray(world.flags.recentReceipts) ? world.flags.recentReceipts : [];
    arr.push(hadOps ? 1 : 0);
    world.flags.recentReceipts = arr.slice(-20);
    saveState(dataDir, world);
    return {
      rounds: world.flags.receiptRounds,
      hits: world.flags.receiptHits,
      recent: world.flags.recentReceipts,
      usage: world.flags.aiUsage || null,
    };
  } catch {
    return null;
  }
}

/**
 * 应用回执。全部失败静默跳过——绝不允许因一条畸形回执打断对话。
 * @returns {string[]} 实际生效的操作描述（用于日志）
 */
export function applyWorldTags(dataDir, ops, opts = {}) {
  if (!Array.isArray(ops) || ops.length === 0) return [];
  const world = loadState(dataDir);
  const events = [];
  // 闸门：府里已有的人，不可能再被迎娶/纳聘 —— 这类承诺一律不记
  const houseNames = Object.values(world.actors || {})
    .filter((a) => a?.household && a.name)
    .flatMap((a) => [a.name, a.name.length > 2 ? a.name.slice(-2) : a.name]);
  const isMarriageTalk = (s) => /(迎娶|迎纳|纳妾|聘礼|八抬|入府|进门|开脸|娶)/.test(String(s || ''));

  const applied = [];

  const selfId = String(opts?.selfId || 'husband');
  for (const { kind, args } of ops) {
    // 真人玩家下的军令，默认算她自己的
    if ((kind === 'troops' || kind === 'siege') && args && !args.who && !args.by) {
      args.who = selfId;
    }
    try {
      if (kind === 'relation') {
        const id = resolveActor(world, args.who);
        const actor = id && world.actors[id];
        const rel = actor?.relations?.husband;
        const delta = Number(args.delta);
        if (!rel || !args.field || !Number.isFinite(delta)) continue;
        if (typeof rel[args.field] !== 'number') continue;
        rel[args.field] = Math.max(0, Math.min(100, rel[args.field] + delta));
        applied.push(`关系:${actor.name}.${args.field}${delta >= 0 ? '+' : ''}${delta}`);
        try {
          if (args.field === 'grievance') {
            propagateMood(world, id, delta);
            // 怨气降了，她和别人的仇也松一点（化解要真的生效）
            if (delta < 0) {
              const eased = easeBonds(world, id, Math.abs(delta) * 0.4);
              if (eased.length) applied.push(`关系缓和:${eased.map((x) => `${world.actors[x.bId]?.name || x.bId}→${x.score}`).join('、')}`);
            }
          }
        } catch { /* 忽略 */ }
      } else if (kind === 'asset') {
        const delta = Number(args.delta);
        if (!Number.isFinite(delta)) continue;
        const targetActor = String(args.who || (selfId !== 'husband' ? selfId : 'husband'));
        const reasonTitle = String(args.reason || (delta > 0 ? '产业大单进账' : '公账开销')).slice(0, 24);
        if (targetActor === 'husband') {
          // 军规第六条最高铁律：相公（真人玩家）的一切花销支出严禁由聊天标签或记账员静默扣除！
          // 所有扣银必须且只能走客户端确认弹窗单一入口（POST /api/world/confirm），杜绝与确认弹窗形成双倍扣款。
          if (delta < 0) {
            applied.push(`忽略静默扣款:${Math.abs(delta)}两（${reasonTitle}，花销由相公界面确认单一入口结算）`);
            continue;
          }
          // 防重锁：定金/寿宴等大单，单日同额定金只许落账一次，绝不允许连续多轮对话重复叠加
          if (delta > 0 && /(?:定金|定银|寿宴|大单)/.test(reasonTitle)) {
            const recent = Array.isArray(world.ledger) ? world.ledger.slice(-12) : [];
            const duplicate = recent.some(
              (e) => e && e.day === world.clock?.day && Math.abs(e.delta - delta) < 0.01 && /(?:定金|定银|寿宴|大单)/.test(e.title || '')
            );
            if (duplicate) {
              applied.push(`忽略重复定金（${reasonTitle}已入账）`);
              continue;
            }
          }
          world.assets.silver = round2((world.assets.silver || 0) + delta);
          try { appendLedger(world, { delta, title: reasonTitle, by: 'husband' }); } catch {}
          applied.push(`公账银两${delta >= 0 ? '+' : ''}${delta}（${reasonTitle}）`);
        } else {
          world.wallets = world.wallets || {};
          world.wallets[targetActor] = round2((Number(world.wallets[targetActor]) || 0) + delta);
          const an = world.actors?.[targetActor]?.name || targetActor;
          applied.push(`${an}私房${delta >= 0 ? '+' : ''}${delta}两`);
        }
      } else if (kind === 'promise') {
        const text = String(args.text || '').trim();
        if (!text) continue;
        if (isMarriageTalk(text) && houseNames.some((n) => text.includes(n))) {
          applied.push(`已忽略:${text.slice(0, 12)}（府中人不可能再迎娶）`);
          continue;
        }
        const rawDue = Number(args.due);
        const due = rawDue >= world.clock.day && rawDue <= world.clock.day + 30 ? rawDue : world.clock.day + 3;
        world.promises.push({
          text: String(args.text || '').slice(0, 80),
          due: due,
          at: world.clock.day,
          done: false,
          about: String(args.who || args.about || '').split(/[,，、]/).map((x) => x.trim()).filter(Boolean),
        });
        applied.push(`承诺:${text.slice(0, 16)}（第${due}日）`);
      } else if (kind === 'spawn') {
        // 单一权威天道自主创世入口：人 + 地 + 城 + 归属 + 羁绊一体化落户
        const SURNAMES = '赵钱孙李周吴郑王冯陈褚卫蒋沈韩杨朱秦尤许何吕施张孔曹严华金魏陶姜戚谢邹喻柏水窦章云苏潘葛奚范彭郎鲁韦昌马苗凤花方俞任袁柳酆鲍史唐费廉岑薛雷贺倪汤滕殷罗毕郝邬安常乐于时傅皮卞齐康伍余元卜顾孟平黄和穆萧尹姚邵湛汪祁毛禹狄米贝明臧计伏成戴谈宋茅庞熊纪舒屈项祝董梁杜阮蓝闵席季麻强贾路娄危江童颜郭梅盛林刁钟徐邱骆高夏蔡田樊胡凌霍虞万支柯昝管卢莫经房裘缪干解应宗丁宣贲邓郁单杭洪包诸左石崔吉钮龚程嵇邢滑裴陆荣翁荀羊於惠甄曲家封芮羿储靳汲邴糜松井段富巫乌焦巴弓牧隗山谷车侯宓蓬全郗班仰秋仲伊宫宁仇栾暴甘钭厉戎祖武符刘景詹束龙叶幸司韶郜黎蓟薄印宿白怀蒲邰从鄂索咸籍赖卓蔺屠蒙池乔阴郁胥能苍双闻莘党翟谭贡劳逄姬申扶堵冉宰郦雍却璩桑桂濮牛寿通边扈燕冀郏浦尚农温别庄晏柴瞿阎充慕连茹习宦艾鱼容向古易慎戈廖庾终暨居衡步都耿满弘匡国文寇广禄阙东欧殳沃利蔚越夔隆师巩厍聂晁勾敖融冷訾辛阚那简饶空曾毋沙乜养鞠须丰巢关蒯相查后荆红游竺权逯盖益桓公';
        let name = String(args.name || '').trim();
        const roleStr = String(args.role || '城中人').trim();
        const titleStr = String(args.title || '').trim();

        const badWord = /[啥什谁哪怎吗呢吧啊哦呀]|什么|怎么|干嘛|这个|那个|一个|一下|收拾|拾掇|妾身|奴婢|相公|娘子|大娘子|老奴|小人|贫道|我们|你们|他们|自己|大人$|娘娘$|宫人|百姓/;
        const verbHead = /^(收拾|拾掇|打量|伺候|回话|禀报|应声|起身|退下|领着|跟着|出来|进去|过来|上来|去|来|说|做|想|看|叫|让|令|派)/;
        const verbTail = /(拿|取|走|来|去|说|看|做|吃|喝|打|杀|办|找|给|放|带|送|照|百)$/;
        const looksLikeSentence = /(的|了|是|请|个|去|来|叫|新|这|那|把|被|给|要|得|着|过|您|你|我|他|她)/.test(name);
        const validHonorific = /^[\u4e00-\u9fa5](?:氏|太后|嬷嬷|公公|掌柜|郎中|先生|道长|大师|大人|婆|嫂|叔|伯)$/.test(name) && SURNAMES.includes(name[0]);
        const looksLikeName = Boolean(
          name
          && /^[\u4e00-\u9fa5]{2,4}$/.test(name)
          && !badWord.test(name)
          && !verbHead.test(name)
          && !verbTail.test(name)
          && !looksLikeSentence
          && (validHonorific || SURNAMES.includes(name[0])),
        );
        if (!looksLikeName) {
          applied.push(`忽略非人名造人:「${name}」`);
          continue;
        }

        const idx = buildIndex(world);
        if (idx.has(name)) {
          applied.push(`已有此人:${name}`);
          continue;
        }
        // 同一个人别再长一遍（含称号/核心角色防重复，如已有皇太后则不再造第二个皇太后）
        const isUniqueImperialTitle = /皇太后|太后/.test(`${roleStr} ${titleStr}`);
        const similar = Object.values(world.actors || {}).find((a) => {
          if (!a || a.dead) return false;
          const an = String(a.name || '');
          if (an && (an === name || (an.length >= 2 && name.length >= 2 && (an.includes(name) || name.includes(an))))) return true;
          if (isUniqueImperialTitle && /皇太后|太后/.test(`${a.role || ''} ${a.title || ''}`)) return true;
          return false;
        });
        if (similar) {
          applied.push(`已有此人:${similar.name}`);
          continue;
        }

        world.flags.npcSeq = (Number(world.flags.npcSeq) || 0) + 1;
        const isDowager = /皇太后|太后/.test(`${roleStr} ${titleStr}`);
        const id = isDowager && !world.actors?.empress_dowager ? 'empress_dowager' : `npc_${world.flags.npcSeq}`;

        // 智能城市判定：优先显式 city，其次看 place/role 是否属于京城/紫禁城，再回落相公当前城市
        const husLoc = world.actors?.husband?.location || '';
        const husCity = String(world.places?.[husLoc]?.city || (/^(palace_|capital_)/.test(husLoc) ? '京城' : '临江府'));
        const placeRaw = String(args.place || '').trim();
        const isPalaceContext = /紫禁城|皇宫|慈宁宫|乾清宫|坤宁宫|尚宫局|司礼监|御花园|太后|嬷嬷|太监|公公|宫女|妃|嫔|皇子|公主|尚书|侍郎|御史|内阁|宗人府/.test(`${placeRaw} ${roleStr} ${titleStr}`);
        const resolvedCity = String(args.city || '').trim()
          || (isPalaceContext || /京城|京师/.test(placeRaw) ? '京城' : husCity);

        // 智能落脚与自主造景：若 args.place 为新宫殿/新府邸/新铺面，就在对应城市规范建景，绝不再乱扔去临江青石板长街！
        const assignedLoc = (() => {
          const asked = resolvePlace(world, placeRaw);
          if (asked) return asked;

          // 按身份与显式新地名自动造景（带合法归属 owner/public 与同城联通 exits，确保自检 0 告警）
          const cleanNewPlace = placeRaw && /^[\u4e00-\u9fa5·（）()]{2,20}$/.test(placeRaw) && !/^(street|yamen|这里|那里|门口|屋里)$/.test(placeRaw)
            ? placeRaw
            : '';
          let newPlaceName = cleanNewPlace;
          if (!newPlaceName) {
            if (isDowager) newPlaceName = '紫禁城·慈宁宫（太后寝宫）';
            else if (/太后.*嬷嬷|慈宁宫.*嬷嬷|掌事.*嬷嬷/.test(roleStr) && world.places?.palace_cining) return 'palace_cining';
            else if (/太后.*嬷嬷|慈宁宫/.test(roleStr)) newPlaceName = '紫禁城·慈宁宫（太后寝宫）';
            else if (/太监|公公|宫女|女官|内廷|尚宫/.test(roleStr) && world.places?.palace_neiwufu) return 'palace_neiwufu';
            else if (/尚书|侍郎|内阁|御史|大学士/.test(roleStr) && world.places?.palace_wenhua) return 'palace_wenhua';
            else if (/郎中|大夫|医/.test(roleStr)) newPlaceName = `${resolvedCity.replace(/府$/, '')}·${name}医馆`;
            else if (/稳婆|接生|媒婆|牙婆/.test(roleStr)) newPlaceName = `${resolvedCity.replace(/府$/, '')}·${name}宅`;
            else if (/绣娘|绣/.test(roleStr)) newPlaceName = `${resolvedCity.replace(/府$/, '')}·${name}绣坊`;
            else if (/仵作|衙役|更夫/.test(roleStr)) return world.places?.yamen ? 'yamen' : 'street';
            else if (/掌柜|东家|商贾|富商/.test(roleStr)) newPlaceName = `${resolvedCity.replace(/府$/, '')}·${name}商号`;
            else if (/道士|尼姑|和尚/.test(roleStr)) newPlaceName = `${resolvedCity.replace(/府$/, '')}·${name}庵观`;
          }

          if (newPlaceName) {
            // 若新地点名已存在则直接复用，绝不制造重名地点
            const existingPid = Object.keys(world.places || {}).find((k) => String(world.places[k]?.name || '').trim() === newPlaceName);
            if (existingPid) return existingPid;

            const isPalaceNew = /紫禁城|慈宁宫|寿康宫|景阳宫|钟粹宫|景仁宫|坤宁宫|乾清宫|宗人府|内务府/.test(newPlaceName);
            const pid = /慈宁宫/.test(newPlaceName) && !world.places?.palace_cining
              ? 'palace_cining'
              : (() => {
                world.flags.placeSeq = (Number(world.flags.placeSeq) || 0) + 1;
                return isPalaceNew ? `palace_dyn_${world.flags.placeSeq}` : `place_${world.flags.placeSeq}`;
              })();

            const defaultExits = isPalaceNew
              ? ['palace_garden', 'palace_qianqing'].filter((ex) => world.places?.[ex])
              : (resolvedCity === '京城'
                ? ['capital_street'].filter((ex) => world.places?.[ex])
                : ['street'].filter((ex) => world.places?.[ex]));

            world.places[pid] = {
              id: pid,
              name: newPlaceName.slice(0, 24),
              city: isPalaceNew ? '京城' : resolvedCity,
              kind: isPalaceNew ? '皇宫殿宇' : '市井居所',
              use: isPalaceNew ? 'private_room' : 'hall',
              access: isPalaceNew ? 'family_private' : 'guest_main',
              owner: isPalaceNew ? 'emperor' : id,
              exits: defaultExits.length ? defaultExits : ['street'],
              desc: `${newPlaceName}，${roleStr}${name}常居理务之处。`,
              dynamic: !isPalaceNew,
            };
            // 双向联通御花园或京城大街，让相公随时能从「出门转场」直达
            const hubId = isPalaceNew ? 'palace_garden' : (resolvedCity === '京城' ? 'capital_street' : 'street');
            if (world.places?.[hubId] && Array.isArray(world.places[hubId].exits) && !world.places[hubId].exits.includes(pid)) {
              world.places[hubId].exits.push(pid);
            }
            applied.push(`新地点:${newPlaceName}`);
            return pid;
          }

          if (resolvedCity === '京城' && world.places?.capital_street) return 'capital_street';
          return 'street';
        })();

        const assignedHome = assignedLoc;
        const resolvedGender = String(args.gender || inferGenderFromIdentity(name, `${roleStr} ${titleStr}`, 'male'));
        const resolvedAge = Number(args.age) > 0
          ? Number(args.age)
          : (isDowager ? 48 : inferAgeFromIdentity(name, `${roleStr} ${titleStr}`, resolvedGender, id));
        const resolvedMarital = isDowager
          ? 'widowed'
          : inferMaritalStatus(name, `${roleStr} ${titleStr}`, resolvedAge, resolvedGender);
        const placeNameNow = world.places?.[assignedLoc]?.name || '京城';

        world.actors[id] = {
          id,
          name,
          label: titleStr || (isDowager ? '皇太后' : undefined),
          title: titleStr || (isDowager ? '圣母皇太后' : undefined),
          royal: isDowager || /皇室|太后|太妃|郡主|王爷|亲王|皇子|公主/.test(`${roleStr} ${titleStr}`),
          origin: 'spawned', // 标记：天道自主创世长出来的人
          gender: resolvedGender,
          role: roleStr,
          city: world.places?.[assignedLoc]?.city || resolvedCity,
          location: assignedLoc,
          home: assignedHome,
          goals: String(args.goals || '').split(/[;；]/).map((s) => s.trim()).filter(Boolean),
          secret: String(args.secret || '').trim() || undefined,
          desc: String(args.desc || args.secret || `${roleStr}${name}，居于${placeNameNow}。`).slice(0, 120),
          age: resolvedAge,
          marital: resolvedMarital,
          money: (() => {
            if (isDowager) return 5000;
            if (/客商|掌柜|东家|盐商|富商|尚书|侍郎/.test(roleStr)) return Math.round((8 + Math.random() * 15) * 10) / 10;
            if (/郎中|教书|相士|捕头|镖头|嬷嬷|太监/.test(roleStr)) return Math.round((3 + Math.random() * 5) * 10) / 10;
            if (/小贩|货郎|绣娘|帮佣|伙计|茶博士/.test(roleStr)) return Math.round((1 + Math.random() * 2) * 10) / 10;
            if (/流民|乞儿|叫花子/.test(roleStr)) return Math.round(Math.random() * 0.3 * 100) / 100;
            return Math.round((1 + Math.random() * 3) * 10) / 10;
          })(),
          relations: (() => {
            const rel = { husband: { trust: isDowager ? 45 : 50, desire: 0, fear: 0, grievance: 0 } };
            try {
              const peers = Object.values(world.actors || {}).filter(
                (a) => a && !a.dead && a.id !== id && (a.location === assignedLoc || a.home === assignedHome),
              );
              if (peers.length) {
                const peer = peers[Math.floor(Math.random() * peers.length)];
                rel[peer.id] = { trust: 60, relation: isPalaceContext ? '同宫' : '街坊' };
                peer.relations = peer.relations || {};
                peer.relations[id] = { trust: 60, relation: isPalaceContext ? '同宫' : '街坊' };
              }
            } catch { /* 忽略 */ }
            return rel;
          })(),
          intimacy: { level: 0, tone: 0, lastAt: 0, ritual: 'solemn' },
          schedule: [
            { at: 8, do: `在${placeNameNow}理务起居`, place: assignedLoc },
            { at: 14, do: isPalaceContext && world.places?.palace_garden ? '在御花园散步听风' : `在${placeNameNow}理事`, place: isPalaceContext && world.places?.palace_garden ? 'palace_garden' : assignedLoc },
            { at: 18, do: `回${placeNameNow}安歇`, place: assignedHome },
          ],
        };
        // 自动编织皇室/主仆核心羁绊
        world.bonds = world.bonds || {};
        if (isDowager && world.actors?.emperor) {
          world.bonds.emperor = world.bonds.emperor || {};
          world.bonds[id] = world.bonds[id] || {};
          world.bonds.emperor[id] = { type: '皇母子', score: 92 };
          world.bonds[id].emperor = { type: '皇母子', score: 92 };
        }
        if (args.bondTo) {
          const targetBid = resolveActor(world, args.bondTo);
          if (targetBid && world.actors?.[targetBid]) {
            world.bonds[id] = world.bonds[id] || {};
            world.bonds[targetBid] = world.bonds[targetBid] || {};
            const bType = String(args.bondType || '旧识');
            world.bonds[id][targetBid] = { type: bType, score: 75 };
            world.bonds[targetBid][id] = { type: bType, score: 75 };
          }
        }
        events.push(
          nextEvent(world, { action: 'spawn', place: world.actors[id].location, payload: { id, name, role: world.actors[id].role }, isPublic: true }),
        );
        applied.push(`新人物:${name}`);
      } else if (kind === 'report') {
        // 报官：只记事实（谁、告谁、告什么、有什么人证），不写细节
        const who = resolveActor(world, args.who || args.by);
        const against = resolveActor(world, args.against || args.to);
        const claim = String(args.claim || args.text || '').slice(0, 60);
        if (!who || !against || !claim) continue;
        world.cases = Array.isArray(world.cases) ? world.cases : [];
        const witnesses = Object.values(world.actors || {})
          .filter((a) => a && !a.dead && a.id !== who && a.id !== against && a.location === world.actors[who]?.location)
          .map((a) => a.name);
        world.flags = world.flags || {};
        world.flags.caseSeq = (Number(world.flags.caseSeq) || 0) + 1;
        world.cases.push({
          id: `case_${world.flags.caseSeq}`,
          day: world.clock.day, hour: world.clock.hour,
          place: world.actors[who]?.location || null,
          who: world.actors[who]?.name || who, whoId: who,
          against: world.actors[against]?.name || against, againstId: against,
          claim, witnesses, status: 'summoned', hearDay: (Number(world.clock.day) || 1) + 1, hearHour: 9, verdict: null,
        });
        events.push(nextEvent(world, { actor: who, action: 'report', place: 'yamen', payload: { text: `${world.actors[who]?.name}到县衙告${world.actors[against]?.name}` }, isPublic: true }));
        applied.push(`报官:${world.actors[who]?.name}告${world.actors[against]?.name}`);
      } else if (kind === 'move') {
        const id = resolveActor(world, args.who);
        if (!id) continue;
        // 铁律：移动只由界面发起（点「出门」），聊天里说到去哪只算商量，不许瞬移
        if (!opts || !opts.byUi) {
          applied.push('拒绝:文字不触发移动（要走请点上面的位置条）');
          continue;
        }
        // 真人成员在自己的账号里走动，绝不许顺带把相公搬过去
        const caller = String((opts && (opts.selfId || opts.memberKey)) || '');
        if (id === 'husband' && caller && caller !== 'husband') {
          applied.push(`拒绝:${caller}不能移动相公`);
          continue;
        }
        let toName = String(args.to || '').trim();
        const localJunk = /^(院中|院子里|庭院|院里|院|屋里|屋中|房中|屋内|屋里头|厅上|堂中|门口|门外|外头|外边|门前|门后|走廊|台阶|梯下|灶房|厨房)$/;
        if (localJunk.test(toName)) {
          applied.push(`忽略局部移动:${toName}`);
          continue;
        }
        let place = resolvePlace(world, args.to);
        if (!place && args.to) {
          let toName = String(args.to).trim();
          const EN_MAP = {
            clinic: '医馆',
            workshop: '匠作坊',
            school: '学堂',
            dock: '运河码头',
            granary: '常平仓',
            roads: '官道',
            inn: '临江客栈',
          };
          if (EN_MAP[toName]) toName = EN_MAP[toName];
          else if (/^[a-zA-Z_-]+$/.test(toName)) toName = '长街';

          // 再次尝试从现有地点找
          const matched = Object.entries(world.places || {}).find(([, pl]) => pl?.name && (pl.name.includes(toName) || toName.includes(pl.name)));
          if (matched) {
            place = matched[0];
          } else {
            world.flags.placeSeq = (Number(world.flags.placeSeq) || 0) + 1;
            place = `place_${world.flags.placeSeq}`;
            const fromPlace = world.actors[id]?.location;
            world.places[place] = {
              name: toName.slice(0, 20),
              exits: fromPlace ? [fromPlace] : ['street'],
              owner: id === 'husband' ? 'husband' : 'public',
              dynamic: true,
            };
          }
        }
        if (!place) continue;
        moveActor(world, id, place, 'ui', '界面');
        applied.push(`移动:${world.actors[id].name}→${world.places[place]?.name || place}`);
      } else if (kind === 'companion_consent') {
        const whoId = resolveActor(world, args.who);
        const consent = String(args.consent || '').toLowerCase() === 'yes';
        const reason = String(args.reason || '');
        if (whoId && world.actors[whoId]) {
          const cActor = world.actors[whoId];
          const hus = world.actors.husband;
          if (consent && hus?.location) {
            moveActor(world, cActor.id, hus.location, 'world', '随行');
            applied.push(`同行应允:${cActor.name}随相公移步至${world.places?.[hus.location]?.name || hus.location}`);
            console.log(`[Party] 同行名单：${hus.name || '相公'} + ${cActor.name}`);
            console.log(`[Move] ${hus.name || '相公'} → ${world.places?.[hus.location]?.name || hus.location} (同行: ${cActor.name})`);
          } else {
            applied.push(`同行推脱:${cActor.name}留在原地（理由:${reason || '有事'}）`);
            console.log(`[Party] 同行名单：${hus?.name || '相公'} (${cActor.name}婉拒留在原地)`);
            console.log(`[Move] ${hus?.name || '相公'} → ${world.places?.[hus?.location]?.name || hus?.location} (同行: 独自一人)`);
          }
        }
      } else if (kind === 'invite') {
        const whoId = resolveActor(world, args.who || opts?.selfId);
        const target = String(args.target || args.place || '').trim();
        if (whoId && target) {
          world.pendingInvitation = {
            from: whoId,
            to: 'husband',
            target,
            day: world.clock?.day || 1,
            hour: world.clock?.hour || 12,
            createdAt: Date.now(),
          };
          applied.push(`发起邀约:${world.actors[whoId]?.name || whoId}相邀前往【${target}】`);
          console.log(`[Invite] 伴侣【${world.actors[whoId]?.name || whoId}】挂起待确认邀约: 前往【${target}】`);
        }
      } else if (kind === 'arrive') {
        // 被派去请的人到场：由天道点名，引擎只负责按时送达
        const id = resolveActor(world, args.who);
        if (!id) continue;
        const actor = world.actors[id];
        const minutes = Math.max(0, Math.min(120, Number(args.in) || 2));
        queueProactive(world, {
          text: args.text ? String(args.text) : null,
          reason: 'arrival',
          facts: { who: actor.name },
          speaker: actor.name,
          fallback: `相公，${actor.name}来了，正在帘外候着呢。`,
          atMs: Date.now() + minutes * 60 * 1000,
          force: true,
        });
        applied.push(`到场:${actor.name}（${minutes}分钟后）`);
      } else if (kind === 'appointment') {
        // 约定：约好某日某时见面 → 到点由时钟自动触发她上门
        const id = resolveActor(world, args.who);
        const actor = id ? world.actors[id] : null;
        const rawDay = Number(args.day);
        const day = rawDay >= world.clock.day && rawDay <= world.clock.day + 30 ? rawDay : world.clock.day + 1;
        const hour = Number(args.hour) || 12;
        world.appointments = Array.isArray(world.appointments) ? world.appointments : [];
        world.appointments.push({
          actorId: id || null,
          name: actor?.name || (world.actors?.[String(args.who || '')]?.name) || String(args.who || '').slice(0, 12),
          day,
          hour,
          every: Number(args.every) > 0 ? Number(args.every) : undefined, // 每 N 天重复
          place: resolvePlace(world, args.place) || actor?.location || world.actors?.husband?.location || null, // 没写地点就约在她此刻所在
          text: String(args.text || '').slice(0, 80),
          madeAt: { day: world.clock.day, hour: world.clock.hour },
        });
        applied.push(`约定:${actor?.name || args.who} 第${day}日${hour}时`);
      } else if (kind === 'faction') {
        // 势力关系：跟官府、漕帮、朝堂的态度变化
        const wantId = String(args.id || '').trim();
        const wantName = String(args.name || '').trim();
        const key = Object.keys(world.factions || {}).find((k) => {
          if (wantId && k === wantId) return true;
          if (!wantName) return false;
          const n = world.factions[k]?.name || '';
          return n.includes(wantName) || wantName.includes(n);
        });
        const f = key ? world.factions[key] : null;
        const delta = Number(args.delta);
        if (!f || !Number.isFinite(delta)) continue;
        f.relation = clampNum((Number(f.relation) || 0) + delta, -100, 100);
        applied.push(`势力:${f.name} 关系${f.relation}`);
      } else if (kind === 'clue') {
        // 线索：翻案复仇一条条攒
        const text = String(args.text || '').trim();
        if (!text) continue;
        world.clues = Array.isArray(world.clues) ? world.clues : [];
        if (world.clues.some((c) => c && String(c.text || '').slice(0, 10) === text.slice(0, 10))) continue;
        world.clues.push({ text: text.slice(0, 80), day: world.clock.day, source: String(args.source || '').slice(0, 20), owner: String(args.who || selfId || 'husband') });
        if (world.clues.length > 60) world.clues = world.clues.slice(-60);
        applied.push(`线索:${text.slice(0, 14)}`);
      } else if (kind === 'marriage') {
        // 🌟 纳妾 / 迎娶 / 晋升名分：天道裁决达成共识后的真实契约落地
        const whoId = resolveActor(world, args.who);
        const actor = whoId ? world.actors[whoId] : null;
        if (actor) {
          const rank = String(args.rank || '三房如夫人').trim();
          const dowry = Number(args.dowry) || 0;
          if (dowry > 0) {
            world.assets = world.assets || { silver: 0 };
            const currentSilver = Number(world.assets.silver) || 0;
            const actualDowry = Math.min(currentSilver, dowry);
            world.assets.silver = round2(currentSilver - actualDowry);
          }
          actor.household = true;
          actor.role = rank;
          actor.home = 'backyard';
          if (!world.marriages) world.marriages = [];
          world.marriages.push({
            id: `m_${Date.now()}`,
            who: whoId,
            name: actor.name,
            rank,
            day: world.clock?.day || 1,
            dowry,
          });
          world.milestones = Array.isArray(world.milestones) ? world.milestones : [];
          const mText = `【大婚迎纳${actor.name}】：相公明礼迎纳${actor.name}为${rank}，正式进门同住后院暖阁，内宅和睦添喜。`;
          if (!world.milestones.includes(mText)) {
            world.milestones.push(mText);
          }
          addMemory(world, { text: `相公与大娘子婉儿商定，正式迎纳${actor.name}为${rank}，进门奉茶`, about: [whoId, 'waner', 'husband'], visible: 'public' });
          applied.push(`大婚迎纳:${actor.name} 为【${rank}】`);
          console.log(`[Marriage] 喜报！${actor.name} 正式进门册封为【${rank}】！`);
        }
      } else if (kind === 'pregnant') {
        // 有孕：由天道判定，落进账本后就按月推进，不会聊完就没
        const id = resolveActor(world, args.who);
        const who = id ? world.actors[id] : null;
        if (!who || who.id === 'husband') continue;
        if (who.pregnancy) continue;
        who.pregnancy = { sinceDay: world.clock.day, father: String(args.father || 'husband').slice(0, 12), confirmed: true };
        applied.push(`有孕:${who.name}`);
        events.push(
          nextEvent(world, {
            action: 'pregnant',
            actor: who.id,
            place: who.location,
            payload: { text: `${who.name}有了身孕` },
            isPublic: false,
          }),
        );
      } else if (kind === 'remember') {
        // 长期记忆：一句话，永久保存，不受 14 条对话窗口限制
        const text = String(args.text || '').trim();
        if (!text) continue;
        const rec = addMemory(world, {
          text,
          about: String(args.about || args.who || '').split(/[,，、]/).map((x) => x.trim()).filter(Boolean),
          visible: String(args.visible || 'private'),
        });
        if (!rec) continue;
        applied.push(`记忆:${text.slice(0, 14)}`);
      } else if (kind === 'ally') {
        // 结盟：合兵打仗
        const a = resolveActor(world, args.a || args.who);
        const b = resolveActor(world, args.b || args.with);
        if (!a || !b || a === b) continue;
        world.allies = world.allies || {};
        world.allies[a] = Array.from(new Set([...(world.allies[a] || []), b]));
        world.allies[b] = Array.from(new Set([...(world.allies[b] || []), a]));
        applied.push(`结盟:${world.actors[a]?.name}↔${world.actors[b]?.name}`);
      } else if (kind === 'loan') {
        // 借钱：钱真的从一方到另一方，同时立一条还款承诺
        const fromId = String(args.from || 'husband');
        const toId = resolveActor(world, args.to || args.who);
        const amount = round2(Number(args.amount) || 0);
        if (!toId || amount <= 0) continue;
        // 借给自己 → 直接拒绝（记账员偶尔会写 to=husband）
        if (String(toId) === String(fromId)) {
          applied.push('借款无效:借方与贷方相同');
          continue;
        }
        // 同一天、同一对、同一数目只记一次，避免重复借贷
        const dup = (world.promises || []).find(
          (pr) => pr && pr.loan && !pr.done && pr.loan.from === fromId && pr.loan.to === toId
            && Math.abs(Number(pr.loan.amount) - amount) < 0.01 && Number(pr.at) === Number(world.clock.day),
        );
        if (dup) {
          applied.push('借款已记过，未重复落账');
          continue;
        }
        world.wallets = world.wallets || {};
        const payerIsHusband = fromId === 'husband';
        const payerBalance = payerIsHusband ? (Number(world.assets.silver) || 0) : (Number(world.wallets[fromId]) || 0);
        if (payerBalance < amount) {
          applied.push(`借钱失败:${world.actors[fromId]?.name || fromId}只有${payerBalance}两`);
          continue;
        }
        if (payerIsHusband) world.assets.silver = round2(payerBalance - amount);
        else world.wallets[fromId] = round2(payerBalance - amount);
        world.wallets[toId] = round2((Number(world.wallets[toId]) || 0) + amount);
        world.flags = world.flags || {};
        world.flags.loanSeq = (Number(world.flags.loanSeq) || 0) + 1;
        const dueDay = Number(args.due) > 0 ? Number(args.due) : (Number(world.clock.day) || 1) + 30;
        world.promises.push({
          text: `${world.actors[fromId]?.name || '相公'}借给${world.actors[toId]?.name || '她'}${amount}两（${world.actors[toId]?.name || '她'}欠${world.actors[fromId]?.name || '相公'}），第${dueDay}日还清`,
          due: dueDay,
          at: world.clock.day,
          done: false,
          about: [toId],
          loan: { from: fromId, to: toId, amount },
        });
        addMemory(world, { text: `${world.actors[fromId]?.name || '相公'}借给${world.actors[toId]?.name || '她'}${amount}两，${world.actors[toId]?.name || '她'}欠着`, about: [toId, fromId], visible: 'private' });
        applied.push(`借款:${amount}两 已到账（${world.actors[toId]?.name || toId}）`);
      } else if (kind === 'repay') {
        // 还钱：钱回到出借人手里，承诺作废
        const who = resolveActor(world, args.who || args.from);
        const amount = round2(Number(args.amount) || 0);
        if (!who || amount <= 0) continue;
        world.wallets = world.wallets || {};
        const have = Number(world.wallets[who]) || 0;
        if (have < amount) {
          applied.push(`还钱失败:${world.actors[who]?.name || who}只有${have}两`);
          continue;
        }
        world.wallets[who] = round2(have - amount);
        const loan = (world.promises || []).find((pr) => !pr.done && pr.loan && pr.loan.to === who);
        const lender = loan?.loan?.from || 'husband';
        if (lender === 'husband') world.assets.silver = round2((Number(world.assets.silver) || 0) + amount);
        else world.wallets[lender] = round2((Number(world.wallets[lender]) || 0) + amount);
        if (loan) {
          loan.done = true;
          loan.doneDay = world.clock.day;
        }
        applied.push(`还款:${amount}两 已到账`);
      } else if (kind === 'bond') {
        // 天道申报关系：拜把子、认亲、结仇
        const aId = resolveActor(world, args.a || args.who);
        const bId = resolveActor(world, args.b || args.with);
        if (!aId || !bId || aId === bId) continue;
        const type = String(args.type || '旧识').slice(0, 6);
        const score = Math.max(-100, Math.min(100, Number(args.score) || 20));
        world.bonds = world.bonds || {};
        world.bonds[aId] = world.bonds[aId] || {};
        world.bonds[bId] = world.bonds[bId] || {};
        world.bonds[aId][bId] = { type, score, manual: true };
        world.bonds[bId][aId] = { type, score, manual: true };
        applied.push(`关系:${world.actors[aId]?.name}↔${world.actors[bId]?.name} ${type}(${score})`);
      } else if (kind === 'hire') {
        // 雇人/辞人：staff 增减，工钱按日结
        const nameHit = String(args.property || args.shop || args.text || '').trim();
        const list = world.assets?.properties || [];
        const prop = nameHit ? list.find((x) => x && String(x.name || '').includes(nameHit)) : null;
        if (!prop) { applied.push('雇工:没找到那间产业'); continue; }
        const delta = Math.round(Number(args.count ?? args.delta ?? 1));
        if (!Number.isFinite(delta) || delta === 0) continue;
        const cur = Number(prop.staff) || 0;
        prop.staff = Math.max(0, Math.min(60, cur + delta));
        applied.push(`雇工:${prop.name} ${prop.staff}人`);
      } else if (kind === 'forgive') {
        // 免债：钱不收回，凭证作废（这是"送她"，不是"取消"）
        const who = resolveActor(world, args.who || args.to);
        const target = (world.promises || []).find(
          (pr) => !pr.done && pr.loan && (!who || pr.loan.to === who),
        );
        if (!target) {
          applied.push('免债:没有可免的借款');
          continue;
        }
        target.done = true;
        target.doneDay = world.clock.day;
        target.forgiven = true;
        const debtor = target.loan.to;
        const creditor = target.loan.from;
        addMemory(world, { text: `${world.actors?.[creditor]?.name || creditor}免了${world.actors?.[debtor]?.name || debtor}${target.loan.amount}两的债`, about: [debtor, creditor].filter(Boolean), visible: 'private' });
        const rel = world.actors?.[debtor]?.relations?.husband;
        if (rel && typeof rel.trust === 'number') rel.trust = Math.min(100, rel.trust + 5);
        applied.push(`免债:${target.loan.amount}两 已勾销`);
      } else if (kind === 'collect') {
        // 讨债：当场从她账上扣
        const who = resolveActor(world, args.who || args.to);
        if (!who) continue;
        const loan = (world.promises || []).find((pr) => !pr.done && pr.loan && pr.loan.to === who);
        if (!loan) {
          applied.push('讨债:没有欠账');
          continue;
        }
        const owed = round2((Number(loan.loan.amount) || 0) - (Number(loan.repaid) || 0));
        const purse = Number(world.wallets?.[who]) || 0;
        const take = Math.min(purse, owed);
        if (take <= 0) {
          applied.push('讨债:她账上没钱');
          continue;
        }
        world.wallets = world.wallets || {};
        world.wallets[who] = round2(purse - take);
        const lender = loan.loan.from || 'husband';
        if (lender === 'husband') world.assets.silver = round2((Number(world.assets.silver) || 0) + take);
        else world.wallets[lender] = round2((Number(world.wallets[lender]) || 0) + take);
        loan.repaid = round2((Number(loan.repaid) || 0) + take);
        if ((Number(loan.repaid) || 0) >= (Number(loan.loan.amount) || 0)) {
          loan.done = true;
          loan.doneDay = world.clock.day;
        }
        applied.push(`讨债:收回${take}两`);
      } else if (kind === 'spend') {
        // 花钱：买东西、付账、打赏。文与两都认（1000 文 = 1 两）
        const who = String(args.who || (selfId !== 'husband' ? selfId : 'husband'));
        const unit = String(args.unit || '文');
        let amount = Number(args.amount);
        if (!Number.isFinite(amount) || amount <= 0) continue;
        if (unit === '文') amount = round2(amount / 1000);
        amount = round2(amount);
        const actorId = who === 'husband' ? 'husband' : who;
        const isHus = actorId === 'husband';
        if (isHus) {
          // 军规铁律：相公（真人玩家）的真金白银绝不被自然语言会话静默扣除
          // 如需付款，必须走 App 交互（手动记一笔花销 /api/world/pay 或交互选项 confirm）
          applied.push(`商定花销:${amount}两（需相公交互确认支付）`);
        } else {
          world.wallets = world.wallets || {};
          const have = Number(world.wallets[actorId]) || 0;
          if (have < amount) {
            applied.push(`钱不够:需${amount}两`);
            continue;
          }
          world.wallets[actorId] = round2(have - amount);
          applied.push(`花销:${amount}两 → 余${world.wallets[actorId]}两`);
        }
      } else if (kind === 'kill') {
        // 杀一个人：人没了，官位空出来，等人顶上
        const id = resolveActor(world, args.who || args.name);
        const a = id && world.actors[id];
        if (!a || a.id === 'husband') continue;
        // 动天子 → 先起一桩天道示警，不能一杀了之
        if (id === 'emperor' && !args.confirmed) {
          world.court = world.court || {};
          world.court.decisions = Array.isArray(world.court.decisions) ? world.court.decisions : [];
          const dm = world.court.mandate || {};
          world.court.decisions.push({
            id: `d_${world.clock.day}_${world.court.decisions.length}`,
            kind: 'regicide',
            target: 'emperor',
            createdDay: world.clock.day,
          });
          applied.push(
            `天道示警:天子${a.name}是${dm.quality === 'benevolent_deceived' ? '被权臣蒙蔽的仁君' : '昏君'}——${dm.note || ''}。真要动手，须再下一次决心。`,
          );
          events.push(
            nextEvent(world, {
              action: 'heaven_warning',
              actor: 'husband',
              place: '京城',
              payload: { text: '天道示警：天子被蒙蔽，杀之恐招天罚' },
              isPublic: false,
            }),
          );
          continue;
        }
        a.dead = true;
        a.deadDay = world.clock.day;
        if (a.office && world.court?.offices?.[a.office]) {
          world.court.offices[a.office].holder = null;
          world.court.offices[a.office].vacant = true;
        }
        world.reputation = Math.max(0, (Number(world.reputation) || 50) - 5);
        world.wanted = Math.min(100, (Number(world.wanted) || 0) + 15);
        applied.push(`${a.name} 已死${a.office ? '（官职空缺）' : ''}`);
        events.push(
          nextEvent(world, {
            action: 'death',
            actor: id,
            place: a.location || null,
            payload: { text: `${a.name}死了` },
            isPublic: true,
          }),
        );
      } else if (kind === 'regicide') {
        // 杀了被蒙蔽的仁君：天下大乱，天道另择天命之人
        const emp = world.actors?.emperor;
        if (!emp || emp.dead) continue;
        emp.dead = true;
        emp.deadDay = world.clock.day;
        const off = world.court?.offices?.emperor;
        if (off) {
          off.holder = null;
          off.vacant = true;
        }
        world.court.decisions = [];
        world.court.mandate = { ...(world.court.mandate || {}), wrath: true, wrathDay: world.clock.day };
        world.wanted = 100;
        world.reputation = Math.max(0, (Number(world.reputation) || 50) - 40);

        // 天下大乱：各城民心崩、守备乱
        for (const ct of Object.values(world.cities || {})) {
          if (!ct) continue;
          ct.unrest = Math.min(100, (Number(ct.unrest) || 0) + 30);
          ct.defense = Math.max(3, Math.round((Number(ct.defense) || 10) * 0.7));
        }
        // 各地义军并起
        world.powers = world.powers || {};
        for (const nm of ['山东义军', '河北义军', '关中义军']) {
          const id = `rebel_${nm}`;
          if (!world.powers[id]) {
            world.powers[id] = { name: nm, kind: '义军', power: 20, relation: -20, troops: 2000 + Math.floor(Math.random() * 3000), note: '闻天子遇弑，起兵讨逆' };
          }
        }
        // 天道另择天命之人
        const given = ['景琰', '怀瑾', '承煜', '明恪', '子期'];
        const surname = ['刘', '李', '赵', '陈', '萧'][Math.floor(Math.random() * 5)];
        const chosenName = surname + given[Math.floor(Math.random() * given.length)];
        world.flags.chosenName = chosenName;
        world.powers.chosen = { name: `${chosenName}（天命所归）`, kind: '义军', power: 40, relation: -30, troops: 3000, note: '应运而起，众望所归' };
        applied.push(`弑君:天罚降临，${chosenName} 应运而起`);
        events.push(
          nextEvent(world, {
            action: 'regicide',
            actor: 'husband',
            place: '京城',
            payload: { text: `天子遇弑，天下大乱，${chosenName} 起兵` },
            isPublic: true,
          }),
        );
      } else if (kind === 'office') {
        // 顶缺：空出来的官位，谁有本事谁坐
        const post = String(args.post || '').trim();
        let id = resolveActor(world, args.who || args.name);
        const off = world.court?.offices?.[post];
        if (!off) continue;
        if (!off.vacant) continue;
        // 想任一个还不存在的人：就地给他一个身份
        if (!id && (args.name || args.who)) {
          const nm = String(args.name || args.who).trim().slice(0, 8);
          id = `npc_${Object.keys(world.actors || {}).length}`;
          world.actors[id] = {
            id,
            name: nm,
            role: off.title,
            gender: 'male',
            kind: 'official',
            office: post,
            household: false,
            home: 'yamen',
            location: 'yamen',
            age: inferAgeFromIdentity(name, role, gender, name),
      marital: inferMaritalStatus(name, role, inferAgeFromIdentity(name, role, gender, name), gender),
      relations: { husband: { trust: 40, desire: 0, fear: 0, grievance: 0 } },
            goals: ['坐稳这位子', '报答提拔之恩'],
            secret: '原是相公门下的人',
            schedule: [],
          };
        }
        if (!id || !world.actors[id]) continue;
        off.holder = id;
        off.vacant = false;
        world.actors[id].office = post;
        world.actors[id].role = off.title;
        world.reputation = Math.min(100, (Number(world.reputation) || 50) + 10);
        applied.push(`${world.actors[id].name} 接任${off.title}`);
      } else if (kind === 'tax') {
        // 定税率：税高民心散，税低民心归
        const cityName = String(args.city || args.name || '').trim();
        world.cities = world.cities || {};
        const ct = world.cities[cityName];
        if (!ct) continue;
        const rate = Math.max(0, Math.min(50, Number(args.rate ?? args.value) || 0));
        ct.tax = rate;
        applied.push(`税率:${cityName} ${rate}%`);
      } else if (kind === 'reputation') {
        const delta = Number(args.delta);
        if (!Number.isFinite(delta)) continue;
        world.reputation = Math.max(0, Math.min(100, (Number(world.reputation) || 50) + delta));
        applied.push(`名声${delta >= 0 ? '+' : ''}${delta}→${world.reputation}`);
      } else if (kind === 'wanted') {
        const delta = Number(args.delta);
        if (!Number.isFinite(delta)) continue;
        world.wanted = Math.max(0, Math.min(100, (Number(world.wanted) || 0) + delta));
        applied.push(`通缉${delta >= 0 ? '+' : ''}${delta}→${world.wanted}`);
      } else if (kind === 'venue') {
        // 场所：给地点加上"这是干什么的"
        const placeName = String(args.place || '').trim();
        const kindName = String(args.kind || '').trim().slice(0, 8);
        if (!placeName || !kindName) continue;
        world.places = world.places || {};
        const pid = Object.keys(world.places).find((id) => {
          const n = String(world.places[id]?.name || '');
          return n === placeName || n.includes(placeName);
        }) || null;
        if (!pid) continue;
        world.places[pid].kind = kindName;
        applied.push(`场所:${world.places[pid].name}=${kindName}`);
      } else if (kind === 'diplomacy') {
        // 对邻国表态：纳贡/通商/拒使/和亲
        const who = String(args.to || args.country || args.who || '').trim();
        const act = String(args.action || args.act || '').trim();
        const list = Object.values(world.foreign || {});
        const n = list.find((x) => x && (x.id === who || x.name === who || String(x.name).includes(who)));
        if (!n || !act) continue;
        const rel = Number(n.relation) || 50;
        if (act === 'pay' || act === 'tribute') {
          const cost = Math.max(10, Math.round((Number(n.army) || 100) * 0.02));
          if ((Number(world.assets.silver) || 0) < cost) { applied.push(`纳贡失败:需${cost}两`); continue; }
          world.assets.silver = round2((Number(world.assets.silver) || 0) - cost);
          n.relation = Math.min(100, rel + 15);
          applied.push(`纳贡${cost}两→${n.name}，关系+15`);
        } else if (act === 'trade') {
          n.relation = Math.min(100, rel + 8);
          world.flags = world.flags || {};
          world.flags.tradeBonus = (Number(world.flags.tradeBonus) || 0) + 0.02;
          applied.push(`与${n.name}通商，关系+8`);
        } else if (act === 'refuse') {
          n.relation = Math.max(0, rel - 12);
          applied.push(`拒${n.name}使，关系-12`);
        } else if (act === 'marry') {
          n.relation = Math.min(100, rel + 20);
          applied.push(`与${n.name}和亲，关系+20`);
        }
        if (world.envoy && world.envoy.from === n.id) world.envoy.decided = true;
      } else if (kind === 'march') {
        // 行军：分兵去某城，若干日后到
        const to = String(args.to || args.city || '').trim();
        const count = Math.max(1, Math.round(Number(args.count) || 0));
        if (!to || !count) continue;
        const f = forceOf(world, 'husband');
        const have = Number(f.army) || 0;
        if (have < count) { applied.push(`行军失败:只有${have}兵`); continue; }
        const mile = Number(args.days) > 0 ? Number(args.days) : 2;
        f.army = have - count;
        world.marches = Array.isArray(world.marches) ? world.marches : [];
        world.flags = world.flags || {};
        world.flags.marchSeq = (Number(world.flags.marchSeq) || 0) + 1;
        const arriveDay = (Number(world.clock.day) || 1) + mile;
        world.marches.push({ id: `march_${world.flags.marchSeq}`, to, count, arriveDay, from: world.actors?.husband?.location || null });
        applied.push(`行军:${count}兵→${to}，${mile}日后到`);
      } else if (kind === 'siege') {
        // 攻城：兵力 vs 守备，结果由算式 + 少量随机决定
        const cityName = String(args.city || args.name || '').trim();
        world.cities = world.cities || {};
        const ct = world.cities[cityName];
        if (!ct) continue;
        const who = String(args.by || args.who || 'husband');
        const mil = forceOf(world, who);
        const infra = world.infra || {};
        const ownerId = who === 'husband' ? 'wangjia' : `actor_${who}`;
        if (ct.owner === ownerId) continue;
        if (who !== 'husband' && !world.powers[ownerId]) {
          const an = world.actors?.[who]?.name || who;
          world.powers[ownerId] = { name: `${an}的部曲`, kind: '私兵', power: 3, relation: 0, troops: 0, note: '', ownerActor: who };
        }
        // 盟友的兵来助战（各出一半）
        let allyPower = 0;
        const allyNames = [];
        for (const allyId of world.allies?.[who] || []) {
          const af = world.forces?.[allyId] || (allyId === 'husband' ? world.military : null);
          if (!af) continue;
          allyPower += ((Number(af.army) || 0) + (Number(af.militia) || 0) * 0.6) * 0.5;
          if (world.actors?.[allyId]?.name) allyNames.push(world.actors[allyId].name);
        }
        if (allyPower > 0) applied.push(`合兵:${allyNames.join('、')}`);
        // 已经驻在那座城外的兵，也算这一战的人手
        const stationed = Number(world.garrisons?.[cityName]) || 0;
        if (stationed > 0) applied.push(`驻军参战:${stationed}`);
        const ours =
          (Number(mil.army) || 0) +
          (Number(mil.militia) || 0) * 0.6 +
          (Number(mil.guards) || 0) * 0.3 +
          stationed * 0.9 +
          allyPower;
        if (ours <= 0) {
          applied.push('攻城:无兵可战');
          continue;
        }
        const oursPower =
          ours *
          (1 + (Number(mil.quality) || 0) / 200) *
          (1 + (Number(mil.morale) || 0) / 200) *
          (1 + (Number(infra.workshop) || 0) / 20);
        const theirPower = (Number(ct.defense) || 10) * (1 + (Number(ct.unrest) || 0) / 200);
        const roll = 0.85 + Math.random() * 0.3;
        const win = oursPower * roll > theirPower;
        if (win) {
          ct.owner = ownerId;
          // 城破：原来的父母官倒了，位子空出来等人接
          const offKey = `city:${cityName}`;
          const off = world.court?.offices?.[offKey];
          if (off && off.holder) {
            const oldOff = world.actors?.[off.holder];
            if (oldOff) {
              oldOff.dead = true;
              oldOff.deadDay = world.clock.day;
            }
            off.holder = null;
            off.vacant = true;
            applied.push(`${cityName}知府已除（位子空着）`);
          }
          ct.defense = Math.max(1, Math.round((Number(ct.defense) || 10) / 2));
          ct.unrest = Math.min(100, (Number(ct.unrest) || 0) + 20);
          world.garrisons = world.garrisons || {};
          if (stationed > 0) world.garrisons[cityName] = Math.max(1, Math.round(stationed * 0.8));
          applied.push(`攻城:${cityName} 已下`);
          events.push(
            nextEvent(world, {
              action: 'siege_win',
              actor: 'husband',
              place: ct.region || null,
              payload: { text: `攻下${cityName}` },
              isPublic: true,
            }),
          );
        } else {
          const loss = Math.max(1, Math.round(ours * 0.25));
          const takeArmy = Math.min(Number(mil.army) || 0, Math.round(loss * 0.5));
          mil.army = Math.max(0, (Number(mil.army) || 0) - takeArmy);
          const rest = Math.max(0, loss - takeArmy);
          mil.militia = Math.max(0, (Number(mil.militia) || 0) - rest);
          mil.morale = Math.max(0, (Number(mil.morale) || 0) - 15);
          if (stationed > 0) {
            world.garrisons = world.garrisons || {};
            world.garrisons[cityName] = Math.max(0, Math.round(stationed * 0.8));
          }
          applied.push(`攻城:${cityName} 未下（折损${loss}，士气-15）`);
          events.push(
            nextEvent(world, {
              action: 'siege_lose',
              actor: 'husband',
              place: ct.region || null,
              payload: { text: `攻打${cityName}受挫` },
              isPublic: true,
            }),
          );
        }
      } else if (kind === 'power') {
        // 新势力：立旗号、拉队伍
        const name = String(args.name || '').trim().slice(0, 20);
        if (!name) continue;
        world.powers = world.powers || {};
        const id = String(args.id || `p_${Object.keys(world.powers).length + 1}`).slice(0, 16);
        if (!world.powers[id]) {
          world.powers[id] = { ownerActor: String(args.who || selfId || 'husband'),
            name,
            kind: String(args.kind || '义军').slice(0, 8),
            power: Math.max(0, Number(args.power) || 5),
            relation: Number(args.relation) || 0,
            troops: Math.max(0, Number(args.troops) || 0),
            note: String(args.note || '').slice(0, 40),
          };
          applied.push(`新势力:${name}（${world.powers[id].kind}）`);
        } else {
          const p = world.powers[id];
          if (Number.isFinite(Number(args.troops))) p.troops = Math.max(0, Number(args.troops));
          if (Number.isFinite(Number(args.power))) p.power = Math.max(0, Number(args.power));
          if (Number.isFinite(Number(args.relation))) p.relation = Math.max(-100, Math.min(100, Number(args.relation)));
          applied.push(`势力:${p.name} 兵${p.troops}`);
        }
      } else if (kind === 'city') {
        // 城池归属/守备
        const cityName = String(args.name || '').trim();
        if (!cityName) continue;
        world.cities = world.cities || {};
        if (!world.cities[cityName]) {
          world.cities[cityName] = { region: String(args.region || ''), owner: 'court', defense: 20, wealth: 40, unrest: 10 };
        }
        const ct = world.cities[cityName];
        if (args.owner && world.powers?.[args.owner]) ct.owner = String(args.owner);
        if (Number.isFinite(Number(args.defense))) ct.defense = Math.max(0, Number(args.defense));
        if (Number.isFinite(Number(args.unrest))) ct.unrest = Math.max(0, Math.min(100, Number(args.unrest)));
        applied.push(`城池:${cityName} 属${world.powers?.[ct.owner]?.name || ct.owner}`);
      } else if (kind === 'troops') {
        // 招兵：护院/乡勇/兵马
        const field = String(args.field || 'guards');
        if (!['guards', 'militia', 'army'].includes(field)) continue;
        const delta = Number(args.delta);
        if (!Number.isFinite(delta) || delta === 0) continue;
        // 家丁/护院必须走正式招募（落籍、安家银、月饷、流水）；记账员不许只改数字
        if (field === 'guards' && delta > 0) {
          applied.push('招家丁/护院须走正式招募，未扣银');
          continue;
        }
        const who = String(args.who || 'husband');
        const f = forceOf(world, who);
        // 招兵要发饷：正兵 3 两/人，乡勇 1 两，护院 2 两
        const unit = field === 'army' ? 3 : field === 'militia' ? 1 : 2;
        if (delta > 0) {
          const cost = Math.round(delta * unit * 100) / 100;
          const purse = Number(world.assets.silver) || 0;
          if (purse < cost) {
            applied.push(`招兵失败:需${cost}两，账上只有${purse}两`);
            continue;
          }
          world.assets.silver = round2(purse - cost);
          applied.push(`招兵花费${cost}两`);
        }
        f[field] = Math.max(0, (Number(f[field]) || 0) + delta);
        applied.push(`${field}${delta >= 0 ? '+' : ''}${delta}→${f[field]}`);
      } else if (kind === 'infra') {
        // 基建：修路、建仓、办学…
        const key = String(args.name || '').trim();
        const keys = ['roads', 'granary', 'dock', 'workshop', 'school', 'clinic'];
        if (!keys.includes(key)) continue;
        const delta = Number(args.delta) || 1;
        world.infra = world.infra || {};
        world.infra[key] = Math.max(0, Math.min(10, (Number(world.infra[key]) || 0) + delta));
        applied.push(`基建:${key}=${world.infra[key]}`);
      } else if (kind === 'property') {
        // 新开产业：天道可以真的给世界添一间铺子——但名字必须是真铺号，不能是"几个铺子"这种量词
        const name = String(args.name || '').trim().slice(0, 20);
        if (!name) continue;
        const badName = /^(几|多|若干|一些|这个|那个|某|一两|两三|好几个|数个)|几个|多少|若干|随便|随便开|开个/.test(name);
        const shopSuffix = /铺|号|栈|坊|楼|店|行|庄|堂|馆|局|肆|轩|斋/.test(name);
        // 入账资格：产业名必须是铺号（客房、量词、账单一律不收）
        if (!isBusinessName(name)) {
          applied.push(`忽略产业：「${name}」不像铺号`);
          console.log(`[Property] 拒绝造产业：${name}（不像铺号）`);
          continue;
        }
        if (badName || !shopSuffix || name.length < 2 || name.length > 12) {
          applied.push(`忽略产业：「${name}」不像铺号`);
          console.log(`[Property] 拒绝造产业：${name}（不是铺号）`);
          continue;
        }
        // 日入按人间行情夹住（铺子不可能日入百两）
        const rawSet = Number(args.set ?? args.income ?? 0) || 0;
        const set = Math.max(0.05, Math.min(30, Math.round(rawSet * 100) / 100));
        world.assets.properties = Array.isArray(world.assets.properties) ? world.assets.properties : [];
        if (world.assets.properties.some((x) => x.name === name)) continue;
        world.flags.propSeq = (Number(world.flags.propSeq) || 0) + 1;
        // 位置：能对上就用已有地点，对不上就新建一个
        let placeId = null;
        const wantPlace = String(args.place || '').trim();
        if (wantPlace) {
          placeId = Object.keys(world.places || {}).find((id) => {
            const n = String(world.places[id]?.name || '');
            return n === wantPlace || n.includes(wantPlace) || wantPlace.includes(n);
          }) || null;
          if (!placeId) {
            world.flags.placeSeq = (Number(world.flags.placeSeq) || 0) + 1;
            placeId = `place_${world.flags.placeSeq}`;
            world.places[placeId] = { name: wantPlace, exits: ['street'], dynamic: true };
          }
        }
        // 掌柜 / 人手
        const keeperName = String(args.keeper || '').trim();
        const keeper = keeperName
          ? Object.values(world.actors || {}).find((a) => a?.name && (a.name === keeperName || a.name.includes(keeperName)))
          : null;
        const staff = Math.max(0, Number(args.staff) || 0);
        // 城市：话里点的城，落到疆域里；对不上就当"临江府"
        const wantCity = String(args.city || '').trim();
        const cities = (world.geo?.regions || []).flatMap((r) => r.cities || []);
        const city = wantCity && cities.some((c) => c.includes(wantCity) || wantCity.includes(c))
          ? cities.find((c) => c.includes(wantCity) || wantCity.includes(c))
          : (wantCity || '临江府');
        const propOwner = String(args.owner || selfId || 'husband');
        world.assets.properties.push({
          id: `prop_${world.flags.propSeq}`,
          name,
          kind: String(args.kind || 'shops').slice(0, 12),
          incomePerDay: set,
          status: String(args.status || '筹备开张').slice(0, 12),
          place: placeId,
          keeper: keeper?.id || (propOwner !== 'husband' ? propOwner : null),
          owner: propOwner,
          staff,
          city,
          note: String(args.note || '').slice(0, 60),
          openedDay: world.clock.day,
        });
        applied.push(`新产业:${name} 日入${Number(args.set ?? args.income ?? 0) || 0}两`);
      } else if (kind === 'income') {
        // 产业营收：天道可以直接改（酒楼开张、扩店面、涨价），不再受 3 两封顶限制
        const props = Array.isArray(world.assets?.properties) ? world.assets.properties : [];
        const p = props.find((x) => x.id === args.id) || props.find((x) => args.name && String(x.name || '').includes(args.name));
        if (!p) continue;
        const setV = Number(args.set);
        const deltaV = Number(args.delta);
        if (Number.isFinite(setV)) p.incomePerDay = Math.max(0, setV);
        else if (Number.isFinite(deltaV)) p.incomePerDay = Math.max(0, (Number(p.incomePerDay) || 0) + deltaV);
        if (args.status) p.status = String(args.status).slice(0, 20);
        p.incomePerDay = Math.round((Number(p.incomePerDay) || 0) * 100) / 100;
        applied.push(`产业:${p.name} 日入${p.incomePerDay}两${args.status ? `（${p.status}）` : ''}`);
        // 一开张，那条「择吉日开张」的承诺就算办成了
        if (args.status && /开张|营业|开业/.test(String(args.status))) {
          for (const pr of world.promises || []) {
            if (!pr.done && /开张|开业/.test(String(pr.text || ''))) {
              pr.done = true;
              pr.doneDay = world.clock.day;
              applied.push(`承诺完成:${String(pr.text).slice(0, 12)}`);
            }
          }
        }
      } else if (kind === 'event') {
        const text = String(args.text || '').trim();
        if (!text) continue;
        events.push(nextEvent(world, { action: 'world_note', payload: { text: text.slice(0, 120) }, isPublic: true }));
        applied.push(`事件:${text.slice(0, 16)}`);
      }
    } catch {
      /* 单条回执失败不影响其它 */
    }
  }

  if (applied.length > 0) {
    saveState(dataDir, world);
    appendEvents(dataDir, events);
  }
  return applied;
}

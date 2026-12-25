/**
 * 佳丽正本清源 + 终结站街 + 红颜主动仰慕引擎（Beauties Purification & Proactive Admirer Engine）
 *
 * 解决三大体验痛点：
 *   1. 清除山寨克隆女 NPC（actor_dyn_* 撞名婉儿/芸娘/采云）与离谱的女女婚配（嫁给“金姐/陶姐/熊兰”）；
 *   2. 古风雅名大焕新：将土味/敷衍名字（萧姑/杨阿巧/鲁青/颜菊/刘大嫂/杨小姐等）统一正名为高审美古风雅名；
 *   3. 终结“女人们全在青石板长街站街”：补齐绣坊/胭脂阁/画舫诗社/书院等优雅去处并分配真实室内落脚点；
 *   4. 慕名倾心引擎：按相公太子太保/提督声望，待字才女闺秀与深闺/遇难有夫之妇主动投递香笺求见，并在真实地点候驾！
 */

import { moveActor } from './position.js';

// 受保护的正牌核心女性（绝不改名、绝不误删）
const CORE_FEMALE_IDS = new Set([
  'waner', 'yunnia', 'yunniang', 'yangzhenhua', 'yangcaiyun', 'liuwenxia',
  'zhanjing', 'xiaocui', 'suyingxue', 'princess_jianing', 'npc_5',
  '临江_gentry_1_小姐', '江陵_gentry_2_小姐',
]);

const CORE_CLONE_NAMES = new Set(['婉儿', '沈婉儿', '芸娘', '林芸娘', '采云', '杨采云', '采儿', '杨采儿', '婉言', '静儿', '小翠', '紫嫣', '柳如烟']);

// 高审美古风双字雅名池（84 个不重名雅字）
const ELEGANT_FEMALE_NAMES = [
  '沈清漪', '苏晚晴', '谢知微', '温如玉', '顾怜雪', '秦疏影', '许明昭', '宋徽音',
  '江流苏', '孟扶摇', '楚辞镜', '谢灵犀', '裴凝霜', '阮青黛', '萧语嫣', '林听雨',
  '白芷若', '姜明月', '柳画眉', '陆惊鸿', '程映雪', '傅云裳', '纪轻尘', '叶青岚',
  '颜清浅', '季疏桐', '周南絮', '杜若溪', '岑妙音', '虞清欢', '唐晚照', '夏知夏',
  '薛冰心', '韩墨染', '梁秋水', '莫愁烟', '段玉瑶', '方令仪', '何采薇', '钱云舒',
  '吴楚辞', '郑素问', '冯若水', '陈初霁', '褚云岫', '卫青瓷', '蒋星河', '韩落霞',
  '朱槿初', '秦如故', '尤清越', '许含章', '吕竹影', '施碧落', '张暮雪', '孔令窈',
  '曹月明', '严拂衣', '华清露', '金玉奴', '魏紫衣', '陶然语', '姜幼安', '戚画屏',
  '谢明珠', '邹清歌', '喻晚棠', '柏疏烟', '水云间', '窦春衫', '章素心', '云想容',
  '潘玉环', '葛青萝', '奚若兰', '范倾城', '彭凝脂', '郎如月', '鲁知秋', '韦画楼',
  '昌明慧', '马湘兰', '苗青羽', '凤清音',
];

// 判定土味/怪异/敷衍女名（不含受保护的核心角色）
const UGLY_FEMALE_NAME_RE = /(?:小姐|大嫂|大娘|婆$|姑$|妇$|姐$|妹$|阿巧|阿梅|阿花|阿香|阿兰|阿秀|阿珍|阿娇|阿芳|阿玉|阿桂|阿翠|丫头|粗使|城中人|三娘$|二娘$|四娘$|五娘$|六娘$)|^[\u4e00-\u9fa5]{2}$/;
const FEMALE_SPOUSE_NAME_RE = /(?:姐|妹|娘|婆|姑|兰|芳|梅|杏|桃|荷|秀|娇|翠|花|玉|雪|云|月|霞|琴|莲|菊|桂|红|香|燕|凤|贞|婉|娴)$/;

/** 6 位常驻慕名红颜（3 位待字才女闺秀 + 3 位风韵有夫之妇），有真实背景、住处与主动投书剧情 */
const PRESET_ADMIRERS = [
  {
    id: 'admirer_xiezhiwei',
    name: '谢知微',
    role: '盐商千金·江南才女',
    gender: 'female',
    age: 20,
    city: '临江府',
    location: 'linjiang_pavilion',
    home: 'linjiang_pavilion',
    marital: 'unmarried',
    admirerType: 'maiden',
    desc: '两淮盐商巨贾谢家嫡女，姿容清丽、才情出众，擅诗画茶道。素闻水陆提督王甯平匪安邦之赫赫威名，芳心暗许已久。',
    letterTitle: '听雨画舫素笺邀茗',
    letterText: '【江南才女·谢知微】：（素笺香墨）提督大人钧鉴：小女子谢知微，久仰大人扫平两淮巨匪、救民水火之大义。今午听雨画舫新得一罐明前白茶，不揣冒昧，可敢请大人移步画舫一叙？知微已在临窗雅座焚香候驾。',
  },
  {
    id: 'admirer_gulianxue',
    name: '顾怜雪',
    role: '书院名宿千金',
    gender: 'female',
    age: 18,
    city: '临江府',
    location: 'linjiang_academy',
    home: 'linjiang_academy',
    marital: 'unmarried',
    admirerType: 'maiden',
    desc: '临江崇文书院山长之掌上明珠，冰肌玉骨、温婉羞怯，酷爱兵书史册，最慕少年英雄。',
    letterTitle: '崇文书院赠帕问剑',
    letterText: '【书院千金·顾怜雪】：（并蒂莲香帕夹笺）王大帅台启：怜雪前日于长街遥见大人凯旋英姿，心神久不能平。家父藏有一卷前朝水师古图，怜雪亲手抄录了一份，此刻就在崇文书院静候大人亲来取阅……切莫推辞。',
  },
  {
    id: 'admirer_qinshuying',
    name: '秦疏影',
    role: '绸缎庄少奶奶',
    gender: 'female',
    age: 26,
    city: '临江府',
    location: 'linjiang_rouge',
    home: 'linjiang_rouge',
    marital: 'married',
    spouseName: '赵明诚（北上行商未归）',
    admirerType: 'married_lady',
    desc: '城东锦绣绸缎庄少奶奶，生得眉眼含春、丰姿绰约。夫君常年北上贩货一年难归几回，独自守着铺面常遭恶霸骚扰，暗中极慕提督大人英武可靠。',
    letterTitle: '凝香阁暗递香帕求助',
    letterText: '【绸缎庄少奶奶·秦疏影】：（暗香绣帕）提督大人救命……奴家秦疏影，夫君远在北地行商经年未归，城中恶少竟日日登门逼债滋事。奴家孤苦无依，只在凝香阁雅室备了薄酒清茶，求大人念在孤弱移步做主，奴家必结草衔环以报。',
  },
  {
    id: 'admirer_wenruyu',
    name: '温如玉',
    role: '绣坊美貌娘子',
    gender: 'female',
    age: 25,
    city: '临江府',
    location: 'linjiang_embroidery',
    home: 'linjiang_embroidery',
    marital: 'married',
    spouseName: '陈书生（久病在榻）',
    admirerType: 'married_lady',
    desc: '苏记绣坊最出挑的年轻绣娘，本是举人娘子，因夫君落第缠绵病榻只得出来抛头露面刺绣养家。性情柔顺体贴，眼波流转间自带江南少妇的楚楚风韵。',
    letterTitle: '锦绣坊献绣荷包求庇',
    letterText: '【绣坊娘子·温如玉】：（亲绣龙纹荷包附笺）王大人安好：奴家温如玉，承蒙大人先前整顿市井，绣坊才得免苛捐。奴家连夜赶绣了一枚贴身香囊，不敢擅闯王府，此刻正在锦绣坊内堂候着，不知大人今日可愿赏脸过来看一眼？',
  },
  {
    id: 'admirer_suwanqing',
    name: '苏晚晴',
    role: '京城翰林院千金',
    gender: 'female',
    age: 21,
    city: '京城',
    location: 'capital_teahouse',
    home: 'capital_teahouse',
    marital: 'unmarried',
    admirerType: 'maiden',
    desc: '京师翰林学士苏府千金，明艳动人、落落大方，仰慕太子太保敢与崔党权臣抗衡的孤勇铁骨。',
    letterTitle: '京城翠微茶楼红笺相约',
    letterText: '【翰林千金·苏晚晴】：（洒金红笺）太保大人尊前：京城闺阁近日皆传大人清肃朝纲、力挽狂澜之风采，晚晴心向往之。今午在京城翠微茶楼二楼临窗处设茗，愿与大人一叙京华风月，盼大人赐光。',
  },
  {
    id: 'admirer_peiningshuang',
    name: '裴凝霜',
    role: '京官少夫人',
    gender: 'female',
    age: 27,
    city: '京城',
    location: 'capital_teahouse',
    home: 'capital_teahouse',
    marital: 'married',
    spouseName: '林主事（外放察查）',
    admirerType: 'married_lady',
    desc: '京师户部小吏之妻，冷艳高挑、风姿动人。夫君懦弱惧怕崔党常年外派避祸，她独守空闺且暗中握有崔党侵吞度支的旁证，一心想投靠威权赫赫的太子太保。',
    letterTitle: '翠微茶楼密呈暗账求见',
    letterText: '【京官少夫人·裴凝霜】：（密折香笺）太保大人亲启：妾身裴凝霜，夫君远调外省，家中反遭崔党爪牙暗中威逼。妾身手头藏有几页崔府钱粮暗单，愿亲手奉与大人，只求大人庇佑妾身周全。今夜翠微茶楼厢房候驾，万望亲临。',
  },
];

/** 确保优雅室内去处存在（终结女人们全在青石板长街站街） */
export function ensureElegantLadyVenues(world) {
  world.places = world.places || {};
  const venues = {
    linjiang_embroidery: {
      id: 'linjiang_embroidery',
      name: '临江·锦绣坊·苏记绣庄',
      city: '临江府',
      kind: '绣坊',
      use: 'shop_floor',
      access: 'public_shop',
      exits: ['street', 'linjiang_rouge'],
      desc: '临江府最雅致的刺绣坊，锦缎罗绮满架，城中贤淑少妇与绣娘常聚于此飞针走线、谈笑闲叙。',
    },
    linjiang_rouge: {
      id: 'linjiang_rouge',
      name: '临江·凝香阁胭脂铺',
      city: '临江府',
      kind: '胭脂铺',
      use: 'shop_floor',
      access: 'public_shop',
      exits: ['street', 'linjiang_embroidery'],
      desc: '城东最负盛名的胭脂水粉名铺，内设珠帘雅室，江南名门闺秀与少奶奶们采买香粉、私语品茗的去处。',
    },
    linjiang_pavilion: {
      id: 'linjiang_pavilion',
      name: '临江·听雨画舫诗社',
      city: '临江府',
      kind: '画舫',
      use: 'shop_floor',
      access: 'public_shop',
      exits: ['dock', 'street'],
      desc: '泊于清江烟柳之畔的雕花双层画舫，丝竹悠扬、茶香袅袅，乃临江才女名媛雅集品诗之地。',
    },
    linjiang_academy: {
      id: 'linjiang_academy',
      name: '临江·崇文书院',
      city: '临江府',
      kind: '书院',
      use: 'hall',
      access: 'public_outer',
      exits: ['street'],
      desc: '青砖黛瓦、古桂参天的百年书院，后园设静雅琴室书轩，书香门第千金常来借阅古籍。',
    },
    capital_teahouse: {
      id: 'capital_teahouse',
      name: '京城·翠微茶楼',
      city: '京城',
      kind: '茶楼',
      use: 'shop_floor',
      access: 'public_shop',
      exits: ['capital_street'],
      desc: '京师正阳门外最风雅的二层清茶楼，竹帘垂影、琴声暗度，京城世家小姐与官眷私会品茗之胜地。',
    },
  };
  for (const [id, pl] of Object.entries(venues)) {
    if (!world.places[id]) {
      world.places[id] = pl;
    }
  }
}

/**
 * 佳丽正本清源（挂入 healWorld 幂等执行）
 */
export function purifyWorldBeauties(world) {
  if (!world || !world.actors) return { removedClones: 0, renamed: 0, relocated: 0, fixedSpouses: 0, addedAdmirers: 0 };
  ensureElegantLadyVenues(world);

  let removedClones = 0;
  let renamed = 0;
  let relocated = 0;
  let fixedSpouses = 0;
  let addedAdmirers = 0;

  // 1. 清除山寨克隆女 NPC（actor_dyn_* 撞名正牌婉儿/芸娘/采云等）
  for (const [id, a] of Object.entries(world.actors)) {
    if (!a || CORE_FEMALE_IDS.has(id) || id === 'husband') continue;
    if (id.startsWith('actor_dyn_') && CORE_CLONE_NAMES.has(String(a.name || '').trim()) && !a.household) {
      delete world.actors[id];
      removedClones++;
    }
  }

  // 收集当前已被占用的名字，避免重名
  const usedNames = new Set(Object.values(world.actors).map((a) => a?.name).filter(Boolean));
  let nameCursor = 0;
  const nextElegantName = () => {
    while (nameCursor < ELEGANT_FEMALE_NAMES.length) {
      const cand = ELEGANT_FEMALE_NAMES[nameCursor++];
      if (!usedNames.has(cand)) {
        usedNames.add(cand);
        return cand;
      }
    }
    return null;
  };

  const linjiangIndoorSpots = ['linjiang_embroidery', 'linjiang_rouge', 'linjiang_pavilion', 'linjiang_academy', 'tea_house', 'canal_restaurant'];
  let spotIdx = 0;

  // 2. 清洗离谱女女婚配 + 土味女名雅化 + 终结青石板长街站街
  for (const [id, a] of Object.entries(world.actors)) {
    if (!a || a.dead || a.gender !== 'female' || id === 'husband') continue;
    const isCore = CORE_FEMALE_IDS.has(id) || a.household || a.royal;

    // 2a. 拆除离谱女女婚配（如秋桂嫁给金姐、某人嫁给熊兰/城中人）
    if (a.spouse && a.spouse !== 'husband') {
      const sp = world.actors[a.spouse];
      const spName = String(sp?.name || a.spouse || '');
      const bogusSpouse = !sp
        || sp.gender === 'female'
        || sp.id === a.id
        || /城中人|路人/.test(spName)
        || (sp.gender !== 'male' && FEMALE_SPOUSE_NAME_RE.test(spName));
      if (bogusSpouse) {
        delete a.spouse;
        a.marital = Number(a.age) >= 24 ? 'married' : 'unmarried';
        fixedSpouses++;
      }
    }

    // 2b. 对非核心随机女 NPC 雅化土味/怪异名字（如杨小姐、刘大嫂、秋桂、鲁青、颜菊、萧姑、杨阿巧）
    const nm = String(a.name || '').trim();
    if (!isCore && !id.startsWith('admirer_') && (UGLY_FEMALE_NAME_RE.test(nm) || nm.length < 2)) {
      const pretty = nextElegantName();
      if (pretty) {
        a.name = pretty;
        renamed++;
      }
    }

    // 2c. 终结大街站街：非摊贩/非核心的年轻女子不再全堆在 street（青石板长街）
    const isStreetVendor = /摊贩|货郎|挑担/.test(String(a.role || ''));
    if (!isCore && !isStreetVendor && a.location === 'street') {
      const city = String(a.city || world.places?.[a.home]?.city || '临江府');
      let dest = null;
      if (city === '京城' && world.places.capital_teahouse) {
        dest = 'capital_teahouse';
      } else if (city === '临江府' || !city) {
        if (/绣|绸|衣|娘子/.test(String(a.role || ''))) dest = 'linjiang_embroidery';
        else if (/琴|歌|才女|书/.test(String(a.role || ''))) dest = 'linjiang_pavilion';
        else if (/千金|小姐|闺秀/.test(String(a.role || ''))) dest = 'linjiang_academy';
        else dest = linjiangIndoorSpots[spotIdx++ % linjiangIndoorSpots.length];
      }
      if (dest && world.places[dest]) {
        a.location = dest;
        if (!a.home || a.home === 'street') a.home = dest;
        // 若原本日程指向 street，改配室内优雅作息
        if (!Array.isArray(a.schedule) || a.schedule.length === 0 || a.schedule.every((s) => s?.place === 'street')) {
          const alt = dest === 'linjiang_pavilion' ? 'linjiang_rouge' : 'linjiang_pavilion';
          a.schedule = [
            { at: 9, do: '在阁中品茗理妆', place: dest },
            { at: 14, do: '移步坊间雅集采买香粉', place: world.places[alt] ? alt : dest },
            { at: 19, do: '回房歇息焚香读诗', place: dest },
          ];
        }
        relocated++;
      }
    }
  }

  // 3. 确保 6 位慕名红颜（3 位待字才女 + 3 位有夫之妇少妇）入世
  for (const spec of PRESET_ADMIRERS) {
    if (!world.actors[spec.id]) {
      const loc = world.places[spec.location] ? spec.location : (spec.city === '京城' ? 'capital_street' : 'tea_house');
      world.actors[spec.id] = {
        id: spec.id,
        name: spec.name,
        role: spec.role,
        gender: 'female',
        age: spec.age,
        city: spec.city,
        location: loc,
        home: loc,
        marital: spec.marital,
        spouseName: spec.spouseName || null,
        admirerType: spec.admirerType,
        origin: 'admirer',
        desc: spec.desc,
        relations: {
          husband: { trust: 62, desire: 42, fear: 0, grievance: 0, favor: 66 },
        },
        schedule: [
          { at: 9, do: '在雅室品茗抚琴理妆', place: loc },
          { at: 15, do: '在轩窗临风远眺，暗盼提督身影', place: loc },
          { at: 20, do: '回闺室剪烛写笺', place: loc },
        ],
      };
      addedAdmirers++;
    }
  }

  return { removedClones, renamed, relocated, fixedSpouses, addedAdmirers };
}

/**
 * 慕名倾心：挑选一位尚未入府、同城（或近邻）的待字闺秀/有夫之妇，生成主动投书约见素材，并将她安排在约见雅地候驾
 */
export function pickProactiveAdmirerLetter(world) {
  const rep = Number(world.reputation) || 50;
  if (rep < 35) return null;
  ensureElegantLadyVenues(world);

  const hus = world.actors?.husband;
  const husLoc = hus?.location || 'husband_room';
  const husCity = String(world.places?.[husLoc]?.city || hus?.city || '临江府');

  const candidates = PRESET_ADMIRERS.filter((spec) => {
    const a = world.actors?.[spec.id];
    if (!a || a.dead || a.jailed || a.household || a.spouse === 'husband') return false;
    // 优先与相公同城（京城找京城红颜，临江找江南红颜）
    if (husCity === '京城' && spec.city !== '京城') return false;
    if (husCity !== '京城' && spec.city === '京城') return false;
    // 不在眼前同室才递信
    if (a.location === husLoc) return false;
    return true;
  });

  if (candidates.length === 0) return null;

  world.flags = world.flags || {};
  const idx = Number(world.flags.admirerRound) || 0;
  const spec = candidates[idx % candidates.length];
  const actor = world.actors[spec.id];
  const targetLoc = world.places[spec.location] ? spec.location : actor.location;

  // 把她稳稳安排在约见地点候驾，并提升仰慕情愫
  if (targetLoc && actor.location !== targetLoc) {
    moveActor(world, actor.id, targetLoc, 'world', '赴约雅室候相公');
  }
  actor.relations = actor.relations || {};
  actor.relations.husband = actor.relations.husband || { trust: 62, desire: 42, fear: 0, grievance: 0 };
  actor.relations.husband.trust = Math.max(Number(actor.relations.husband.trust) || 0, 68);
  actor.relations.husband.desire = Math.max(Number(actor.relations.husband.desire) || 0, 50);

  world.flags.admirerRound = idx + 1;

  return {
    speaker: `${spec.role}·${spec.name}`,
    actorId: spec.id,
    reason: spec.admirerType === 'married_lady' ? 'married_admirer_letter' : 'maiden_admirer_letter',
    text: spec.letterText,
    place: world.places?.[targetLoc]?.name || spec.location,
    isLetter: true,
  };
}

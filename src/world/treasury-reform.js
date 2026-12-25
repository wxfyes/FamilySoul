/**
 * 户部度支 · 太保治国理财与双向博弈引擎（Treasury & Fiscal Governance Engine）
 *
 * 核心原则（现实历史逻辑，拒绝无脑外挂）：
 *   1. 每项国策均有真实的【收益】与【代价/风险】：
 *      - 田赋税率过低 → 国库失血；8%~12% 黄金轻税 → 民安国稳；>=15% 重税 → 民怨飙升、繁荣衰退、诱发流民起事；
 *      - 官督商销盐政 → 稳增盐课；官营重价垄断 → 短期暴利但百姓淡食怨声载道；
 *      - 开放海禁通商 → 商税关税大增且推高沿海繁荣，但若克扣边防水师预算，则海盗倭寇趁虚劫掠；
 *      - 考成法肃贪 → 省官俸、压贪墨、降赈灾漂没，但若相党未清则官场反弹；严苛削俸过半 → 官吏怠政索贿、民怨反涨；
 *      - 边防与运河河工预算 → 克扣虽省银，但大幅提高决堤水患与匪患滋生率，一场大灾反亏十余万两！
 *   2. 单一写入口：所有国策变更与捐银输饷统一走 applyFiscalPolicy() / donateToTreasury()，同步落账、记忆与大事记。
 */

import { addMemory } from './memory.js';

export const FISCAL_DEFAULTS = {
  taxRate: 0,              // 田赋税率 0~30 (%)
  saltPolicy: 'loose',     // loose(放任私盐) | supervised(官督商销) | monopoly_high(官营重价)
  maritimePolicy: 'ban',   // ban(海禁) | tribute(勘合通商) | open(开海市舶)
  officialPolicy: 'normal',// generous(优厚养廉) | normal(常规) | kaocheng(考成肃贪) | harsh(严苛削俸)
  defenseBudget: 'normal', // cut(克扣50%) | normal(常规) | strong(充裕140%)
  riverBudget: 'normal',   // cut(克扣50%) | normal(常规) | strong(充裕150%)
};

export const FISCAL_CATALOG = {
  saltPolicy: {
    loose: { label: '放任旧制（私盐横行）', pro: '不触动盐商豪强', con: '无盐课正项入库，两淮银两流入崔党私囊' },
    supervised: { label: '官督商销（整顿两淮盐引）', pro: '日增盐课 +10,000~12,000 两，百姓食盐平稳', con: '需户部廉吏（如杨慎之）督办，触怒相党盐商' },
    monopoly_high: { label: '官营重价（盐价倍增）', pro: '短期日增盐课 +18,000 两', con: '民苦淡食，每日民怨 +2、繁荣微降，易激生盐枭作乱' },
  },
  maritimePolicy: {
    ban: { label: '寸板不下海（海禁）', pro: '海疆清静，无倭寇袭扰', con: '关税微薄，沿海商路萎缩' },
    tribute: { label: '勘合通商（有限开埠）', pro: '关税 ×1.6、商税 ×1.2，稳步增收且风险低', con: '增幅温和，远洋厚利未尽收' },
    open: { label: '开海设市舶司（全面通商）', pro: '关税 ×2.5、商税 ×1.5，沿海繁荣日涨', con: '必须维持常规或充裕边防水师，若克扣军费必遭海盗劫掠！' },
  },
  officialPolicy: {
    generous: { label: '优厚养廉（高薪留贤）', pro: '官场平稳、朝压下降、贪墨微降', con: '官俸支出 +20%，加重国库负担' },
    normal: { label: '因循旧俸', pro: '朝堂无波澜', con: '冗员庞大、火耗漂没依旧' },
    kaocheng: { label: '考成法肃贪（张居正新政）', pro: '省官俸 25%，贪墨漂没压至 1.5%，赈灾漂没从 75% 骤降至 12%', con: '触动既得利益官僚，推行时朝堂阻力上升' },
    harsh: { label: '严苛削俸（裁俸近半）', pro: '官俸硬省 45%', con: '官吏离心怠政、暗中加倍盘剥百姓，贪墨率反升至 18% 且每日民怨 +2！' },
  },
  defenseBudget: {
    cut: { label: '克扣军费（省半）', pro: '每日省边防银 2,750 两', con: '营伍空虚，开海必遭海盗劫掠、地方匪患易生、城防缓慢下滑' },
    normal: { label: '常规营饷', pro: '维持基本防务', con: '无额外护航与威慑加成' },
    strong: { label: '充裕水陆军备', pro: '海贸护航增税 +10%，压制匪患民怨，城防日升', con: '每日多支出边防军费 +2,200 两' },
  },
  riverBudget: {
    cut: { label: '克扣河工岁修（省半）', pro: '每日省河工银 1,400 两', con: '运河淤塞堤坝失修，大幅提高水患决堤风险（一次大灾赔 15 万两！）' },
    normal: { label: '常规岁修', pro: '维持运河基本通航', con: '无额外商运加成' },
    strong: { label: '大修运河水利', pro: '杜绝决堤水患，漕运畅通使天下商税额外 +15%，城池繁荣缓升', con: '每日多支出河工银 +1,400 两' },
  },
};

export function ensureFiscalState(world) {
  world.court = world.court || {};
  if (!world.court.fiscal || typeof world.court.fiscal !== 'object') {
    // 按当前各城真实平均税率初始化 taxRate，绝不篡改现状
    const cities = Object.values(world.cities || {}).filter((c) => c && (!c.owner || c.owner === 'court'));
    const avgTax = cities.length
      ? Math.round(cities.reduce((s, c) => s + (Number.isFinite(Number(c.tax)) ? Number(c.tax) : 0), 0) / cities.length)
      : 0;
    world.court.fiscal = { ...FISCAL_DEFAULTS, taxRate: avgTax };
  }
  return world.court.fiscal;
}

/**
 * 计算今日财政预估（纯函数，供 runTreasury 与看板实时预算推演共用，保证看板所见即结算所得）
 */
export function computeFiscalProjection(world) {
  const f = ensureFiscalState(world);
  const cities = Object.values(world.cities || {}).filter((c) => c && (!c.owner || c.owner === 'court'));
  const K = 100;

  let cityTaxCivil = 0;
  let tradeTaxCivil = 0;
  let tariffCities = 0;
  let avgWealth = 0;
  let avgUnrest = 0;

  for (const ct of cities) {
    // 单一真相源：朝廷辖城田赋统一遵循户部核定的 fiscal.taxRate，杜绝旧存档残留 ct.tax=0 导致城税恒为零
    const tax = Math.max(0, Math.min(35, Number.isFinite(Number(f.taxRate)) ? Number(f.taxRate) : (Number(ct.tax) || 0)));
    const wealth = Number(ct.wealth) || 30;
    avgWealth += wealth;
    avgUnrest += Number(ct.unrest) || 0;
    cityTaxCivil += Math.round((wealth * tax) / 100 / 3 * 100) / 100;
    tradeTaxCivil += wealth * 0.02;
    if (ct.port === true) tariffCities += 1;
  }
  if (cities.length > 0) {
    avgWealth = Math.round((avgWealth / cities.length) * 10) / 10;
    avgUnrest = Math.round((avgUnrest / cities.length) * 10) / 10;
  }

  // 海贸市舶系数 + 边防博弈惩罚
  let tradeMul = 1.0;
  let tariffMul = 1.0;
  let piratePenalty = false;
  if (f.maritimePolicy === 'tribute') {
    tradeMul = 1.2;
    tariffMul = 1.6;
  } else if (f.maritimePolicy === 'open') {
    if (f.defenseBudget === 'cut') {
      // 真实因果：开海却克扣水师军费 → 海盗倭寇劫掠，关税腰斩！
      tradeMul = 1.05;
      tariffMul = 0.8;
      piratePenalty = true;
    } else {
      tradeMul = f.defenseBudget === 'strong' ? 1.6 : 1.5;
      tariffMul = f.defenseBudget === 'strong' ? 2.75 : 2.5;
    }
  }
  if (f.riverBudget === 'strong') tradeMul *= 1.15;
  if (f.riverBudget === 'cut') tradeMul *= 0.9;

  // 严苛削俸导致官吏怠政催科不力
  const taxCollectEff = f.officialPolicy === 'harsh' ? 0.82 : (f.officialPolicy === 'kaocheng' ? 1.05 : 1.0);

  const cityTax = Math.round(cityTaxCivil * K * taxCollectEff * 100) / 100;
  const tradeTax = Math.round(tradeTaxCivil * tradeMul * K * 100) / 100;
  const tariff = Math.round(tariffCities * 3 * tariffMul * K * 100) / 100;

  // 盐课正项
  const hasYangInRevenue = Boolean(
    world.flags?.yangPromotedRevenueDeputy
    || world.court?.offices?.revenue_deputy?.holder === 'yangshenzhi'
    || world.actors?.yangshenzhi?.role?.includes('户部')
  );
  let saltTax = 0;
  if (f.saltPolicy === 'supervised') saltTax = hasYangInRevenue ? 12000 : 9500;
  else if (f.saltPolicy === 'monopoly_high') saltTax = 18000;

  const grossIncome = Math.round((cityTax + tradeTax + tariff + saltTax) * 100) / 100;

  // 官俸 + 军饷
  const offices = Object.values(world.court?.offices || {}).filter((o) => o && o.holder && !o.vacant);
  const baseSalaryCivil = offices.length * 1.5;
  const mil = world.military || {};
  const armyPayCivil = ((Number(mil.army) || 0) + (Number(mil.militia) || 0) * 0.5) / 100 * 2;
  const salMul = f.officialPolicy === 'generous' ? 1.2 : (f.officialPolicy === 'kaocheng' ? 0.75 : (f.officialPolicy === 'harsh' ? 0.55 : 1.0));
  const salary = Math.round((baseSalaryCivil * salMul + armyPayCivil) * K * 100) / 100;

  // 边防 & 河工
  const defense = f.defenseBudget === 'cut' ? 2750 : (f.defenseBudget === 'strong' ? 7700 : 5500);
  const river = f.riverBudget === 'cut' ? 1400 : (f.riverBudget === 'strong' ? 4200 : 2800);

  // 贪墨漂没率
  const courtPressure = Number(world.flags?.courtPressure) || 0;
  let skimRate = Math.min(0.35, 0.06 + courtPressure / 400 + (Number(world.flags?.courtBankrupt) ? 0.05 : 0));
  if (f.officialPolicy === 'kaocheng') skimRate = Math.min(0.03, 0.015 + courtPressure / 2500);
  else if (f.officialPolicy === 'generous') skimRate = Math.max(0.03, skimRate - 0.02);
  else if (f.officialPolicy === 'harsh') skimRate = Math.min(0.35, Math.max(0.18, skimRate + 0.1));

  const skim = Math.round(grossIncome * skimRate * 100) / 100;
  const routineExpense = Math.round((salary + defense + river) * 100) / 100;
  const totalExpense = Math.round((routineExpense + skim) * 100) / 100;
  const netDaily = Math.round((grossIncome - totalExpense) * 100) / 100;

  // 赈灾漂没率（供 runTreasury 灾害时使用）
  const reliefGraftRate = f.officialPolicy === 'kaocheng' ? 0.12 : (f.officialPolicy === 'harsh' ? 0.82 : 0.75);

  // 治国综合考评
  const silver = Number(world.court?.treasury?.silver) || 0;
  let grade = '⚖️ 勉力维持';
  let gradeColor = '#eab308';
  let gradeNote = '收支尚可周转，但须留心税负与民心平衡。';
  const warnings = [];

  if (Number(f.taxRate) >= 20) warnings.push('苛政重税（≥20%）：百姓苦不堪言，民怨每日激增，随时激起民变！');
  else if (Number(f.taxRate) >= 15) warnings.push('税赋偏重（≥15%）：虽增收较快，但民心与城池繁荣正在缓慢流失。');
  if (f.saltPolicy === 'monopoly_high') warnings.push('盐价过昂：民苦淡食，每日推高民怨并滋生盐枭私贩！');
  if (piratePenalty) warnings.push('开海却克扣水师军费：沿海海盗倭寇趁虚劫掠，关税大减且民心不安！');
  if (f.officialPolicy === 'harsh') warnings.push('严苛削俸过半：百官离心怠政、暗中加倍索贿，贪墨反升且征税打折！');
  if (f.riverBudget === 'cut') warnings.push('克扣运河河工：堤坝失修，汛期极易决堤闹水患（单次赈灾需 15 万两）！');
  if (netDaily < -5000) warnings.push(`国库严重入不敷出（日亏 ${Math.abs(netDaily).toFixed(0)} 两），约 ${Math.max(1, Math.floor(silver / Math.abs(netDaily)))} 日后将告罄！`);

  if (silver <= 0 || avgUnrest >= 60) {
    grade = '💀 社稷倾覆';
    gradeColor = '#ef4444';
    gradeNote = '国库枯竭或天下民变四起，王朝摇摇欲坠！';
  } else if (avgUnrest >= 30 || warnings.length >= 3) {
    grade = '🔥 民不聊生';
    gradeColor = '#f97316';
    gradeNote = '施政失衡、怨声载道，须立刻轻徭薄赋、整饬吏治！';
  } else if (netDaily >= 3000 && avgUnrest <= 10 && avgWealth >= 42 && warnings.length === 0) {
    grade = '🌟 文景中兴';
    gradeColor = '#22c55e';
    gradeNote = '国库充盈、轻徭薄赋、海内清平，大乾中兴气象已成！';
  } else if (netDaily >= 0 && avgUnrest <= 18 && warnings.length <= 1) {
    grade = '✨ 国泰民安';
    gradeColor = '#38bdf8';
    gradeNote = '收支平衡有余，百姓安居乐业，社稷日固。';
  } else if (netDaily < 0) {
    grade = '⚠️ 暗流涌动';
    gradeColor = '#f59e0b';
    gradeNote = '国库仍在失血，长此以往必生变故，亟待开源节流。';
  }

  return {
    fiscal: f,
    cityCount: cities.length,
    avgWealth,
    avgUnrest,
    hasYangInRevenue,
    piratePenalty,
    cityTax,
    tradeTax,
    tariff,
    saltTax,
    grossIncome,
    salary,
    defense,
    river,
    skim,
    skimRate: Math.round(skimRate * 1000) / 1000,
    reliefGraftRate,
    routineExpense,
    totalExpense,
    netDaily,
    silver,
    grade,
    gradeColor,
    gradeNote,
    warnings,
  };
}

/**
 * 每日施政后果结算（挂在 runTreasury 中，真实落地奖惩：民怨/繁荣/水患/海寇）
 */
export function applyDailyFiscalConsequences(world, proj, events = []) {
  const f = proj.fiscal;
  const cities = Object.values(world.cities || {}).filter((c) => c && (!c.owner || c.owner === 'court'));
  const tax = Number(f.taxRate) || 0;

  let unrestDelta = 0;
  let wealthDelta = 0;

  // 1. 田赋税率奖惩
  if (tax === 0) { unrestDelta -= 1; wealthDelta += 0.3; }
  else if (tax <= 12) { unrestDelta -= 0.4; wealthDelta += 0.25; }
  else if (tax <= 18) { unrestDelta += 1.5; wealthDelta -= 0.3; }
  else { unrestDelta += 4.5; wealthDelta -= 1.0; }

  // 2. 盐政奖惩
  if (f.saltPolicy === 'monopoly_high') { unrestDelta += 2.0; wealthDelta -= 0.3; }
  else if (f.saltPolicy === 'supervised') { wealthDelta += 0.15; }

  // 3. 海贸与水师博弈
  if (proj.piratePenalty) {
    unrestDelta += 1.5;
    wealthDelta -= 0.5;
    if (Math.random() < 0.25) {
      events.push({
        day: world.clock?.day || 1,
        hour: world.clock?.hour || 8,
        action: 'pirate_raid',
        actor: 'court',
        place: null,
        payload: { text: '开海通商却克扣水师军费，东海海盗乘虚劫掠沿海商船，百姓怨声四起！' },
        isPublic: true,
      });
    }
  } else if (f.maritimePolicy === 'open') {
    wealthDelta += 0.4;
  }

  // 4. 官俸与考成法奖惩
  if (f.officialPolicy === 'harsh') {
    unrestDelta += 2.0;
    wealthDelta -= 0.4;
  } else if (f.officialPolicy === 'kaocheng') {
    unrestDelta -= 0.3;
  }

  // 5. 边防与河工奖惩
  if (f.defenseBudget === 'strong') unrestDelta -= 0.5;
  else if (f.defenseBudget === 'cut') unrestDelta += 1.0;

  if (f.riverBudget === 'strong') {
    wealthDelta += 0.25;
  } else if (f.riverBudget === 'cut' && Math.random() < 0.18) {
    // 克扣河工触发真实运河决堤水患！（会被 runTreasury 赈灾逻辑真实扣除 15 万两或爆发民变）
    events.push({
      day: world.clock?.day || 1,
      hour: world.clock?.hour || 8,
      action: 'disaster',
      actor: 'court',
      place: '扬州府',
      payload: { text: '因朝廷克扣运河河工岁修，淮扬堤坝暴雨决口，田舍淹没，急需户部拨银赈灾！' },
      isPublic: true,
    });
  }

  for (const ct of cities) {
    ct.unrest = Math.max(0, Math.min(100, Math.round(((Number(ct.unrest) || 0) + unrestDelta) * 10) / 10));
    ct.wealth = Math.max(10, Math.min(100, Math.round(((Number(ct.wealth) || 30) + wealthDelta) * 10) / 10));
    if (f.defenseBudget === 'strong') ct.defense = Math.min(100, (Number(ct.defense) || 20) + 0.2);
    else if (f.defenseBudget === 'cut') ct.defense = Math.max(5, (Number(ct.defense) || 20) - 0.3);
  }
}

/**
 * 单一写入口：太保颁布/调整治国国策
 */
export function applyFiscalPolicy(world, patch = {}, { by = 'husband' } = {}) {
  const f = ensureFiscalState(world);
  const changes = [];
  const day = Number(world.clock?.day) || 1;

  if (patch.taxRate !== undefined) {
    const t = Math.max(0, Math.min(30, Math.round(Number(patch.taxRate))));
    if (Number.isFinite(t)) {
      const changed = t !== f.taxRate;
      f.taxRate = t;
      for (const ct of Object.values(world.cities || {})) {
        if (ct && (!ct.owner || ct.owner === 'court')) ct.tax = t;
      }
      if (changed) {
        changes.push(`天下田赋税率定为 ${t}%（${t === 0 ? '全免' : t <= 12 ? '轻徭薄赋' : t <= 18 ? '加派偏重' : '横征重税'}）`);
      }
    }
  }

  for (const key of ['saltPolicy', 'maritimePolicy', 'officialPolicy', 'defenseBudget', 'riverBudget']) {
    if (patch[key] && FISCAL_CATALOG[key]?.[patch[key]] && f[key] !== patch[key]) {
      f[key] = patch[key];
      changes.push(FISCAL_CATALOG[key][patch[key]].label);
      // 推行考成法时，若崔元礼尚未倒台，官场阻力短期上升
      if (key === 'officialPolicy' && patch[key] === 'kaocheng' && world.actors?.cuiyuanli && !world.actors.cuiyuanli.dead && !world.actors.cuiyuanli.jailed) {
        world.flags = world.flags || {};
        world.flags.courtPressure = Math.min(100, (Number(world.flags.courtPressure) || 0) + 6);
      }
    }
  }

  if (changes.length > 0) {
    const desc = `第${day}日，太子太保王甯协理户部度支，颁行新政：${changes.join('；')}。`;
    addMemory(world, { text: desc, about: ['husband', 'emperor', 'yangshenzhi'], visible: 'public', kind: 'major', day });
    world.court.decrees = Array.isArray(world.court.decrees) ? world.court.decrees : [];
    world.court.decrees.push({ day, text: desc, by });
    if (world.court.decrees.length > 30) world.court.decrees = world.court.decrees.slice(-30);
  }

  const projection = computeFiscalProjection(world);
  return { ok: true, changes, projection };
}

/**
 * 单一写入口：太保私产报效输饷救国库
 */
export function donateToTreasury(world, amountInput, { by = 'husband' } = {}) {
  const amt = Math.round(Number(amountInput) || 0);
  if (amt < 1000) return { ok: false, error: '报效输饷单次至少 1,000 两白银' };
  world.assets = world.assets || { silver: 0, properties: [] };
  const mySilver = Number(world.assets.silver) || 0;
  if (mySilver < amt) return { ok: false, error: `私产公账余额不足（现存 ${mySilver.toFixed(1)} 两，拟捐 ${amt} 两）` };

  world.assets.silver = Math.round((mySilver - amt) * 100) / 100;
  world.court = world.court || {};
  world.court.treasury = world.court.treasury || { silver: 0, grain: 800, lastIncome: 0, lastExpense: 0 };
  world.court.treasury.silver = Math.round(((Number(world.court.treasury.silver) || 0) + amt) * 100) / 100;

  const day = Number(world.clock?.day) || 1;
  world.ledger = Array.isArray(world.ledger) ? world.ledger : [];
  world.ledger.push({
    day,
    hour: Number(world.clock?.hour) || 8,
    delta: -amt,
    balance: world.assets.silver,
    subject: `太子太保报效朝廷·私人捐银 ${amt} 两充实国库`,
    category: '捐银输饷',
    by,
  });

  // 提升天子信任与天下声望
  const trustGain = Math.min(20, Math.max(3, Math.floor(amt / 25000)));
  if (world.actors?.emperor) {
    world.actors.emperor.relations = world.actors.emperor.relations || {};
    world.actors.emperor.relations.husband = world.actors.emperor.relations.husband || { trust: 50, desire: 0, fear: 0, grievance: 0 };
    world.actors.emperor.relations.husband.trust = Math.min(100, (Number(world.actors.emperor.relations.husband.trust) || 50) + trustGain);
  }
  world.reputation = Math.min(100, (Number(world.reputation) || 50) + Math.min(10, Math.max(2, Math.floor(amt / 30000))));

  const msg = `第${day}日，太子太保王甯毁家纾难，私人捐银 ${amt} 两解送户部国库，天子萧景隆大悦嘉奖，海内士民交口称颂！`;
  addMemory(world, { text: msg, about: ['husband', 'emperor', 'yangshenzhi'], visible: 'public', kind: 'major', day });

  return {
    ok: true,
    donated: amt,
    husbandSilver: world.assets.silver,
    treasurySilver: world.court.treasury.silver,
    trustGain,
    message: msg,
    projection: computeFiscalProjection(world),
  };
}

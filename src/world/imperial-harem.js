/**
 * 紫禁城全景皇室后宫与内廷生态（Imperial Family, Harem, Princes, Princesses & Inner Court）
 *
 * 彻底告别“空壳皇宫”：
 *   1. 补齐紫禁城后宫五殿：坤宁宫（皇后）、翊坤宫（贵妃/众妃）、储秀宫（众公主）、重华宫（诸皇子）、司礼监尚宫局；
 *   2. 实体入世：3 位皇子亲王 + 4 位绝色公主（含嘉宁、昭阳、永宁、安乐，均可追求赐婚纳入后宫）
 *      + 6 位中宫皇后与六宫嫔妃（多位深宫寂寞、暗慕威武太子太保，会暗托太监宫女传信邀御花园/偏殿幽会）
 *      + 6 位司礼监大太监与各宫掌事大宫女；
 *   3. 每位人物均有独立性格、闺阁住处、皇室羁绊与每日四时作息。
 */

export function ensureImperialHarem(world) {
  if (!world) return { placesAdded: 0, actorsAdded: 0 };
  world.places = world.places || {};
  world.actors = world.actors || {};
  world.bonds = world.bonds || {};

  let placesAdded = 0;
  let actorsAdded = 0;

  // 1. 紫禁城后宫五殿
  const palaceHalls = {
    palace_kunning: {
      id: 'palace_kunning',
      name: '紫禁城·坤宁宫（中宫正殿）',
      parent: null,
      city: '京城',
      kind: '皇后寝宫',
      use: 'private_room',
      access: 'family_private',
      exits: ['palace_qianqing', 'palace_garden', 'palace_yikun'],
      desc: '大乾中宫皇后居所，正殿高悬御匾，金砖铺地，凤仪端庄肃穆，西配殿供德妃协理六宫。',
    },
    palace_yikun: {
      id: 'palace_yikun',
      name: '紫禁城·翊坤宫（宸贵妃寝殿）',
      parent: null,
      city: '京城',
      kind: '贵妃寝宫',
      use: 'private_room',
      access: 'family_private',
      exits: ['palace_kunning', 'palace_garden', 'palace_chengqian'],
      desc: '雕梁画栋、暖香袭人的贵妃专属华殿，宸贵妃柳如眉居于东暖阁，珠帘深重、春色暗涌。',
    },
    palace_chengqian: {
      id: 'palace_chengqian',
      name: '紫禁城·承乾宫（淑妃暖阁）',
      parent: null,
      city: '京城',
      kind: '淑妃寝宫',
      use: 'private_room',
      access: 'family_private',
      exits: ['palace_yikun', 'palace_garden'],
      desc: '江南园林式样的幽静偏殿，淑妃苏凝香独居于此，案头常备明前碧螺春与江南诗集。',
    },
    palace_zhongcui: {
      id: 'palace_zhongcui',
      name: '紫禁城·钟粹宫（梅美人暖阁）',
      parent: null,
      city: '京城',
      kind: '妃嫔寝宫',
      use: 'private_room',
      access: 'family_private',
      exits: ['palace_garden', 'palace_yikun'],
      desc: '深宫一隅清幽暖阁，红梅绕窗，梅美人秦嫣然独居其间，罗帐暖香、最宜月下私会。',
    },
    palace_kunning_west: {
      id: 'palace_kunning_west',
      name: '紫禁城·坤宁宫西配殿（德妃居）',
      parent: null,
      city: '京城',
      kind: '德妃寝宫',
      use: 'private_room',
      access: 'family_private',
      exits: ['palace_kunning', 'palace_garden'],
      desc: '坤宁宫西侧清爽配殿，壁悬宝剑舆图，将门出身的德妃谢清晏独居于此。',
    },
    palace_chuxiu: {
      id: 'palace_chuxiu',
      name: '紫禁城·储秀宫（昭阳长公主殿）',
      parent: null,
      city: '京城',
      kind: '长公主寝宫',
      use: 'private_room',
      access: 'family_private',
      exits: ['palace_yikun', 'palace_changle', 'palace_garden', 'palace_chuxiu_west'],
      desc: '紫禁城西六宫最华贵之殿，昭阳长公主萧明月独居正殿，案上常摆珍珑棋局。',
    },
    palace_chuxiu_west: {
      id: 'palace_chuxiu_west',
      name: '紫禁城·储秀宫西阁（兰嫔居）',
      parent: null,
      city: '京城',
      kind: '妃嫔寝宫',
      use: 'private_room',
      access: 'family_private',
      exits: ['palace_chuxiu', 'palace_garden'],
      desc: '储秀宫西翼幽静小阁，书卷琴瑟满案，兰嫔陆挽月独居于此写诗候人。',
    },
    palace_yonghe: {
      id: 'palace_yonghe',
      name: '紫禁城·永和宫（永宁公主寝宫）',
      parent: null,
      city: '京城',
      kind: '公主寝宫',
      use: 'private_room',
      access: 'family_private',
      exits: ['palace_garden', 'palace_chuxiu'],
      desc: '庭植海棠、挂着彩绸秋千的明媚宫院，天子最宠爱的小皇妹永宁公主萧念瑶独居于此。',
    },
    palace_jingren: {
      id: 'palace_jingren',
      name: '紫禁城·景仁宫（安乐公主琴殿）',
      parent: null,
      city: '京城',
      kind: '公主寝宫',
      use: 'private_room',
      access: 'family_private',
      exits: ['palace_changle', 'palace_garden'],
      desc: '清雅静谧的东六宫殿宇，松风竹韵绕轩，安乐公主萧晚棠独居此殿抚琴作画。',
    },
    palace_donggong: {
      id: 'palace_donggong',
      name: '紫禁城·重华宫（诸皇子书院）',
      parent: null,
      city: '京城',
      kind: '亲王书院',
      use: 'hall',
      access: 'guest_main',
      exits: ['palace_qianqing', 'palace_wenhua', 'palace_garden'],
      desc: '宗室亲王与诸皇子读书议政之所，靖安亲王萧景玄、瑞亲王萧景墨与大皇子萧承泽常聚于此。',
    },
    palace_neiwufu: {
      id: 'palace_neiwufu',
      name: '紫禁城·司礼监尚宫局',
      parent: null,
      city: '京城',
      kind: '内廷值房',
      use: 'office',
      access: 'guest_outer',
      exits: ['palace_meridian_gate', 'palace_qianqing', 'palace_yikun'],
      desc: '司礼监太监与尚宫局女官值房，掌管宫中传旨、礼仪采办与各宫密笺递送。',
    },
  };

  for (const [pid, pl] of Object.entries(palaceHalls)) {
    if (!world.places[pid]) {
      world.places[pid] = pl;
      placesAdded++;
    } else {
      world.places[pid].name = pl.name;
      world.places[pid].desc = pl.desc;
    }
  }
  // 联通御花园出口到后宫各殿
  if (world.places.palace_garden && Array.isArray(world.places.palace_garden.exits)) {
    for (const ex of ['palace_qianqing', 'palace_changle', 'palace_kunning', 'palace_yikun', 'palace_chengqian', 'palace_zhongcui', 'palace_kunning_west', 'palace_chuxiu', 'palace_chuxiu_west', 'palace_yonghe', 'palace_jingren', 'palace_donggong']) {
      if (world.places[ex] && !world.places.palace_garden.exits.includes(ex)) {
        world.places.palace_garden.exits.push(ex);
      }
    }
  }

  // 2. 全景皇室成员（皇子亲王 + 三位新公主 + 六宫皇后嫔妃 + 太监宫女）
  const royalRoster = [
    // ── 皇子与亲王 ──
    {
      id: 'prince_jingxuan',
      name: '萧景玄',
      label: '靖安亲王',
      title: '靖安亲王',
      role: '当朝亲王·靖安王',
      gender: 'male',
      age: 22,
      royal: true,
      noble: true,
      city: '京城',
      location: 'palace_donggong',
      home: 'palace_donggong',
      faction: 'court',
      alias: ['靖安王', '靖安亲王', '二皇弟', '景玄王爷'],
      family: { brother: 'emperor' },
      desc: '天子萧景隆胞弟，封靖安亲王，器宇轩昂、颇懂兵事，极敬重太保王甯的统兵之才，愿为臂助。',
      relations: { husband: { trust: 72, desire: 0, fear: 5, grievance: 0, favor: 75 } },
      schedule: [
        { at: 8, do: '往乾清宫议政请安', place: 'palace_qianqing' },
        { at: 11, do: '在武英殿观阅边防舆图', place: 'palace_wuying' },
        { at: 15, do: '回重华宫研读兵书', place: 'palace_donggong' },
        { at: 19, do: '在重华宫用晚膳', place: 'palace_donggong' },
      ],
    },
    {
      id: 'prince_jingmo',
      name: '萧景墨',
      label: '瑞亲王',
      title: '瑞亲王',
      role: '当朝亲王·瑞王',
      gender: 'male',
      age: 20,
      royal: true,
      noble: true,
      city: '京城',
      location: 'palace_donggong',
      home: 'palace_donggong',
      faction: 'court',
      alias: ['瑞王', '瑞亲王', '三皇弟'],
      family: { brother: 'emperor' },
      desc: '风流儒雅的闲散亲王，酷爱字画音律与茶道，表面不问政事，实则暗暗盯着崔党动静。',
      relations: { husband: { trust: 65, desire: 0, fear: 5, grievance: 0, favor: 68 } },
      schedule: [
        { at: 9, do: '在御花园写生赏荷', place: 'palace_garden' },
        { at: 14, do: '去京师正阳门大街古玩铺鉴赏字画', place: 'capital_street' },
        { at: 18, do: '回重华宫鉴赏古玩', place: 'palace_donggong' },
      ],
    },
    {
      id: 'prince_chengze',
      name: '萧承泽',
      label: '大皇子',
      title: '皇长子',
      role: '大乾皇长子',
      gender: 'male',
      age: 8,
      royal: true,
      noble: true,
      city: '京城',
      location: 'palace_donggong',
      home: 'palace_donggong',
      faction: 'court',
      alias: ['大皇子', '皇长子', '承泽殿下'],
      family: { father: 'emperor' },
      desc: '天子长子，聪敏好学，仰慕太子太保王甯的赫赫武功，每见太保必缠着要学枪法。',
      relations: { husband: { trust: 85, desire: 0, fear: 0, grievance: 0, favor: 88 } },
      schedule: [
        { at: 8, do: '在重华宫随翰林师傅诵读经史', place: 'palace_donggong' },
        { at: 14, do: '往坤宁宫向母后请安', place: 'palace_kunning' },
        { at: 17, do: '在御花园练木剑骑射', place: 'palace_garden' },
      ],
    },

    // ── 另外三位绝色皇室公主（加原嘉宁公主共四位金枝，全部可追可尚主入后宫） ──
    {
      id: 'princess_zhaoyang',
      name: '萧明月',
      label: '昭阳长公主',
      title: '昭阳长公主',
      role: '大乾昭阳长公主',
      gender: 'female',
      age: 26,
      royal: true,
      noble: true,
      marital: 'unmarried',
      city: '京城',
      location: 'palace_chuxiu',
      home: 'palace_chuxiu',
      faction: 'court',
      alias: ['昭阳公主', '昭阳长公主', '长公主', '明月公主', '萧明月'],
      family: { brother: 'emperor' },
      desc: '天子长姐，封号昭阳长公主。肤若凝脂、冷艳高贵，颇有帝王家心计手腕；世家子弟无一人入她法眼，唯独对铁血手腕、权倾朝野的太子太保王甯暗生炽热倾慕。',
      relations: { husband: { trust: 72, desire: 48, fear: 0, grievance: 0, favor: 76 } },
      schedule: [
        { at: 9, do: '在储秀宫品茗批览宫中密报', place: 'palace_chuxiu' },
        { at: 13, do: '往乾清宫与皇弟商议后宫宗室事', place: 'palace_qianqing' },
        { at: 16, do: '在御花园万春亭独自弈棋', place: 'palace_garden' },
        { at: 20, do: '回储秀宫焚沉水香独酌', place: 'palace_chuxiu' },
      ],
    },
    {
      id: 'princess_yongning',
      name: '萧念瑶',
      label: '永宁公主',
      title: '永宁公主',
      role: '大乾永宁公主',
      gender: 'female',
      age: 17,
      royal: true,
      noble: true,
      marital: 'unmarried',
      city: '京城',
      location: 'palace_yonghe',
      home: 'palace_yonghe',
      faction: 'court',
      alias: ['永宁公主', '念瑶公主', '小公主', '萧念瑶'],
      family: { brother: 'emperor' },
      desc: '皇室最受宠爱的小皇妹，年方十七，明眸皓齿、娇俏活泼、敢爱敢恨。天天捧着江南剿匪话本崇拜王大帅，一心要嫁给大英雄王甯。',
      relations: { husband: { trust: 76, desire: 52, fear: 0, grievance: 0, favor: 80 } },
      schedule: [
        { at: 8, do: '在御花园追蝶荡秋千', place: 'palace_garden' },
        { at: 11, do: '回永和宫翻看江南水师剿匪传记', place: 'palace_yonghe' },
        { at: 15, do: '在永和宫海棠花下练字念叨王大帅', place: 'palace_yonghe' },
        { at: 19, do: '回永和宫吃桂花糕', place: 'palace_yonghe' },
      ],
    },
    {
      id: 'princess_anle',
      name: '萧晚棠',
      label: '安乐公主',
      title: '安乐公主',
      role: '大乾安乐公主',
      gender: 'female',
      age: 18,
      royal: true,
      noble: true,
      marital: 'unmarried',
      city: '京城',
      location: 'palace_jingren',
      home: 'palace_jingren',
      faction: 'court',
      alias: ['安乐公主', '晚棠公主', '萧晚棠'],
      family: { brother: 'emperor' },
      desc: '性情最温婉柔顺的皇妹，眉目如画、善弹焦尾古琴，说话轻声细语，心底深爱能庇护她一世安稳的英武男子，暗中仰慕王甯已久。',
      relations: { husband: { trust: 70, desire: 45, fear: 0, grievance: 0, favor: 74 } },
      schedule: [
        { at: 9, do: '在景仁宫抚琴写诗', place: 'palace_jingren' },
        { at: 14, do: '在御花园临水亭抄经赏花', place: 'palace_garden' },
        { at: 18, do: '回景仁宫刺绣香囊', place: 'palace_jingren' },
      ],
    },

    // ── 中宫皇后与六宫嫔妃（多位寂寞美妃暗慕太保、可传信暗约御花园/翊坤宫幽会） ──
    {
      id: 'empress_shen',
      name: '沈知微',
      label: '中宫皇后',
      title: '中宫皇后',
      role: '大乾中宫皇后',
      gender: 'female',
      age: 23,
      royal: true,
      noble: true,
      marital: 'married',
      spouse: 'emperor',
      city: '京城',
      location: 'palace_kunning',
      home: 'palace_kunning',
      faction: 'court',
      alias: ['皇后', '皇后娘娘', '中宫皇后', '沈皇后'],
      desc: '母仪天下的中宫皇后，清雅端方、温婉大度。深知夫君萧景隆受制于崔党，对力挽狂澜的太子太保王甯既感念又暗藏一缕难言倾心。',
      relations: { husband: { trust: 74, desire: 32, fear: 0, grievance: 0, favor: 76 } },
      schedule: [
        { at: 8, do: '在坤宁宫受六宫妃嫔晨昏定省', place: 'palace_kunning' },
        { at: 13, do: '在御花园散步巡视内苑', place: 'palace_garden' },
        { at: 18, do: '回坤宁宫礼佛批阅六宫用度', place: 'palace_kunning' },
      ],
    },
    {
      id: 'consort_guifei',
      name: '柳如眉',
      label: '宸贵妃',
      title: '宸贵妃',
      role: '大内宸贵妃',
      gender: 'female',
      age: 24,
      royal: true,
      noble: true,
      marital: 'married',
      spouse: 'emperor',
      city: '京城',
      location: 'palace_yikun',
      home: 'palace_yikun',
      faction: 'court',
      alias: ['宸贵妃', '贵妃娘娘', '柳贵妃', '柳如眉'],
      desc: '艳冠六宫的绝色贵妃，身段丰腴妖娆、眼波勾魂摄魄。天子日日忙于朝堂党争久不入翊坤宫，她深宫寂寞难耐，自殿前惊鸿一瞥见到威武霸气的太子太保王甯后便春心荡漾，敢借宫女暗递香帕邀太保偏殿幽会！',
      relations: { husband: { trust: 70, desire: 64, fear: 0, grievance: 0, favor: 78 } },
      schedule: [
        { at: 9, do: '在翊坤宫对镜梳妆薰香', place: 'palace_yikun' },
        { at: 15, do: '在御花园万春亭凭栏远眺、暗盼太保身影', place: 'palace_garden' },
        { at: 20, do: '回翊坤宫暖阁独酌梅花酒', place: 'palace_yikun' },
      ],
    },
    {
      id: 'consort_shufei',
      name: '苏凝香',
      label: '淑妃',
      title: '淑妃',
      role: '大内淑妃',
      gender: 'female',
      age: 22,
      royal: true,
      noble: true,
      marital: 'married',
      spouse: 'emperor',
      city: '京城',
      location: 'palace_chengqian',
      home: 'palace_chengqian',
      faction: 'court',
      alias: ['淑妃', '淑妃娘娘', '苏淑妃', '苏凝香'],
      desc: '江南苏州选秀入宫的绝美妃子，温婉如水、嗓音软糯。常年思念江南水乡，在深宫中听闻同乡水陆提督王甯威震京师，倍感亲切依赖，常悄悄托人传信请太保叙说江南旧事。',
      relations: { husband: { trust: 72, desire: 56, fear: 0, grievance: 0, favor: 75 } },
      schedule: [
        { at: 9, do: '在承乾宫暖阁冲泡江南碧螺春', place: 'palace_chengqian' },
        { at: 14, do: '在御花园湖畔赏莲思乡', place: 'palace_garden' },
        { at: 19, do: '回承乾宫灯下刺绣', place: 'palace_chengqian' },
      ],
    },
    {
      id: 'consort_defei',
      name: '谢清晏',
      label: '德妃',
      title: '德妃',
      role: '大内德妃',
      gender: 'female',
      age: 25,
      royal: true,
      noble: true,
      marital: 'married',
      spouse: 'emperor',
      city: '京城',
      location: 'palace_kunning_west',
      home: 'palace_kunning_west',
      faction: 'court',
      alias: ['德妃', '德妃娘娘', '谢德妃', '谢清晏'],
      desc: '边关将门谢氏之女，高挑明丽、性情爽利大方，最看不惯文官酸腐，独独倾心沙场立功的武将男儿，对王甯满怀敬仰与隐秘情愫。',
      relations: { husband: { trust: 70, desire: 48, fear: 0, grievance: 0, favor: 72 } },
      schedule: [
        { at: 8, do: '在坤宁宫西配殿习字理账', place: 'palace_kunning_west' },
        { at: 15, do: '在御花园松林下舞剑散心', place: 'palace_garden' },
        { at: 19, do: '回坤宁宫西配殿歇息', place: 'palace_kunning_west' },
      ],
    },
    {
      id: 'consort_lanfei',
      name: '陆挽月',
      label: '兰嫔',
      title: '兰嫔',
      role: '大内兰嫔',
      gender: 'female',
      age: 20,
      royal: true,
      noble: true,
      marital: 'married',
      spouse: 'emperor',
      city: '京城',
      location: 'palace_chuxiu_west',
      home: 'palace_chuxiu_west',
      faction: 'court',
      alias: ['兰嫔', '兰嫔娘娘', '陆挽月'],
      desc: '入宫两年却难见圣颜的娇柔才女，肌肤胜雪、眉带轻愁。偶遇权势熏天的太子太保后顿生倾慕，渴望被真男子怜惜疼爱。',
      relations: { husband: { trust: 68, desire: 58, fear: 0, grievance: 0, favor: 74 } },
      schedule: [
        { at: 10, do: '在储秀宫西阁作诗抚琴', place: 'palace_chuxiu_west' },
        { at: 16, do: '在御花园曲桥边独坐叹春', place: 'palace_garden' },
        { at: 20, do: '回储秀宫西阁剪烛写笺', place: 'palace_chuxiu_west' },
      ],
    },
    {
      id: 'consort_meipin',
      name: '秦嫣然',
      label: '梅美人',
      title: '梅美人',
      role: '大内梅美人',
      gender: 'female',
      age: 21,
      royal: true,
      noble: true,
      marital: 'married',
      spouse: 'emperor',
      city: '京城',
      location: 'palace_zhongcui',
      home: 'palace_zhongcui',
      faction: 'court',
      alias: ['梅美人', '秦美人', '秦嫣然'],
      desc: '出身乐籍选入后宫的媚骨尤物，生性大胆泼辣、风情万种，不甘在冷宫般的深院虚度青春，见太子太保英俊多金又手握重兵，屡次敢托小太监暗塞露骨香笺邀太保月下幽会！',
      relations: { husband: { trust: 72, desire: 70, fear: 0, grievance: 0, favor: 80 } },
      schedule: [
        { at: 10, do: '在钟粹宫暖阁轻歌曼舞', place: 'palace_zhongcui' },
        { at: 16, do: '在御花园花荫下翘首盼太保', place: 'palace_garden' },
        { at: 21, do: '在钟粹宫暖阁红烛独酌候约', place: 'palace_zhongcui' },
      ],
    },

    // ── 司礼监太监 & 各宫掌事宫女（让紫禁城真正运转起来） ──
    {
      id: 'eunuch_wangde',
      name: '王德顺',
      label: '王公公',
      title: '司礼监掌印太监',
      role: '司礼监掌印大太监',
      gender: 'male',
      age: 46,
      city: '京城',
      location: 'palace_qianqing',
      home: 'palace_neiwufu',
      faction: 'court',
      alias: ['王公公', '王大伴', '掌印太监'],
      desc: '御前大红人，伺候天子十余年，眼明心亮，深知太保乃天子第一股肱，对王甯极尽巴结恭敬。',
      relations: { husband: { trust: 82, desire: 0, fear: 35, grievance: 0, favor: 82 } },
      schedule: [
        { at: 6, do: '在太和殿外肃立宣早朝', place: 'palace_throne_hall' },
        { at: 10, do: '在乾清宫御书房研墨奉茶', place: 'palace_qianqing' },
        { at: 18, do: '在司礼监核对内廷批红', place: 'palace_neiwufu' },
      ],
    },
    {
      id: 'eunuch_liugui',
      name: '刘贵',
      label: '刘公公',
      title: '秉笔太监',
      role: '司礼监秉笔太监',
      gender: 'male',
      age: 34,
      city: '京城',
      location: 'palace_neiwufu',
      home: 'palace_neiwufu',
      faction: 'court',
      alias: ['刘公公', '秉笔太监'],
      desc: '司礼监秉笔太监，常奉旨往提督王府宣诏传话。',
      relations: { husband: { trust: 75, desire: 0, fear: 30, grievance: 0, favor: 75 } },
      schedule: [
        { at: 8, do: '在司礼监收发奏折', place: 'palace_neiwufu' },
        { at: 14, do: '在午门传旨候命', place: 'palace_meridian_gate' },
        { at: 19, do: '回司礼监当值', place: 'palace_neiwufu' },
      ],
    },
    {
      id: 'eunuch_xiaochunzi',
      name: '小春子',
      label: '小春子',
      title: '翊坤宫太监',
      role: '大内跑腿小太监',
      gender: 'male',
      age: 19,
      city: '京城',
      location: 'palace_neiwufu',
      home: 'palace_neiwufu',
      faction: 'court',
      alias: ['小春子', '小太监'],
      desc: '腿脚麻利机灵的翊坤宫小太监，收了银子嘴严得很，常替宫里娘娘与公主暗中给太子太保传递香笺密信。',
      relations: { husband: { trust: 85, desire: 0, fear: 20, grievance: 0, favor: 85 } },
      schedule: [
        { at: 9, do: '在司礼监尚宫局听差跑腿', place: 'palace_neiwufu' },
        { at: 15, do: '在午门外帮娘娘放风递信', place: 'palace_meridian_gate' },
        { at: 20, do: '回司礼监歇息', place: 'palace_neiwufu' },
      ],
    },
    {
      id: 'maid_yuzhu',
      name: '玉竹',
      label: '玉竹姑姑',
      title: '长乐宫掌事宫女',
      role: '长乐宫大宫女',
      gender: 'female',
      age: 20,
      city: '京城',
      location: 'palace_neiwufu',
      home: 'palace_neiwufu',
      faction: 'court',
      marital: 'unmarried',
      desc: '嘉宁公主萧清欢的贴身掌事宫女，秀气端庄、知书达理，暗中对王大帅也颇有好感。',
      relations: { husband: { trust: 74, desire: 35, fear: 0, grievance: 0, favor: 74 } },
      schedule: [
        { at: 8, do: '在尚宫局领香茶点心', place: 'palace_neiwufu' },
        { at: 14, do: '在御花园偏亭守候', place: 'palace_garden' },
        { at: 19, do: '回尚宫局值房歇息', place: 'palace_neiwufu' },
      ],
    },
    {
      id: 'maid_qingshuang',
      name: '青霜',
      label: '青霜',
      title: '坤宁宫大宫女',
      role: '坤宁宫大宫女',
      gender: 'female',
      age: 21,
      city: '京城',
      location: 'palace_neiwufu',
      home: 'palace_neiwufu',
      faction: 'court',
      marital: 'unmarried',
      desc: '皇后娘娘身边的贴身女官，容貌清丽、办事沉稳周密。',
      relations: { husband: { trust: 70, desire: 30, fear: 0, grievance: 0, favor: 70 } },
      schedule: [
        { at: 8, do: '在尚宫局核对六宫织造', place: 'palace_neiwufu' },
        { at: 15, do: '在午门收发内廷贴子', place: 'palace_meridian_gate' },
        { at: 19, do: '回尚宫局当值', place: 'palace_neiwufu' },
      ],
    },
    {
      id: 'maid_yunluo',
      name: '云萝',
      label: '云萝',
      title: '翊坤宫大宫女',
      role: '翊坤宫贴身宫女',
      gender: 'female',
      age: 19,
      city: '京城',
      location: 'palace_neiwufu',
      home: 'palace_neiwufu',
      faction: 'court',
      marital: 'unmarried',
      desc: '宸贵妃的心腹贴身宫女，眉眼俏丽、机敏过人，深知娘娘心思，常负责替主子悄悄给王太保递密信并在宫外守门望风。',
      relations: { husband: { trust: 76, desire: 42, fear: 0, grievance: 0, favor: 78 } },
      schedule: [
        { at: 9, do: '在尚宫局取薰香秘药', place: 'palace_neiwufu' },
        { at: 15, do: '在御花园外替娘娘望风递信', place: 'palace_garden' },
        { at: 20, do: '回尚宫局值夜', place: 'palace_neiwufu' },
      ],
    },
  ];

  // 统一皇室【皇兄妹】辈分年龄真相源：天子萧景隆 25 岁年轻天子，长姐昭阳长公主 26 岁（绝不老少倒挂）
  if (world.actors.emperor && Number(world.actors.emperor.age) > 30) {
    world.actors.emperor.age = 25;
  }

  for (const spec of royalRoster) {
    if (!world.actors[spec.id]) {
      world.actors[spec.id] = { ...spec };
      actorsAdded++;
    } else {
      const cur = world.actors[spec.id];
      if (spec.id === 'princess_zhaoyang' && Number(cur.age) < 26) {
        cur.age = 26;
      }
      if (spec.id === 'prince_jingmo') {
        if (cur.location === 'capital_teahouse') cur.location = 'palace_donggong';
        if (Array.isArray(cur.schedule) && cur.schedule.some((s) => s?.place === 'capital_teahouse')) {
          cur.schedule = spec.schedule;
        }
      }
      if (/^(empress_|consort_)/.test(spec.id) && Number(cur.age) > 26) {
        cur.age = spec.age;
      }
      // 分宫独居迁移：若之前合挤在旧大殿（如翊坤宫/储秀宫/坤宁宫/长乐宫）且非相公刚领走入府，迁移至各自独立寝殿
      if (!cur.household && cur.home !== spec.home && ['palace_yikun', 'palace_chuxiu', 'palace_kunning', 'palace_changle'].includes(cur.home)) {
        cur.home = spec.home;
        cur.location = spec.location;
        cur.schedule = spec.schedule;
      }
      // 跨城流放自愈：若未入王府的深宫皇室/妃嫔/内廷人员被旧版门禁误流放到京城紫禁城外（如临江杨府大门、青石板长街），立即归位各自寝殿
      if (!cur.household) {
        const curPl = world.places?.[cur.location];
        const inCapital = Boolean(
          cur.location && (
            String(cur.location).startsWith('palace_')
            || String(cur.location).startsWith('capital_')
            || curPl?.city === '京城'
            || /紫禁城|京城|京师/.test(String(curPl?.name || ''))
          )
        );
        if (!inCapital) {
          cur.location = spec.location;
        }
      }
      if (!cur.location || !world.places?.[cur.location]) cur.location = spec.location;
      if (!cur.home || !world.places?.[cur.home]) cur.home = spec.home;
      if (!Array.isArray(cur.schedule) || cur.schedule.length === 0) cur.schedule = spec.schedule;
      cur.royal = cur.royal || spec.royal || false;
    }
  }

  // 皇室亲族羁绊
  world.bonds.emperor = world.bonds.emperor || {};
  for (const [id, type, score] of [
    ['prince_jingxuan', '皇兄妹', 90],
    ['prince_jingmo', '皇兄妹', 85],
    ['prince_chengze', '皇父子', 95],
    ['princess_zhaoyang', '皇姐弟', 88],
    ['princess_yongning', '皇兄妹', 94],
    ['princess_anle', '皇兄妹', 90],
    ['empress_shen', '帝后', 88],
    ['consort_guifei', '妃嫔', 75],
    ['consort_shufei', '妃嫔', 74],
    ['consort_defei', '妃嫔', 76],
    ['consort_lanfei', '妃嫔', 65],
    ['consort_meipin', '妃嫔', 62],
  ]) {
    world.bonds[id] = world.bonds[id] || {};
    world.bonds.emperor[id] = { type, score };
    world.bonds[id].emperor = { type, score };
  }

  return { placesAdded, actorsAdded };
}

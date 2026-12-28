import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../services/api_client.dart';

/// 家兵 —— 募兵、买粮、置军械、看驻军。
/// 所有动作都走服务端同一个入口（/api/world/military），扣钱扣粮，不白给。
class ArmySheet extends StatefulWidget {
  const ArmySheet({super.key, required this.api, this.onChanged});

  final SurfCoreApiClient api;
  final VoidCallback? onChanged;

  @override
  State<ArmySheet> createState() => _ArmySheetState();
}

class _ArmySheetState extends State<ArmySheet> {
  static const _bg = Color(0xFF12131A);
  static const _card = Color(0xFF1A1B25);
  static const _line = Colors.white10;
  static const _accent = Color(0xFF8B5CF6);
  static const _gold = Color(0xFFE0B252);
  static const _green = Color(0xFF4ADE80);

  Map<String, dynamic>? _world;
  Map<String, dynamic>? _wang;
  bool _loading = true;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final d = await widget.api.fetchMyWorld();
    if (!mounted) return;
    final factions = (d?['factions'] as List?) ?? const [];
    Map<String, dynamic>? wang;
    for (final f in factions) {
      if (f is Map && f['id'] == 'wangjia') wang = Map<String, dynamic>.from(f);
    }
    setState(() {
      _world = d;
      _wang = wang;
      _loading = false;
    });
  }

  Map<String, dynamic>? get _mil => (_world?['military'] as Map?)?.cast<String, dynamic>();
  int get _troops => (_mil?['troops'] as num?)?.toInt() ?? (_wang?['troops'] as num?)?.toInt() ?? 0;
  int get _quellReady => (_mil?['quellReady'] as num?)?.toInt() ?? (_troops + _retainers + _houseGuards);
  int get _houseGuards => (_mil?['houseGuards'] as num?)?.toInt() ?? (_mil?['guards'] as num?)?.toInt() ?? 0;
  int get _retainers => (_mil?['retainers'] as num?)?.toInt() ?? (_mil?['escort'] as num?)?.toInt() ?? 0;
  int get _strength => (_wang?['strength'] as num?)?.toInt() ?? 0;
  num get _grain => (_wang?['grain'] as num?) ?? 0;

  /// 价格一律问服务端要（/api/me.prices），拿不到才用兜底值
  double _priceOf(String key, double fallback) {
    final m = (_world?['prices'] as Map?)?.cast<String, dynamic>();
    final v = (m?[key] as num?)?.toDouble();
    return (v != null && v > 0) ? v : fallback;
  }

  /// 粮价走世界行情（明制一石约 0.6 两），不再写死 1 两
  double get _grainPrice {
    final direct = _priceOf('grain', 0);
    if (direct > 0) return direct;
    final m = (_world?['market'] as List?) ?? const [];
    for (final x in m) {
      if (x is Map && x['key'] == 'grain') {
        final p = (x['price'] as num?)?.toDouble();
        if (p != null && p > 0) return p;
      }
    }
    return 0.4;
  }
  int get _fresh => (_wang?['fresh'] as num?)?.toInt() ?? 0;
  num get _monthlyPay => (_wang?['monthlyPay'] as num?) ?? (_troops * 1.0);
  Map<String, dynamic> get _arrears => (_wang?['arrears'] as Map?)?.cast<String, dynamic>() ?? const {};
  int get _arrearsMonths => (_arrears['months'] as num?)?.toInt() ?? 0;
  num get _arrearsOwed => (_arrears['owed'] as num?) ?? 0;
  num get _silver {
    final assets = _world?['assets'];
    if (assets is Map) return (assets['silver'] as num?) ?? 0;
    return 0;
  }

  List<dynamic> get _bandits => (_world?['bandits'] as List?) ?? const [];

  Map<String, dynamic> get _stationed =>
      (_wang?['stationed'] as Map?)?.cast<String, dynamic>() ?? const {};
  Map<String, dynamic> get _gear =>
      (_wang?['gear'] as Map?)?.cast<String, dynamic>() ?? const {};

  Future<void> _act(Map<String, dynamic> body, String okPrefix) async {
    if (_busy) return;
    setState(() => _busy = true);
    final r = await widget.api.militaryAction(body);
    if (!mounted) return;
    setState(() => _busy = false);
    final ok = r?['ok'] == true;
    // 招募是"一呼百应"：报实际来投人数，而不是报你喊了多少
    String msg;
    if (!ok) {
      msg = r?['error']?.toString() ?? '没办成';
    } else if (r?['error'] != null && r?['ok'] != true) {
      msg = '招募不成：${r?['error']}';
    } else if (r?['came'] != null) {
      final came = r?['came'];
      final asked = r?['asked'];
      final pay = r?['monthlyPay'];
      msg = '一呼百应：喊 $asked 人，来投 $came 人'
          '${pay != null ? '（月饷 $pay 两/月）' : ''}';
    } else {
      msg = okPrefix;
    }
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(
      content: Text(msg),
      behavior: SnackBarBehavior.floating,
      duration: const Duration(milliseconds: 1600),
    ));
    if (ok) {
      await _load();
      widget.onChanged?.call();
    }
  }

  Future<void> _pickCount({
    required String title,
    required String unit,
    required double unitPrice,
    double? grainPer,
    double? monthly,
    String? note,
    required int min,
    required int max,
    required List<int> presets,
    required String action,
    Map<String, dynamic>? extra,
  }) async {
    int count = presets.first;
    final ok = await showModalBottomSheet<bool>(
      context: context,
      backgroundColor: Colors.transparent,
      isScrollControlled: true,
      builder: (ctx) => StatefulBuilder(builder: (ctx, setSt) {
        return Container(
          decoration: const BoxDecoration(
            color: _bg,
            borderRadius: BorderRadius.vertical(top: Radius.circular(22)),
          ),
          padding: const EdgeInsets.fromLTRB(20, 10, 20, 26),
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            Container(width: 36, height: 4, decoration: BoxDecoration(color: Colors.white24, borderRadius: BorderRadius.circular(2))),
            const SizedBox(height: 16),
            Text(title, style: const TextStyle(color: Colors.white, fontSize: 16, fontWeight: FontWeight.w600)),
            const SizedBox(height: 4),
            Text('${title == '购粮' ? '粮价' : '安家银'} ${unitPrice.toStringAsFixed(2)} 两 / $unit', style: const TextStyle(color: Colors.white38, fontSize: 12)),
            if (grainPer != null)
              Padding(
                padding: const EdgeInsets.only(top: 4),
                child: Text(
                  '需粮 ${(count * grainPer).toStringAsFixed(1)} 石（府库 ${_grain.toStringAsFixed(1)} 石）',
                  style: TextStyle(
                    color: _grain + 0.001 < count * grainPer ? const Color(0xFFFCA5A5) : Colors.white38,
                    fontSize: 11.5,
                  ),
                ),
              ),
            if (grainPer != null && _grain + 0.001 < count * grainPer)
              const Padding(
                padding: EdgeInsets.only(top: 4),
                child: Text('存粮不够，先去【购粮】', style: TextStyle(color: Color(0xFFFCA5A5), fontSize: 11.5)),
              ),
            if (monthly != null)
              Padding(
                padding: const EdgeInsets.only(top: 4),
                child: Text('月饷 $monthly 两 / $unit / 月（每月初一放饷）',
                    style: const TextStyle(color: Color(0xFFE0B252), fontSize: 11.5)),
              ),
            if (note != null)
              Padding(
                padding: const EdgeInsets.only(top: 6, left: 10, right: 10),
                child: Text(note, textAlign: TextAlign.center,
                    style: const TextStyle(color: Colors.white30, fontSize: 11)),
              ),
            const SizedBox(height: 18),
            Wrap(spacing: 10, runSpacing: 10, children: [
              for (final p in presets)
                _chip(
                  label: '$p',
                  selected: count == p,
                  onTap: () => setSt(() => count = p),
                ),
            ]),
            const SizedBox(height: 20),
            Text('共 ${(count * unitPrice).toStringAsFixed(2)} 两',
                style: const TextStyle(color: _gold, fontSize: 20, fontWeight: FontWeight.w700)),
            const SizedBox(height: 18),
            Row(children: [
              Expanded(child: _ghost('再想想', () => Navigator.pop(ctx, false))),
              const SizedBox(width: 12),
              Expanded(child: _primary('就它了', () => Navigator.pop(ctx, true))),
            ]),
          ]),
        );
      }),
    );
    if (ok != true) return;
    await _act({...?extra, 'action': action, 'qty': count, 'count': count, 'shi': count}, '$title $count$unit');
  }

  Widget _chip({required String label, required bool selected, required VoidCallback onTap}) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(999),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 9),
        decoration: BoxDecoration(
          color: selected ? _accent.withValues(alpha: 0.22) : _card,
          borderRadius: BorderRadius.circular(999),
          border: Border.all(color: selected ? _accent.withValues(alpha: 0.8) : _line),
        ),
        child: Text(label, style: TextStyle(color: selected ? Colors.white : Colors.white70, fontSize: 13)),
      ),
    );
  }

  Widget _ghost(String text, VoidCallback onTap) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(999),
      child: Container(
        height: 44,
        alignment: Alignment.center,
        decoration: BoxDecoration(borderRadius: BorderRadius.circular(999), border: Border.all(color: _line)),
        child: Text(text, style: const TextStyle(color: Colors.white54, fontSize: 14)),
      ),
    );
  }

  Widget _primary(String text, VoidCallback onTap) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(999),
      child: Container(
        height: 44,
        alignment: Alignment.center,
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(999),
          gradient: const LinearGradient(colors: [Color(0xFF8B5CF6), Color(0xFF6366F1)]),
        ),
        child: Text(text, style: const TextStyle(color: Colors.white, fontSize: 14, fontWeight: FontWeight.w600)),
      ),
    );
  }

  Widget _pill({required IconData icon, required String label, required Color color, required VoidCallback onTap}) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(999),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 9),
        decoration: BoxDecoration(
          color: color.withValues(alpha: 0.12),
          borderRadius: BorderRadius.circular(999),
          border: Border.all(color: color.withValues(alpha: 0.45)),
        ),
        child: Row(mainAxisSize: MainAxisSize.min, children: [
          Icon(icon, size: 15, color: color),
          const SizedBox(width: 6),
          Text(label, style: TextStyle(color: color, fontSize: 13, fontWeight: FontWeight.w600)),
        ]),
      ),
    );
  }

  Widget _stat(String label, String value, Color color) {
    return Expanded(
      child: Container(
        padding: const EdgeInsets.symmetric(vertical: 12),
        decoration: BoxDecoration(color: _card, borderRadius: BorderRadius.circular(14), border: Border.all(color: _line)),
        child: Column(children: [
          Text(value, style: TextStyle(color: color, fontSize: 17, fontWeight: FontWeight.w700)),
          const SizedBox(height: 3),
          Text(label, style: const TextStyle(color: Colors.white38, fontSize: 11)),
        ]),
      ),
    );
  }


  Future<void> _quell(dynamic b) async {
    final name = '${b['name'] ?? ''}';
    final id = '${b['id'] ?? ''}';
    final enemyStr = (b['strength'] as num?)?.toInt() ?? 20;
    final tier = (b['tier'] as num?)?.toInt() ?? 1;
    final maxTroops = _quellReady;
    if (maxTroops <= 0) {
      ScaffoldMessenger.of(context).showSnackBar(const SnackBar(
        content: Text('府中暂无可战人马，先招募家丁、护院或私兵！'),
        behavior: SnackBarBehavior.floating,
      ));
      return;
    }

    // 按匪寇兵力与阶位估算等效敌力与推荐稳胜兵力（向上取整十）
    final foePower = (enemyStr * (tier >= 3 ? 1.25 : (tier == 2 ? 1.1 : 1.0))).ceil();
    int roundStep(int v) {
      if (v <= 20) return v.clamp(1, maxTroops);
      final step = v >= 500 ? 50 : 10;
      return (((v + step - 1) ~/ step) * step).clamp(1, maxTroops);
    }

    final recSteady = roundStep((foePower * 2.2).ceil()); // 稳操胜券推荐兵力
    final recCrush = roundStep((foePower * 4.0).ceil());  // 压倒碾压低损兵力
    final rawSet = <int>{
      roundStep((foePower * 1.2).ceil()),
      recSteady,
      recCrush,
      if (maxTroops > recCrush * 2) roundStep((maxTroops * 0.5).round()),
      maxTroops,
    };
    final candidatePresets = rawSet.where((n) => n >= 1 && n <= maxTroops).toList()..sort();
    if (candidatePresets.isEmpty) {
      candidatePresets.add(maxTroops);
    }

    int troops = recSteady.clamp(1, maxTroops);
    final adjustStep = maxTroops >= 500 ? 50 : (maxTroops >= 100 ? 10 : 5);

    final ok = await showModalBottomSheet<bool>(
      context: context,
      backgroundColor: Colors.transparent,
      isScrollControlled: true,
      builder: (ctx) => StatefulBuilder(builder: (ctx, setSt) {
        final estRatio = troops / (foePower > 0 ? foePower : 1);
        final String forecastLabel;
        final Color forecastColor;
        if (estRatio >= 3.5) {
          forecastLabel = '压倒碾压 · 极轻折损';
          forecastColor = const Color(0xFF34D399);
        } else if (estRatio >= 1.8) {
          forecastLabel = '稳操胜券 · 低折损';
          forecastColor = const Color(0xFF60A5FA);
        } else if (estRatio >= 1.05) {
          forecastLabel = '势均力敌 · 苦战有损';
          forecastColor = const Color(0xFFFBBF24);
        } else {
          forecastLabel = '兵力偏弱 · 极易受挫';
          forecastColor = const Color(0xFFF87171);
        }

        return Container(
          decoration: const BoxDecoration(color: Color(0xFF12131A), borderRadius: BorderRadius.vertical(top: Radius.circular(22))),
          padding: const EdgeInsets.fromLTRB(20, 16, 20, 26),
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            Text('点兵剿匪 · $name', style: const TextStyle(color: Colors.white, fontSize: 16, fontWeight: FontWeight.w600)),
            const SizedBox(height: 6),
            Text('据探报：匪寇兵力 $enemyStr，$tier 阶 · 府中可用战力 $maxTroops 人',
                style: const TextStyle(color: Colors.white54, fontSize: 12)),
            const SizedBox(height: 12),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
              decoration: BoxDecoration(
                color: const Color(0xFF1A1B25),
                borderRadius: BorderRadius.circular(14),
                border: Border.all(color: Colors.white10),
              ),
              child: Column(children: [
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Text('本次出兵：$troops 人', style: const TextStyle(color: Colors.white, fontSize: 15, fontWeight: FontWeight.w700)),
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 3),
                      decoration: BoxDecoration(
                        color: forecastColor.withValues(alpha: 0.16),
                        borderRadius: BorderRadius.circular(999),
                        border: Border.all(color: forecastColor.withValues(alpha: 0.45)),
                      ),
                      child: Text(forecastLabel, style: TextStyle(color: forecastColor, fontSize: 11, fontWeight: FontWeight.w600)),
                    ),
                  ],
                ),
                if (maxTroops > 1) ...[
                  const SizedBox(height: 6),
                  Row(children: [
                    InkWell(
                      onTap: () => setSt(() => troops = (troops - adjustStep).clamp(1, maxTroops)),
                      borderRadius: BorderRadius.circular(8),
                      child: Container(
                        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                        decoration: BoxDecoration(color: Colors.white10, borderRadius: BorderRadius.circular(8)),
                        child: Text('-$adjustStep', style: const TextStyle(color: Colors.white70, fontSize: 12)),
                      ),
                    ),
                    Expanded(
                      child: SliderTheme(
                        data: SliderTheme.of(ctx).copyWith(
                          activeTrackColor: const Color(0xFF8B5CF6),
                          inactiveTrackColor: Colors.white12,
                          thumbColor: const Color(0xFFA78BFA),
                          overlayColor: const Color(0xFF8B5CF6).withValues(alpha: 0.2),
                        ),
                        child: Slider(
                          value: troops.toDouble().clamp(1, maxTroops.toDouble()),
                          min: 1,
                          max: maxTroops.toDouble(),
                          onChanged: (v) => setSt(() => troops = v.round().clamp(1, maxTroops)),
                        ),
                      ),
                    ),
                    InkWell(
                      onTap: () => setSt(() => troops = (troops + adjustStep).clamp(1, maxTroops)),
                      borderRadius: BorderRadius.circular(8),
                      child: Container(
                        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                        decoration: BoxDecoration(color: Colors.white10, borderRadius: BorderRadius.circular(8)),
                        child: Text('+$adjustStep', style: const TextStyle(color: Colors.white70, fontSize: 12)),
                      ),
                    ),
                  ]),
                ],
              ]),
            ),
            const SizedBox(height: 12),
            Wrap(spacing: 8, runSpacing: 8, children: [
              for (final n in candidatePresets)
                InkWell(
                  onTap: () => setSt(() => troops = n),
                  borderRadius: BorderRadius.circular(999),
                  child: Container(
                    padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
                    decoration: BoxDecoration(
                      color: troops == n ? const Color(0xFF8B5CF6).withValues(alpha: 0.24) : const Color(0xFF1A1B25),
                      borderRadius: BorderRadius.circular(999),
                      border: Border.all(color: troops == n ? const Color(0xFF8B5CF6) : Colors.white10),
                    ),
                    child: Text(
                      n == maxTroops
                          ? '全军 ($n人)'
                          : (n == recSteady ? '$n人 · 推荐' : (n == recCrush ? '$n人 · 碾压' : '$n 人')),
                      style: TextStyle(color: troops == n ? Colors.white : Colors.white70, fontSize: 12.5),
                    ),
                  ),
                ),
            ]),
            const SizedBox(height: 18),
            InkWell(
              onTap: () => Navigator.pop(ctx, true),
              borderRadius: BorderRadius.circular(999),
              child: Container(
                height: 44,
                width: double.infinity,
                alignment: Alignment.center,
                decoration: BoxDecoration(
                  borderRadius: BorderRadius.circular(999),
                  gradient: const LinearGradient(colors: [Color(0xFFEF4444), Color(0xFFB91C1C)]),
                ),
                child: Text('点齐 $troops 人，出征剿匪', style: const TextStyle(color: Colors.white, fontSize: 14, fontWeight: FontWeight.w600)),
              ),
            ),
          ]),
        );
      }),
    );
    if (ok != true) return;
    final r = await widget.api.militaryAction({'action': 'quell_bandits', 'banditId': id, 'troops': troops});
    if (!mounted) return;
    final win = r?['win'] == true;
    final text = r?['text']?.toString() ?? r?['error']?.toString() ?? '没能出兵';
    final loss = (r?['loss'] as num?)?.toInt() ?? 0;
    final lootSilver = (r?['lootSilver'] as num?)?.toDouble() ?? 0.0;
    final lootGrain = (r?['lootGrain'] as num?)?.toDouble() ?? 0.0;
    final appoint = r?['appoint']?.toString();

    showDialog<void>(
      context: context,
      builder: (ctx) => AlertDialog(
        backgroundColor: const Color(0xFF1A1B25),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18), side: const BorderSide(color: Colors.white12)),
        title: Row(
          children: [
            Icon(win ? Icons.military_tech_rounded : Icons.report_problem_rounded,
                color: win ? const Color(0xFFE0B252) : const Color(0xFFEF4444), size: 24),
            const SizedBox(width: 8),
            Text(win ? '剿匪大捷' : '出师不利', style: const TextStyle(color: Colors.white, fontSize: 17, fontWeight: FontWeight.w700)),
          ],
        ),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: const Color(0xFF12131A),
                borderRadius: BorderRadius.circular(12),
                border: Border.all(color: Colors.white10),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(children: [
                    const Text('折损人马：', style: TextStyle(color: Colors.white54, fontSize: 13)),
                    Text('$loss 人', style: TextStyle(color: loss > 0 ? const Color(0xFFFCA5A5) : Colors.white70, fontSize: 13, fontWeight: FontWeight.w600)),
                  ]),
                  if (lootSilver > 0 || lootGrain > 0) ...[
                    const SizedBox(height: 6),
                    Row(children: [
                      const Text('缴获战利：', style: TextStyle(color: Colors.white54, fontSize: 13)),
                      Text('${lootSilver > 0 ? '白银 $lootSilver 两 ' : ''}${lootGrain > 0 ? '粮草 $lootGrain 石' : ''}',
                          style: const TextStyle(color: Color(0xFFE0B252), fontSize: 13, fontWeight: FontWeight.w600)),
                    ]),
                  ],
                  if (appoint != null && appoint.isNotEmpty) ...[
                    const SizedBox(height: 6),
                    Row(children: [
                      const Text('朝命封赏：', style: TextStyle(color: Colors.white54, fontSize: 13)),
                      Expanded(
                        child: Text(appoint,
                            style: const TextStyle(color: Color(0xFF4ADE80), fontSize: 13, fontWeight: FontWeight.w700)),
                      ),
                    ]),
                  ],
                ],
              ),
            ),
            const SizedBox(height: 12),
            Text(text, style: const TextStyle(color: Color(0xFFCFD6E4), fontSize: 13.5, height: 1.45)),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('知晓了', style: TextStyle(color: Color(0xFF8B5CF6), fontWeight: FontWeight.w600)),
          ),
        ],
      ),
    );
    if (r?['ok'] == true) {
      await _load();
      widget.onChanged?.call();
    }
  }

  /// 传檄各路副将 · 一键清剿天下零星毛贼
  Future<void> _sweepBandits() async {
    if (_busy) return;
    HapticFeedback.mediumImpact();
    setState(() => _busy = true);
    final r = await widget.api.militaryAction({'action': 'sweep_bandits'});
    if (!mounted) return;
    setState(() => _busy = false);
    final ok = r?['ok'] == true;
    final text = r?['text']?.toString() ?? r?['error']?.toString() ?? '未能传檄清剿';

    await showDialog<void>(
      context: context,
      builder: (ctx) => AlertDialog(
        backgroundColor: const Color(0xFF1A1B25),
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(18),
          side: const BorderSide(color: Colors.white12),
        ),
        title: Row(
          children: [
            Icon(
              ok ? Icons.verified_rounded : Icons.info_outline_rounded,
              color: ok ? const Color(0xFF34D399) : const Color(0xFFFBBF24),
              size: 22,
            ),
            const SizedBox(width: 8),
            Text(
              ok ? '传檄大捷 · 偏将扫匪' : '军务回禀',
              style: const TextStyle(color: Colors.white, fontSize: 16.5, fontWeight: FontWeight.w700),
            ),
          ],
        ),
        content: Text(
          text,
          style: const TextStyle(color: Colors.white70, fontSize: 13.5, height: 1.55),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('知道了', style: TextStyle(color: _gold, fontWeight: FontWeight.w600)),
          ),
        ],
      ),
    );
    await _load();
    widget.onChanged?.call();
  }

  /// 挥师出征 · 攻城掠地弹窗
  Future<void> _showSiegeDialog() async {
    final availableCities = const [
      '太原府', '扬州府', '杭州府', '洛阳府', '金陵府', '武昌府', '大同府', '青州府', '苏州府'
    ];
    String selectedCity = '太原府';
    String tactic = 'frontal';
    int maxTroops = _quellReady > 0 ? _quellReady : 5000;
    int troops = maxTroops > 5000 ? 5000 : maxTroops;
    if (troops <= 0) troops = 1000;

    final confirm = await showModalBottomSheet<bool>(
      context: context,
      backgroundColor: Colors.transparent,
      isScrollControlled: true,
      builder: (ctx) => StatefulBuilder(builder: (ctx, setSt) {
        return Container(
          decoration: const BoxDecoration(
            color: Color(0xFF1A1B25),
            borderRadius: BorderRadius.vertical(top: Radius.circular(22)),
            border: Border(top: BorderSide(color: Color(0xFFEF4444), width: 1.5)),
          ),
          padding: EdgeInsets.fromLTRB(20, 16, 20, MediaQuery.of(ctx).viewInsets.bottom + 24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Center(child: Container(width: 36, height: 4, decoration: BoxDecoration(color: Colors.white24, borderRadius: BorderRadius.circular(2)))),
              const SizedBox(height: 14),
              Row(
                children: [
                  const Icon(Icons.fort_rounded, color: Color(0xFFEF4444), size: 22),
                  const SizedBox(width: 8),
                  const Text('节制水陆大军 · 攻城掠地', style: TextStyle(color: Colors.white, fontSize: 17, fontWeight: FontWeight.w700)),
                  const Spacer(),
                  Text('麾下可用：$_quellReady 人', style: const TextStyle(color: Color(0xFFE0B252), fontSize: 12)),
                ],
              ),
              const SizedBox(height: 8),
              const Text('以水陆提督总兵官之威，点齐军马战船攻取重镇城池。破城后缴获府库充公入相公私库，万民降顺！',
                  style: TextStyle(color: Colors.white54, fontSize: 12.5, height: 1.4)),
              const SizedBox(height: 16),
              const Text('选择攻伐名城：', style: TextStyle(color: Colors.white70, fontSize: 13, fontWeight: FontWeight.w600)),
              const SizedBox(height: 8),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: availableCities.map((c) {
                  final sel = c == selectedCity;
                  return InkWell(
                    onTap: () => setSt(() => selectedCity = c),
                    borderRadius: BorderRadius.circular(8),
                    child: Container(
                      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
                      decoration: BoxDecoration(
                        color: sel ? const Color(0xFFEF4444).withValues(alpha: 0.25) : const Color(0xFF12131A),
                        borderRadius: BorderRadius.circular(8),
                        border: Border.all(color: sel ? const Color(0xFFEF4444) : Colors.white12),
                      ),
                      child: Text(c, style: TextStyle(color: sel ? Colors.white : Colors.white60, fontSize: 13, fontWeight: sel ? FontWeight.w700 : FontWeight.normal)),
                    ),
                  );
                }).toList(),
              ),
              const SizedBox(height: 16),
              Row(
                children: [
                  const Text('点齐出征兵力：', style: TextStyle(color: Colors.white70, fontSize: 13, fontWeight: FontWeight.w600)),
                  const Spacer(),
                  Text('$troops 人', style: const TextStyle(color: Color(0xFFEF4444), fontSize: 15, fontWeight: FontWeight.w800)),
                ],
              ),
              Slider(
                value: troops.toDouble().clamp(100.0, 50000.0),
                min: 100.0,
                max: 50000.0,
                divisions: 100,
                activeColor: const Color(0xFFEF4444),
                inactiveColor: Colors.white12,
                onChanged: (v) => setSt(() => troops = v.toInt()),
              ),
              Wrap(
                spacing: 8,
                children: [1000, 3000, 5000, 10000, 20000].map((n) {
                  return InkWell(
                    onTap: () => setSt(() => troops = n),
                    borderRadius: BorderRadius.circular(6),
                    child: Container(
                      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                      decoration: BoxDecoration(
                        color: Colors.white.withValues(alpha: 0.05),
                        borderRadius: BorderRadius.circular(6),
                      ),
                      child: Text('$n人', style: const TextStyle(color: Colors.white70, fontSize: 11)),
                    ),
                  );
                }).toList(),
              ),
              const SizedBox(height: 16),
              const Text('主攻战术：', style: TextStyle(color: Colors.white70, fontSize: 13, fontWeight: FontWeight.w600)),
              const SizedBox(height: 8),
              Row(
                children: [
                  _tacticChip('正面强攻', 'frontal', tactic, (t) => setSt(() => tactic = t)),
                  const SizedBox(width: 8),
                  _tacticChip('炮轰破城', 'siege_engine', tactic, (t) => setSt(() => tactic = t)),
                  const SizedBox(width: 8),
                  _tacticChip('夜袭登梯', 'ambush', tactic, (t) => setSt(() => tactic = t)),
                ],
              ),
              const SizedBox(height: 20),
              InkWell(
                onTap: () => Navigator.pop(ctx, true),
                borderRadius: BorderRadius.circular(12),
                child: Container(
                  width: double.infinity,
                  padding: const EdgeInsets.symmetric(vertical: 14),
                  alignment: Alignment.center,
                  decoration: BoxDecoration(
                    borderRadius: BorderRadius.circular(12),
                    gradient: const LinearGradient(colors: [Color(0xFFEF4444), Color(0xFF991B1B)]),
                    boxShadow: [
                      BoxShadow(color: const Color(0xFFEF4444).withValues(alpha: 0.3), blurRadius: 10, offset: const Offset(0, 4)),
                    ],
                  ),
                  child: Text('⚔️ 旌旗猎猎 · 誓师发兵攻打$selectedCity',
                      style: const TextStyle(color: Colors.white, fontSize: 15, fontWeight: FontWeight.w700)),
                ),
              ),
            ],
          ),
        );
      }),
    );

    if (confirm != true) return;
    if (_busy) return;
    setState(() => _busy = true);

    final res = await widget.api.commandSiege(city: selectedCity, troops: troops, tactic: tactic);
    if (!mounted) return;
    setState(() => _busy = false);

    final ok = res?['ok'] == true;
    final victory = res?['victory'] == true;
    final message = res?['message']?.toString() ?? res?['error']?.toString() ?? '战报未归';
    final lootSilver = (res?['lootSilver'] as num?)?.toDouble() ?? 0.0;
    final casualties = (res?['casualties'] as num?)?.toInt() ?? 0;
    final title = victory ? '攻城大捷 · 降表已纳' : (ok ? '攻城鏖战' : '出征受阻');

    showDialog<void>(
      context: context,
      builder: (ctx) => AlertDialog(
        backgroundColor: const Color(0xFF1A1B25),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18), side: BorderSide(color: victory ? const Color(0xFFE0B252) : const Color(0xFFEF4444))),
        title: Row(
          children: [
            Icon(victory ? Icons.military_tech_rounded : Icons.warning_rounded,
                color: victory ? const Color(0xFFE0B252) : const Color(0xFFEF4444), size: 26),
            const SizedBox(width: 8),
            Text(title, style: const TextStyle(color: Colors.white, fontSize: 18, fontWeight: FontWeight.w700)),
          ],
        ),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: const Color(0xFF12131A),
                borderRadius: BorderRadius.circular(12),
                border: Border.all(color: Colors.white10),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(children: [
                    const Text('目标名城：', style: TextStyle(color: Colors.white54, fontSize: 13)),
                    Text(selectedCity, style: const TextStyle(color: Colors.white, fontSize: 13, fontWeight: FontWeight.w700)),
                  ]),
                  const SizedBox(height: 6),
                  Row(children: [
                    const Text('折损兵卒：', style: TextStyle(color: Colors.white54, fontSize: 13)),
                    Text('$casualties 人', style: const TextStyle(color: Color(0xFFFCA5A5), fontSize: 13, fontWeight: FontWeight.w600)),
                  ]),
                  if (lootSilver > 0) ...[
                    const SizedBox(height: 6),
                    Row(children: [
                      const Text('缴获府库：', style: TextStyle(color: Colors.white54, fontSize: 13)),
                      Text('白银 $lootSilver 两已充实相公私库', style: const TextStyle(color: Color(0xFFE0B252), fontSize: 13, fontWeight: FontWeight.w700)),
                    ]),
                  ],
                ],
              ),
            ),
            const SizedBox(height: 12),
            Text(message, style: const TextStyle(color: Color(0xFFCFD6E4), fontSize: 13.5, height: 1.45)),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('班师回朝', style: TextStyle(color: Color(0xFF8B5CF6), fontWeight: FontWeight.w700)),
          ),
        ],
      ),
    );

    if (ok) {
      await _load();
      widget.onChanged?.call();
    }
  }

  Widget _tacticChip(String label, String key, String current, ValueChanged<String> onSelect) {
    final sel = current == key;
    return Expanded(
      child: InkWell(
        onTap: () => onSelect(key),
        borderRadius: BorderRadius.circular(8),
        child: Container(
          padding: const EdgeInsets.symmetric(vertical: 8),
          alignment: Alignment.center,
          decoration: BoxDecoration(
            color: sel ? const Color(0xFFEF4444).withValues(alpha: 0.2) : const Color(0xFF12131A),
            borderRadius: BorderRadius.circular(8),
            border: Border.all(color: sel ? const Color(0xFFEF4444) : Colors.white12),
          ),
          child: Text(label, style: TextStyle(color: sel ? Colors.white : Colors.white54, fontSize: 12, fontWeight: sel ? FontWeight.w700 : FontWeight.normal)),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final cities = _stationed.entries.where((e) => (e.value as num) > 0).toList();
    return Container(
      decoration: const BoxDecoration(color: _bg, borderRadius: BorderRadius.vertical(top: Radius.circular(22))),
      child: SafeArea(
        top: false,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(18, 10, 18, 18),
          child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
            Center(child: Container(width: 36, height: 4, decoration: BoxDecoration(color: Colors.white24, borderRadius: BorderRadius.circular(2)))),
            const SizedBox(height: 14),
            Row(children: [
              const Text('家兵', style: TextStyle(color: Colors.white, fontSize: 19, fontWeight: FontWeight.w700)),
              const SizedBox(width: 8),
              if (_fresh > 0)
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                  decoration: BoxDecoration(color: _gold.withValues(alpha: 0.15), borderRadius: BorderRadius.circular(999)),
                  child: Text('新募 $_fresh 未成军', style: const TextStyle(color: _gold, fontSize: 11)),
                ),
              const Spacer(),
              Text('银 ${_silver.toStringAsFixed(1)} 两', style: const TextStyle(color: Colors.white54, fontSize: 12)),
            ]),
            const SizedBox(height: 14),
            if (_loading)
              const Padding(
                padding: EdgeInsets.symmetric(vertical: 40),
                child: Center(child: CircularProgressIndicator(strokeWidth: 2)),
              )
            else ...[
              Row(children: [
                _stat('私兵', '$_troops', _accent),
                if (_retainers > 0) ...[
                  const SizedBox(width: 8),
                  _stat('护院', '$_retainers', const Color(0xFF38BDF8)),
                ],
                if (_houseGuards > 0) ...[
                  const SizedBox(width: 8),
                  _stat('家丁', '$_houseGuards', const Color(0xFFF59E0B)),
                ],
                const SizedBox(width: 8),
                _stat('战力', '$_strength', _green),
                const SizedBox(width: 8),
                _stat('月饷', '${_monthlyPay.toStringAsFixed(0)} 两', _gold),
              ]),
              if (_arrearsMonths > 0) ...[
                const SizedBox(height: 12),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                  decoration: BoxDecoration(
                    color: const Color(0xFFEF4444).withValues(alpha: 0.12),
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: const Color(0xFFEF4444).withValues(alpha: 0.4)),
                  ),
                  child: Row(children: [
                    const Icon(Icons.warning_amber_rounded, size: 16, color: Color(0xFFEF4444)),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text('欠饷 $_arrearsMonths 月，共 ${_arrearsOwed.toStringAsFixed(0)} 两',
                          style: const TextStyle(color: Color(0xFFFCA5A5), fontSize: 12.5)),
                    ),
                    InkWell(
                      onTap: _busy
                          ? null
                          : () async {
                              await _act({'action': 'pay_arrears'}, '积欠已清，军心大定');
                            },
                      borderRadius: BorderRadius.circular(999),
                      child: Container(
                        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
                        decoration: BoxDecoration(
                          color: const Color(0xFFEF4444).withValues(alpha: 0.2),
                          borderRadius: BorderRadius.circular(999),
                        ),
                        child: const Text('补发欠饷', style: TextStyle(color: Color(0xFFFCA5A5), fontSize: 12)),
                      ),
                    ),
                  ]),
                ),
              ],
              const SizedBox(height: 16),
              if (_wang?['hidden'] == true)
                Container(
                  width: double.infinity,
                  margin: const EdgeInsets.only(bottom: 12),
                  padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                  decoration: BoxDecoration(
                    color: const Color(0xFFEF4444).withValues(alpha: 0.10),
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: const Color(0xFFEF4444).withValues(alpha: 0.3)),
                  ),
                  child: const Text('王家私兵由家主掌管：你只能看，不能招兵、调兵、购粮。',
                      style: TextStyle(color: Color(0xFFFCA5A5), fontSize: 12)),
                ),
              Wrap(spacing: 10, runSpacing: 10, children: [
                _pill(
                  icon: Icons.fort_rounded,
                  label: '⚔️ 挥师出征 · 攻城掠地',
                  color: const Color(0xFFEF4444),
                  onTap: _showSiegeDialog,
                ),
                _pill(
                  icon: Icons.military_tech_rounded,
                  label: '募私兵 ·需朝命',
                  color: const Color(0xFFF59E0B),
                  onTap: () => _pickCount(
                    title: '募私兵',
                    unit: '人',
                    unitPrice: _priceOf('army_gift', 0.8),
                    grainPer: 0.4,
                    monthly: 1.5,
                    note: '需朝廷官职（乡勇团练使及以上）方准募私兵，否则以聚众谋逆论。安家银 0.8 两，口粮 0.4 石，月饷 1.5 两。',
                    min: 5,
                    max: 500,
                    presets: const [5, 10, 20, 50],
                    action: 'recruit',
                    extra: {'city': cities.isNotEmpty ? cities.first.key : '', 'kind': 'army'},
                  ),
                ),
                _pill(
                  icon: Icons.groups_rounded,
                  label: '招募家丁 ·安家0.2两',
                  color: _accent,
                  onTap: () => _pickCount(
                    title: '招募家丁',
                    unit: '人',
                    unitPrice: _priceOf('guard_gift', 0.2),
                    grainPer: 0.2,
                    monthly: 0.6,
                    note: '一呼百应：来投多少看你的名声与这座城的日子，喊 50 人未必来 50 个。',
                    min: 1,
                    max: 500,
                    presets: const [5, 10, 20, 50],
                    action: 'call',
                    extra: {'city': cities.isNotEmpty ? cities.first.key : '', 'kind': 'guard'},
                  ),
                ),
                _pill(
                  icon: Icons.shield_moon_rounded,
                  label: '招募护院 ·安家0.5两',
                  color: Colors.purpleAccent,
                  onTap: () => _pickCount(
                    title: '招募护院',
                    unit: '人',
                    unitPrice: _priceOf('retainer_gift', 0.5),
                    grainPer: 0.3,
                    monthly: 0.9,
                    note: '护院是精壮武师，安家银比家丁贵些，月饷 0.9 两；一样是看名声与民心来人。',
                    min: 1,
                    max: 200,
                    presets: const [2, 5, 10, 20],
                    action: 'call',
                    extra: {'city': cities.isNotEmpty ? cities.first.key : '', 'kind': 'retainer'},
                  ),
                ),
                _pill(
                  icon: Icons.rice_bowl_rounded,
                  label: '购粮',
                  color: _gold,
                  onTap: () => _pickCount(
                    title: '购粮',
                    unit: '石',
                    unitPrice: _grainPrice,
                    min: 1,
                    max: 2000,
                    presets: const [50, 100, 300],
                    action: 'grain',
                    extra: {'city': cities.isNotEmpty ? cities.first.key : ''},
                  ),
                ),
                _pill(
                  icon: Icons.hardware_rounded,
                  label: '兵器',
                  color: Colors.orangeAccent,
                  onTap: () => _pickCount(
                    title: '买兵器',
                    unit: '件',
                    unitPrice: 1.0,
                    min: 1,
                    max: 500,
                    presets: const [20, 50, 100],
                    action: 'gear',
                    extra: {'kind': 'weapon'},
                  ),
                ),
                _pill(
                  icon: Icons.shield_rounded,
                  label: '铠甲',
                  color: Colors.lightBlueAccent,
                  onTap: () => _pickCount(
                    title: '买铠甲',
                    unit: '件',
                    unitPrice: 2.0,
                    min: 1,
                    max: 500,
                    presets: const [20, 50, 100],
                    action: 'gear',
                    extra: {'kind': 'armor'},
                  ),
                ),
                _pill(
                  icon: Icons.pets_rounded,
                  label: '战马',
                  color: Colors.pinkAccent,
                  onTap: () => _pickCount(
                    title: '买战马',
                    unit: '匹',
                    unitPrice: _priceOf('horse', 12.0),
                    min: 1,
                    max: 200,
                    presets: const [5, 10, 20],
                    action: 'gear',
                    extra: {'kind': 'horse'},
                  ),
                ),
                _pill(
                  icon: Icons.construction_rounded,
                  label: '攻城器械',
                  color: Colors.redAccent,
                  onTap: () => _pickCount(
                    title: '买攻城器械',
                    unit: '架',
                    unitPrice: _priceOf('siege', 40.0),
                    min: 1,
                    max: 10,
                    presets: const [1, 2, 3],
                    action: 'gear',
                    extra: {'kind': 'siege'},
                  ),
                ),
              ]),
              const SizedBox(height: 18),
              Row(
                children: [
                  Text(
                    _bandits.isEmpty ? '天下治安' : '周边匪患 (${_bandits.length})',
                    style: const TextStyle(color: Colors.white54, fontSize: 12.5),
                  ),
                  const Spacer(),
                  if (_bandits.isNotEmpty && _strength >= 300)
                    InkWell(
                      onTap: _busy ? null : _sweepBandits,
                      borderRadius: BorderRadius.circular(999),
                      child: Container(
                        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                        decoration: BoxDecoration(
                          color: _green.withValues(alpha: 0.16),
                          borderRadius: BorderRadius.circular(999),
                          border: Border.all(color: _green.withValues(alpha: 0.5)),
                        ),
                        child: const Text(
                          '📜 传檄副将一键清剿',
                          style: TextStyle(color: _green, fontSize: 11.5, fontWeight: FontWeight.w700),
                        ),
                      ),
                    ),
                ],
              ),
              const SizedBox(height: 8),
              if (_bandits.isEmpty)
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 14),
                  decoration: BoxDecoration(
                    color: _green.withValues(alpha: 0.08),
                    borderRadius: BorderRadius.circular(14),
                    border: Border.all(color: _green.withValues(alpha: 0.3)),
                  ),
                  child: const Row(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      Text('🕊️ ', style: TextStyle(fontSize: 15)),
                      Text(
                        '海晏河清 · 四海升平，眼下天下暂无匪患',
                        style: TextStyle(color: _green, fontSize: 12.5, fontWeight: FontWeight.w600),
                      ),
                    ],
                  ),
                )
              else
                Column(children: [
                  for (final b in _bandits.take(6))
                    Container(
                      margin: const EdgeInsets.only(bottom: 8),
                      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                      decoration: BoxDecoration(
                        color: const Color(0xFFEF4444).withValues(alpha: 0.08),
                        borderRadius: BorderRadius.circular(14),
                        border: Border.all(color: const Color(0xFFEF4444).withValues(alpha: 0.3)),
                      ),
                      child: Row(children: [
                        const Icon(Icons.local_fire_department_rounded, size: 15, color: Color(0xFFEF4444)),
                        const SizedBox(width: 8),
                        Expanded(
                          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                            Text('${b['name'] ?? ''}', style: const TextStyle(color: Colors.white, fontSize: 13)),
                            Text(
                              '${(b['homeCity'] ?? b['city'] ?? '').toString().isNotEmpty ? '${b['homeCity'] ?? b['city']} · ' : ''}兵力 ${b['strength'] ?? 0} · ${b['tier'] ?? 1} 阶',
                              style: const TextStyle(color: Colors.white38, fontSize: 11.5),
                            ),
                          ]),
                        ),
                        InkWell(
                          onTap: _busy ? null : () => _quell(b),
                          borderRadius: BorderRadius.circular(999),
                          child: Container(
                            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
                            decoration: BoxDecoration(
                              color: const Color(0xFFEF4444).withValues(alpha: 0.2),
                              borderRadius: BorderRadius.circular(999),
                            ),
                            child: const Text('出征', style: TextStyle(color: Color(0xFFFCA5A5), fontSize: 12)),
                          ),
                        ),
                      ]),
                    ),
                ]),
              const SizedBox(height: 18),
              const Text('驻军', style: TextStyle(color: Colors.white54, fontSize: 12.5)),
              const SizedBox(height: 8),
              if (cities.isEmpty)
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.symmetric(vertical: 18),
                  decoration: BoxDecoration(color: _card, borderRadius: BorderRadius.circular(14), border: Border.all(color: _line)),
                  child: const Text('还没有兵。先募几十个家丁，再看家护院。',
                      textAlign: TextAlign.center, style: TextStyle(color: Colors.white38, fontSize: 12.5)),
                )
              else
                Column(children: [
                  for (final c in cities)
                    Container(
                      margin: const EdgeInsets.only(bottom: 8),
                      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                      decoration: BoxDecoration(color: _card, borderRadius: BorderRadius.circular(14), border: Border.all(color: _line)),
                      child: Row(children: [
                        const Icon(Icons.location_city_rounded, size: 16, color: Colors.white38),
                        const SizedBox(width: 8),
                        Expanded(child: Text(c.key, style: const TextStyle(color: Colors.white, fontSize: 13.5))),
                        Text('${c.value} 人', style: const TextStyle(color: _accent, fontSize: 13, fontWeight: FontWeight.w600)),
                      ]),
                    ),
                ]),
              Text('存粮 ${_grain.toStringAsFixed(0)} 石 · 月饷 ${_monthlyPay.toStringAsFixed(0)} 两/月 · 月粮 ${((_wang?['monthlyGrain'] as num?) ?? 0).toStringAsFixed(0)} 石/月',
                  style: const TextStyle(color: Colors.white38, fontSize: 12)),
              if (_gear.isNotEmpty) ...[
                const SizedBox(height: 10),
                Text(
                  '军械：${_gear.entries.map((e) => '${_gearName(e.key)} ${e.value}').join(' · ')}',
                  style: const TextStyle(color: Colors.white38, fontSize: 12),
                ),
              ],
            ],
          ]),
        ),
      ),
    );
  }

  String _gearName(String k) {
    switch (k) {
      case 'weapon':
        return '兵器';
      case 'armor':
        return '铠甲';
      case 'horse':
        return '战马';
      case 'siege':
        return '攻城器械';
      default:
        return k;
    }
  }
}

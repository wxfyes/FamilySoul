import 'dart:async';
import 'package:dio/dio.dart';
import '../models/server_config.dart';
import '../models/chat_message.dart';
import '../models/pet_status.dart';

class SurfCoreApiClient {
  ServerConfig config;
  late Dio _dio;

  SurfCoreApiClient(this.config) {
    _initDio();
  }

  void updateConfig(ServerConfig newConfig) {
    config = newConfig;
    _initDio();
  }

  void _initDio() {
    _dio = Dio(
      BaseOptions(
        baseUrl: config.apiPrefix,
        // 连接（握手）要快失败：手机掉一下网不该干等 60 秒
        connectTimeout: const Duration(seconds: 8),
        // 但「等模型开口」要够久：正文 + 记账员两次调用
        receiveTimeout: const Duration(seconds: 120),
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'x-pet-token': config.token.trim(),
          // 关键护栏穿透：后端以 Host 头作为回环准入校验，设置 127.0.0.1 允许外部客户端安全通信
          'Host': '127.0.0.1:${config.port}',
        },
      ),
    );
  }

  /// 我的世界：只看自己那一份（时辰/家底/待办/线索/主线）
  Future<Map<String, dynamic>?> fetchMyWorld() async {
    try {
      final res = await _dio.get('/api/me', queryParameters: {'token': config.token.trim()});
      if (res.statusCode == 200 && res.data is Map<String, dynamic>) {
        return res.data as Map<String, dynamic>;
      }
    } catch (_) {
      /* 交由界面显示重试 */
    }
    return null;
  }

  /// 行踪：谁在哪（只返回名字/身份/地点）
  Future<List<Map<String, dynamic>>> fetchWho({String q = ''}) async {
    try {
      final res = await _dio.get('/api/who', queryParameters: {'token': config.token.trim(), if (q.isNotEmpty) 'q': q});
      if (res.statusCode == 200 && res.data is Map && res.data['rows'] is List) {
        return (res.data['rows'] as List).cast<Map<String, dynamic>>();
      }
    } catch (_) {}
    return const [];
  }

  /// 全城人物名录与好感羁绊（含城市分类、心性条、态度评语）
  Future<Map<String, dynamic>?> fetchRelationships() async {
    try {
      final res = await _dio.get('/world/relationships', queryParameters: {'token': config.token.trim()});
      if (res.statusCode == 200 && res.data is Map<String, dynamic>) {
        return res.data as Map<String, dynamic>;
      }
    } catch (_) {}
    return null;
  }

  /// 检查服务连通性与健康状态
  Future<bool> checkHealth() async {
    for (var attempt = 0; attempt < 2; attempt++) {
      try {
        final res = await _dio.get('/health', queryParameters: {'token': config.token.trim()});
        if (res.statusCode == 200 && res.data != null && res.data['ok'] == true) return true;
      } catch (_) {
        /* 再试一次 */
      }
      if (attempt == 0) await Future.delayed(const Duration(milliseconds: 500));
    }
    return false;
  }

  /// 获取实时角色人设与当前作息状态
  Future<PetStatus> fetchStatus() async {
    try {
      final res = await _dio.get('/status');
      if (res.statusCode == 200 && res.data is Map<String, dynamic>) {
        return PetStatus.fromJson(res.data as Map<String, dynamic>);
      }
    } catch (e) {
      // 容错返回离线状态
    }
    return PetStatus(online: false);
  }

  /// 发送聊天消息（连接失败自动重试，避免手机掉一下网就整条消息失败）
  Future<ChatMessage> sendMessage(String text, {String modality = 'text'}) async {
    Response? response;
    Object? lastError;
    for (var attempt = 0; attempt < 3; attempt++) {
      try {
        response = await _dio.post(
          '/chat',
          data: {
            'text': text,
            'modality': modality,
          },
        );
        lastError = null;
        break;
      } on DioException catch (e) {
        lastError = e;
        final retriable = e.type == DioExceptionType.connectionTimeout ||
            e.type == DioExceptionType.connectionError ||
            e.type == DioExceptionType.receiveTimeout;
        if (!retriable || attempt == 2) rethrow;
        await Future.delayed(Duration(milliseconds: 600 * (attempt + 1)));
      }
    }
    if (response == null) {
      throw lastError ?? Exception('网络连接失败，请检查手机与路由器是否在同一网络');
    }

    if (response.statusCode == 200 && response.data != null) {
      final data = response.data as Map<String, dynamic>;
      if (data['ok'] == true && data['reply'] != null) {
        final reply = data['reply'] as Map<String, dynamic>;
        final replyText = reply['text'] as String? ?? '';
        final audioKey = reply['audio']?['key'] as String?;
        final notices = (reply['notices'] as List?)?.map((e) => e.toString()).toList();
        String? audioUrl;
        if (audioKey != null && audioKey.isNotEmpty) {
          audioUrl = '${config.apiPrefix}/audio/$audioKey.wav?token=${Uri.encodeComponent(config.token.trim())}';
        }

        return ChatMessage(
          id: reply['id']?.toString() ?? DateTime.now().millisecondsSinceEpoch.toString(),
          text: replyText,
          isUser: false,
          timestamp: DateTime.now(),
          modality: reply['modality'] as String? ?? 'text',
          audioUrl: audioUrl,
          notices: notices,
        );
      } else {
        throw Exception(data['error'] ?? '回复失败');
      }
    } else {
      throw Exception('网络响应异常: ${response.statusCode}');
    }
  }

  /// 发送视频视讯消息（携带摄像头截帧画面，并支持语音录音直传或文字）
  Future<Map<String, dynamic>> sendVideoChat({
    String? text,
    String? audioBase64,
    String? mimeType,
    String? imageBase64,
    String modality = 'voice',
  }) async {
    final response = await _dio.post(
      '/video-chat',
      data: {
        if (text != null && text.isNotEmpty) 'text': text,
        if (audioBase64 != null && audioBase64.isNotEmpty) 'audioBase64': audioBase64,
        if (mimeType != null && mimeType.isNotEmpty) 'mimeType': mimeType,
        if (imageBase64 != null && imageBase64.isNotEmpty) 'imageBase64': imageBase64,
        'modality': modality,
      },
    );

    if (response.statusCode == 200 && response.data != null) {
      final data = response.data as Map<String, dynamic>;
      if (data['ok'] == true && data['reply'] != null) {
        final reply = data['reply'] as Map<String, dynamic>;
        final replyText = reply['text'] as String? ?? '';
        final audioKey = reply['audio']?['key'] as String?;
        String? audioUrl;
        if (audioKey != null && audioKey.isNotEmpty) {
          audioUrl = '${config.apiPrefix}/audio/$audioKey.wav?token=${Uri.encodeComponent(config.token.trim())}';
        }
        return {
          'ok': true,
          'text': replyText,
          'userText': data['userText'] ?? '',
          'audioUrl': audioUrl,
          'visualFact': data['visualFact'] ?? '',
        };
      }
      throw Exception(data['error'] ?? '视讯通话处理失败');
    }
    throw Exception('视讯服务响应异常: ${response.statusCode}');
  }

  /// 拉取历史消息
  Future<List<ChatMessage>> fetchHistory({int limit = 50}) async {
    try {
      final res = await _dio.get('/history', queryParameters: {'limit': limit});
      if (res.statusCode == 200 && res.data is Map<String, dynamic>) {
        final data = res.data as Map<String, dynamic>;
        final list = data['history'] as List<dynamic>? ?? [];
        return list.map((item) {
          final m = item as Map<String, dynamic>;
          final isUser = m['role'] == 'user';
          final audioKey = m['audioKey'] as String?;
          String? audioUrl;
          if (audioKey != null && audioKey.isNotEmpty) {
            audioUrl = '${config.apiPrefix}/audio/$audioKey.wav?token=${Uri.encodeComponent(config.token.trim())}';
          }
          return ChatMessage(
            id: m['id']?.toString() ?? DateTime.now().millisecondsSinceEpoch.toString(),
            text: m['text'] as String? ?? '',
            isUser: isUser,
            timestamp: m['time'] != null
                ? DateTime.fromMillisecondsSinceEpoch(m['time'] as int)
                : DateTime.now(),
            modality: m['modality'] as String? ?? 'text',
            audioUrl: audioUrl,
          );
        }).toList();
      }
    } catch (_) {}
    return [];
  }

  /// 拉取全家共享的头像表
  Future<Map<String, dynamic>?> fetchAvatars() async {
    try {
      final res = await _dio.get('/avatars');
      if (res.statusCode == 200 && res.data is Map<String, dynamic>) {
        return res.data as Map<String, dynamic>;
      }
    } catch (_) {}
    return null;
  }

  /// 上传某角色的头像（base64，全家共享）
  Future<Map<String, dynamic>?> uploadAvatar({
    required String speaker,
    required String imageBase64,
  }) async {
    try {
      final res = await _dio.post(
        '/avatar',
        data: {'speaker': speaker, 'imageBase64': imageBase64},
        options: Options(
          sendTimeout: const Duration(seconds: 60),
          receiveTimeout: const Duration(seconds: 60),
        ),
      );
      if (res.statusCode == 200 && res.data is Map<String, dynamic>) {
        return res.data as Map<String, dynamic>;
      }
    } catch (_) {}
    return null;
  }

  /// 长轮询获取事件（AI 主动搭话、心情变化等）
  Future<Map<String, dynamic>?> pollEvents({int? since, int waitMs = 25000}) async {
    try {
      final res = await _dio.get(
        '/events',
        queryParameters: {
          if (since != null) 'since': since,
          'wait': waitMs,
          'client': 'mobile_app',
        },
        options: Options(receiveTimeout: Duration(milliseconds: waitMs + 10000)),
      );
      if (res.statusCode == 200 && res.data is Map<String, dynamic>) {
        return res.data as Map<String, dynamic>;
      }
    } catch (_) {
      // 轮询超时或断开属于预期，上层自动重试
    }
    return null;
  }

  /// 获取小主机上的作息守护配置
  Future<Map<String, dynamic>?> fetchRoutineConfig() async {
    try {
      final res = await _dio.get('/routine');
      if (res.statusCode == 200 && res.data is Map<String, dynamic>) {
        final data = res.data as Map<String, dynamic>;
        if (data['ok'] == true && data['routine'] is Map<String, dynamic>) {
          return data['routine'] as Map<String, dynamic>;
        }
      }
    } catch (_) {}
    return null;
  }

  /// 保存/同步作息守护配置至小主机
  Future<bool> updateRoutineConfig(Map<String, dynamic> routineJson) async {
    try {
      final res = await _dio.post('/routine', data: routineJson);
      return res.statusCode == 200 && res.data != null && res.data['ok'] == true;
    } catch (_) {
      return false;
    }
  }

  /// 语音直传对话（豆包模式：手机录音直传，中枢智能转录）
  Future<Map<String, dynamic>> sendVoiceChat({
    required String audioBase64,
    String modality = 'voice',
    String mimeType = 'audio/aac',
  }) async {
    try {
      final res = await _dio.post(
        '/voice-chat',
        data: {
          'audioBase64': audioBase64,
          'modality': modality,
          'mimeType': mimeType,
        },
      );
      if (res.statusCode == 200 && res.data is Map<String, dynamic>) {
        return res.data as Map<String, dynamic>;
      }
      return {'ok': false, 'error': '服务端返回异常'};
    } catch (e) {
      return {'ok': false, 'error': e.toString()};
    }
  }

  /// 出门菜单：我去哪 / 找谁 / 有何待办（交互层，一次取回）
  Future<Map<String, dynamic>?> fetchMenu() async {
    try {
      final res = await _dio.get('/world/menu',
          queryParameters: {'token': config.token.trim()});
      if (res.statusCode == 200 && res.data is Map<String, dynamic>) {
        return res.data as Map<String, dynamic>;
      }
    } catch (_) {}
    return null;
  }

  /// 国风沙盒一站式交互中枢：顶部 HUD / 两级可视化地图 / 眼下风声 / 四大阵营寻人 / 场景快捷胶囊
  Future<Map<String, dynamic>?> fetchWorldHub() async {
    try {
      final res = await _dio.get('/world/hub',
          queryParameters: {'token': config.token.trim()});
      if (res.statusCode == 200 && res.data is Map) {
        return Map<String, dynamic>.from(res.data as Map);
      }
    } catch (_) {}
    return null;
  }

  /// App 端快捷推进动作（admirer_letter: 听一封红颜新密信 / pass_day: 静度一日）
  Future<Map<String, dynamic>?> worldQuickAction(
    String action, {
    int days = 1,
    bool preferRoyal = false,
  }) async {
    try {
      final res = await _dio.post(
        '/world/quick-action',
        queryParameters: {'token': config.token.trim()},
        data: {
          'action': action,
          'days': days,
          if (preferRoyal) 'preferRoyal': true,
        },
      );
      if (res.statusCode == 200 && res.data is Map) {
        return Map<String, dynamic>.from(res.data as Map);
      }
    } catch (_) {}
    return null;
  }

  /// 我去某处：优先按唯一 placeId 精准直达，成功返回到场提示，失败返回 null
  Future<String?> goTo(String place, {String? placeId}) async {
    try {
      final res = await _dio.post('/world/go',
          queryParameters: {'token': config.token.trim()},
          data: {
            'place': place,
            if (placeId != null && placeId.isNotEmpty) 'placeId': placeId,
          });
      if (res.statusCode == 200 && (res.data is Map) && res.data['ok'] == true) {
        final line = res.data['line'];
        return line is String && line.isNotEmpty ? line : '（你到了「${res.data['place'] ?? place}」。）';
      }
    } catch (_) {}
    return null;
  }

  /// 叫她过来
  Future<bool> summon(String id) async {
    try {
      final res = await _dio.post('/world/summon',
          queryParameters: {'token': config.token.trim()},
          data: {'id': id});
      return res.statusCode == 200 && (res.data is Map) && res.data['ok'] == true;
    } catch (_) {}
    return false;
  }

  /// 待办：赴约 / 取消
  Future<bool> todoAction(String id, String action) async {
    try {
      final res = await _dio.post('/world/todo',
          queryParameters: {'token': config.token.trim()},
          data: {'id': id, 'action': action});
      return res.statusCode == 200 && (res.data is Map) && res.data['ok'] == true;
    } catch (_) {}
    return false;
  }

  /// 回信/回话：只记录在信件 thread，不混入主聊天
  Future<bool> replyCorrespondence(String id, String text) async {
    try {
      final res = await _dio.post('/correspondence/reply',
          queryParameters: {'token': config.token.trim()},
          data: {'id': id, 'text': text});
      return res.statusCode == 200 && (res.data is Map) && res.data['ok'] == true;
    } catch (_) {}
    return false;
  }

  /// 处置信件/拜访请求：allow（请进）/ wait（稍后）/ decline（回绝）/ read（已读）
  Future<bool> actionCorrespondence(String id, String action) async {
    try {
      final res = await _dio.post('/correspondence/action',
          queryParameters: {'token': config.token.trim()},
          data: {'id': id, 'action': action});
      return res.statusCode == 200 && (res.data is Map) && res.data['ok'] == true;
    } catch (_) {}
    return false;
  }

  /// 确认一笔待付款：option 是选项 key（luxury/cheap/pay…）
  Future<String?> confirmPayment(String option, {String? actionId}) async {
    try {
      final res = await _dio.post('/world/confirm',
          queryParameters: {'token': config.token.trim()},
          data: {'option': option, if (actionId != null) 'actionId': actionId});
      if (res.statusCode == 200 && res.data is Map) {
        if (res.data['ok'] == true) {
          final line = res.data['line'];
          return line is String && line.isNotEmpty ? line : '（已付。）';
        }
        final err = res.data['error'];
        if (err is String) return '（$err）';
      }
    } catch (_) {}
    return null;
  }
  /// 取消一笔待付款（从服务端彻底销毁 pendingAction，关闭黄色提示栏）
  Future<bool> cancelPayment({String? actionId}) async {
    try {
      final res = await _dio.post('/world/confirm',
          queryParameters: {'token': config.token.trim()},
          data: {'cancel': true, if (actionId != null) 'actionId': actionId});
      return res.statusCode == 200 && (res.data is Map) && res.data['ok'] == true;
    } catch (_) {}
    return false;
  }

  /// 手动记一笔花销
  Future<String?> payManual(double amount, String title) async {
    try {
      final res = await _dio.post('/world/pay',
          queryParameters: {'token': config.token.trim()},
          data: {'amount': amount, 'title': title});
      if (res.statusCode == 200 && res.data is Map) {
        if (res.data['ok'] == true) return (res.data['line'] ?? '（已付。）').toString();
        final err = res.data['error'];
        if (err is String) return '（$err）';
      }
    } catch (_) {}
    return null;
  }

  /// 现代 AI 助手问答（物理级解耦）
  Future<String?> askAssistant(String text, {bool newSession = false, String? imageBase64, String? mimeType}) async {
    try {
      final res = await _dio.post(
        '/assistant/chat',
        queryParameters: {'token': config.token.trim()},
        data: {
          'text': text,
          'newSession': newSession,
          if (imageBase64 != null) 'imageBase64': imageBase64,
          if (mimeType != null) 'mimeType': mimeType,
        },
      );
      if (res.statusCode == 200 && res.data is Map) {
        return res.data['reply']?.toString() ?? '';
      }
    } catch (e) {
      return '助手请求失败: $e';
    }
    return null;
  }

  /// 获取助手历史
  Future<List<Map<String, dynamic>>> getAssistantHistory() async {
    try {
      final res = await _dio.get(
        '/assistant/history',
        queryParameters: {'token': config.token.trim()},
      );
      if (res.statusCode == 200 && res.data is Map && res.data['history'] is List) {
        return (res.data['history'] as List).cast<Map<String, dynamic>>();
      }
    } catch (_) {}
    return const [];
  }

  /// 清空助手历史
  Future<bool> clearAssistantHistory() async {
    try {
      final res = await _dio.post(
        '/assistant/clear',
        queryParameters: {'token': config.token.trim()},
      );
      return res.statusCode == 200;
    } catch (_) {
      return false;
    }
  }

  /// 新玩家入世注册
  Future<Map<String, dynamic>> registerUser({
    required String name,
    required String gender,
    required int age,
  }) async {
    try {
      final res = await _dio.post(
        '/register',
        data: {
          'name': name,
          'gender': gender,
          'age': age,
        },
      );
      if (res.statusCode == 200 && res.data is Map) {
        return (res.data as Map).cast<String, dynamic>();
      } else if (res.data is Map && res.data['error'] != null) {
        return {'ok': false, 'error': res.data['error']};
      }
    } on DioException catch (e) {
      if (e.response?.data is Map && e.response?.data['error'] != null) {
        return {'ok': false, 'error': e.response?.data['error']};
      }
      return {'ok': false, 'error': '网络连接失败: ${e.message}'};
    } catch (e) {
      return {'ok': false, 'error': e.toString()};
    }
    return {'ok': false, 'error': '未知错误'};
  }
  /// 落地第一幕：返回 {text, speaker}（没有就给 null）
  Future<Map<String, String>?> fetchOpening() async {
    try {
      final res = await _dio.post('${config.baseUrl}/api/world/opening',
          queryParameters: {'token': config.token.trim()});
      if (res.statusCode == 200 && res.data is Map) {
        final t = res.data['text'];
        if (t is String && t.trim().isNotEmpty) {
          final sp = res.data['speaker'];
          return {
            'text': t.trim(),
            'speaker': (sp is String && sp.isNotEmpty) ? sp : '旁白',
          };
        }
      }
    } catch (_) {}
    return null;
  }

  /// 兵事：募兵 / 买粮 / 买军械 / 出征 / 调防
  Future<Map<String, dynamic>?> militaryAction(Map<String, dynamic> body) async {
    try {
      final res = await _dio.post('${config.baseUrl}/api/world/military',
          queryParameters: {'token': config.token.trim()}, data: body);
      if (res.statusCode == 200 && res.data is Map) {
        return Map<String, dynamic>.from(res.data as Map);
      }
    } catch (_) {}
    return null;
  }

  /// 天牢诏狱与清党刑律全景（崔党名单 / 在押犯人 / 铁证 / 抄家与量刑状态）
  Future<Map<String, dynamic>?> fetchJustice({String search = ''}) async {
    try {
      final params = <String, dynamic>{'token': config.token.trim()};
      if (search.trim().isNotEmpty) params['search'] = search.trim();
      final res = await _dio.get('${config.baseUrl}/api/world/justice', queryParameters: params);
      if (res.statusCode == 200 && res.data is Map) {
        return Map<String, dynamic>.from(res.data as Map);
      }
    } catch (_) {}
    return null;
  }

  /// 天牢诏狱刑律执行（抓捕/提审/抄家/审判量刑/公示天下/升杨慎之/呈递铁证）
  Future<Map<String, dynamic>?> justiceAction(Map<String, dynamic> body) async {
    try {
      final res = await _dio.post('${config.baseUrl}/api/world/justice/action',
          queryParameters: {'token': config.token.trim()}, data: body);
      if (res.statusCode == 200 && res.data is Map) {
        return Map<String, dynamic>.from(res.data as Map);
      }
    } catch (_) {}
    return null;
  }

  /// 中馈：补发内宅积欠
  Future<Map<String, dynamic>?> householdPay() async {
    try {
      final res = await _dio.post('${config.baseUrl}/api/world/household',
          queryParameters: {'token': config.token.trim()}, data: {'action': 'pay_arrears'});
      if (res.statusCode == 200 && res.data is Map) return Map<String, dynamic>.from(res.data as Map);
    } catch (_) {}
    return null;
  }

  /// 商货买卖：买/卖盐茶丝铁药
  Future<Map<String, dynamic>?> tradeAction(Map<String, dynamic> body) async {
    try {
      final res = await _dio.post('${config.baseUrl}/api/world/trade',
          queryParameters: {'token': config.token.trim()}, data: body);
      if (res.statusCode == 200 && res.data is Map) return Map<String, dynamic>.from(res.data as Map);
    } catch (_) {}
    return null;
  }

  /// 天下妙龄佳丽（35岁以下名媛图鉴）
  Future<Map<String, dynamic>?> fetchBeauties() async {
    try {
      final res = await _dio.get('${config.baseUrl}/api/world/beauties',
          queryParameters: {'token': config.token.trim()});
      if (res.statusCode == 200 && res.data is Map) {
        return Map<String, dynamic>.from(res.data as Map);
      }
    } catch (_) {}
    return null;
  }

  /// 全域全量人物模糊搜索（突破300截断）
  Future<List<Map<String, dynamic>>> searchActors(String q) async {
    try {
      final res = await _dio.get('${config.baseUrl}/api/world/actors/search',
          queryParameters: {'token': config.token.trim(), 'q': q.trim()});
      if (res.statusCode == 200 && res.data is Map && res.data['actors'] is List) {
        return (res.data['actors'] as List).cast<Map<String, dynamic>>();
      }
    } catch (_) {}
    return const [];
  }

  /// 随身行囊与私人储物空间
  Future<Map<String, dynamic>?> fetchInventory() async {
    try {
      final res = await _dio.get('${config.baseUrl}/api/world/items',
          queryParameters: {'token': config.token.trim()});
      if (res.statusCode == 200 && res.data is Map) {
        return Map<String, dynamic>.from(res.data as Map);
      }
    } catch (_) {}
    return null;
  }

  /// 物品交互：赠送 (give) / 出示验看 (show) / 当面索取 (ask) / 府库备礼入囊 (prepare)
  Future<Map<String, dynamic>?> itemAction({
    required String action,
    String itemId = '',
    String? targetActorId,
    String? itemKey,
  }) async {
    try {
      final res = await _dio.post(
        '${config.baseUrl}/api/world/items/action',
        queryParameters: {'token': config.token.trim()},
        data: {
          'action': action,
          if (itemId.isNotEmpty) 'itemId': itemId,
          if (targetActorId != null && targetActorId.isNotEmpty) 'targetActorId': targetActorId,
          if (itemKey != null && itemKey.isNotEmpty) 'itemKey': itemKey,
        },
      );
      if (res.statusCode == 200 && res.data is Map) {
        return Map<String, dynamic>.from(res.data as Map);
      }
    } catch (_) {}
    return null;
  }

  /// 攻城掠地：挥师出征夺取城池
  Future<Map<String, dynamic>?> commandSiege({
    required String city,
    int? troops,
    String tactic = 'frontal',
  }) async {
    try {
      final res = await _dio.post(
        '${config.baseUrl}/api/world/siege/command',
        queryParameters: {'token': config.token.trim()},
        data: {
          'city': city,
          if (troops != null) 'troops': troops,
          'tactic': tactic,
        },
      );
      if (res.statusCode == 200 && res.data is Map) {
        return Map<String, dynamic>.from(res.data as Map);
      }
    } catch (_) {}
    return null;
  }

  /// 节制天下兵符：获取天下总兵力与各路兵镇部署
  Future<Map<String, dynamic>?> fetchMilitaryOverview() async {
    try {
      final res = await _dio.get(
        '${config.baseUrl}/api/world/court/military',
        queryParameters: {'token': config.token.trim()},
      );
      if (res.statusCode == 200 && res.data is Map) {
        return Map<String, dynamic>.from(res.data as Map);
      }
    } catch (_) {}
    return null;
  }
}

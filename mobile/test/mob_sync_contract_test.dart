import 'dart:convert';

import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:mobile/core/constants/order_status.dart';
import 'package:mobile/providers/order_provider.dart';

/// MOB-SYNC-01: hợp đồng mobile ↔ backend (orders.controller.ts, common/enums).
void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  setUp(() => FlutterSecureStorage.setMockInitialValues({}));

  http.Response myOrders() => http.Response(
      jsonEncode({'data': [], 'meta': {'page': 1, 'limit': 10, 'total': 0, 'totalPages': 1}}), 200);

  test('Account cancel dùng POST /orders/:id/cancel và gửi lý do (DELETE bỏ qua body)', () async {
    final requests = <http.Request>[];
    final client = MockClient((request) async {
      requests.add(request);
      if (request.url.path == '/api/orders/my-orders') return myOrders();
      expect(request.method, 'POST');
      expect(request.url.path, '/api/orders/order-1/cancel');
      expect(request.headers['Authorization'], 'Bearer access');
      expect(request.headers.containsKey('x-guest-order-token'), false);
      expect(jsonDecode(request.body), {'reason': 'Đổi ý'});
      // Nest trả 201 cho POST không có @HttpCode.
      return http.Response('{"data":{"_id":"order-1","orderStatus":"CANCELLED","items":[]}}', 201);
    });
    final provider = OrderProvider(client: client);
    expect(await provider.cancelOrder('order-1', 'access', reason: '  Đổi ý  '), true);
    expect(requests.where((r) => r.method == 'DELETE'), isEmpty);
    provider.dispose();
    client.close();
  });

  test('Account cancel không có lý do gửi body rỗng (hợp lệ với CancelOrderDto)', () async {
    final client = MockClient((request) async {
      if (request.url.path == '/api/orders/my-orders') return myOrders();
      expect(request.url.path, '/api/orders/order-2/cancel');
      expect(jsonDecode(request.body), <String, dynamic>{});
      return http.Response('{"data":{"_id":"order-2","items":[]}}', 201);
    });
    final provider = OrderProvider(client: client);
    expect(await provider.cancelOrder('order-2', 'access', reason: '   '), true);
    provider.dispose();
    client.close();
  });

  test('Account cancel bị backend từ chối -> false', () async {
    var called = false;
    final client = MockClient((request) async {
      called = true;
      expect(request.url.path, '/api/orders/order-3/cancel');
      return http.Response.bytes(
          utf8.encode('{"message":"Chỉ hủy được đơn chờ xác nhận"}'), 400,
          headers: {'content-type': 'application/json; charset=utf-8'});
    });
    final provider = OrderProvider(client: client);
    expect(await provider.cancelOrder('order-3', 'access', reason: 'x'), false);
    expect(called, true);
    provider.dispose();
    client.close();
  });

  test('Guest cancel vẫn dùng DELETE /orders/guest/:id, không gửi body', () async {
    FlutterSecureStorage.setMockInitialValues({'guest_order_token_guest-9': 'cap-9'});
    final requests = <http.Request>[];
    final client = MockClient((request) async {
      requests.add(request);
      if (request.method == 'DELETE') {
        expect(request.url.path, '/api/orders/guest/guest-9');
        expect(request.headers['x-guest-order-token'], 'cap-9');
        expect(request.headers.containsKey('Authorization'), false);
        expect(request.body, isEmpty);
        return http.Response('{"data":{"_id":"guest-9","items":[]}}', 200);
      }
      return http.Response('{"data":{"_id":"guest-9","items":[]}}', 200);
    });
    final provider = OrderProvider(client: client);
    expect(await provider.cancelOrder('guest-9', null, reason: 'Đổi ý'), true);
    expect(requests.where((r) => r.method == 'DELETE'), hasLength(1));
    provider.dispose();
    client.close();
  });

  test('Mọi RefundStatus của backend đều có nhãn (gồm PARTIAL)', () {
    const backendRefundStatus = [
      'NONE', 'REQUESTED', 'PROCESSING', 'PARTIAL', 'REFUNDED', 'FAILED', 'MANUAL_REQUIRED',
    ];
    for (final s in backendRefundStatus) {
      expect(OrderStatusMeta.refundMeta(s), isNotNull, reason: s);
    }
    expect(OrderStatusMeta.refundLabel('PARTIAL'), 'Đã hoàn tiền một phần');
  });
}

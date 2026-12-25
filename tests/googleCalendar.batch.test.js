import { afterEach, describe, expect, mock, test } from "bun:test";

mock.module("../src/services/googleAuth", () => ({
  getGoogleAccessToken: () => "test-google-access-token",
}));

mock.module("../src/utils/capacitorBridge", () => ({
  isNativeAndroid: () => false,
  nativeGoogleCalendarRequest: async () => null,
}));

const { syncRemindersBatch } = await import("../src/services/googleCalendar");

const originalFetch = globalThis.fetch;

function reminder(id, title) {
  return {
    id,
    orderId: `order-${id}`,
    orderCode: id,
    customerName: "Khách kiểm thử",
    phone: "0900000000",
    productName: "Máy kiểm thử",
    type: "delivery",
    targetDateIso: "2027-01-15",
    targetDateDisplay: "15/01/2027",
    title,
    description: "Sự kiện kiểm thử",
    location: "TP. Hồ Chí Minh",
    syncStatus: "pending",
  };
}

function successfulResponse(id) {
  return new Response(JSON.stringify({
    id,
    htmlLink: `https://calendar.google.com/calendar/event?eid=${id}`,
  }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe("Google Calendar batch sync progress", () => {
  test("emits one progress update after each successful event", async () => {
    let requestCount = 0;
    globalThis.fetch = async () => successfulResponse(`event-${++requestCount}`);

    const targets = [
      reminder("delivery-1", "Giao máy đơn 1"),
      reminder("delivery-2", "Giao máy đơn 2"),
    ];
    const progress = [];

    const result = await syncRemindersBatch(targets, targets, {
      onProgress: (value) => progress.push(value),
    });

    expect(result.syncedCount).toBe(2);
    expect(progress).toEqual([
      { completed: 1, total: 2, currentTitle: "Giao máy đơn 1" },
      { completed: 2, total: 2, currentTitle: "Giao máy đơn 2" },
    ]);
  });

  test("emits progress and stops when Google authorization is rejected", async () => {
    globalThis.fetch = async () => new Response(
      JSON.stringify({ error: { message: "unauthorized" } }),
      { status: 401, headers: { "Content-Type": "application/json" } },
    );

    const targets = [
      reminder("delivery-auth-1", "Giao máy cần quyền"),
      reminder("delivery-auth-2", "Giao máy chưa được gửi"),
    ];
    const progress = [];

    const result = await syncRemindersBatch(targets, targets, {
      onProgress: (value) => progress.push(value),
    });

    expect(result.authRequired).toBe(true);
    expect(progress).toEqual([
      { completed: 1, total: 2, currentTitle: "Giao máy cần quyền" },
    ]);
  });

  test("continues the batch after a non-authorization event error", async () => {
    let requestCount = 0;
    globalThis.fetch = async () => {
      requestCount += 1;
      return requestCount === 1
        ? new Response("temporary failure", { status: 503 })
        : successfulResponse("event-after-error");
    };

    const targets = [
      reminder("delivery-error-1", "Giao máy lỗi tạm thời"),
      reminder("delivery-error-2", "Giao máy tiếp theo"),
    ];
    const progress = [];

    const result = await syncRemindersBatch(targets, targets, {
      onProgress: (value) => progress.push(value),
    });

    expect(result.syncedCount).toBe(1);
    expect(result.errorMessage).toBeTruthy();
    expect(progress.map((value) => value.completed)).toEqual([1, 2]);
  });
});

import { afterAll, afterEach, describe, expect, mock, test } from "bun:test";

mock.module("../src/services/googleAuth", () => ({
  getGoogleAccessToken: () => "test-google-access-token",
}));

mock.module("../src/utils/capacitorBridge", () => ({
  isNativeAndroid: () => false,
  nativeGoogleCalendarRequest: async () => null,
}));

const {
  syncRemindersBatch,
  saveCalendarReminders,
  loadCalendarReminders,
  CALENDAR_REMINDERS_STORAGE_KEY,
} = await import("../src/services/googleCalendar");

const originalFetch = globalThis.fetch;
const originalLocalStorageDescriptor = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
const localStorageValues = new Map();

Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    getItem(key) {
      return localStorageValues.has(String(key)) ? localStorageValues.get(String(key)) : null;
    },
    setItem(key, value) {
      localStorageValues.set(String(key), String(value));
    },
    removeItem(key) {
      localStorageValues.delete(String(key));
    },
    clear() {
      localStorageValues.clear();
    },
  },
});

afterAll(() => {
  if (originalLocalStorageDescriptor) {
    Object.defineProperty(globalThis, "localStorage", originalLocalStorageDescriptor);
  } else {
    delete globalThis.localStorage;
  }
});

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
  localStorage.removeItem(CALENDAR_REMINDERS_STORAGE_KEY);
});

describe("Google Calendar batch sync progress", () => {
  test("emits one progress update after each successful event", async () => {
    let requestCount = 0;
    globalThis.fetch = async () => successfulResponse(`event-${++requestCount}`);

    const targets = [
      reminder("delivery-1", "Giao máy đơn 1"),
      reminder("delivery-2", "Giao máy đơn 2"),
    ];
    saveCalendarReminders(targets);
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
    saveCalendarReminders(targets);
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
    saveCalendarReminders(targets);
    const progress = [];

    const result = await syncRemindersBatch(targets, targets, {
      onProgress: (value) => progress.push(value),
    });

    expect(result.syncedCount).toBe(1);
    expect(result.errorMessage).toBeTruthy();
    expect(progress.map((value) => value.completed)).toEqual([1, 2]);
  });

  test("serializes overlapping batches and prevents duplicate Calendar event creation", async () => {
    const target = reminder("delivery-shared", "Giao máy dùng chung");
    saveCalendarReminders([target]);

    let requestCount = 0;
    let notifyRequestStarted;
    const requestStarted = new Promise((resolve) => {
      notifyRequestStarted = resolve;
    });
    let releaseRequest;
    const responseGate = new Promise((resolve) => {
      releaseRequest = resolve;
    });
    globalThis.fetch = async () => {
      requestCount += 1;
      notifyRequestStarted();
      await responseGate;
      return successfulResponse("event-shared");
    };

    const first = syncRemindersBatch([target], [target]);
    await requestStarted;
    const queuedProgress = [];
    const second = syncRemindersBatch([target], [target], {
      onProgress: (value) => queuedProgress.push(value),
    });

    expect(requestCount).toBe(1);
    expect(queuedProgress[0]?.completed).toBe(0);
    releaseRequest();

    const [firstResult, secondResult] = await Promise.all([first, second]);
    expect(firstResult.syncedCount).toBe(1);
    expect(secondResult.syncedCount).toBe(0);
    expect(requestCount).toBe(1);
    expect(secondResult.updatedAll.find((item) => item.id === target.id)?.syncStatus).toBe("synced");
  });

  test("does not resurrect a reminder deleted while its batch is queued", async () => {
    const blocker = reminder("delivery-queue-blocker", "Giao máy đang chạy");
    const deleted = reminder("delivery-queue-deleted", "Lịch vừa bị xóa");
    saveCalendarReminders([blocker, deleted]);

    let requestCount = 0;
    let notifyRequestStarted;
    const requestStarted = new Promise((resolve) => {
      notifyRequestStarted = resolve;
    });
    let releaseRequest;
    const responseGate = new Promise((resolve) => {
      releaseRequest = resolve;
    });
    globalThis.fetch = async () => {
      requestCount += 1;
      notifyRequestStarted();
      await responseGate;
      return successfulResponse("event-blocker");
    };

    const first = syncRemindersBatch([blocker], [blocker, deleted]);
    await requestStarted;
    const second = syncRemindersBatch([deleted], [blocker, deleted]);

    // The user deletes the queued order before its request reaches Google.
    saveCalendarReminders([blocker]);
    releaseRequest();

    const [firstResult, secondResult] = await Promise.all([first, second]);
    expect(firstResult.updatedAll.map((item) => item.id)).toEqual([blocker.id]);
    expect(secondResult.updatedAll.map((item) => item.id)).toEqual([blocker.id]);
    expect(secondResult.syncedCount).toBe(0);
    expect(requestCount).toBe(1);
    expect(loadCalendarReminders().map((item) => item.id)).toEqual([blocker.id]);
  });

  test("preserves order edits made while Calendar network request is in flight", async () => {
    const original = reminder("delivery-edited-in-flight", "Giao máy thông tin cũ");
    saveCalendarReminders([original]);

    let notifyRequestStarted;
    const requestStarted = new Promise((resolve) => {
      notifyRequestStarted = resolve;
    });
    let releaseRequest;
    const responseGate = new Promise((resolve) => {
      releaseRequest = resolve;
    });
    globalThis.fetch = async () => {
      notifyRequestStarted();
      await responseGate;
      return successfulResponse("event-created-from-old-snapshot");
    };

    const pending = syncRemindersBatch([original], [original]);
    await requestStarted;

    const edited = {
      ...original,
      targetDateIso: "2027-01-20",
      targetDateDisplay: "20/01/2027",
      title: "Giao máy đã cập nhật",
      description: "Thông tin đơn hàng mới",
      updatedAt: new Date(Date.now() + 1000).toISOString(),
    };
    saveCalendarReminders([edited]);
    releaseRequest();

    const result = await pending;
    const latest = result.updatedAll.find((item) => item.id === original.id);
    expect(latest?.targetDateIso).toBe("2027-01-20");
    expect(latest?.title).toBe("Giao máy đã cập nhật");
    expect(latest?.syncStatus).toBe("pending");
    expect(latest?.googleEventId).toBe("event-created-from-old-snapshot");
    expect(result.needsConfirmReminders.some((item) => item.id === original.id)).toBe(true);
    expect(loadCalendarReminders().find((item) => item.id === original.id)?.title).toBe("Giao máy đã cập nhật");
  });

});

package com.viluong.ai.business;

import androidx.annotation.NonNull;
import org.json.JSONArray;
import org.json.JSONObject;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.HashMap;
import java.util.Iterator;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.Locale;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Room-only sales CRUD. Each mutation republishes the three canonical vl_* snapshots. */
public final class NativeSalesRepository {
    private static final ExecutorService SHARED_ROOM_EXECUTOR = Executors.newSingleThreadExecutor(runnable -> {
        Thread thread = new Thread(runnable, "vl-native-room-io");
        thread.setDaemon(true);
        return thread;
    });

    /** Shared serial queue for every Native Room read/write path. */
    public static ExecutorService sharedExecutor() {
        return SHARED_ROOM_EXECUTOR;
    }

    private final NativeBusinessDatabase db;
    private final NativeMigrationDao dao;

    public NativeSalesRepository(@NonNull NativeBusinessDatabase database) {
        db = database;
        dao = database.migrationDao();
    }

    public List<JSONObject> orders(String uid) throws Exception { return read(uid, "orders"); }
    public List<JSONObject> customers(String uid) throws Exception { return read(uid, "customers"); }
    public List<JSONObject> inventory(String uid) throws Exception { return read(uid, "inventory"); }

    /** Recomputes debt per customer from linked orders instead of trusting cached profile totals. */
    public synchronized List<JSONObject> customersWithDebt(String uid) throws Exception {
        List<JSONObject> customerRows = customers(uid);
        List<JSONObject> orderRows = orders(uid);
        List<JSONObject> result = new ArrayList<>();
        for (JSONObject customer : customerRows) {
            double debt = 0.0;
            for (JSONObject order : orderRows) {
                if (sameCustomer(order, customer, customerRows)) {
                    debt += Math.max(0.0, order.optDouble("remainingAmount", 0.0));
                }
            }
            if (debt > 0.0) {
                JSONObject snapshot = new JSONObject(customer.toString());
                snapshot.put("totalDebt", debt);
                result.add(snapshot);
            }
        }
        return result;
    }

    /**
     * Returns only orders linked to one resolved customer, using the same
     * authoritative-ID / unique-phone / unique-name rules used by CRUD.
     */
    public synchronized List<JSONObject> ordersForCustomer(String uid, String customerId) throws Exception {
        List<JSONObject> result = new ArrayList<>();
        String cleanId = customerId == null ? "" : customerId.trim();
        if (uid == null || uid.trim().isEmpty() || cleanId.isEmpty()) return result;
        List<JSONObject> allCustomers = customers(uid);
        JSONObject customer = find(allCustomers, cleanId);
        if (customer == null) return result;
        for (JSONObject order : orders(uid)) {
            if (sameCustomer(order, customer, allCustomers)) {
                result.add(new JSONObject(order.toString()));
            }
        }
        return result;
    }

    private List<JSONObject> read(String uid, String type) throws Exception {
        List<JSONObject> out = new ArrayList<>();
        if ("orders".equals(type)) {
            for (NativeOrderEntity row : dao.getOrders(uid)) {
                JSONObject value = payload(row.payloadIv, row.payloadCiphertext, row.payloadJson);
                ensureVersionBaseline(value);
                out.add(value);
            }
        } else if ("customers".equals(type)) {
            for (NativeCustomerEntity row : dao.getCustomers(uid)) {
                JSONObject value = payload(row.payloadIv, row.payloadCiphertext, row.payloadJson);
                ensureVersionBaseline(value);
                out.add(value);
            }
        } else {
            for (NativeInventoryEntity row : dao.getInventory(uid)) {
                JSONObject value = payload(row.payloadIv, row.payloadCiphertext, row.payloadJson);
                ensureVersionBaseline(value);
                out.add(value);
            }
        }
        return out;
    }

    /**
     * Legacy Room rows are exposed as revision 1 until their first Native write.
     * The first edit is then committed as revision 2, so another device that
     * still holds the legacy revision cannot overwrite it silently.
     */
    private void ensureVersionBaseline(JSONObject value) throws Exception {
        if (!value.has("version")) value.put("version", 1L);
        if (!value.has("baseVersion")) value.put("baseVersion", value.optLong("version", 1L));
    }

    private JSONObject payload(String iv, String cipher, String legacy) throws Exception {
        String json = iv == null || iv.isEmpty() ? (legacy == null || legacy.isEmpty() ? "{}" : legacy) : NativePayloadCipher.decrypt(iv, cipher);
        return new JSONObject(json);
    }

    public synchronized void saveOrder(String uid, JSONObject order) throws Exception {
        String id = required(order, "id");
        String customerName = order.optString("customerName", "").trim();
        String phone = order.optString("phone", "").trim();
        String productName = order.optString("productName", "").trim();
        int requestedQuantity = order.optInt("quantity", 1);
        if (customerName.isEmpty() || productName.isEmpty()) {
            throw new IllegalArgumentException("Đơn hàng cần có tên khách hàng và tên máy.");
        }
        if (!NativeCustomerPhoneMatcher.isValidVietnameseNumber(phone)) {
            throw new IllegalArgumentException("Số điện thoại trong đơn hàng chưa hợp lệ.");
        }
        if (requestedQuantity < 1 || requestedQuantity > 999999) {
            throw new IllegalArgumentException("Số lượng đơn hàng phải từ 1 đến 999999.");
        }
        List<JSONObject> orders = orders(uid);
        List<JSONObject> customers = customers(uid);
        List<JSONObject> inventory = inventory(uid);
        JSONObject previous = find(orders, id);
        String linkedCustomerId = order.optString("customerId", "").trim();
        if (!linkedCustomerId.isEmpty()) {
            JSONObject linkedCustomer = find(customers, linkedCustomerId);
            String nextPhone = order.optString("phone", "").trim();
            boolean stillSameCustomer = linkedCustomer != null && (
                hasRealCustomerPhone(nextPhone)
                    ? matchesCustomerPhone(linkedCustomer, nextPhone)
                    : NativeCustomerPhoneMatcher.matchesName(
                            linkedCustomer.optString("name", ""),
                            order.optString("customerName", "")
                        )
            );
            if (!stillSameCustomer) order.remove("customerId");
        }
        String previousInventoryId = previous == null ? "" : previous.optString("inventoryId", "").trim();
        boolean hasPreviousStockFlag = previous != null && previous.has("stockDeducted");
        // A missing flag on an ID-linked row means it was already deducted. A
        // pre-ID legacy React row also deducted one unit by exact, unique name.
        boolean previousStockDeducted = previous != null
            && previous.optBoolean("stockDeducted", !previousInventoryId.isEmpty());
        String oldInventoryId = previousStockDeducted ? previousInventoryId : "";
        int oldQuantity = previousStockDeducted
            ? Math.max(1, previous.optInt("quantity", 1))
            : 0;
        if (previous != null && previousInventoryId.isEmpty()
            && (!hasPreviousStockFlag || previousStockDeducted)) {
            JSONObject inferredPreviousInventory = findInventoryForOrder(previous, inventory);
            if (inferredPreviousInventory != null) {
                oldInventoryId = inferredPreviousInventory.optString("id", "").trim();
                oldQuantity = hasPreviousStockFlag
                    ? Math.max(1, previous.optInt("quantity", 1))
                    : 1;
            }
        }
        String inventoryId = order.optString("inventoryId", "").trim();
        // Preserve the inferred legacy link for an unchanged product so the old
        // deduction is returned and the edited quantity is applied exactly once.
        if (inventoryId.isEmpty() && previous != null && !oldInventoryId.isEmpty()
            && NativeInventoryNameMatcher.matches(
                previous.optString("productName", ""),
                order.optString("productName", "")
            )) {
            inventoryId = oldInventoryId;
        }
        // Persist an ID inferred from a unique legacy name. Later edits, renames,
        // and deletes can then use the stable inventory ID instead of name matching.
        if (!inventoryId.isEmpty()) order.put("inventoryId", inventoryId);
        int quantity = Math.max(1, order.optInt("quantity", 1));
        adjustStock(inventory, oldInventoryId, oldQuantity);
        adjustStock(inventory, inventoryId, -quantity);
        order.put("stockDeducted", !inventoryId.isEmpty());
        NativePaymentLedger.recalculateRemaining(order);
        replace(orders, order);
        if (previous != null) recalculateCustomer(customers, orders, previous, false);
        recalculateCustomer(customers, orders, order, true);
        persist(uid, orders, customers, inventory);
    }

    /** Record a separate receipt against the remaining order balance. */
    public synchronized JSONObject recordPayment(String uid, String orderId, JSONObject receipt) throws Exception {
        if (uid == null || uid.trim().isEmpty()) throw new IllegalArgumentException("Thiếu UID tài khoản.");
        if (orderId == null || orderId.trim().isEmpty()) throw new IllegalArgumentException("Thiếu mã đơn hàng.");
        if (receipt == null) throw new IllegalArgumentException("Thiếu thông tin khoản thu.");
        List<JSONObject> orders = orders(uid);
        List<JSONObject> customers = customers(uid);
        List<JSONObject> inventory = inventory(uid);
        JSONObject order = find(orders, orderId.trim());
        if (order == null) throw new IllegalStateException("Không tìm thấy đơn hàng cần thu tiền.");
        NativePaymentLedger.apply(order, receipt);
        recalculateCustomer(customers, orders, order, false);
        persist(uid, orders, customers, inventory);
        return new JSONObject(order.toString());
    }

    public synchronized void deleteOrder(String uid, String id, long expectedVersion) throws Exception {
        assertExpectedDeleteVersion(uid, "orders", id, expectedVersion);
        deleteOrder(uid, id);
    }

    public synchronized void deleteOrder(String uid, String id) throws Exception {
        List<JSONObject> orders = orders(uid);
        List<JSONObject> customers = customers(uid);
        List<JSONObject> inventory = inventory(uid);
        JSONObject old = find(orders, id);
        if (old == null) return;
        String oldInventoryId = old.optString("inventoryId", "").trim();
        boolean hasStockFlag = old.has("stockDeducted");
        boolean stockWasDeducted = old.optBoolean("stockDeducted", !oldInventoryId.isEmpty());
        int restoreQuantity = stockWasDeducted
            ? Math.max(1, old.optInt("quantity", 1))
            : 0;
        if (oldInventoryId.isEmpty() && (!hasStockFlag || stockWasDeducted)) {
            JSONObject inferredInventory = findInventoryForOrder(old, inventory);
            if (inferredInventory != null) {
                oldInventoryId = inferredInventory.optString("id", "").trim();
                restoreQuantity = hasStockFlag
                    ? Math.max(1, old.optInt("quantity", 1))
                    : 1;
            }
        }
        if (restoreQuantity > 0 && !oldInventoryId.isEmpty()) {
            adjustStock(inventory, oldInventoryId, restoreQuantity);
        }
        remove(orders, id);
        recalculateCustomer(customers, orders, old, false);
        persist(uid, orders, customers, inventory);
    }

    public synchronized void saveCustomer(String uid, JSONObject customer) throws Exception {
        String id = required(customer, "id");
        String customerName = customer.optString("name", "").trim();
        if (customerName.isEmpty()) throw new IllegalArgumentException("Thiếu tên khách hàng.");
        String newPhone = customer.optString("phone", "").trim();
        if (newPhone.isEmpty() || !NativeCustomerPhoneMatcher.isValidVietnameseNumber(newPhone)) {
            throw new IllegalArgumentException("Số điện thoại khách hàng chưa hợp lệ.");
        }
        List<JSONObject> customers = customers(uid);
        List<JSONObject> orders = orders(uid);
        JSONObject saved = find(customers, id);

        // A customer edited by ID must keep that same row even when their phone changes.
        // Reject a phone already owned by another customer, including a historical alias.
        for (JSONObject other : customers) {
            if (other == saved) continue;
            // 0900000000 is the app's no-phone placeholder, not a customer identity.
            // Multiple placeholder profiles must remain possible; only real phone
            // numbers participate in the duplicate-phone constraint.
            if (hasRealCustomerPhone(newPhone) && matchesCustomerPhone(other, newPhone)) {
                throw new IllegalStateException("Số điện thoại này đã thuộc về khách hàng khác.");
            }
        }

        if (saved == null) {
            saved = new JSONObject(customer.toString());
            saved.put("totalSpent", 0);
            saved.put("totalDebt", 0);
            saved.put("orderCount", 0);
            customers.add(saved);
        } else {
            String previousPhone = saved.optString("phone", "").trim();
            copyNonAggregate(customer, saved);
            if (!previousPhone.isEmpty() && !previousPhone.equals(newPhone)) {
                addCustomerPhoneAlias(saved, previousPhone);
            }
        }

        recalculateCustomer(customers, orders, saved, false);
        persist(uid, orders, customers, inventory(uid));
    }

    public synchronized void deleteCustomer(String uid, String id, long expectedVersion) throws Exception {
        assertExpectedDeleteVersion(uid, "customers", id, expectedVersion);
        deleteCustomer(uid, id);
    }

    public synchronized void deleteCustomer(String uid, String id) throws Exception {
        List<JSONObject> customers = customers(uid);
        List<JSONObject> orders = orders(uid);
        JSONObject customer = find(customers, id);
        if (customer == null) return;
        for (JSONObject order : orders) {
            String orderCustomerId = order.optString("customerId", "").trim();
            JSONObject explicitCustomer = orderCustomerId.isEmpty() ? null : find(customers, orderCustomerId);
            if (explicitCustomer != null) {
                if (id.equals(orderCustomerId)) {
                    throw new IllegalStateException("Khách hàng đang có đơn hàng; không thể xóa để tránh mất liên kết lịch sử.");
                }
                // A resolvable stable customer ID is authoritative even when legacy
                // phone numbers happen to be shared by another profile.
                continue;
            }
            String orderName = order.optString("customerName", "").trim();
            boolean legacyContactLink = hasRealCustomerPhone(order.optString("phone", ""))
                ? matchesCustomerPhone(customer, order.optString("phone", ""))
                : !orderName.isEmpty()
                    && NativeCustomerPhoneMatcher.matchesName(orderName, customer.optString("name", ""));
            if (legacyContactLink) {
                throw new IllegalStateException("Khách hàng đang có đơn hàng hoặc đơn cũ trùng tên chưa xác định được hồ sơ; không thể xóa để tránh mất liên kết lịch sử.");
            }
        }
        remove(customers, id);
        persist(uid, orders, customers, inventory(uid));
    }

    public synchronized void saveInventory(String uid, JSONObject item) throws Exception {
        required(item, "id");
        String name = item.optString("name", "").trim();
        double price = item.optDouble("price", Double.NaN);
        double stock = item.optDouble("stock", Double.NaN);
        if (name.isEmpty()) throw new IllegalArgumentException("Thiếu tên sản phẩm trong kho.");
        if (!Double.isFinite(price) || price < 0.0) throw new IllegalArgumentException("Giá sản phẩm không hợp lệ.");
        if (!Double.isFinite(stock) || stock < 0.0 || stock > 999999.0) {
            throw new IllegalArgumentException("Số lượng tồn kho phải từ 0 đến 999999.");
        }
        List<JSONObject> inventory = inventory(uid);
        replace(inventory, item);
        persist(uid, orders(uid), customers(uid), inventory);
    }

    public synchronized void deleteInventory(String uid, String id, long expectedVersion) throws Exception {
        assertExpectedDeleteVersion(uid, "inventory", id, expectedVersion);
        deleteInventory(uid, id);
    }

    public synchronized void deleteInventory(String uid, String id) throws Exception {
        List<JSONObject> orders = orders(uid);
        List<JSONObject> inventory = inventory(uid);
        JSONObject target = find(inventory, id);
        if (target == null) return;
        String targetName = target.optString("name", "").trim();
        for (JSONObject order : orders) {
            String linkedInventoryId = order.optString("inventoryId", "").trim();
            boolean linkedByLegacyName = linkedInventoryId.isEmpty()
                && NativeInventoryNameMatcher.matches(
                    targetName,
                    order.optString("productName", "")
                );
            if (id.equals(linkedInventoryId) || linkedByLegacyName) {
                throw new IllegalStateException("Máy đã được gắn với đơn hàng; không thể xóa để bảo toàn lịch sử.");
            }
        }
        remove(inventory, id);
        persist(uid, orders, customers(uid), inventory);
    }

    private JSONObject findInventoryForOrder(JSONObject order, List<JSONObject> inventory) {
        if (order == null) return null;
        String inventoryId = order.optString("inventoryId", "").trim();
        if (!inventoryId.isEmpty()) return find(inventory, inventoryId);

        List<String> names = new ArrayList<>();
        for (JSONObject item : inventory) names.add(item.optString("name", ""));
        int matchIndex = NativeInventoryNameMatcher.findUniqueMatch(
            order.optString("productName", ""),
            names
        );
        return matchIndex >= 0 ? inventory.get(matchIndex) : null;
    }

    private void adjustStock(List<JSONObject> inventory, String id, int delta) {
        if (id == null || id.isEmpty() || delta == 0) return;
        JSONObject item = find(inventory, id);
        if (item == null) throw new IllegalStateException("Không tìm thấy máy đã chọn trong kho.");
        double stock = NativeInventoryNameMatcher.applyStockDelta(item.optDouble("stock", 0), delta);
        try {
            item.put("stock", stock);
        } catch (Exception error) {
            throw new IllegalStateException("Không thể lưu số lượng tồn kho.", error);
        }
    }

    private void recalculateCustomer(List<JSONObject> customers, List<JSONObject> orders,
                                     JSONObject reference, boolean allowCreateForLiveOrder) throws Exception {
        String phone = reference.optString("phone", "").trim();
        String name = reference.optString("customerName", reference.optString("name", "")).trim();
        // Order snapshots contain customerName; only an explicit customer profile
        // object is allowed to replace the customer's current contact details.
        boolean customerProfileReference = reference.has("name") && !reference.has("orderCode");
        JSONObject customer = null;
        String referenceCustomerId = reference.optString("customerId", "").trim();
        if (customerProfileReference && referenceCustomerId.isEmpty()) {
            referenceCustomerId = reference.optString("id", "").trim();
        }
        boolean hasRealPhone = hasRealCustomerPhone(phone);
        boolean referenceCustomerIdResolves = !referenceCustomerId.isEmpty()
            && find(customers, referenceCustomerId) != null;
        boolean allowContactFallback = NativeCustomerPhoneMatcher.mayFallbackToLegacyCustomerIdentity(
            referenceCustomerId, referenceCustomerIdResolves
        );
        for (JSONObject item : customers) {
            boolean idMatch = !referenceCustomerId.isEmpty()
                && referenceCustomerId.equals(item.optString("id", "").trim());
            boolean phoneMatch = allowContactFallback && hasRealPhone
                && matchesCustomerPhone(item, phone)
                && countCustomersByPhone(customers, phone) == 1;
            boolean nameMatch = allowContactFallback && !hasRealPhone
                && NativeCustomerPhoneMatcher.matchesName(name, item.optString("name", ""))
                && countCustomersByName(customers, name) == 1;
            if (idMatch || phoneMatch || nameMatch) { customer = item; break; }
        }
        if (customer == null) {
            int matchingPhoneCount = hasRealPhone ? countCustomersByPhone(customers, phone) : 0;
            int matchingNameCount = name.isEmpty() ? 0 : countCustomersByName(customers, name);
            if (!NativeCustomerPhoneMatcher.canCreateUnmatchedCustomer(
                hasRealPhone, matchingPhoneCount, matchingNameCount
            )) {
                // Do not manufacture a new profile when this order could belong
                // to one of several existing customers with the same identity.
                return;
            }
            // A deleted legacy order must not recreate an unidentifiable customer.
            // It is safe to create a new profile only for an order still in the list,
            // and then attach that exact order to the new stable customer ID.
            String referenceOrderId = customerProfileReference ? "" : reference.optString("id", "").trim();
            JSONObject liveReferenceOrder = referenceOrderId.isEmpty() ? null : find(orders, referenceOrderId);
            if (!customerProfileReference
                && (!allowCreateForLiveOrder || liveReferenceOrder == null)) return;

            customer = new JSONObject();
            String requestedCustomerId = referenceCustomerId;
            String stableId = requestedCustomerId.isEmpty()
                ? "cus-" + UUID.randomUUID()
                : requestedCustomerId;
            customer.put("id", stableId);
            customer.put("name", name);
            customer.put("phone", phone);
            customer.put("address", reference.optString("address", ""));
            customer.put("lastProduct", "");
            customer.put("lastOrderCode", "");
            customer.put("lastOrderDate", "");
            customers.add(customer);
            if (liveReferenceOrder != null) liveReferenceOrder.put("customerId", stableId);
        }
        String stableCustomerId = customer.optString("id", "").trim();
        if (!stableCustomerId.isEmpty()) {
            for (JSONObject order : orders) {
                if (sameCustomer(order, customer, customers)) {
                    order.put("customerId", stableCustomerId);
                }
            }
        }
        double spent = 0, debt = 0;
        int count = 0;
        JSONObject latest = null;
        for (JSONObject order : orders) {
            if (!sameCustomer(order, customer, customers)) continue;
            spent += order.optDouble("totalPrice", 0);
            debt += Math.max(0, order.optDouble("remainingAmount", 0));
            count++;
            if (latest == null || order.optString("createdAt", "").compareTo(latest.optString("createdAt", "")) > 0) latest = order;
        }
        if (customerProfileReference) {
            String profileName = reference.optString("name", "").trim();
            String profilePhone = reference.optString("phone", "").trim();
            String profileAddress = reference.optString("address", "").trim();
            if (!profileName.isEmpty()) customer.put("name", profileName);
            if (!profilePhone.isEmpty()) customer.put("phone", profilePhone);
            if (!profileAddress.isEmpty()) customer.put("address", profileAddress);
        }
        customer.put("totalSpent", spent);
        customer.put("totalDebt", debt);
        customer.put("orderCount", count);
        if (latest != null) {
            customer.put("lastProduct", latest.optString("productName", ""));
            customer.put("lastOrderCode", latest.optString("orderCode", ""));
            customer.put("lastOrderDate", latest.optString("createdAt", ""));
        } else {
            // These fields are derived from orders; do not leave details from a deleted last order.
            customer.put("lastProduct", "");
            customer.put("lastOrderCode", "");
            customer.put("lastOrderDate", "");
        }
    }

    private boolean sameCustomer(JSONObject order, JSONObject customer,
                                 List<JSONObject> customers) {
        String orderCustomerId = order.optString("customerId", "").trim();
        String customerId = customer.optString("id", "").trim();
        if (!orderCustomerId.isEmpty()) {
            if (!customerId.isEmpty() && orderCustomerId.equals(customerId)) return true;
            boolean referencedIdResolves = find(customers, orderCustomerId) != null;
            if (!NativeCustomerPhoneMatcher.mayFallbackToLegacyCustomerIdentity(
                orderCustomerId, referencedIdResolves
            )) return false;
        }
        String orderPhone = order.optString("phone", "").trim();
        if (hasRealCustomerPhone(orderPhone)) {
            return matchesCustomerPhone(customer, orderPhone)
                && countCustomersByPhone(customers, orderPhone) == 1;
        }
        String name = order.optString("customerName", "").trim();
        return !name.isEmpty()
            && NativeCustomerPhoneMatcher.matchesName(name, customer.optString("name", ""))
            && countCustomersByName(customers, name) == 1;
    }

    private boolean hasRealCustomerPhone(String phone) {
        return NativeCustomerPhoneMatcher.isRealVietnameseNumber(phone);
    }

    private int countCustomersByPhone(List<JSONObject> customers, String phone) {
        if (!hasRealCustomerPhone(phone)) return 0;
        int count = 0;
        for (JSONObject customer : customers) {
            if (matchesCustomerPhone(customer, phone)) count++;
        }
        return count;
    }

    private int countCustomersByName(List<JSONObject> customers, String name) {
        if (name == null || name.trim().isEmpty()) return 0;
        int count = 0;
        for (JSONObject customer : customers) {
            if (NativeCustomerPhoneMatcher.matchesName(name, customer.optString("name", ""))) count++;
        }
        return count;
    }

    private boolean matchesCustomerPhone(JSONObject customer, String phone) {
        if (customer == null || phone == null || phone.trim().isEmpty()) return false;
        if (NativeCustomerPhoneMatcher.matches(phone, customer.optString("phone", ""))) return true;
        JSONArray aliases = customer.optJSONArray("phoneAliases");
        if (aliases == null) return false;
        for (int i = 0; i < aliases.length(); i++) {
            if (NativeCustomerPhoneMatcher.matches(phone, aliases.optString(i, ""))) return true;
        }
        return false;
    }

    private void addCustomerPhoneAlias(JSONObject customer, String phone) throws Exception {
        String normalizedPhone = phone == null ? "" : phone.trim();
        if (normalizedPhone.isEmpty() || matchesCustomerPhone(customer, normalizedPhone)) return;
        JSONArray aliases = customer.optJSONArray("phoneAliases");
        if (aliases == null) aliases = new JSONArray();
        aliases.put(normalizedPhone);
        customer.put("phoneAliases", aliases);
    }

    private JSONObject findCustomer(List<JSONObject> rows, JSONObject value) {
        String id = value.optString("id", "").trim();
        JSONObject byId = find(rows, id);
        if (byId != null) return byId;
        String phone = value.optString("phone", "").trim();
        for (JSONObject row : rows) {
            if (!phone.isEmpty() && matchesCustomerPhone(row, phone)) return row;
        }
        return null;
    }

    private void copyNonAggregate(JSONObject source, JSONObject target) throws Exception {
        Iterator<String> keys = source.keys();
        while (keys.hasNext()) {
            String key = keys.next();
            if (!"totalSpent".equals(key) && !"totalDebt".equals(key) && !"orderCount".equals(key)) target.put(key, source.get(key));
        }
    }

    private JSONObject find(List<JSONObject> rows, String id) {
        for (JSONObject row : rows) if (id.equals(row.optString("id", ""))) return row;
        return null;
    }

    private void replace(List<JSONObject> rows, JSONObject value) throws Exception {
        String id = value.optString("id", "");
        remove(rows, id);
        rows.add(new JSONObject(value.toString()));
    }

    private void remove(List<JSONObject> rows, String id) {
        for (int i = rows.size() - 1; i >= 0; i--) if (id.equals(rows.get(i).optString("id", ""))) rows.remove(i);
    }

    private String required(JSONObject value, String key) {
        String raw = value.optString(key, "");
        String result = raw.trim();
        if (result.isEmpty()) throw new IllegalArgumentException("Thiếu " + key + ".");
        if (!raw.equals(result)) {
            throw new IllegalArgumentException(key + " chứa khoảng trắng đầu/cuối; từ chối lưu để bảo toàn liên kết Room.");
        }
        return result;
    }

    private void persist(String uid, List<JSONObject> orders, List<JSONObject> customers, List<JSONObject> inventory) throws Exception {
        boolean allowKeyInitialization = !db.hasEncryptedPayloadRows();
        Map<String, JSONObject> previousOrders = indexById(read(uid, "orders"));
        Map<String, JSONObject> previousCustomers = indexById(read(uid, "customers"));
        Map<String, JSONObject> previousInventory = indexById(read(uid, "inventory"));
        List<NativeOrderEntity> orderRows = new ArrayList<>();
        List<NativeCustomerEntity> customerRows = new ArrayList<>();
        List<NativeInventoryEntity> inventoryRows = new ArrayList<>();
        for (JSONObject value : orders) {
            applyRevisionMetadata(uid, "orders", value, previousOrders.get(value.optString("id", "")));
            NativeOrderEntity row = new NativeOrderEntity();
            row.uid=uid; row.id=required(value,"id"); row.orderCode=value.optString("orderCode",""); row.productName=value.optString("productName",""); row.totalPrice=value.optDouble("totalPrice",0);
            row.depositAmount=value.optDouble("depositAmount",0); row.remainingAmount=value.optDouble("remainingAmount",0); row.status=value.optString("status","");
            row.deliveryDate=value.optString("deliveryDate",""); row.createdAt=value.optString("createdAt","");
            String[] enc=NativePayloadCipher.encryptForStore(value.toString(), allowKeyInitialization);
            row.customerName=NativeRoomPiiProjection.summaryValue(value.optString("customerName",""),enc[0],enc[1]);
            row.phone=NativeRoomPiiProjection.summaryValue(value.optString("phone",""),enc[0],enc[1]);
            row.payloadIv=enc[0]; row.payloadCiphertext=enc[1]; orderRows.add(row);
        }
        for (JSONObject value : customers) {
            applyRevisionMetadata(uid, "customers", value, previousCustomers.get(value.optString("id", "")));
            NativeCustomerEntity row = new NativeCustomerEntity();
            row.uid=uid; row.id=required(value,"id"); row.totalSpent=value.optDouble("totalSpent",0); row.totalDebt=value.optDouble("totalDebt",0);
            row.orderCount=value.optInt("orderCount",0); String[] enc=NativePayloadCipher.encryptForStore(value.toString(), allowKeyInitialization);
            row.name=NativeRoomPiiProjection.summaryValue(value.optString("name",""),enc[0],enc[1]);
            row.phone=NativeRoomPiiProjection.summaryValue(value.optString("phone",""),enc[0],enc[1]);
            row.address=NativeRoomPiiProjection.summaryValue(value.optString("address",""),enc[0],enc[1]);
            row.payloadIv=enc[0]; row.payloadCiphertext=enc[1]; customerRows.add(row);
        }
        for (JSONObject value : inventory) {
            applyRevisionMetadata(uid, "inventory", value, previousInventory.get(value.optString("id", "")));
            NativeInventoryEntity row = new NativeInventoryEntity();
            row.uid=uid; row.id=required(value,"id"); row.name=value.optString("name",""); row.price=value.optDouble("price",0);
            row.stock=value.optDouble("stock",0); row.createdAt=value.optString("createdAt",""); String[] enc=NativePayloadCipher.encryptForStore(value.toString(), allowKeyInitialization);
            row.payloadIv=enc[0]; row.payloadCiphertext=enc[1]; inventoryRows.add(row);
        }
        List<NativeRecordEntity> rawRows = new ArrayList<>();
        String ordersJson = new JSONArray(orders).toString();
        String customersJson = new JSONArray(customers).toString();
        String inventoryJson = new JSONArray(inventory).toString();
        rawRows.add(raw(uid,"vl_orders",ordersJson,allowKeyInitialization));
        rawRows.add(raw(uid,"vl_customers",customersJson,allowKeyInitialization));
        rawRows.add(raw(uid,"vl_inventory",inventoryJson,allowKeyInitialization));

        // Keep durable deletion markers in the existing encrypted native_records
        // store. They prevent stale browser localStorage rows from restoring records
        // deleted in Compose if the WebView closes before its refresh event completes.
        appendDeletionSnapshot(uid, rawRows, "vl_orders", "vl_deleted_orders", orders, allowKeyInitialization);
        appendDeletionSnapshot(uid, rawRows, "vl_customers", "vl_deleted_customers", customers, allowKeyInitialization);
        appendDeletionSnapshot(uid, rawRows, "vl_inventory", "vl_deleted_inventory", inventory, allowKeyInitialization);

        db.runInTransaction(() -> {
            dao.clearOrders(uid); dao.insertOrders(orderRows);
            dao.clearCustomers(uid); dao.insertCustomers(customerRows);
            dao.clearInventory(uid); dao.insertInventory(inventoryRows);
            dao.insertRecords(rawRows);
        });
        try { NativeDriveSyncScheduler.requestSync(NativeBusinessDatabase.applicationContext()); }
        catch (Throwable error) { android.util.Log.w("ViLuongDriveSync", "Room save completed; background backup enqueue deferred.", error); }
    }

    private Map<String, JSONObject> indexById(List<JSONObject> rows) {
        Map<String, JSONObject> indexed = new HashMap<>();
        for (JSONObject row : rows) {
            String id = row.optString("id", "").trim();
            if (!id.isEmpty()) indexed.put(id, row);
        }
        return indexed;
    }

    private void applyRevisionMetadata(String uid, String type, JSONObject incoming, JSONObject current) throws Exception {
        String id = required(incoming, "id");
        long currentVersion = current == null ? 0L : Math.max(1L, current.optLong("version", 1L));
        boolean same = current != null && sameBusinessPayload(current, incoming);
        boolean explicitBaseline = incoming.has("baseVersion") || incoming.has("version");
        long expectedVersion = incoming.has("baseVersion")
            ? incoming.optLong("baseVersion", -1L)
            : incoming.optLong("version", -1L);

        if (current != null && !same) {
            boolean missingBaselineOnVersionedRecord = currentVersion > 1L && !explicitBaseline;
            boolean staleBaseline = explicitBaseline && expectedVersion != currentVersion;
            if (missingBaselineOnVersionedRecord || staleBaseline) {
                String reason = missingBaselineOnVersionedRecord
                    ? "missing_base_version"
                    : "base_version_mismatch";
                persistVersionConflict(uid, type, id, reason, current, incoming);
                throw new IllegalStateException(
                    "XUNG ĐỘT DỮ LIỆU: " + type + " " + id
                        + " đã được thiết bị khác cập nhật. Đã giữ nguyên bản mới nhất trong Room; hãy đồng bộ lại rồi thử lại."
                );
            }
        }

        long nextVersion = current == null ? 1L : (same ? currentVersion : currentVersion + 1L);
        incoming.put("version", nextVersion);
        incoming.put("baseVersion", nextVersion);
        if (same) {
            if (current.has("updatedAt")) incoming.put("updatedAt", current.opt("updatedAt"));
            else incoming.remove("updatedAt");
            if (current.has("updatedBy")) incoming.put("updatedBy", current.opt("updatedBy"));
            else incoming.remove("updatedBy");
        } else {
            incoming.put("updatedAt", System.currentTimeMillis());
        }
    }

    private boolean sameBusinessPayload(JSONObject leftValue, JSONObject rightValue) {
        try {
            JSONObject left = new JSONObject(leftValue.toString());
            JSONObject right = new JSONObject(rightValue.toString());
            for (String key : new String[] {"baseVersion", "version", "updatedAt", "updatedBy"}) {
                left.remove(key);
                right.remove(key);
            }
            return NativeJsonComparator.areEqual(left, right);
        } catch (Exception ignored) {
            return false;
        }
    }

    private void persistVersionConflict(String uid, String type, String id, String reason,
                                        JSONObject current, JSONObject incoming) throws Exception {
        JSONArray conflicts = new JSONArray();
        String existing = readRawRecord(uid, "vl_data_conflicts");
        if (existing != null) {
            NativeBusinessRecordGuard.requireArrayJsonText(existing, "vl_data_conflicts");
            conflicts = new JSONArray(existing);
        }
        JSONObject conflict = new JSONObject();
        conflict.put("conflictId", UUID.randomUUID().toString());
        conflict.put("uid", uid);
        conflict.put("type", type);
        conflict.put("recordId", id);
        conflict.put("reason", reason);
        conflict.put("localRecord", current);
        conflict.put("incomingRecord", incoming);
        conflict.put("detectedAt", System.currentTimeMillis());
        conflict.put("status", "pending");
        conflicts.put(conflict);
        boolean allowKeyInitialization = !db.hasEncryptedPayloadRows();
        dao.insertRecords(java.util.Collections.singletonList(
            raw(uid, "vl_data_conflicts", conflicts.toString(), allowKeyInitialization)
        ));
    }

    private void assertExpectedDeleteVersion(String uid, String type, String id, long expectedVersion) throws Exception {
        if (expectedVersion < 0L) return;
        List<JSONObject> rows = read(uid, type);
        JSONObject current = find(rows, id);
        if (current == null) return;
        long currentVersion = Math.max(1L, current.optLong("version", 1L));
        if (expectedVersion != currentVersion) {
            JSONObject requested = new JSONObject().put("id", id).put("baseVersion", expectedVersion);
            persistVersionConflict(uid, type, id, "delete_base_version_mismatch", current, requested);
            throw new IllegalStateException(
                "XUNG ĐỘT DỮ LIỆU: " + type + " " + id
                    + " đã được thiết bị khác cập nhật. Không xóa bản mới hơn."
            );
        }
    }

    private void appendDeletionSnapshot(String uid, List<NativeRecordEntity> rawRows,
                                         String sourceKey, String deletedKey,
                                         List<JSONObject> currentRows, boolean allowKeyInitialization) throws Exception {
        Set<String> previousIds = idsFromSnapshot(readRawRecord(uid, sourceKey));
        // Some upgraded databases can contain typed Room rows before their matching
        // vl_* raw snapshot was ever written. Include IDs still present in the tables
        // (the mutation has not committed yet) so the first deletion is not lost.
        if ("vl_orders".equals(sourceKey)) {
            for (NativeOrderEntity row : dao.getOrders(uid)) previousIds.add(row.id);
        } else if ("vl_customers".equals(sourceKey)) {
            for (NativeCustomerEntity row : dao.getCustomers(uid)) previousIds.add(row.id);
        } else if ("vl_inventory".equals(sourceKey)) {
            for (NativeInventoryEntity row : dao.getInventory(uid)) previousIds.add(row.id);
        }
        Set<String> currentIds = new HashSet<>();
        for (JSONObject row : currentRows) {
            String id = row.optString("id", "").trim();
            if (!id.isEmpty()) currentIds.add(id);
        }

        Set<String> deletedIds = idsFromSnapshot(readRawRecord(uid, deletedKey));
        for (String previousId : previousIds) {
            if (!currentIds.contains(previousId)) deletedIds.add(previousId);
        }
        // Re-adding a row with its former ID clears its deletion marker.
        deletedIds.removeAll(currentIds);
        rawRows.add(raw(uid, deletedKey, new JSONArray(new ArrayList<>(deletedIds)).toString(), allowKeyInitialization));
    }

    private String readRawRecord(String uid, String key) throws Exception {
        NativeRecordEntity row = dao.getRecordByKey(uid, key);
        if (row == null) return null;
        return row.payloadIv == null || row.payloadIv.isEmpty()
            ? row.payloadJson
            : NativePayloadCipher.decrypt(row.payloadIv, row.payloadCiphertext);
    }

    private Set<String> idsFromSnapshot(String rawJson) throws Exception {
        Set<String> ids = new LinkedHashSet<>();
        // Missing record means no snapshot yet; an existing but blank/corrupt record
        // must fail closed so deleted IDs cannot silently disappear.
        if (rawJson == null) return ids;
        NativeBusinessRecordGuard.requireArrayJsonText(rawJson, "snapshot xóa/snapshot nghiệp vụ");
        JSONArray rows = new JSONArray(rawJson);
        for (int index = 0; index < rows.length(); index++) {
            Object value = rows.opt(index);
            String id;
            if (value instanceof JSONObject) id = ((JSONObject) value).optString("id", "").trim();
            else id = String.valueOf(value == null ? "" : value).trim();
            if (!id.isEmpty() && !"null".equals(id)) ids.add(id);
        }
        return ids;
    }

    private NativeRecordEntity raw(String uid, String key, String value, boolean allowKeyInitialization) throws Exception {
        String[] enc=NativePayloadCipher.encryptForStore(value, allowKeyInitialization);
        NativeRecordEntity row=new NativeRecordEntity(); row.uid=uid; row.recordKey=key; row.payloadJson=""; row.payloadIv=enc[0];
        row.payloadCiphertext=enc[1]; row.updatedAt=System.currentTimeMillis(); return row;
    }
}

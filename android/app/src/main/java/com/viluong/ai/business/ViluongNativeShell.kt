package com.viluong.ai.business

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.AccountBalanceWallet
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.CalendarMonth
import androidx.compose.material.icons.rounded.CameraAlt
import androidx.compose.material.icons.rounded.Dashboard
import androidx.compose.material.icons.rounded.History
import androidx.compose.material.icons.rounded.Inventory2
import androidx.compose.material.icons.rounded.Language
import androidx.compose.material.icons.rounded.Mic
import androidx.compose.material.icons.rounded.MoreHoriz
import androidx.compose.material.icons.rounded.NotificationsActive
import androidx.compose.material.icons.rounded.Person
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.Settings
import androidx.compose.material.icons.rounded.ShoppingBag
import androidx.compose.material.icons.rounded.Store
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.blur
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

private val NightBlue = Color(0xFF102C55)
private val DeepBlue = Color(0xFFF1FAFF)
private val GlassCyan = Color(0xFF26AFC5)
private val GlassViolet = Color(0xFF8B55E8)
private val TextPrimary = Color(0xFF23354D)
private val TextMuted = Color(0xFF657A91)

private enum class VlMainTab(val title: String, val icon: ImageVector) {
    OVERVIEW("Tổng quan", Icons.Rounded.Dashboard),
    SALES("Bán hàng", Icons.Rounded.ShoppingBag),
    WEB("Web", Icons.Rounded.Language),
    ASSISTANT("Trợ lý AI", Icons.Rounded.AutoAwesome),
    NOTICES("Đọc tin", Icons.Rounded.NotificationsActive),
    HISTORY("Lịch sử", Icons.Rounded.History),
    SETTINGS("Cài đặt", Icons.Rounded.Settings)
}

private enum class VlSalesSection(val title: String) {
    CREATE("Tạo đơn"),
    CUSTOMERS("Khách hàng"),
    INVENTORY("Kho hàng")
}

@Composable
internal fun ViluongNativeTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = lightColorScheme(
            primary = GlassCyan,
            secondary = GlassViolet,
            background = NightBlue,
            surface = DeepBlue,
            onPrimary = NightBlue,
            onBackground = TextPrimary,
            onSurface = TextPrimary
        ),
        content = content
    )
}

@Composable
internal fun ViluongNativeShell(firebaseUid: String) {
    var selectedTab by rememberSaveable { mutableStateOf(VlMainTab.OVERVIEW) }
    var selectedSalesSection by rememberSaveable { mutableStateOf(VlSalesSection.CREATE) }

    Box(
        modifier = Modifier.fillMaxSize().background(
            Brush.linearGradient(listOf(Color(0xFFF0F0FF), Color(0xFFC9EAF9), Color(0xFFDDF5FC), Color(0xFFE9F8FF)))
        )
    ) {
        AmbientGlassLights()
        Column(Modifier.fillMaxSize().statusBarsPadding()) {
            NativeTopBar()
            AnimatedContent(
                targetState = selectedTab,
                modifier = Modifier.weight(1f).fillMaxWidth().padding(bottom = 102.dp),
                transitionSpec = { fadeIn() togetherWith fadeOut() },
                label = "native-tab-content"
            ) { tab ->
                when (tab) {
                    VlMainTab.OVERVIEW -> OverviewScreen()
                    VlMainTab.SALES -> SalesScreen(selectedSalesSection) { selectedSalesSection = it }
                    VlMainTab.WEB -> SimpleNativeScreen("Web", "Không gian trình duyệt Native")
                    VlMainTab.ASSISTANT -> SimpleNativeScreen("Trợ lý AI", "Trợ lý công việc và điều khiển giọng nói")
                    VlMainTab.NOTICES -> SimpleNativeScreen("Đọc tin", "Trung tâm đọc thông báo độc lập")
                    VlMainTab.HISTORY -> SimpleNativeScreen("Lịch sử", "Lịch sử hoạt động và giao dịch")
                    VlMainTab.SETTINGS -> SimpleNativeScreen("Cài đặt", "Cấu hình ứng dụng VĨ LƯƠNG BUSINESS")
                }
            }
        }
        NativeBottomBar(
            Modifier.align(Alignment.BottomCenter).navigationBarsPadding().padding(start = 10.dp, end = 10.dp, bottom = 7.dp),
            selectedTab
        ) { selectedTab = it }
    }
}

@Composable
private fun BoxScope.AmbientGlassLights() {
    Box(Modifier.align(Alignment.TopEnd).offset(x = 72.dp, y = 80.dp).size(220.dp).blur(72.dp).background(Color(0x8877BFF0), CircleShape))
    Box(Modifier.align(Alignment.CenterStart).offset(x = (-105).dp, y = 20.dp).size(210.dp).blur(78.dp).background(Color(0x779E8AF0), CircleShape))
    Box(Modifier.align(Alignment.BottomEnd).offset(x = 65.dp, y = 50.dp).size(190.dp).blur(74.dp).background(Color(0x8875D9E8), CircleShape))
}

@Composable
private fun NativeTopBar() {
    Row(
        Modifier.fillMaxWidth().padding(start = 17.dp, end = 17.dp, top = 5.dp, bottom = 8.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Row(
            Modifier.shadow(12.dp, RoundedCornerShape(28.dp))
                .clip(RoundedCornerShape(28.dp))
                .background(Brush.linearGradient(listOf(Color(0xFF172C60), Color(0xFF383D83), Color(0xFF263A73))))
                .border(1.dp, Color.White.copy(alpha = 0.80f), RoundedCornerShape(28.dp))
                .padding(horizontal = 13.dp, vertical = 9.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text("ⓘ", color = Color.White, fontSize = 16.sp, fontWeight = FontWeight.Bold)
            Text("Gợi ý th...", color = Color.White, fontSize = 12.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(start = 7.dp))
            Spacer(Modifier.width(11.dp))
            Box(Modifier.size(8.dp).clip(CircleShape).background(Color(0xFF64E7FF)).border(1.dp, Color.White.copy(alpha = 0.70f), CircleShape))
        }
    }
}

@Composable
private fun GlassIcon(icon: ImageVector, description: String) {
    Box(
        Modifier.size(39.dp).clip(CircleShape).background(Color.White.copy(alpha = 0.085f))
            .border(1.dp, Color.White.copy(alpha = 0.20f), CircleShape),
        contentAlignment = Alignment.Center
    ) {
        Icon(icon, description, tint = TextPrimary, modifier = Modifier.size(19.dp))
    }
}

@Composable
private fun NativeBottomBar(modifier: Modifier, selected: VlMainTab, onSelect: (VlMainTab) -> Unit) {
    Row(
        modifier.fillMaxWidth().shadow(24.dp, RoundedCornerShape(27.dp)).clip(RoundedCornerShape(27.dp))
            .background(Brush.linearGradient(listOf(Color(0xE8274B77), Color(0xE8172B50), Color(0xE92B315F))))
            .border(
                BorderStroke(1.dp, Brush.linearGradient(listOf(Color.White.copy(alpha = 0.48f), GlassCyan.copy(alpha = 0.38f), GlassViolet.copy(alpha = 0.35f)))),
                RoundedCornerShape(27.dp)
            ).padding(horizontal = 3.dp, vertical = 7.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceEvenly
    ) {
        VlMainTab.values().forEach { tab ->
            if (tab == VlMainTab.ASSISTANT) AssistantNavItem(selected == tab) { onSelect(tab) }
            else StandardNavItem(tab, selected == tab) { onSelect(tab) }
        }
    }
}

@Composable
private fun RowScope.StandardNavItem(tab: VlMainTab, selected: Boolean, onClick: () -> Unit) {
    val tint = if (selected) Color(0xFF9DF4FF) else Color(0xFFC1CDE1)
    Column(
        Modifier.weight(1f).clip(RoundedCornerShape(15.dp)).clickable(onClick = onClick).padding(vertical = 4.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center
    ) {
        Icon(tab.icon, tab.title, tint = tint, modifier = Modifier.size(21.dp))
        Spacer(Modifier.height(3.dp))
        Text(tab.title, color = if (selected) Color.White else Color(0xFFD6E3F7), fontSize = 8.5.sp,
            fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium, maxLines = 1, overflow = TextOverflow.Clip)
    }
}

@Composable
private fun RowScope.AssistantNavItem(selected: Boolean, onClick: () -> Unit) {
    Column(
        Modifier.weight(1.12f).offset(y = (-8).dp).clip(RoundedCornerShape(18.dp)).clickable(onClick = onClick),
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        Box(
            Modifier.size(49.dp).shadow(15.dp, CircleShape).clip(CircleShape)
                .background(Brush.linearGradient(listOf(Color(0xFFE2FFFF), Color(0xFF74DFF7), Color(0xFF7D9CFF), Color(0xFFB08CFF))))
                .border(1.3.dp, Color.White.copy(alpha = 0.85f), CircleShape),
            contentAlignment = Alignment.Center
        ) {
            Box(Modifier.size(39.dp).clip(CircleShape).background(Color(0x553A4C91))
                .border(1.dp, Color.White.copy(alpha = 0.48f), CircleShape), contentAlignment = Alignment.Center) {
                Icon(Icons.Rounded.AutoAwesome, "Trợ lý AI", tint = Color.White, modifier = Modifier.size(24.dp))
            }
        }
        Text("Trợ lý AI", color = Color(0xFFE8F8FF), fontSize = 8.5.sp, fontWeight = FontWeight.Bold, maxLines = 1)
    }
}

@Composable
private fun OverviewScreen() {
    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 17.dp, vertical = 6.dp),
        verticalArrangement = Arrangement.spacedBy(13.dp)
    ) {
        Text("Tổng quan", color = TextPrimary, fontSize = 26.sp, fontWeight = FontWeight.Bold)
        Text("Xin chào, Trần Vĩ Lương", color = TextMuted, fontSize = 13.sp)
        GlassPanel {
            Text("TỔNG QUAN KINH DOANH", color = GlassCyan, fontSize = 10.sp, fontWeight = FontWeight.Bold, letterSpacing = 1.2.sp)
            Text("Dữ liệu được kết nối từ hệ thống hiện tại", color = TextPrimary, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
            Text("Không tạo dữ liệu mẫu và không thay đổi dữ liệu đang lưu.", color = TextMuted, fontSize = 11.sp)
        }
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            SummaryTile("Đơn hàng", "—", Icons.Rounded.ShoppingBag, Modifier.weight(1f))
            SummaryTile("Khách hàng", "—", Icons.Rounded.Person, Modifier.weight(1f))
        }
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            SummaryTile("Kho hàng", "—", Icons.Rounded.Inventory2, Modifier.weight(1f))
            SummaryTile("Công nợ", "—", Icons.Rounded.AccountBalanceWallet, Modifier.weight(1f))
        }
        GlassPanel {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Rounded.CalendarMonth, null, tint = GlassCyan, modifier = Modifier.size(20.dp))
                Text("Hoạt động gần đây", color = TextPrimary, fontSize = 15.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(start = 8.dp))
            }
            Text("Nhật ký và giao dịch sẽ hiển thị tại đây sau khi kết nối nguồn dữ liệu.", color = TextMuted, fontSize = 11.sp)
        }
    }
}

@Composable
private fun SummaryTile(title: String, value: String, icon: ImageVector, modifier: Modifier = Modifier) {
    GlassPanel(modifier) {
        Icon(icon, null, tint = GlassCyan, modifier = Modifier.size(20.dp))
        Text(title, color = TextMuted, fontSize = 11.sp)
        Text(value, color = TextPrimary, fontSize = 23.sp, fontWeight = FontWeight.Bold)
    }
}

@Composable
private fun SalesScreen(selected: VlSalesSection, onSelect: (VlSalesSection) -> Unit) {
    Column(Modifier.fillMaxSize()) {
        Text("Bán hàng", color = TextPrimary, fontSize = 25.sp, fontWeight = FontWeight.Bold, modifier = Modifier.padding(horizontal = 18.dp, vertical = 7.dp))
        Row(
            Modifier.fillMaxWidth().padding(horizontal = 15.dp, vertical = 4.dp).clip(RoundedCornerShape(17.dp))
                .background(Color.White.copy(alpha = 0.075f)).border(1.dp, Color.White.copy(alpha = 0.16f), RoundedCornerShape(17.dp)).padding(4.dp),
            horizontalArrangement = Arrangement.spacedBy(4.dp)
        ) {
            VlSalesSection.values().forEach { section ->
                val active = selected == section
                Box(
                    Modifier.weight(1f).clip(RoundedCornerShape(13.dp))
                        .background(if (active) Brush.linearGradient(listOf(Color(0xFF4F91E9), Color(0xFF785DE0))) else Brush.linearGradient(listOf(Color.Transparent, Color.Transparent)))
                        .clickable { onSelect(section) }.padding(vertical = 11.dp),
                    contentAlignment = Alignment.Center
                ) {
                    Text(section.title, color = TextPrimary, fontSize = 11.sp, fontWeight = if (active) FontWeight.Bold else FontWeight.Medium, maxLines = 1)
                }
            }
        }
        AnimatedContent(
            targetState = selected, modifier = Modifier.weight(1f),
            transitionSpec = { fadeIn() togetherWith fadeOut() }, label = "sales-subtab-content"
        ) { section ->
            when (section) {
                VlSalesSection.CREATE -> CreateOrderPreview()
                VlSalesSection.CUSTOMERS -> CustomersPreview()
                VlSalesSection.INVENTORY -> InventoryPreview()
            }
        }
    }
}

@Composable
private fun CreateOrderPreview() {
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(11.dp)) {
        GlassPanel {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                SmallGlassChip("+ Tạo đơn mới", Icons.Rounded.Add)
                SearchPreview("Tìm tên, SĐT, mã đơn, máy...", Modifier.weight(1f))
            }
            PageSelector()
        }
        GlassPanel {
            Text("Tạo đơn bằng AI thông minh", color = TextPrimary, fontSize = 15.sp, fontWeight = FontWeight.Bold)
            Row(horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                SmallGlassChip("Giọng nói tạo đơn", Icons.Rounded.Mic)
                SmallGlassChip("Quét ảnh đơn", Icons.Rounded.CameraAlt)
            }
            SearchPreview("Nhập nội dung đơn hàng cần tạo...")
            SmallGlassChip("Phân tích & Điền", Icons.Rounded.AutoAwesome)
        }
        GlassPanel {
            Text("Thông tin đơn hàng mới", color = TextPrimary, fontSize = 15.sp, fontWeight = FontWeight.Bold)
            Text("ACB TRẦN VĨ LƯƠNG · Bình Tân, TP.HCM", color = GlassCyan, fontSize = 11.sp, fontWeight = FontWeight.SemiBold)
            FieldPreview("Khách hàng", "Chọn khách hàng")
            FieldPreview("Số điện thoại", "Nhập số điện thoại")
            FieldPreview("Địa chỉ giao hàng", "Nhập địa chỉ")
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Rounded.Inventory2, null, tint = GlassCyan, modifier = Modifier.size(18.dp))
                Text("Chọn nhanh từ Kho (3)", color = TextPrimary, fontSize = 12.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(start = 7.dp))
            }
            FieldPreview("Sản phẩm / Máy", "Chọn máy từ kho")
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                FieldPreview("Giá bán", "—", Modifier.weight(1f))
                FieldPreview("Tiền cọc", "—", Modifier.weight(1f))
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                FieldPreview("Phí ship", "—", Modifier.weight(1f))
                FieldPreview("Bên trả phí", "—", Modifier.weight(1f))
            }
            FieldPreview("Thanh toán còn lại", "—")
            FieldPreview("Ngày giao", "Chọn ngày")
            SmallGlassChip("Thêm chi tiết · Bảo hành & Ghi chú", Icons.Rounded.MoreHoriz)
            Text("Lưu đơn & Đọc lại đơn", color = Color(0xFFB5F9FF), fontSize = 12.sp, fontWeight = FontWeight.Bold)
        }
        GlassPanel {
            Text("Đơn đã lưu (1)", color = TextPrimary, fontSize = 15.sp, fontWeight = FontWeight.Bold)
            Text("ANH SƠN BÌNH TÂN", color = TextPrimary, fontWeight = FontWeight.Bold)
            Text("7.500.000đ", color = GlassCyan, fontSize = 19.sp, fontWeight = FontWeight.Bold)
            ActionLabels(listOf("Gọi", "Zalo", "Maps", "In", "..."))
        }
    }
}

@Composable
private fun CustomersPreview() {
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(11.dp)) {
        GlassPanel {
            Text("Khách hàng tự động lưu (1)", color = TextPrimary, fontSize = 15.sp, fontWeight = FontWeight.Bold)
            SearchPreview("Tìm tên, SĐT, máy...")
            Text("Bố cục: 1 cột  |  2 cột  |  3 cột", color = TextMuted, fontSize = 11.sp)
        }
        GlassPanel {
            Text("ANH SƠN BÌNH TÂN", color = TextPrimary, fontWeight = FontWeight.Bold, fontSize = 15.sp)
            Text("0909123456", color = TextMuted, fontSize = 12.sp)
            Text("Tổng mua 7.500.000 đ", color = TextPrimary, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
            Text("Còn nợ 5.500.000 đ", color = Color(0xFFCF4055), fontSize = 13.sp, fontWeight = FontWeight.Bold)
            Text("Máy may trụ 1 kim cào bơi may ba lô túi xách", color = TextPrimary, fontSize = 12.sp)
            Text("Đơn gần nhất: #VL-261205-01", color = TextMuted, fontSize = 11.sp)
            Text("128 Đường Tên Lửa, Bình Trị Đông B, Bình Tân, TP.HCM", color = TextMuted, fontSize = 11.sp)
            ActionLabels(listOf("Gọi", "Zalo", "Bản đồ", "Lịch · 2 ·", "Bán thêm"))
        }
    }
}

@Composable
private fun InventoryPreview() {
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(11.dp)) {
        GlassPanel {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
                Text("Kho máy (3 loại · 12 máy)", color = TextPrimary, fontSize = 15.sp, fontWeight = FontWeight.Bold)
                SmallGlassChip("+ Thêm máy", Icons.Rounded.Add)
            }
            SearchPreview("Tìm tên máy...")
            PageSelector()
        }
        InventoryMachineCard("Máy may trụ 1 kim cào bơi may ba lô túi xách", "7.500.000 đ", "Tồn kho: 4 máy", "Máy mới 100%, mô tơ liền trục, bảo hành 12 tháng")
        InventoryMachineCard("Máy chặt da thủy lực 20 tấn", "5.000.000 đ", "Tồn kho: 3 máy", "Lực ép 20 tấn ổn định, bảo hành 12 tháng")
        InventoryMachineCard("Máy in ép logo nhiệt lên da & túi xách", "3.200.000 đ", "Tồn kho: 5 máy", "Ép nhũ & dập nổi logo sắc nét, bảo hành 12 tháng")
    }
}

@Composable
private fun InventoryMachineCard(name: String, price: String, stock: String, description: String) {
    GlassPanel {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(65.dp).clip(RoundedCornerShape(15.dp))
                .background(Brush.linearGradient(listOf(Color(0xFF315A8B), Color(0xFF202D55))))
                .border(1.dp, Color.White.copy(alpha = 0.20f), RoundedCornerShape(15.dp)), contentAlignment = Alignment.Center) {
                Icon(Icons.Rounded.Store, null, tint = GlassCyan, modifier = Modifier.size(29.dp))
            }
            Column(Modifier.weight(1f).padding(start = 11.dp)) {
                Text(name, color = TextPrimary, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                Text(price, color = GlassCyan, fontSize = 15.sp, fontWeight = FontWeight.Bold)
                Text(stock, color = TextMuted, fontSize = 10.sp)
                Text(description, color = TextMuted, fontSize = 10.sp)
            }
        }
        ActionLabels(listOf("Sửa", "Xóa"))
    }
}

@Composable
private fun PageSelector() {
    Row(horizontalArrangement = Arrangement.spacedBy(7.dp), verticalAlignment = Alignment.CenterVertically) {
        (1..3).forEach { page ->
            Box(
                Modifier.size(width = 34.dp, height = 30.dp).clip(RoundedCornerShape(10.dp))
                    .background(if (page == 1) Brush.linearGradient(listOf(Color(0xFF9B63F2), Color(0xFF6E4DE3))) else Brush.linearGradient(listOf(Color(0xBFFFFFFF), Color(0x8FFFFFFF))))
                    .border(1.dp, Color.White.copy(alpha = 0.70f), RoundedCornerShape(10.dp)),
                contentAlignment = Alignment.Center
            ) {
                Text(page.toString(), color = if (page == 1) Color.White else TextPrimary, fontSize = 11.sp, fontWeight = FontWeight.Bold)
            }
        }
    }
}

@Composable
private fun SearchPreview(placeholder: String, modifier: Modifier = Modifier) {
    Row(
        modifier.fillMaxWidth().clip(RoundedCornerShape(13.dp)).background(Color(0xAAFFFFFF))
            .border(1.dp, Color.White.copy(alpha = 0.86f), RoundedCornerShape(13.dp)).padding(horizontal = 11.dp, vertical = 11.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Icon(Icons.Rounded.Search, null, tint = GlassCyan, modifier = Modifier.size(17.dp))
        Text(placeholder, color = TextMuted, fontSize = 11.sp, modifier = Modifier.padding(start = 8.dp))
    }
}

@Composable
private fun FieldPreview(label: String, value: String, modifier: Modifier = Modifier) {
    Column(modifier.fillMaxWidth()) {
        Text(label, color = TextMuted, fontSize = 10.sp, fontWeight = FontWeight.Medium)
        Text(value, color = Color(0xFF2B405D), fontSize = 11.sp, modifier = Modifier.padding(top = 4.dp, bottom = 7.dp))
        Box(Modifier.fillMaxWidth().height(1.dp).background(Color.White.copy(alpha = 0.13f)))
    }
}

@Composable
private fun SmallGlassChip(label: String, icon: ImageVector) {
    Row(
        Modifier.clip(RoundedCornerShape(12.dp)).background(Color.White.copy(alpha = 0.70f))
            .border(1.dp, Color.White.copy(alpha = 0.90f), RoundedCornerShape(12.dp)).padding(horizontal = 10.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Icon(icon, null, tint = GlassCyan, modifier = Modifier.size(15.dp))
        Text(label, color = Color(0xFF2D4668), fontSize = 10.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(start = 6.dp))
    }
}

@Composable
private fun ActionLabels(items: List<String>) {
    Row(horizontalArrangement = Arrangement.spacedBy(7.dp)) {
        items.forEach { item ->
            Text(item, color = Color(0xFF304B70), fontSize = 10.sp, fontWeight = FontWeight.SemiBold,
                modifier = Modifier.clip(RoundedCornerShape(9.dp)).background(Color.White.copy(alpha = 0.60f))
                    .border(1.dp, Color.White.copy(alpha = 0.82f), RoundedCornerShape(9.dp)).padding(horizontal = 9.dp, vertical = 7.dp))
        }
    }
}

@Composable
private fun SimpleNativeScreen(title: String, subtitle: String) {
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(18.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text(title, color = TextPrimary, fontSize = 25.sp, fontWeight = FontWeight.Bold)
        GlassPanel {
            Text(subtitle, color = TextPrimary, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
            Text("Khung giao diện Native đang được dựng song song. Chức năng hiện tại chưa bị thay thế hoặc ngắt kết nối.", color = TextMuted, fontSize = 11.sp)
        }
    }
}

@Composable
private fun GlassPanel(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    Column(
        modifier.shadow(13.dp, RoundedCornerShape(21.dp)).clip(RoundedCornerShape(21.dp))
            .background(Brush.linearGradient(listOf(Color(0xCCF8FDFF), Color(0xA9E4F5FC), Color(0x9BCADCF7), Color(0xC7FFFFFF))))
            .border(BorderStroke(1.dp, Brush.linearGradient(listOf(Color.White.copy(alpha = 0.95f), GlassCyan.copy(alpha = 0.34f), GlassViolet.copy(alpha = 0.30f)))), RoundedCornerShape(21.dp))
            .padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(9.dp),
        content = content
    )
}

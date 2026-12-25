package com.viluong.ai.business

import android.content.Intent
import android.net.Uri
import android.util.Base64
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties

@Composable
internal fun NativeCustomerMapDialog(
    customerName: String,
    destinationAddress: String,
    shopAddress: String,
    shopLatitude: Double?,
    shopLongitude: Double?,
    onDismiss: () -> Unit
) {
    val context = LocalContext.current
    val webViewState = remember { mutableStateOf<WebView?>(null) }
    val destination64 = Base64.encodeToString(destinationAddress.toByteArray(Charsets.UTF_8), Base64.NO_WRAP)
    val shopAddress64 = Base64.encodeToString(shopAddress.toByteArray(Charsets.UTF_8), Base64.NO_WRAP)
    val originLat = shopLatitude?.takeIf { it.isFinite() }?.toString() ?: "NaN"
    val originLon = shopLongitude?.takeIf { it.isFinite() }?.toString() ?: "NaN"
    val html = remember(destination64, shopAddress64, originLat, originLon) {
        """
        <!doctype html>
        <html lang="vi">
        <head>
          <meta charset="utf-8">
          <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1">
          <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css">
          <style>
            html,body,#map{height:100%;width:100%;margin:0;background:#e2e8f0;font-family:system-ui,sans-serif}
            #panel{position:absolute;z-index:1000;left:10px;right:10px;top:10px;padding:10px 12px;background:#ffffffed;border:1px solid #cbd5e1;border-radius:14px;box-shadow:0 4px 18px #0f172a22}
            #title{font-weight:800;font-size:14px;color:#0f172a}
            #summary{font-size:12px;color:#334155;margin-top:4px}
            #status{font-size:11px;color:#475569;margin-top:4px}
            #modes{display:flex;gap:6px;margin-top:8px;overflow-x:auto}
            button{border:0;border-radius:9px;background:#1d4ed8;color:white;padding:8px 11px;font-size:11px;font-weight:700;white-space:nowrap}
            button.alt{background:#e2e8f0;color:#0f172a}
            #steps{position:absolute;z-index:1000;left:10px;right:10px;bottom:10px;max-height:30%;overflow:auto;padding:8px 10px;background:#ffffffed;border:1px solid #cbd5e1;border-radius:12px;font-size:11px;color:#0f172a}
            #steps:empty{display:none}
            .step{padding:5px 0;border-bottom:1px solid #e2e8f0}
            #usage{position:absolute;z-index:900;left:10px;right:10px;bottom:4px;font-size:9px;color:#475569;text-align:center;pointer-events:none}
          </style>
        </head>
        <body>
          <div id="map"></div>
          <div id="panel">
            <div id="title">Bản đồ giao máy — VĨ LƯƠNG BUSINESS</div>
            <div id="summary">Đang xác định cửa hàng và địa chỉ khách...</div>
            <div id="status"></div>
            <div id="modes">
              <button onclick="calculate('driving')">Ô tô / đường bộ</button>
              <button class="alt" onclick="calculate('cycling')">Xe đạp</button>
              <button class="alt" onclick="calculate('walking')">Đi bộ</button>
              <button class="alt" onclick="fitRoute()">Toàn tuyến</button>
            </div>
          </div>
          <div id="steps"></div>
          <div id="usage">Dữ liệu © OpenStreetMap · Chỉ dẫn định tuyến qua máy chủ OSRM cộng đồng; thời gian có thể thay đổi.</div>
          <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
          <script>
            const DESTINATION = new TextDecoder().decode(Uint8Array.from(atob("$destination64"), c => c.charCodeAt(0)));
            const SHOP_ADDRESS = new TextDecoder().decode(Uint8Array.from(atob("$shopAddress64"), c => c.charCodeAt(0)));
            const SAVED_LAT = Number("$originLat");
            const SAVED_LON = Number("$originLon");
            const map = L.map('map', {zoomControl:true}).setView([10.7652,106.6036],12);
            L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
              maxZoom:19,
              attribution:'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a> · <a href="https://www.openstreetmap.org/fixthemap">Sửa bản đồ</a>'
            }).addTo(map);
            let origin = null, destination = null, routeLayer = null;
            let lastServiceRequestAt = 0;
            let publicServiceQueue = Promise.resolve();
            const waitForPublicService = () => {
              const nextRequest = publicServiceQueue.then(async () => {
                const waitMs = Math.max(0, 1100 - (Date.now() - lastServiceRequestAt));
                if (waitMs > 0) await new Promise(resolve => setTimeout(resolve, waitMs));
                lastServiceRequestAt = Date.now();
              });
              publicServiceQueue = nextRequest.catch(() => {});
              return nextRequest;
            };
            let originMarker = null, destinationMarker = null, currentProfile = 'driving';
            let routeRequestSequence = 0;
            const summary = document.getElementById('summary');
            const status = document.getElementById('status');
            const stepsBox = document.getElementById('steps');

            function escapePopupText(value) {
              return String(value == null ? '' : value).replace(/[&<>"']/g, character => {
                const entities = {
                  '&': '&amp;',
                  '<': '&lt;',
                  '>': '&gt;',
                  '"': '&quot;',
                  "'": '&#39;'
                };
                return entities[character] || character;
              });
            }

            const OSM_CACHE_KEY = 'vl_native_osm_cache_v1';
            function readCache(key, maxAgeMs) {
              try {
                const entries = JSON.parse(localStorage.getItem(OSM_CACHE_KEY) || '[]');
                if (!Array.isArray(entries)) return null;
                const entry = entries.find(item => item && item.key === key && Date.now() - item.savedAt <= maxAgeMs);
                return entry ? entry.value : null;
              } catch (_) { return null; }
            }
            function writeCache(key, value) {
              try {
                const entries = JSON.parse(localStorage.getItem(OSM_CACHE_KEY) || '[]');
                const safe = Array.isArray(entries) ? entries.filter(item => item && item.key !== key) : [];
                safe.unshift({key:key,savedAt:Date.now(),value:value});
                localStorage.setItem(OSM_CACHE_KEY, JSON.stringify(safe.slice(0,12)));
              } catch (_) { }
            }

            async function geocode(address) {
              const cacheKey = 'geocode:' + address.trim().toLocaleLowerCase('vi');
              const cached = readCache(cacheKey, 30 * 24 * 60 * 60 * 1000);
              if (cached) return cached;
              await waitForPublicService();
              const url = 'https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=vn&accept-language=vi&q=' + encodeURIComponent(address);
              const response = await fetch(url, {headers:{'Accept':'application/json','Accept-Language':'vi'}, cache:'no-store'});
              if (!response.ok) throw new Error('Không tìm được địa chỉ: ' + address);
              const data = await response.json();
              if (!Array.isArray(data) || !data.length) throw new Error('Không tìm thấy địa chỉ: ' + address);
              const point = {lat:Number(data[0].lat), lon:Number(data[0].lon), label:data[0].display_name || address};
              writeCache(cacheKey, point);
              return point;
            }

            function fitRoute() {
              if (!origin || !destination) return;
              const bounds = L.latLngBounds([[origin.lat,origin.lon],[destination.lat,destination.lon]]);
              if (routeLayer) bounds.extend(routeLayer.getBounds());
              if (bounds.isValid()) map.fitBounds(bounds,{padding:[36,36],maxZoom:16});
            }

            async function calculate(profile) {
              if (!origin || !destination) return;
              const requestSequence = ++routeRequestSequence;
              currentProfile = profile;
              status.textContent = 'Đang tính lộ trình OSRM...';
              stepsBox.innerHTML = '';
              try {
                const routingServers = {
                  driving: 'https://routing.openstreetmap.de/routed-car',
                  cycling: 'https://routing.openstreetmap.de/routed-bike',
                  walking: 'https://routing.openstreetmap.de/routed-foot'
                };
                const server = routingServers[profile] || routingServers.driving;
                const url = server + '/route/v1/driving/' +
                  origin.lon + ',' + origin.lat + ';' + destination.lon + ',' + destination.lat +
                  '?overview=full&geometries=geojson&steps=true';
                await waitForPublicService();
                if (requestSequence !== routeRequestSequence) return;
                const response = await fetch(url,{headers:{'Accept':'application/json'}});
                if (!response.ok) throw new Error('Máy chủ định tuyến chưa phản hồi.');
                const data = await response.json();
                if (requestSequence !== routeRequestSequence) return;
                const route = data.routes && data.routes[0];
                if (!route || !route.geometry || !route.geometry.coordinates || route.geometry.coordinates.length < 2) {
                  throw new Error('Không tìm được tuyến đường phù hợp.');
                }
                if (routeLayer) map.removeLayer(routeLayer);
                const points = route.geometry.coordinates.map(point => [point[1],point[0]]);
                routeLayer = L.polyline(points,{color:'#2563eb',weight:6,opacity:0.95}).addTo(map);
                const km = (Number(route.distance || 0) / 1000).toFixed(1);
                const mins = Math.max(1,Math.round(Number(route.duration || 0)/60));
                const hours = Math.floor(mins/60), remain = mins%60;
                const time = hours ? (hours + ' giờ ' + remain + ' phút') : (mins + ' phút');
                summary.textContent = km + ' km · khoảng ' + time + ' · tuyến OSRM';
                status.textContent = 'Đi từ: ' + origin.label + ' → ' + destination.label;
                const legs = route.legs && route.legs[0] && route.legs[0].steps ? route.legs[0].steps : [];
                legs.slice(0,18).forEach((step,index) => {
                  const div = document.createElement('div');
                  div.className = 'step';
                  const name = step.name ? (' vào ' + step.name) : '';
                  const maneuver = step.maneuver || {};
                  const action = maneuver.type === 'arrive' ? 'Đến nơi' :
                    maneuver.type === 'depart' ? 'Xuất phát' :
                    maneuver.modifier === 'left' ? 'Rẽ trái' :
                    maneuver.modifier === 'right' ? 'Rẽ phải' :
                    maneuver.modifier === 'uturn' ? 'Quay đầu' : 'Đi tiếp';
                  const distance = Math.round(Number(step.distance || 0));
                  div.textContent = (index+1) + '. ' + action + name + (distance ? (' · ' + distance + ' m') : '');
                  stepsBox.appendChild(div);
                });
                fitRoute();
              } catch (error) {
                if (requestSequence !== routeRequestSequence) return;
                status.textContent = error instanceof Error ? error.message : 'Không lấy được lộ trình OSRM.';
                summary.textContent = 'Chưa có lộ trình đường bộ thực tế.';
              }
            }

            async function init() {
              try {
                const destinationText = DESTINATION.trim();
                const shopText = SHOP_ADDRESS.trim();
                if (!destinationText) throw new Error('Khách hàng chưa có địa chỉ giao máy.');
                origin = Number.isFinite(SAVED_LAT) && Number.isFinite(SAVED_LON)
                  ? {lat:SAVED_LAT,lon:SAVED_LON,label:shopText || 'Cửa hàng đã lưu'}
                  : shopText
                    ? await geocode(shopText)
                    : {lat:10.7445,lon:106.6122,label:'Cửa hàng mặc định Bình Tân, TP.HCM'};
                destination = await geocode(destinationText);
                originMarker = L.marker([origin.lat,origin.lon]).addTo(map).bindPopup('Cửa hàng: ' + escapePopupText(origin.label));
                destinationMarker = L.marker([destination.lat,destination.lon]).addTo(map).bindPopup('Khách hàng: ' + escapePopupText(destination.label));
                map.on('click', async function(event) {
                  destination = {
                    lat:event.latlng.lat,
                    lon:event.latlng.lng,
                    label:'Điểm giao đã ghim thủ công'
                  };
                  if(destinationMarker) map.removeLayer(destinationMarker);
                  destinationMarker = L.marker([destination.lat,destination.lon]).addTo(map)
                    .bindPopup('Điểm giao đã ghim thủ công');
                  await calculate(currentProfile);
                });
                map.fitBounds([[origin.lat,origin.lon],[destination.lat,destination.lon]],{padding:[36,36],maxZoom:15});
                await calculate('driving');
              } catch (error) {
                status.textContent = error instanceof Error ? error.message : 'Không tải được bản đồ.';
              }
            }
            init();
          </script>
        </body>
        </html>
        """.trimIndent()
    }

    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false)
    ) {
        Surface(
            modifier = Modifier.fillMaxSize().padding(10.dp),
            shape = RoundedCornerShape(18.dp),
            color = MaterialTheme.colorScheme.surface
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 6.dp),
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text("Bản đồ giao máy", style = MaterialTheme.typography.titleMedium)
                        Text(customerName, style = MaterialTheme.typography.bodySmall)
                    }
                    Button(
                        onClick = {
                            try {
                                context.startActivity(
                                    Intent(Intent.ACTION_VIEW, Uri.parse("geo:0,0?q=" + Uri.encode(destinationAddress)))
                                )
                            } catch (_: Throwable) { }
                        }
                    ) { Text("Mở ngoài") }
                    IconButton(onClick = onDismiss) {
                        Text("×", style = MaterialTheme.typography.headlineSmall)
                    }
                }
                AndroidView(
                    modifier = Modifier.weight(1f).fillMaxWidth(),
                    factory = { ctx ->
                        WebView(ctx).apply {
                            settings.javaScriptEnabled = true
                            settings.domStorageEnabled = true
                            settings.loadsImagesAutomatically = true
                            settings.allowFileAccess = false
                            settings.allowContentAccess = false
                            settings.mixedContentMode = android.webkit.WebSettings.MIXED_CONTENT_NEVER_ALLOW
                            settings.javaScriptCanOpenWindowsAutomatically = false
                            settings.setSupportMultipleWindows(false)
                            settings.safeBrowsingEnabled = true
                            settings.userAgentString = settings.userAgentString + " VILUONG-BUSINESS/1.0 (OSM route map)"
                            webViewClient = WebViewClient()
                            webChromeClient = WebChromeClient()
                            webViewState.value = this
                            tag = html
                            loadDataWithBaseURL("https://unpkg.com/", html, "text/html", "UTF-8", null)
                        }
                    },
                    update = { view ->
                        if(view.tag != html) {
                            view.tag = html
                            view.loadDataWithBaseURL("https://unpkg.com/", html, "text/html", "UTF-8", null)
                        }
                    }
                )
            }
        }
    }
    DisposableEffect(webViewState.value) {
        onDispose {
            try {
                webViewState.value?.stopLoading()
                webViewState.value?.loadUrl("about:blank")
                webViewState.value?.destroy()
            } catch (_: Throwable) { }
        }
    }
}

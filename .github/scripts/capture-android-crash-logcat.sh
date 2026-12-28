#!/usr/bin/env bash
set -u

OUT_DIR="${1:-android-crash-logcat}"
mkdir -p "$OUT_DIR"

if ! command -v adb >/dev/null 2>&1; then
  cat > "$OUT_DIR/ADB_NOT_AVAILABLE.txt" <<'EOF'
ADB is not installed on this runner.
No native Android logcat was captured.
Connect a USB-debugging-enabled HONOR device and run this script from a host with Android platform-tools installed.
EOF
  exit 0
fi

mapfile -t DEVICES < <(adb devices | awk 'NR > 1 && $2 == "device" { print $1 }')
if [ "${#DEVICES[@]}" -eq 0 ]; then
  cat > "$OUT_DIR/NO_DEVICE_ATTACHED.txt" <<'EOF'
No Android device or emulator is attached to this runner.
No AndroidRuntime/libc logcat was available to capture.
This is expected on standard GitHub-hosted ubuntu-latest runners unless a device/emulator is explicitly provisioned.
For the HONOR reproduction, connect USB debugging and run this script locally immediately after reproducing the crash.
EOF
  exit 0
fi

redact_sensitive_values() {
  sed -E \
    -e 's/[[:alnum:]._%+-]+@[[:alnum:].-]+\.[A-Za-z]{2,}/[REDACTED_EMAIL]/g' \
    -e 's/\+?[0-9][0-9 ()-]{7,}[0-9]/[REDACTED_NUMBER]/g'
}

index=0
for serial in "${DEVICES[@]}"; do
  index=$((index + 1))
  prefix="$OUT_DIR/device-$index"
  {
    echo "Captured at UTC: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
    echo "Package filter: com.viluong.ai.business"
    echo "Buffers: crash + filtered main"
  } > "$prefix-METADATA.txt"

  adb -s "$serial" logcat -d -b crash -v threadtime 2>&1 \
    | redact_sensitive_values > "$prefix-CRASH-BUFFER.txt" || true

  adb -s "$serial" logcat -d -b main -v threadtime -t 5000 2>&1 \
    | grep -Ei 'AndroidRuntime|libc|DEBUG|FATAL EXCEPTION|Fatal signal|SIGABRT|SIGSEGV|tombstoned|com\.viluong\.ai\.business|Process .* died' \
    | redact_sensitive_values > "$prefix-ANDROIDRUNTIME-LIBC.txt" || true

  if [ ! -s "$prefix-CRASH-BUFFER.txt" ] && [ ! -s "$prefix-ANDROIDRUNTIME-LIBC.txt" ]; then
    echo "No matching crash records were present in the retained log buffers." >> "$prefix-METADATA.txt"
  fi
done

echo "Captured filtered Android crash buffers for ${#DEVICES[@]} connected device(s)."

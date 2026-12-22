import { invoke } from "@tauri-apps/api/core";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

export type Lang = "ko" | "en";
const KEY = "scar-command.lang";

/** English text -> Korean. Keys are the English source strings used in the UI. */
const KO: Record<string, string> = {
  // AMD GPU
  "AMD GPU": "AMD GPU",
  "Telemetry & tuning": "모니터링 및 튜닝",
  "Flashing": "깜박임",
  "Spectrum Cycle": "스펙트럼 순환",
  "Saved to device": "장치에 저장됨",
  "Applied": "적용됨",
  "ASUS GPU Aura RGB": "ASUS GPU Aura RGB 조명",
  "LED color": "LED 색상",
  "Save to device": "장치에 저장",
  "GPU Performance & Fan Settings": "GPU 성능 및 팬 설정",
  "Power Limit": "전력 제한",
  "Max Core Clock": "최대 코어 클럭",
  "Max Memory Clock": "최대 메모리 클럭",
  "Zero RPM": "팬 정지 (Zero RPM)",
  "Fan curve": "팬 곡선",
  "Apply": "적용",
  "Reset to Default": "기본값으로 초기화",
  "Edge": "GPU 온도",
  "Hotspot": "핫스팟",
  "Memory temperature": "메모리 온도",
  "Fan": "팬",
  "Chip power": "칩 전력",
  "GPU usage": "GPU 사용률",
  "Core clock": "코어 클럭",
  "Memory clock": "메모리 클럭",
  "Voltage": "전압",
  "VRAM": "비디오 메모리",
  "Fan temperatures must increase": "팬 곡선의 온도는 순서대로 높아져야 합니다",
  "Driver did not confirm settings": "드라이버에서 설정 적용을 확인할 수 없습니다",
  "Outside GPU limits": "GPU 허용 범위를 벗어났습니다",
  "AMD GPU unavailable": "AMD GPU를 사용할 수 없습니다",
  "Unsupported setting": "지원하지 않는 설정입니다",
  "Overdrive unavailable": "오버드라이브를 사용할 수 없습니다",

  // Titlebar / window
  "Minimize": "최소화",
  "Maximize": "최대화",
  "Restore": "복원",
  "Close": "닫기",
  "Language": "언어",

  // Sidebar
  "Dashboard": "대시보드",
  "Performance · GPU · Display": "성능 · GPU · 디스플레이",
  "Fans & Power": "팬 & 전력",
  "Fan curves · Power limits": "팬 커브 · 전력 제한",
  "RGB Lighting": "RGB 조명",
  "Aura compatible · Keyboard lighting": "Aura 호환 · 키보드 조명",
  "NFC Key": "NFC 키",
  "Keystone II compatible · Shadow Vault": "Keystone II 호환 · Shadow Vault",
  "Settings": "설정",
  "Startup · Tray · Updates": "시작 · 트레이 · 업데이트",
  "Unsupported · No NFC reader": "미지원 · NFC 리더 없음",
  "Unsupported": "미지원",
  "Hardware Links": "하드웨어 연결",
  "CONTROL SUITE": "컨트롤 스위트",
  "SUITE": "스위트",

  // Header titles
  "Command Center": "커맨드 센터",
  "Thermal & Power Matrix": "발열 & 전력 매트릭스",
  "RGB Lighting (Aura compatible)": "RGB 조명 (Aura 호환)",
  "NFC Key (Keystone II compatible)": "NFC 키 (Keystone II 호환)",
  "System Settings": "시스템 설정",
  "Detecting hardware...": "하드웨어 감지 중...",
  "NFC KEY · Unsupported": "NFC 키 · 미지원",
  "INSERTED": "삽입됨",
  "REMOVED": "분리됨",
  "NFC Standby": "NFC 대기",

  // Dashboard
  "Performance Profile": "성능 프로필",
  "SILENT": "저소음",
  "BALANCED": "밸런스",
  "TURBO": "터보",
  "Quiet · Battery": "저소음 · 배터리",
  "Balanced · Standard": "밸런스 · 표준",
  "Turbo · Max power": "터보 · 최대 퍼포먼스",
  "Quiet fans for library & work": "도서관·작업용 정숙 팬",
  "Balance of performance and thermals": "성능과 발열의 균형",
  "Full GPU power + max fans": "GPU 최대 성능 + 최대 팬",
  "ACTIVE": "사용 중",
  "CPU Load": "CPU 사용률",
  "CPU Fan": "CPU 팬",
  "GPU Fan": "GPU 팬",
  "CPU cooler": "CPU 쿨러",
  "GPU cooler": "GPU 쿨러",
  "iGPU / Eco Standby": "내장 GPU / Eco 대기",
  "GPU MUX Mode": "GPU MUX 모드",
  "Switching to Ultimate MUX requires a reboot.": "Ultimate MUX 전환 시 재부팅이 필요합니다.",
  "Display": "디스플레이",
  "Panel Overdrive (3ms)": "패널 오버드라이브 (3ms)",
  "Battery Limit": "배터리 충전 제한",
  "60% (max lifespan)": "60% (수명 최우선)",
  "80% (recommended)": "80% (권장)",

  // Fans & Power
  "Custom Fan Curve": "사용자 팬 커브",
  "Apply {target} Fan Curve": "{target} 팬 커브 적용",
  "CPU & GPU Power Limits": "CPU & GPU 전력 제한",
  "CPU Sustained Power (PL1 / SPL)": "CPU 지속 전력 (PL1 / SPL)",
  "CPU Peak Boost Power (PL2 / sPPT)": "CPU 순간 부스트 전력 (PL2 / sPPT)",
  "GPU Extra Power (Dynamic Boost)": "GPU 추가 전력 (Dynamic Boost)",
  "GPU Target Temperature": "GPU 목표 온도",
  "Max power the CPU can keep using steadily while gaming or working (lower = cooler & quieter)": "평소 게임·작업 시 CPU가 꾸준히 쓸 수 있는 최대 전력 (낮출수록 발열·소음 감소)",
  "Peak boost power for short bursts like launching apps or loading": "앱 실행·로딩 등 짧은 순간에 터지는 최대 부스트 전력",
  "Extra power supplied to the graphics card (higher = more FPS, but more heat)": "그래픽카드에 추가로 공급하는 전력 (높일수록 게임 프레임 상승, 발열 증가)",
  "Temperature the GPU aims to stay at (higher = more performance headroom, but hotter)": "GPU가 성능 제한 없이 버틸 목표 온도 (높일수록 성능 여유, 발열 증가)",
  "Apply Power Limits": "전력 제한 적용",

  // RGB
  "RGB Lighting · Aura compatible (VID_0B05 & PID_19B6)": "RGB 조명 · Aura 호환 (VID_0B05 & PID_19B6)",
  "HID INTERFACE READY": "HID 인터페이스 준비됨",
  "HID NOT DETECTED": "HID 감지 안 됨",
  "Static": "고정",
  "Breathing": "브리딩",
  "Color Cycle": "컬러 순환",
  "Rainbow": "레인보우",
  "Strobing": "스트로빙",
  "Off": "끄기",
  "Solid single color": "단색 고정",
  "Dual-color breathing": "듀얼 컬러 숨쉬기",
  "Spectrum cycle": "스펙트럼 순환",
  "Neon wave": "네온 웨이브",
  "Pulse blink": "펄스 점멸",
  "Turn lighting off": "조명 끄기",
  "Colors & Presets": "색상 & 프리셋",
  "Primary": "기본 색상",
  "Secondary": "보조 색상",
  "Crimson": "크림슨",
  "Cyber Cyan": "사이버 시안",
  "Plasma Violet": "플라즈마 바이올렛",
  "Toxic Neon": "톡식 네온",
  "Stealth White": "스텔스 화이트",
  "Brightness (0–3)": "밝기 (0–3)",
  "Level {n}": "레벨 {n}",
  "Effect Speed": "효과 속도",
  "slow": "느림",
  "medium": "보통",
  "fast": "빠름",
  "Apply RGB Lighting to Keyboard": "키보드에 RGB 조명 적용",

  // NFC Key
  "This device has no NFC Keystone reader, so NFC Key features were disabled automatically.": "이 기기에는 NFC 키스톤 리더가 없어 자동으로 비활성화되었습니다.",
  "Live UID:": "현재 UID:",
  "Registered:": "등록됨:",
  "Any NFC key": "모든 NFC 키",
  "None": "없음",
  "Enable automatic NFC Key actions": "NFC 키 자동 동작 활성화",
  "Allow only my registered NFC Key UID": "내 등록 NFC 키 UID만 허용",
  "Bind Current UID": "현재 UID 등록",
  "Shadow Vault (hidden virtual VHDX drive)": "Shadow Vault (가상 비밀 드라이브 VHDX)",
  "MOUNTED": "마운트됨",
  "LOCKED / HIDDEN": "잠김 / 숨김",
  "NOT CREATED": "생성 안 됨",
  "(Mounting/creating requires Windows UAC administrator approval)": "(마운트/생성 시 Windows UAC 관리자 권한 필요)",
  "Create 2GB Vault": "2GB 볼트 생성",
  "Mount": "마운트",
  "Unmount": "마운트 해제",
  "On NFC Key Insert": "NFC 키 꽂았을 때",
  "On NFC Key Remove": "NFC 키 뺐을 때",
  "Test": "테스트",
  "Auto-switch performance mode": "성능 모드 자동 전환",
  "Apply RGB lighting preset": "RGB 조명 프리셋 적용",
  "Auto-mount Shadow Vault virtual drive": "Shadow Vault 가상 드라이브 자동 마운트",
  "Open Explorer after mounting": "마운트 후 탐색기 자동 열기",
  "Auto-launch app/script": "지정 앱/스크립트 자동 실행",
  "e.g. C:\\Program Files\\Steam\\steam.exe": "예: C:\\Program Files\\Steam\\steam.exe",
  "Show gaming HUD notification": "게이밍 HUD 알림 표시",
  "Lock & hide Shadow Vault immediately (Unmount)": "Shadow Vault 즉시 잠금 · 숨김 (Unmount)",
  "Lock Windows immediately (LockWorkStation)": "Windows 화면 즉시 잠금 (LockWorkStation)",
  "Minimize all windows (Stealth mode)": "모든 창 최소화 (Stealth 모드)",
  "Switch performance mode": "성능 모드 전환",
  "Turn off / dim RGB lighting": "RGB 조명 끄기 / 낮추기",
  "Off (0%)": "끄기 (0%)",
  "Dim (33%)": "낮춤 (33%)",

  // Settings
  "Application & System Tray": "앱 & 시스템 트레이",
  "Launch at Windows startup": "Windows 시작 시 자동 실행",
  "Starts SCAR COMMAND quietly in the tray when you sign in to Windows (no admin rights needed)": "Windows 로그인 시 SCAR COMMAND를 트레이에서 조용히 자동 실행합니다 (관리자 권한 필요 없음)",
  "Startup setting error: ": "자동 실행 설정 오류: ",
  "Minimize to System Tray on Close": "닫을 때 시스템 트레이로 최소화",
  "Keeps NFC Key detection running in the background when the window is closed": "창을 닫아도 백그라운드에서 NFC 키 실시간 감지를 유지합니다",
  "Display language": "표시 언어",
  "Choose Korean or English for the interface": "인터페이스 언어를 한국어 또는 English로 선택합니다",
  "App Version:": "앱 버전:",
  "Config File:": "설정 파일:",
  "Detected Hardware:": "감지된 하드웨어:",
  "Supported": "지원",
  "Protocols:": "프로토콜:",

  // Updater
  "Software Update": "소프트웨어 업데이트",
  "Current version": "현재 버전",
  "Not checked yet.": "아직 업데이트를 확인하지 않았습니다.",
  "Checking for updates...": "업데이트 확인 중...",
  "You're on the latest version.": "최신 버전을 사용 중입니다.",
  "New version v{v} available": "새 버전 v{v} 사용 가능",
  "Automatic update check failed: ": "자동 업데이트 확인 실패: ",
  "Update check failed: ": "업데이트 확인 실패: ",
  " (check your internet connection and the GitHub Releases repository setting)": " (인터넷 연결 및 GitHub Releases 저장소 설정을 확인하세요)",
  "Downloading v{v}...": "v{v} 다운로드 중...",
  "Installed. Restarting...": "설치 완료. 앱을 재시작합니다...",
  "Update installation failed: ": "업데이트 설치 실패: ",
  "Check for updates": "업데이트 확인",
  "Update now & restart": "지금 업데이트 및 재시작",
  "Check for updates automatically on launch": "시작 시 자동으로 업데이트 확인",
  "Checks GitHub Releases for a new version when the app starts (default ON)": "앱을 켤 때 GitHub Releases에서 새 버전을 확인합니다 (기본 ON)",
  "Only GitHub Releases installers that pass signature verification (minisign) are applied.": "업데이트는 서명 검증(minisign)을 통과한 GitHub Releases 설치 파일만 적용됩니다.",

  // HUD toasts
  "Init error: ": "초기화 오류: ",
  "Config save error: ": "설정 저장 오류: ",
  "Performance Mode": "성능 모드",
  "ACPI Error: ": "ACPI 오류: ",
  "GPU Mode Error: ": "GPU 모드 오류: ",
  "Battery Charge Limit": "배터리 충전 제한",
  "Battery Limit Error: ": "배터리 제한 오류: ",
  "Limit not applied: ": "제한이 적용되지 않음: ",
  "Still charging above the limit ({pct}%)": "제한을 넘었는데 계속 충전 중 ({pct}%)",
  "Limit accepted by firmware": "펌웨어에 제한 적용됨",
  "Display Refresh": "디스플레이 주사율",
  "Display Error: ": "디스플레이 오류: ",
  "Panel Overdrive": "패널 오버드라이브",
  "Overdrive Error: ": "오버드라이브 오류: ",
  "{fan} Custom Fan Curve Applied": "{fan} 사용자 팬 커브 적용됨",
  "Fan Curve Error: ": "팬 커브 오류: ",
  "Power Limits Applied (PL1 {pl1}W / PL2 {pl2}W / GPU +{boost}W)": "전력 제한 적용됨 (PL1 {pl1}W / PL2 {pl2}W / GPU +{boost}W)",
  "Power Limit Error: ": "전력 제한 오류: ",
  "RGB Lighting Applied ({mode})": "RGB 조명 적용됨 ({mode})",
  "RGB HID Error: ": "RGB HID 오류: ",
  "NFC Key UID Bound: {uid}": "NFC 키 UID 등록됨: {uid}",
  "Vault Error: ": "볼트 오류: ",
  "Vault Mount Error: ": "볼트 마운트 오류: ",
  "Vault Unmount Error: ": "볼트 해제 오류: ",
  // Backend event / message strings
  "Keystone detected": "NFC 키 감지됨",
  "Slot empty": "NFC 키 분리됨",
  "No NFC/SmartCard reader found": "NFC/스마트카드 리더 없음",
  "WinSCard unavailable": "WinSCard 사용 불가",
  "Executed Insert actions": "삽입 동작 실행됨",
  "Executed Remove actions": "분리 동작 실행됨",

  // v1.1.0 Modular Capabilities & Drivers/BIOS
  "Laptop Mode": "노트북 모드",
  "Desktop Mode": "데스크톱 모드",
  "System & GPU": "시스템 · GPU",
  "Modules · Startup": "모듈 · 시작프로그램",
  "Drivers & BIOS": "드라이버 & BIOS",
  "ASUS Official API": "ASUS 공식 API",
  "Inactive": "비활성",
  "Motherboard & BIOS": "메인보드 & BIOS",
  "GPU Telemetry": "GPU 텔레메트리",
  "Integrated / Standby": "내장 그래픽 / 대기",
  "No active NVIDIA telemetry": "활성 NVIDIA 텔레메트리 없음",
  "Memory": "메모리",
  "Active Hardware Modules": "활성화된 하드웨어 모듈",
  "Support Model": "지원 모델",
  "Board": "메인보드",
  "ASUS Official Driver & BIOS Checker": "ASUS 공식 드라이버 & BIOS 확인",
  "This system is not detected as an ASUS laptop or ASUS motherboard.": "ASUS 노트북 또는 ASUS 메인보드가 감지되지 않았습니다.",
  "Detected ASUS Support Model": "감지된 ASUS 지원 모델",
  "Local BIOS Version": "현재 설치된 BIOS 버전",
  "Updates Available": "업데이트 있음",
  "Update Available": "업데이트 있음",
  "Up to Date": "최신",
  "Check": "확인",
  "Total": "전체",
  "Refresh": "새로고침",
  "Checking ASUS API...": "ASUS API 조회 중...",
  "Retry": "다시 시도",
  "Fetching official ASUS BIOS & Driver list...": "ASUS 공식 BIOS 및 드라이버 목록을 불러오는 중...",
  "Comparing against locally installed Windows driver versions": "Windows에 설치된 드라이버 버전과 비교하는 중입니다",
  "BIOS Firmware": "BIOS 펌웨어",
  "For safety, BIOS updates are never flashed automatically. Download the official ASUS package and follow the instructions with AC power connected.": "BIOS 업데이트는 안전을 위해 자동 실행하지 않습니다. 전원 어댑터를 연결한 상태에서 공식 파일을 받아 안내에 따라 진행하세요.",
  "Installed": "설치됨",
  "Latest": "최신",
  "Released": "출시일",
  "Download": "다운로드",
  "Official ASUS Drivers": "ASUS 공식 드라이버",
  "All": "전체",
  "No drivers match the selected filter.": "선택한 조건에 맞는 드라이버가 없습니다.",
  "Not matched": "미확인",
  "Opened official ASUS download link": "ASUS 공식 다운로드 링크를 브라우저에서 열었습니다",

  "Live Auto-Apply": "실시간 자동 적용",
  "Changes apply immediately to keyboard": "변경 시 키보드 조명에 즉시 반영됩니다",
  // v1.2.0 Power Options, Razer Mouse & Universal Keyboard
  "Power Options": "전원 옵션",
  "Plans · CPU Boost": "전원 계획 · CPU 부스트",
  "Razer Mouse": "레이저 마우스",
  "DPI · Battery · RGB": "DPI · 배터리 · RGB",
  "Keyboard": "키보드",
  "BT · Remap · Macros": "블루투스 · 리맵 · 매크로",
  "Windows Power Options": "Windows 전원 옵션",
  "Vendor-neutral power plan, CPU Turbo Boost, display/sleep timers, and lid actions": "제조사 무관 전원 관리 옵션 · CPU 터보 부스트 · 화면/절전 타이머 · 덮개 동작",
  "Windows Power Plans": "Windows 전원 관리 옵션",
  "CPU Processor Performance Boost Mode": "CPU 프로세서 성능 부스트 모드",
  "Plugged In (AC)": "전원 연결 시 (AC)",
  "On Battery (DC)": "배터리 사용 시 (DC)",
  "Disabled": "사용 안 함",
  "Enabled": "사용",
  "Aggressive": "적극적",
  "Efficient Enabled": "효율적 사용",
  "Efficient Aggressive": "효율적 적극적",
  "Screen Off & Sleep Timers": "화면 끄기 및 절전 타이머",
  "Screen Off": "화면 끄기",
  "Sleep": "절전 모드",
  "Never": "안 함",
  "Lid Close Action": "노트북 덮개 닫기 동작",
  "Do Nothing": "아무 것도 안 함",
  "Hibernate": "최대 절전 모드",
  "Shut Down": "시스템 종료",
  "Power Plan switched → {name}": "전원 계획 변경 → {name}",
  "CPU Turbo Boost updated": "CPU 터보 부스트 설정 반영됨",
  "Power timeouts updated": "화면 끄기/절전 타이머 반영됨",
  "Lid close action updated": "덮개 닫기 동작 반영됨",
  "Power Options Error: ": "전원 옵션 오류: ",
  "Razer Mouse Control": "레이저 마우스 제어",
  "Direct USB HID control (VID_1532 · zero Razer Synapse required)": "USB HID 직접 제어 (VID_1532 · Synapse 불필요)",
  "WIRELESS": "무선",
  "WIRED": "유선",
  "Battery": "배터리",
  "CHARGING": "충전 중",
  "Current DPI": "현재 DPI",
  "Polling Rate": "폴링 레이트",
  "DPI Sensitivity": "DPI 감도",
  "Logo RGB": "로고 RGB",
  "Spectrum": "스펙트럼",
  "Color": "색상",
  "Brightness": "밝기",
  "Razer DPI set → {dpi}": "레이저 DPI 적용 → {dpi}",
  "Polling Rate set → {hz} Hz": "폴링 레이트 적용 → {hz} Hz",
  "Razer HID Error: ": "레이저 HID 오류: ",
  "MSI Vigor RGB": "MSI Vigor RGB 조명",
  "Overlap / Rainbow": "오버랩 / 무지개",
  "Wave": "물결",
  "Radar": "레이더",
  "Whirlpool": "소용돌이",
  "Horizon": "수평선",
  "Ripple": "파문",
  "Reactive": "키 입력 반응",
  "Slow": "느리게",
  "Medium": "보통",
  "Fast": "빠르게",
  "MSI lighting applied": "MSI 조명 적용 완료",
  "Could not apply MSI lighting": "MSI 조명을 적용할 수 없습니다",
  "Universal Keyboard Control": "공용 키보드 제어",
  "Bluetooth & USB keyboard detection, Gaming Mode, OS-level key remapping & hotkey macros": "블루투스/USB 키보드 감지 · 게이밍 모드 · OS 레벨 키 리매핑 및 단축키 매크로",
  "HOOK ACTIVE": "훅 활성화",
  "HOOK STANDBY": "훅 대기",
  "Connected Keyboards": "연결된 키보드",
  "No external Bluetooth or USB keyboards detected (OS-level Gaming Mode & remapping still works on built-in keyboard)": "외장 블루투스/USB 키보드가 감지되지 않았습니다 (내장 키보드에서도 게이밍 모드·리매핑은 정상 작동)",
  "Bluetooth": "블루투스",
  "Gaming Mode": "게이밍 모드",
  "Windows Key Lock": "Windows 키 잠금",
  "Block Left & Right Win keys while gaming": "게임 중 왼쪽/오른쪽 Win 키 입력 차단",
  "Win Key Lock enabled": "Win 키 잠금 켜짐",
  "Win Key Lock disabled": "Win 키 잠금 꺼짐",
  "CapsLock Behavior": "CapsLock 동작",
  "Normal": "기본",
  "Disable": "비활성화",
  "→ Left Ctrl": "→ 왼쪽 Ctrl",
  "CapsLock mode updated": "CapsLock 동작 반영됨",
  "Custom Key Remapping": "사용자 키 리매핑",
  "Add": "추가",
  "Key remap added": "키 리매핑 추가됨",
  "Remap removed": "키 리매핑 삭제됨",
  "Hotkey Text Macros": "단축키 텍스트 매크로",
  "Macro label": "매크로 이름",
  "Text to type when triggered...": "단축키 입력 시 자동 타이핑할 텍스트...",
  "Hotkey macro added": "단축키 매크로 추가됨",
  "Macro removed": "매크로 삭제됨",
  "Keyboard Error: ": "키보드 오류: ",

  // Sidebar updates
  "Plans · Boost · Net Fix": "전원 · 부스트 · 통신 안정화",
  "ASUS · MS Catalog": "ASUS · MS 공식 카탈로그",

  // Network & Bluetooth Stabilization
  "Network & Bluetooth Stabilization": "네트워크 · 블루투스 안정화",
  "Fixes Wi-Fi, Bluetooth, and 2.5GbE LAN drops or wake glitches by disabling Windows power-saving traps in one UAC prompt.": "Windows 절전 옵션으로 인한 Wi-Fi·블루투스·2.5GbE 유선랜 끊김과 절전 복귀 오류를 UAC 1회로 일괄 안정화합니다.",
  "Stabilized": "안정화됨",
  "Needs Tuning": "점검 필요",
  "Apply All Stabilization": "원클릭 전체 안정화",
  "Applying...": "적용 중...",
  "Checking...": "점검 중...",
  "Windows Fast Startup": "Windows 빠른 시작",
  "Disabled (Recommended)": "꺼짐 (권장)",
  "Unknown": "확인 불가",
  "Re-enable": "다시 켜기",
  "Windows Power Plan (AC & DC)": "Windows 전원 관리 (AC & DC)",
  "PCIe Link State Power Mgmt": "PCIe 링크 상태 전원 관리",
  "Wireless Adapter Power Saving": "무선 어댑터 절전 모드",
  "USB Selective Suspend": "USB 선택적 절전",
  "Off / Max Perf": "끔 / 최대 성능",
  "Power Saving On": "절전 켜짐",
  "Device Power Management (WMI)": "장치 전원 관리 끄기 (WMI)",
  "USB Root Hubs · Bluetooth · Wi-Fi · LAN": "USB 루트 허브 · 블루투스 · Wi-Fi · 유선랜",
  "Admin required to inspect": "상태 조회에 관리자 권한 필요 (적용 시 일괄 반영)",
  "{done}/{total} disabled": "{done}/{total}개 절전 해제됨",
  "NIC Advanced Power Properties": "어댑터 고급 절전 속성",
  "Intel Wi-Fi (SMPS / U-APSD) · Realtek LAN (Green Ethernet / Power Saving / EEE)": "Intel Wi-Fi (SMPS / U-APSD) · Realtek 유선랜 (Green Ethernet / 절전 / EEE)",
  "No matching Intel/Realtek power-saving properties detected": "대상 Intel/Realtek 절전 속성이 감지되지 않았습니다",
  "Stabilization applied": "네트워크·블루투스 안정화 적용 완료",
  "Stabilization Error: ": "안정화 오류: ",
  "Fast Startup updated": "빠른 시작 설정 변경 완료",

  // Microsoft Update Catalog WHQL Drivers
  "Microsoft Update Catalog (Official WHQL .cab)": "Microsoft Update Catalog (공식 WHQL .cab)",
  "Queries official WHQL-signed drivers directly by PnP Hardware ID for Wi-Fi, Bluetooth, and Ethernet — newer than ASUS support pages. Downloads on-demand, verifies Authenticode signature, and installs via pnputil (1 UAC).": "ASUS 지원 페이지보다 최신인 Wi-Fi·블루투스·유선랜 공식 WHQL 서명 드라이버를 하드웨어 ID로 직접 조회합니다. 온디맨드 다운로드 후 디지털 서명을 검증하고 pnputil로 설치(UAC 1회)합니다.",
  "Scan Catalog": "카탈로그 조회",
  "Scanning Catalog...": "카탈로그 조회 중...",
  "No physical Wi-Fi, Ethernet, or Bluetooth adapters detected.": "감지된 물리 Wi-Fi, 유선랜, 블루투스 어댑터가 없습니다.",
  "Catalog WHQL": "카탈로그 WHQL",
  "Not Found": "미등록",
  "Verify & Install": "서명 검증 후 설치",
  "Reinstall WHQL": "WHQL 재설치",
  "Installing...": "설치 중...",
  "Auto re-disables Realtek LAN Green Ethernet & Power Saving after install": "설치 후 초기화되는 Realtek 유선랜 Green Ethernet·절전 모드를 자동 재해제합니다",
  "WHQL Verified": "WHQL 서명 검증됨",
  "Realtek power-saving re-disabled": "Realtek 절전 자동 재해제됨",
  "Catalog Install Error: ": "카탈로그 설치 오류: ",
  "Install All Updates ({n})": "업데이트 전체 한 번에 설치 ({n})",
  "Installing all... (1 UAC)": "전체 설치 중... (UAC 1회)",
  "Downloading, verifying signatures, then installing all updates with a single admin approval": "모든 업데이트를 다운로드·서명 검증한 뒤 관리자 승인(UAC) 1회로 한 번에 설치합니다",
  "{ok}/{total} installed": "{ok}/{total}개 설치 완료",
  "{n} failed": "{n}개 실패",
  "Reboot required to finish installation": "설치를 완료하려면 재부팅이 필요합니다",
  "Batch Install Error: ": "전체 설치 오류: ",
  "ASUS Official Drivers & BIOS": "ASUS 공식 드라이버 & BIOS",

};

export type TFunc = (key: string, vars?: Record<string, string | number>) => string;

interface Ctx {
  lang: Lang;
  setLang: (l: Lang) => void;
  t: TFunc;
}

const I18nContext = createContext<Ctx>({ lang: "ko", setLang: () => {}, t: (k) => k });

function readLang(): Lang {
  try {
    return localStorage.getItem(KEY) === "en" ? "en" : "ko";
  } catch {
    return "ko";
  }
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(readLang);

  const setLang = useCallback((l: Lang) => {
    setLangState(l);
    try {
      localStorage.setItem(KEY, l);
    } catch {}
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
    invoke("set_tray_language", { lang }).catch(() => {});
  }, [lang]);

  const t = useCallback<TFunc>(
    (key, vars) => {
      let s = lang === "ko" ? KO[key] ?? key : key;
      if (vars) {
        for (const [k, v] of Object.entries(vars)) s = s.split("{" + k + "}").join(String(v));
      }
      return s;
    },
    [lang],
  );

  const value = useMemo(() => ({ lang, setLang, t }), [lang, setLang, t]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n() {
  return useContext(I18nContext);
}

export function LanguageToggle({ compact = false }: { compact?: boolean }) {
  const { lang, setLang, t } = useI18n();
  const btn = (l: Lang, label: string) => (
    <button
      onClick={() => setLang(l)}
      aria-pressed={lang === l}
      className={
        "px-2 py-0.5 text-[10px] font-black tracking-widest rounded-xs transition-colors cursor-pointer " +
        (lang === l ? "bg-[#FF1744] text-white shadow-[0_0_10px_rgba(255,23,68,0.5)]" : "text-slate-400 hover:text-white")
      }
    >
      {label}
    </button>
  );
  return (
    <div
      className={"flex items-center gap-0.5 p-0.5 rounded-sm border border-white/15 bg-black/40 " + (compact ? "" : "shrink-0")}
      title={t("Language")}
      aria-label={t("Language")}
    >
      {btn("ko", "KO")}
      <span className="text-slate-600 text-[10px]">/</span>
      {btn("en", "EN")}
    </div>
  );
}

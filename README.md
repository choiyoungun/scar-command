# SCAR COMMAND

![SCAR COMMAND Dashboard](docs/screenshot-dashboard.png)

ASUS ROG Strix SCAR 게이밍 노트북을 위한 가벼운 하드웨어 제어 센터 (Rust + Tauri 2 + React)
A lightweight hardware control center for ASUS ROG Strix SCAR gaming laptops.

> **Disclaimer / 면책 조항**
> SCAR COMMAND is an **unofficial third-party open-source project; not affiliated with or endorsed by ASUSTeK Computer Inc.** ASUS, ROG, SCAR, Aura, and Keystone are trademarks of ASUSTeK Computer Inc. These names are used only to describe hardware compatibility.
> SCAR COMMAND는 **ASUSTeK Computer Inc.와 무관한 비공식 서드파티 오픈소스 프로젝트이며, ASUS의 보증이나 제휴를 받지 않았습니다.** ASUS, ROG, SCAR, Aura, Keystone은 ASUSTeK Computer Inc.의 상표이며, 본 프로젝트에서는 호환 대상 하드웨어를 설명하기 위한 용도로만 사용합니다.

## 기능 / Features

| 탭 Tab | 기능 Features |
| --- | --- |
| Dashboard | 성능 모드(Silent / Balanced / Turbo), 배터리 충전 제한, GPU 모드(Standard / Eco / Ultimate MUX), 주사율 전환, 패널 오버드라이브, CPU·GPU 실시간 온도·전력·사용량 |
| Fans & Power | CPU/GPU 팬 커브, 팬 RPM, CPU PL1/PL2, GPU Dynamic Boost, GPU 온도 목표 |
| RGB Lighting (Aura 호환) | Static, Breathing, Color Cycle, Rainbow, Strobing, Off · 색상, 밝기, 속도 |
| NFC Key (Keystone II 호환) | NFC 키 고유 UID 바인딩, 꽂기/뽑기 시 성능 모드·RGB·Shadow Vault 마운트/해제·앱 실행·화면 잠금·스텔스·HUD 알림 |
| Settings | Windows 시작 시 자동 실행, 트레이로 최소화, **소프트웨어 업데이트** (업데이트 확인 / 지금 업데이트 및 재시작 / 시작 시 자동 확인) |
| System tray | 열기, 성능 모드 전환, 종료 |

- 하드웨어 제어는 ASUS System Control Interface(ATKACPI), ASUS RGB HID 장치, Windows 스마트카드(WinSCard) NFC API를 직접 사용하는 **독립 Rust 구현**입니다.
- NFC Key 기능은 NFC 리더가 있는 모델(예: SCAR 17 SE G733CX)에서만 동작하며, 리더가 없는 모델에서는 해당 기능만 비활성화됩니다.

## 설치 / Installation

1. [Releases](../../releases/latest) 페이지에서 `SCAR COMMAND_<version>_x64-setup.exe` (NSIS 설치 파일)를 내려받아 실행합니다.
2. 성능 모드·팬·배터리 제한·RGB 제어에는 **ASUS System Control Interface v3** 드라이버가 필요합니다.
3. 설치 후에는 앱의 **Settings → 소프트웨어 업데이트**에서 새 버전을 확인하고 원클릭으로 업데이트할 수 있습니다.

## 자동 업데이트 / Auto-update

- 앱은 GitHub Releases의 `latest.json`을 확인해 새 버전을 찾고, 서명(minisign)이 검증된 설치 파일만 설치한 뒤 재시작합니다.
- 업데이트 엔드포인트: `src-tauri/tauri.conf.json` → `plugins.updater.endpoints`
- 서명 개인 키는 저장소에 포함되지 않으며, GitHub Actions 시크릿 `TAURI_SIGNING_PRIVATE_KEY`로만 사용됩니다.

## 릴리스 만들기 / Publishing a release

```bash
git tag v1.0.1
git push origin v1.0.1
```

`v*` 태그가 푸시되면 `.github/workflows/release.yml`이 `windows-latest`에서 NSIS 설치 파일(`.exe`), 서명(`.sig`), `latest.json`을 빌드해 GitHub Release에 게시합니다. (Actions 탭에서 수동 실행 `workflow_dispatch`도 가능)

## 소스에서 빌드 / Build from source

요구 사항: Node.js 20+, Rust stable, Windows 10/11

```bash
npm ci
npm run build
cd src-tauri
cargo build --release --features custom-protocol
cargo test
```

설치 파일까지 만들려면 `npm run tauri build -- --bundles nsis` (서명하려면 `TAURI_SIGNING_PRIVATE_KEY` 환경 변수 필요).

## 감사의 말 / Acknowledgments

SCAR COMMAND는 독립적으로 작성된 Rust 구현이지만, 공개된 ASUS ACPI / HID 프로토콜(ATKACPI 장치 ID, RGB HID 패킷 형식 등)을 문서화해 준 오픈소스 커뮤니티에 감사드립니다. 특히:

- [seerge/g-helper](https://github.com/seerge/g-helper)
- [asus-linux](https://asus-linux.org/) 및 관련 프로젝트

## 라이선스 / License

[MIT](LICENSE)

## New in v1.1.0
- **Laptop / Desktop Auto-Switching (노트북 · 데스크톱 자동 전환 모듈):** Automatically detects form factor, motherboard, BIOS, ATKACPI, Aura HID, NFC Keystone, and NVIDIA GPU, dynamically enabling only the modules relevant to your PC (viewable in **Settings → Active Hardware Modules**).
- **ASUS Official Driver & BIOS Update Checker (ASUS 공식 드라이버 & BIOS 업데이트 확인):** Queries ASUS's official support API dynamically for any ASUS laptop (`G733CX`, `G713RS`, etc.) or ASUS desktop motherboard (`ROG STRIX`, `TUF`, `PRIME`), compares against locally installed Windows driver & BIOS versions, and provides direct official download links (BIOS is never auto-flashed for safety).

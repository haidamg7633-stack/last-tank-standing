# BÁO CÁO ĐỒ ÁN — LAST TANK STANDING (3D Isometric Auto-Shooter)

## Bản nháp Mục 6.4 và Mục 6.5

> **Ghi chú về đánh số mục:** Bản nháp giữ nguyên số mục **6.4** và **6.5** theo đề cương. Nếu trong cấu trúc báo cáo chính thức, Chương 6 chỉ dành cho *thiết kế và sản xuất tài nguyên mỹ thuật* còn phần *tích hợp – kiểm thử* được tách thành chương riêng, có thể đổi số như sau: 6.4 → **7.1. Tích hợp tài nguyên vào game**, 6.5 → **7.2. Hoàn thiện prototype và kiểm tra kỹ thuật**. Khi đó các tiểu mục (6.4.x → 7.1.x), bảng (Bảng 6.x → Bảng 7.x) và hình (Hình 6.x → Hình 7.x) cũng đổi tiền tố tương ứng.
>
> **Nguồn dữ liệu:** Số liệu trong bản nháp được trích trực tiếp từ mã nguồn và thư mục dự án tại thời điểm quét (09/12/2026): `RULES.md`, `package.json`, `public/assets/`, `src/config/assetsManifest.ts`, `src/config/gameConfig.ts`, `src/core/`, `src/world/`, `src/entities/`, `src/ui/`, `src/vfx/`, `src/utils/`. Thư mục dự án **chưa được khởi tạo Git** (lệnh `git log` trả về `not a git repository`), vì vậy báo cáo không trích dẫn lịch sử commit; quá trình phát triển được mô tả dựa trên các chú thích kỹ thuật còn lưu trong mã nguồn.

---

## 6.4. Tích hợp tài nguyên vào game

Sau giai đoạn dựng hình, dựng chất liệu và xuất bản tài nguyên mỹ thuật ở các mục trước, bước tiếp theo là đưa toàn bộ tài nguyên đó vào môi trường chạy thực tế của trò chơi. Đối với một đồ án thiết kế mỹ thuật game 3D, đây là khâu kiểm chứng quan trọng nhất: một mô hình chỉ thực sự "hoàn thành" khi nó hiển thị đúng tỷ lệ, đúng hướng, đứng vững trên mặt đất, phản ứng ánh sáng đúng như thiết kế và vận hành trơn tru cùng cơ chế chơi. Mục này trình bày kiến trúc kỹ thuật làm nền tảng cho việc tích hợp, quy trình nạp và chuẩn hóa từng nhóm tài nguyên 3D, cũng như cách hệ thống giao diện (UI/UX) và hiệu ứng hình ảnh (VFX) được gắn kết với tầng logic của trò chơi.

### 6.4.1. Kiến trúc kỹ thuật và quy chuẩn quản lý tài nguyên

#### a) Nền tảng công nghệ

Trò chơi được phát triển dưới dạng ứng dụng web chạy trực tiếp trên trình duyệt, không cần cài đặt. Lựa chọn này giúp sản phẩm dễ trình diễn, dễ chia sẻ cho hội đồng và người chơi thử, đồng thời buộc người thực hiện phải tối ưu tài nguyên mỹ thuật ở mức phù hợp với giới hạn của WebGL. Bảng 6.1 tổng hợp các công nghệ chính được sử dụng.

**Bảng 6.1. Công nghệ sử dụng trong dự án**

| Thành phần | Công nghệ / Phiên bản | Vai trò trong dự án |
|---|---|---|
| Công cụ build & máy chủ phát triển | Vite 6.4.6 (khai báo `^6.0.3`, cấu hình `base: './'`) | Chạy máy chủ phát triển (cổng 5173) với cơ chế nạp lại nóng; đóng gói sản phẩm với đường dẫn tương đối vào thư mục `dist` |
| Ngôn ngữ lập trình | TypeScript 5.9.3, chế độ `strict` | Kiểm tra kiểu dữ liệu chặt chẽ, bật `noUnusedLocals`, `noUnusedParameters`; lệnh build chạy `tsc && vite build` |
| Thư viện đồ họa 3D | Three.js r170 (`three@0.170.0`) | Dựng cảnh, camera, ánh sáng, bóng đổ, vật liệu PBR; nạp mô hình `.glb` qua `GLTFLoader` |
| Giao diện người dùng | HTML/CSS thuần (khoảng 12.060 dòng CSS) | Toàn bộ menu, HUD, thẻ nâng cấp, hội thoại hướng dẫn, màn hình tải và biên bản trận được dựng bằng lớp DOM phủ trên canvas WebGL |
| Âm thanh | Web Audio API + 10 tệp `.mp3` SFX + 4 tệp `.m4a` BGM | Bộ máy hiệu ứng âm thanh thủ tục kết hợp mẫu âm thanh (`SfxManager`) cùng bộ phát nhạc nền streaming có fade và ducking (`BgmManager`) |
| Phông chữ | Google Fonts: Big Shoulders Stencil, Be Vietnam Pro | Hệ thống typography thống nhất (xem 6.4.3) |
| Môi trường chạy | Node.js 22.14 (phát triển), trình duyệt hỗ trợ WebGL 2 | — |

Về quy mô, mã nguồn gồm **100 tệp TypeScript với khoảng 50.900 dòng**, trong đó hai nhóm lớn nhất là giao diện (`src/ui/`, 19 tệp, khoảng 10.470 dòng) và hiệu ứng hình ảnh (`src/vfx/`, 30 tệp, khoảng 9.890 dòng). Tỷ trọng này phản ánh đúng định hướng của đồ án: phần lớn công sức kỹ thuật được dành cho việc hiển thị, dàn dựng trải nghiệm và truyền tải chất lượng mỹ thuật, thay vì chỉ tập trung vào luật chơi.

**Bảng 6.2. Phân bố mã nguồn theo phân hệ**

| Thư mục | Số tệp | Số dòng (xấp xỉ) | Nội dung chính |
|---|---:|---:|---|
| `src/core/` | 7 | 6.030 | Bộ điều phối `GameEngine`, vật lý 2D, sinh vật cản, nhập liệu, lưu cài đặt, tiến trình và onboarding |
| `src/entities/` | 20 | 6.240 | Các cặp `*Logic.ts` / `*Visual.ts` cho Player, 3 loại quái, Boss, đạn, tên lửa, EXP |
| `src/world/` | 8 | 5.410 | Hiển thị bản đồ, địa hình lát gạch và môi trường theo biome, các phòng trưng bày 3D (Menu, Garage, Pause, Biên bản) |
| `src/ui/` | 19 | 10.470 | Các màn hình giao diện, hội thoại, tải bản đồ, băng kết quả và chuyển cảnh |
| `src/vfx/` | 30 | 9.890 | Hiệu ứng chiến đấu, môi trường và phản hồi thị giác |
| `src/config/` | 5 | 4.920 | `assetsManifest.ts`, `gameConfig.ts`, cấu hình biểu tượng, cộng hưởng kỹ năng và dữ liệu hội thoại |
| `src/audio/`, `src/systems/`, `src/logic/`, `src/utils/`, `src/experiments/` | 10 | 7.940 | Âm thanh (`SfxManager`, `BgmManager`), hệ thống nâng cấp, cơ chế môi trường/hội thoại, `AssetLoader`, `TankModelController` |

#### b) Nguyên tắc tách biệt tuyệt đối tầng Logic và tầng Visual

Ngay từ đầu dự án, người thực hiện xây dựng bộ quy tắc kiến trúc bắt buộc trong tệp `RULES.md`, trong đó nguyên tắc cốt lõi là **tách biệt hoàn toàn tầng Logic (dữ liệu, luật chơi) và tầng Visual (hình ảnh)**. Mỗi thực thể trong game được biểu diễn bằng một cặp tệp: tệp `*Logic.ts` chỉ xử lý toán học hai chiều trên mặt phẳng đất XZ (tọa độ `x, z`, góc xoay `rotationY`, máu, bán kính va chạm, thời gian hồi chiêu…) và **tuyệt đối không được import Three.js** hay nạp bất kỳ tệp 3D, texture, âm thanh nào; trong khi tệp `*Visual.ts` chỉ được *đọc* trạng thái từ Logic để cập nhật vị trí, góc xoay, hiệu ứng nhấp nháy, ẩn/hiện mô hình, và không bao giờ ghi ngược dữ liệu gameplay. Lớp `GameEngine` đóng vai trò bộ điều phối: sở hữu `Scene`, `Camera`, `WebGLRenderer`, vòng lặp `requestAnimationFrame` và đồng bộ vòng đời giữa danh sách Logic và danh sách Visual.

Dưới góc nhìn của người làm mỹ thuật, nguyên tắc này mang lại lợi ích rất rõ ràng. Thứ nhất, giai đoạn đầu có thể phát triển gameplay hoàn toàn bằng **khối hình học tạm (greybox placeholder)** đóng gói trong hàm `createPlaceholderMesh()`, trong khi mô hình thật vẫn đang được dựng. Thứ hai, khi mô hình `.glb` hoàn thiện được thả vào thư mục `public/assets/models/`, `AssetLoader` tự động phát hiện và thay thế khối tạm **mà không cần sửa bất kỳ dòng logic nào**; nếu tệp lỗi hoặc chưa tồn tại, game tự quay về khối tạm thay vì bị treo. Thứ ba, việc thay đổi, tinh chỉnh tài nguyên mỹ thuật (thay mô hình, đổi tỷ lệ, đổi màu hiệu ứng) không làm ảnh hưởng đến cân bằng game và ngược lại.

```mermaid
flowchart LR
    subgraph CFG["Tầng cấu hình"]
        AM["assetsManifest.ts\n(đường dẫn, offset, tỷ lệ)"]
        GC["gameConfig.ts\n(thông số gameplay và hiển thị)"]
    end
    subgraph LOGIC["Tầng Logic (không dùng Three.js)"]
        PL["PlayerLogic / EnemyLogic / BossLogic"]
        PH["PhysicsSystem / MapObstacleSystem"]
    end
    subgraph ENG["Bộ điều phối"]
        GE["GameEngine\n(Scene, Camera, Renderer, vòng lặp)"]
    end
    subgraph VIS["Tầng Visual (chỉ đọc)"]
        AL["AssetLoader\n(nạp và chuẩn hóa .glb)"]
        PV["PlayerVisual / BossVisual / LevelVisual"]
        FX["VFX và UI"]
    end
    GC --> LOGIC
    GC --> VIS
    AM --> AL
    LOGIC -- "trạng thái và sự kiện" --> GE
    GE -- "đồng bộ mỗi khung hình" --> PV
    GE -- "sinh hiệu ứng" --> FX
    AL --> PV
```

*Hình 6.1. Sơ đồ kiến trúc tách lớp Logic – Visual và luồng dữ liệu cấu hình*

[CHÈN HÌNH 6.2: Ảnh chụp cây thư mục `src/` trong VS Code, làm nổi bật các cặp tệp `PlayerLogic.ts` / `PlayerVisual.ts`, `BossLogic.ts` / `BossVisual.ts` và thư mục `config/`]

#### c) Tập trung hóa đường dẫn tài nguyên và thông số

Quy tắc thứ hai trong `RULES.md` là **không hardcode** (không viết số liệu "cứng" rải rác trong mã). Mọi đường dẫn tài nguyên và thông số căn chỉnh mô hình (`path`, `scale`, `rotationOffset`, `positionOffset`) bắt buộc khai báo tập trung trong `src/config/assetsManifest.ts`; mọi con số gameplay và hiển thị (tốc độ, máu, sát thương, tầm bắn, hitbox, thời lượng chuyển cảnh, màu sắc hiệu ứng, góc camera, kích thước đấu trường…) bắt buộc khai báo trong `src/config/gameConfig.ts` (khoảng 3.500 dòng). Cách tổ chức này biến hai tệp cấu hình thành "bảng điều khiển" duy nhất của dự án: khi cần thay một mô hình quái hay chỉnh màu tia điện của Boss, người thực hiện chỉ cần sửa một dòng dữ liệu.

**Bảng 6.3. Các bảng khai báo tài nguyên trong `assetsManifest.ts`**

| Bảng khai báo | Phạm vi | Trường dữ liệu chính |
|---|---|---|
| `ASSETS_MANIFEST` | 11 khóa thực thể: `player`, `enemy`, `rangedEnemy`, `chargerEnemy`, `boss`, `boss2`, `boss3`, `projectile`, `enemyProjectile`, `missile`, `expOrb` | `path` (null nếu dùng mô hình thủ tục), `scale`, `rotationOffset`, `positionOffset` |
| `MAP_BIOME_ASSETS` / `MAP_TERRAIN_MANIFEST` | 3 biome: `forest` (`rung-ram`), `desert` (`sa-mac`), `moon` (`mat-trang`) | `targetExtentXZ`, `heightScaleY`, `surfaceAlignRatio`, `surfaceOffsetY`, danh sách vật cản của biome |
| `MAP_OBSTACLES_MANIFEST` | 18 vật cản theo biome | `mapId`, `visualRadiusMultiplier`, `groundEmbedY`, `maxHeightToDiameterRatio` |
| `UI_ASSETS_MANIFEST` | Logo, nút bấm, thẻ nâng cấp, chi tiết vector | Đường dẫn PNG/SVG |
| `UPGRADE_ICONS_MANIFEST` | 11 biểu tượng (3 nhánh module + 8 dòng chỉ số) | Đường dẫn PNG hoặc `null` để dùng vector dự phòng |
| `MAP_THUMBNAILS_MANIFEST` | Ảnh xem trước 3 bản đồ | Hiện để `null`, giao diện tự vẽ bản đồ chiến thuật dạng SVG |
| `BGM_ASSETS_MANIFEST` | 4 bản nhạc nền (`main`, `rung-ram`, `sa-mac`, `mat-trang`) | Đường dẫn tương đối `./assets/audio/*.m4a` |
| `DIALOGUE_PORTRAIT_MANIFEST` | 4 biểu cảm chân dung nhân vật "Tiến sĩ Hoàng" (`vui-1`, `vui-2`, `nghiem-tuc`, `tuc-gian`) | Đường dẫn tương đối `./assets/textures/*.png` |

Đáng chú ý, các đạn, tên lửa và quả cầu kinh nghiệm hiện được khai báo `path: null`. Đây là quyết định có chủ đích: những vật thể nhỏ, xuất hiện với số lượng lớn và chuyển động nhanh được dựng bằng hình học thủ tục kết hợp hiệu ứng phát sáng (ví dụ `MissileRocketBuilder.ts` dựng tên lửa có 4 cánh đuôi và loa phụt), vừa nhẹ hơn mô hình nạp từ tệp, vừa cho phép đổi màu theo trạng thái nâng cấp; khung khai báo vẫn được giữ sẵn để thay bằng mô hình `.glb` trong tương lai.

### 6.4.2. Tích hợp tài nguyên 3D (Nhân vật, Quái, Boss, Môi trường)

#### a) Thống kê tài nguyên thực tế trong `public/assets/`

Toàn bộ tài nguyên của trò chơi được đặt trong thư mục `public/assets/` với tổng dung lượng khoảng **213,70 MB** (69 tệp thực tế, không tính các tệp giữ chỗ `.gitkeep`), chia thành ba nhóm lớn: mô hình 3D (`models/`), hình ảnh 2D (`textures/`) và âm thanh (`audio/`). Toàn bộ đường dẫn trong `assetsManifest.ts` sử dụng dạng tương đối (`./assets/...`) tương thích với cấu hình `base: './'` của Vite để chạy ổn định trên mọi nền tảng lưu trữ tĩnh như Netlify hoặc itch.io. Bảng 6.4 thống kê chi tiết theo nhóm.

**Bảng 6.4. Thống kê tài nguyên trong `public/assets/` (đơn vị MB = 1.048.576 byte)**

| Nhóm | Thư mục | Định dạng | Số tệp | Dung lượng | Tệp tiêu biểu | Trạng thái sử dụng |
|---|---|---|---:|---:|---|---|
| Xe tăng người chơi | `models/` | `.glb` | 1 | 4,86 | `player_full.glb` | Đang dùng (chứa thân, tháp pháo, 6 bộ sơn, 8 module) |
| Phiên bản xe tăng trung gian | `models/` | `.glb` | 3 | 4,65 | `player.glb`, `player_default.glb`, `player_fix.glb` | Không được tham chiếu trong mã (bản lưu trữ) |
| Quái thường | `models/` | `.glb` | 3 | 8,17 | `quai-01.glb` (4,55), `quai-02.glb` (1,70), `quai-03.glb` (1,92) | Đang dùng |
| Boss | `models/` | `.glb` | 3 | 16,61 | `boss-01.glb` (6,28), `boss-02.glb` (5,77), `boss-03.glb` (4,56) | Đang dùng |
| Địa hình (terrain) | `models/maps/` | `.glb` | 3 | 78,18 | `rung-v02.glb` (31,13), `samac-v2.glb` (39,12), `map-mat-trang.glb` (7,93) | Đang dùng (bản Rừng và Sa mạc đã nâng cấp sang bản v2 chi tiết cao) |
| Vật cản biome Rừng | `models/maps/` | `.glb` | 7 | 30,84 | `da-rung-1/02/04`, `da-rung-nho-01/02`, `bui-cay`, `tram-rung` (11,45) | Đang dùng |
| Vật cản biome Sa mạc | `models/maps/` | `.glb` | 6 | 28,62 | `da-samac-01/02/03`, `da-samac-nho-01/02`, `thap-samac` | Đang dùng |
| Vật cản biome Mặt trăng | `models/maps/` | `.glb` | 5 | 25,20 | `da-mtrang-03`, `da-mtrang-nho-01/02`, `ten-lua-map-mtrang`, `tram-mtrang` (11,28) | Đang dùng |
| Biểu tượng nâng cấp | `textures/icons/` | `.png` | 10 | 0,01 | `hoa-luc.png`, `thiet-giap.png`, `xung-kich.png`… | Đang dùng |
| Tài nguyên giao diện | `textures/ui/` | `.png`, `.svg` | 9 | 1,01 | `btn-basic-ref.png`, `upgrade-card-ref.png`, `btn-chevron.svg`… | Đang dùng |
| Logo & chân dung hội thoại | `textures/` | `.png` | 5 | 1,71 | `logo.png` (0,02), `vui-1.png`, `vui-2.png`, `nghiem-tuc.png`, `tuc-gian.png` | Đang dùng (Splash + hệ thống hội thoại Tiến sĩ Hoàng) |
| Hiệu ứng âm thanh (SFX) | `audio/sfx/` | `.mp3` | 10 | 0,37 | `shot-fire.mp3`, `explosion.mp3`, `closed-door.mp3`… | Đang dùng (`SfxManager`) |
| Nhạc nền (BGM) | `audio/` | `.m4a` | 4 | 13,46 | `main-bgm.m4a` (2,73), `bgm-rung.m4a` (2,63), `bgm-samac.m4a` (5,58), `bgm-mtrang.m4a` (2,52) | Đang dùng (`BgmManager`, tự chuyển bài theo màn hình và bản đồ) |
| **Tổng** | | | **69** | **≈ 213,7** | | |

Về **quy ước đặt tên**, dự án thống nhất dùng tiếng Việt không dấu, viết thường, nối bằng gạch ngang, giúp đọc tên tệp là hiểu ngay nội dung và cho phép mã nguồn phân loại tự động. Riêng hai mô hình địa hình nâng cấp sau này (`rung-v02.glb`, `samac-v2.glb`) có thêm hậu tố phiên bản `-v02`/`-v2` so với quy ước ban đầu `map-...` (còn giữ ở `map-mat-trang.glb`), nhưng vẫn được khai báo tập trung vào `MAP_TERRAIN_MANIFEST` nên không gây ảnh hưởng đến mã nguồn. Bảng 6.5 tóm tắt các quy ước này; đây cũng là "hợp đồng" giữa khâu dựng hình trong Blender và khâu lập trình.

**Bảng 6.5. Quy ước đặt tên tệp và node trong mô hình**

| Cấp độ | Quy ước | Ví dụ | Ý nghĩa kỹ thuật |
|---|---|---|---|
| Tệp địa hình | Tiền tố `map-` (hoặc tên biome kèm hậu tố phiên bản `-v2`/`-v02`) | `map-mat-trang.glb`, `rung-v02.glb`, `samac-v2.glb` | Khai báo vào `MAP_TERRAIN_MANIFEST` |
| Tệp vật cản | Loại + biome + số thứ tự; hậu tố `-nho-` cho biến thể nhỏ | `da-samac-01`, `da-rung-nho-02`, `thap-samac`, `tram-mtrang` | Từ khóa biome quyết định vật cản thuộc bản đồ nào |
| Từ khóa biome | `rung` (kèm `bui-cay`) / `samac` hoặc `sa-mac` / `mtrang` hoặc `mat-trang` | `da-rung-04`, `da-samac-03`, `ten-lua-map-mtrang` | Ánh xạ sang `mapId`: `rung-ram`, `sa-mac`, `mat-trang` |
| Tệp nhân vật | `quai-0X`, `boss-0X`, `player_full` | `quai-03.glb`, `boss-02.glb` | Khóa trong `ASSETS_MANIFEST` |
| Node thân xe / tháp pháo | `p-duoi` (phần dưới) / `p-tren` (phần trên) | Có trong `player_full.glb` và 3 tệp Boss | Cho phép xoay tháp pháo độc lập với thân xe |
| Node bộ sơn | Tiền tố `m-` + tên màu; vật liệu tiền tố `aiMau_` | `m-xanh-rung`, `m-do`, `m-bac`; `aiMau_vang` | Chuyển đổi màu sơn trong Garage |
| Node module nâng cấp | `atk-0X`, `def-0X`, `spd-0X` kèm hậu tố `-tren`/`-duoi` | `def-01-tren`, `def-01-duoi`, `atk-03` | Bật/tắt chi tiết 3D khi mở khóa nâng cấp |

[CHÈN HÌNH 6.3: Ảnh chụp thư mục `public/assets/models/maps/` trong File Explorer, hiển thị đủ 21 tệp `.glb` được sắp xếp theo tên để thấy rõ quy ước đặt tên địa hình và vật cản theo biome `samac`/`rung`/`mtrang`]

[CHÈN HÌNH 6.4: Ảnh chụp cửa sổ Outliner trong Blender của `player_full.glb`, mở rộng hai nhánh `p-tren` / `p-duoi` và các nhóm `m-*`, `atk-*`, `def-*`, `spd-*`]

#### b) Quy trình nạp tài nguyên qua `AssetLoader`

Lớp `AssetLoader` (`src/utils/AssetLoader.ts`) là cầu nối duy nhất giữa thư mục tài nguyên và cảnh 3D. Quy trình nạp được chia làm hai giai đoạn nhằm cân bằng giữa thời gian khởi động và trải nghiệm chuyển màn. Ở **giai đoạn khởi động** (`preloadAll()`), ngay khi trang web mở, toàn bộ thực thể trong `ASSETS_MANIFEST` được tải song song bằng `Promise.all`, gồm xe tăng người chơi, 3 loại quái và cả 3 Boss (tổng khoảng 29,6 MB); ngay sau đó hệ thống tính toán hệ số chuẩn hóa tỷ lệ cho quái và Boss. Ở **giai đoạn theo nhu cầu** (`preloadMapAssets(mapId, onProgress)`), chỉ khi người chơi bấm "Xuất kích" từ màn Chọn Màn, hệ thống mới tải địa hình và toàn bộ vật cản của *đúng biome được chọn* (từ 33,1 MB ở Mặt trăng đến 67,7 MB ở Sa mạc), đồng thời phát tín hiệu tiến độ có trọng số (địa hình 45%, vật cản 40%, Boss 15%) để cập nhật mượt lên thanh tải phần trăm trên giao diện.

Mỗi mô hình chỉ được tải và phân tích **một lần duy nhất** rồi lưu vào bộ nhớ đệm dạng "mẫu" (template cache); các thực thể xuất hiện sau đó đều được nhân bản bằng `clone(true)`, chia sẻ chung dữ liệu hình học và vật liệu. Bộ đệm các yêu cầu đang chờ (`pendingLoads`) đảm bảo nếu nhiều thành phần cùng yêu cầu một mô hình thì chỉ phát sinh một lượt tải mạng. Ngoài ra, `AssetLoader` có hai lớp bảo vệ quan trọng: kiểm tra `Content-Type` để loại trừ trường hợp máy chủ Vite trả về trang HTML (mã 200) cho tệp không tồn tại, và kiểm tra **4 byte đầu tệp** (`glTF` đối với tệp nhị phân `.glb`) trước khi giao cho `GLTFLoader` phân tích. Mọi lỗi đều được "nuốt" an toàn và trả về `null`, để tầng Visual dùng khối tạm thay thế.

Để mô hình PBR (vật liệu kim loại/nhám) xuất ra từ Blender hiển thị đúng như trong phần mềm dựng hình, `GameEngine` cấu hình bộ dựng hình với không gian màu `SRGBColorSpace`, ánh xạ tông màu điện ảnh `ACESFilmicToneMapping` (độ phơi sáng 1,08), bóng đổ mềm `PCFSoftShadowMap` và đặc biệt là **ánh sáng môi trường IBL** sinh từ `RoomEnvironment` qua `PMREMGenerator`. Nếu thiếu bản đồ môi trường này, các bề mặt kim loại của xe tăng sẽ gần như đen kịt vì không có gì để phản chiếu.

#### c) Chuẩn hóa tỷ lệ và căn mặt sàn

Các mô hình được dựng bởi nhiều phiên làm việc khác nhau nên kích thước gốc trong tệp không đồng nhất. Thay vì yêu cầu xuất lại mô hình mỗi khi cân chỉnh, dự án áp dụng cơ chế **chuẩn hóa tỷ lệ tương đối theo xe tăng người chơi**. Kích thước tham chiếu 1,0 được đo tự động từ hộp bao (bounding box) của phần thân xe mặc định trong `player_full.glb`, *loại trừ* các module nâng cấp đang ẩn và các bộ sơn không hoạt động (giá trị dự phòng 3,245 m). Mỗi mô hình quái và Boss được đo hộp bao, lấy cạnh lớn nhất và tính hệ số scale đồng nhất để đạt đúng tỷ lệ thiết kế; đồng thời dịch tâm về giữa trục XZ và dịch đáy hộp bao về đúng `y = 0`, đáp ứng quy chuẩn "tâm gốc ở đáy giữa" của `RULES.md` (1 đơn vị = 1 m, mặt đất tại `y = 0`).

**Bảng 6.6. Tỷ lệ chuẩn hóa nhân vật so với xe tăng người chơi**

| Thực thể | Tệp mô hình | Tỷ lệ so với Player | Vai trò thiết kế |
|---|---|---:|---|
| Xe tăng người chơi | `player_full.glb` | 1,0× (tham chiếu) | Nhân vật chính, cá nhân hóa được |
| Quái cận chiến (lưỡi cưa) | `quai-01.glb` | 0,5× | Số lượng đông, áp lực bao vây |
| Quái tầm xa | `quai-02.glb` | 0,6× | Bắn tụ lực từ xa |
| Quái lao húc (mũi khoan) | `quai-03.glb` | 1,0× | Kích thước ngang Player để cảnh báo mối đe dọa |
| Boss 01 – Tổng Lệnh · Sa Mạc | `boss-01.glb` | 3,0× | Boss biome Sa mạc |
| Boss 02 – Bóng Tối · Nguyệt Thực | `boss-02.glb` | 3,0× | Boss biome Mặt trăng |
| Boss 03 – Ám Ảnh · Đại Ngàn | `boss-03.glb` | 3,0× | Boss biome Rừng rậm |

Với **địa hình**, thay vì kéo giãn một tấm lưới duy nhất trên toàn bộ đấu trường (dễ làm nhòe chi tiết bề mặt và texture), phiên bản hoàn thiện sử dụng cơ chế **lát gạch địa hình đúng tỷ lệ thực bằng `THREE.InstancedMesh`** trong `MapEnvironmentVisual.buildInstancedGroundGrid()` kết hợp với bộ lọc dị hướng (`anisotropy` tối đa 8×) và chuẩn màu sRGB. Mỗi mô hình địa hình (`rung-v02.glb`, `samac-v2.glb`, `map-mat-trang.glb`) được đo hộp bao, chuẩn hóa về kích thước ô gạch chuẩn neo theo tỷ lệ xe tăng, xoay ngẫu nhiên tất định theo bội số 90° kèm biến thiên sắc độ nhẹ để xóa cảm giác lặp, và chồng mép 0,2% nhằm triệt tiêu khe hở 1 pixel dưới góc nhìn isometric. Mặt đỉnh cao nhất của địa hình được căn sát `y = 0` (có bù `yOffset` âm nhẹ), còn phần khung cấu hình kéo giãn một khối trong `MAP_TERRAIN_MANIFEST` (`heightScaleY` 0,11–0,14; `surfaceAlignRatio` 0,55–0,72) vẫn được duy trì làm phương án dự phòng; nhờ vậy toàn bộ vùng nhìn vượt xa đấu trường 110 × 110 m (cộng thêm lề mở rộng 74 m mỗi phía) luôn liền mạch, sắc nét và không bao giờ che khuất vệt xích xe hay decal mặt đất (`y = 0,05–0,08 m`).

Với **vật cản**, bán kính hiển thị được lấy từ tầng Logic (`MapObstacleSystem` sinh vị trí, góc xoay, tỷ lệ và bán kính hoàn toàn bằng toán học), sau đó nhân với `visualRadiusMultiplier` (0,94–0,96) để phần hình ảnh luôn nằm *bên trong* vòng va chạm, tránh hiện tượng thân xe "ăn" vào mặt đá. Chiều cao được giới hạn bởi `maxHeightToDiameterRatio` (0,85 cho bụi cây đến 1,65 cho tên lửa trên Mặt trăng) để các khối đá cao không che khuất tầm nhìn isometric. Cuối cùng, mỗi vật cản được cắm nhẹ xuống đất một khoảng `groundEmbedY` (0,05–0,12 m) giúp chân đá liền mạch với nền. Các vật cản lớn mang tính điểm nhấn như trạm nghiên cứu (`tram-rung`, `tram-mtrang`) và tháp sa mạc (`thap-samac`) còn được định cỡ theo bội số kích thước xe tăng (2,0× đến 3,4×) và giới hạn tối đa 2 cá thể mỗi màn.

**Bảng 6.7. Thông số địa hình và bố cục vật cản theo biome**

| Biome | Terrain | `heightScaleY` | `surfaceAlignRatio` | Kiểu bố cục vật cản | Số vật cản / màn | Không khí ánh sáng |
|---|---|---:|---:|---|---:|---|
| Rừng rậm (`rung-ram`) | `rung-v02.glb` | 0,11 | 0,72 | Cụm đảo (`island_clusters`) | 18–24 | Nền xanh rêu `#1e2c1c`, đèn ấm `#fff2cc` |
| Sa mạc (`sa-mac`) | `samac-v2.glb` | 0,14 | 0,55 | Dải chéo (`diagonal_bands`) | 14–18 | Nền cát `#d0a66e`, sương `FogExp2` mật độ 0,0042 |
| Mặt trăng (`mat-trang`) | `map-mat-trang.glb` | 0,14 | 0,68 | Rải rác (`scattered`) | 10–13 | Nền xám xanh `#252b36`, đèn lạnh `#f2f7ff` cường độ 1,72 |

[CHÈN HÌNH 6.5: So sánh trước/sau chuẩn hóa — bên trái là các mô hình quái, Boss nhập thẳng với kích thước gốc; bên phải là cùng các mô hình sau chuẩn hóa đứng cạnh xe tăng người chơi trên mặt sàn `y = 0`]

[CHÈN HÌNH 6.6: Ảnh chụp cùng một góc camera ở 3 biome (Rừng rậm, Sa mạc, Mặt trăng) để thể hiện sự khác biệt về địa hình, vật cản và không khí ánh sáng]

#### d) Đồng bộ cơ chế xoay tách tháp pháo / thân xe

Một đặc trưng mỹ thuật quan trọng của xe tăng là tháp pháo xoay độc lập với thân xe: thân xe đi theo hướng di chuyển trong khi nòng pháo luôn bám mục tiêu. Để hiện thực điều này, các mô hình được tách thành hai node `p-tren` (tháp pháo) và `p-duoi` (thân, xích). Tầng Logic quản lý hai góc riêng biệt — `bodyAngle` và `turretAngle` đối với Player, `hullAngle` và `turretAngle` đối với Boss — còn tầng Visual chỉ việc tìm hai node theo tên (không phân biệt hoa thường, chấp nhận `-`, `_`, `.`) và áp góc tương ứng.

Đối với **Player**, nếu trong tệp xuất ra `p-tren` không nằm dưới `p-duoi`, `PlayerVisual` dùng `attach()` để gắn tháp pháo vào thân xe mà vẫn giữ nguyên tư thế gốc từ Blender; nhờ đó tháp pháo "cưỡi" trên vòng quay của thân và xoay quanh đúng gốc trục do người dựng hình đặt. Thân xe xoay có quán tính (tốc độ 4,6 rad/s, gia tốc 16 rad/s²), tháp pháo xoay nhanh (18 rad/s) để cảm giác ngắm bắn nhanh nhạy. Vì tầng Logic không được dùng Three.js, các khoảng lệch hình học của mô hình — gốc thân `hullPivotOffsetZ = -0,255 m`, chân tháp `turretMountOffsetZ = -0,204 m`, đầu nòng cao 1,27 m và cách gốc tháp 1,88 m — được đo từ mô hình và ghi vào `gameConfig.ts`, đảm bảo viên đạn sinh ra đúng tại đầu nòng hình ảnh.

Đối với **3 Boss**, tháp pháo nặng nề bám mục tiêu chậm (1,1 rad/s) còn thân xe đuổi theo với độ trễ 1,0 giây (tốc độ 3,8 rad/s), tạo cảm giác khối lượng lớn. Do ba mô hình Boss có tạo hình nòng pháo khác nhau, mỗi biến thể được khai báo riêng trong `GAME_CONFIG.boss.variantsByMap` gồm gốc xoay tháp pháo và gốc bắn đạn/laser đo trực tiếp trên mô hình đã chuẩn hóa 3,0×. Một tình huống thực tế phát sinh là trong `boss-02.glb` hai tên node bị đặt ngược; thay vì sửa tệp, `BossVisual.bindBossParts()` so sánh tâm hộp bao theo trục Y của hai phần và luôn chọn phần nằm *cao hơn* làm tháp pháo.

**Bảng 6.8. Thông số đồng bộ tháp pháo và gốc bắn của từng Boss**

| Boss | Biome | Tệp | `turretPivotOffsetZ` (m) | Gốc bắn đạn / laser (x, y, z) (m) | Bảng màu hào quang tĩnh điện |
|---|---|---|---:|---|---|
| BOSS-01 · Tổng Lệnh · Sa Mạc | Sa mạc | `boss-01.glb` | −1,25 | (0; 3,20; 6,12) | Xanh dương, hòa trộn cộng (additive) |
| BOSS-02 · Bóng Tối · Nguyệt Thực | Mặt trăng | `boss-02.glb` | 0,01 | (0; 3,05; 4,85) | Đen than – xám đá, hòa trộn thường (normal) |
| BOSS-03 · Ám Ảnh · Đại Ngàn | Rừng rậm | `boss-03.glb` | −2,31 | (0; 3,00; 7,17) | Xanh chanh, hòa trộn cộng (additive) |

[CHÈN HÌNH 6.7: Chuỗi 3 ảnh chụp liên tiếp trong game cho thấy thân xe Player hướng một phía trong khi tháp pháo xoay bám mục tiêu ở phía khác]

[CHÈN HÌNH 6.8: Ảnh chụp cận 3 Boss trong trận, mỗi Boss đang khai hỏa để thấy đạn/laser xuất phát chính xác từ đầu nòng]

#### e) Gán texture và module cá nhân hóa xe tăng

Thay vì xuất nhiều tệp mô hình cho từng màu sơn và từng tổ hợp nâng cấp, người thực hiện gộp toàn bộ biến thể vào một tệp duy nhất `player_full.glb` (4,86 MB) và điều khiển bằng cơ chế ẩn/hiện node. Lớp `TankModelController` (`src/utils/TankModelController.ts`) được dùng chung cho mọi nơi hiển thị xe tăng (Garage, trong trận, màn Tạm dừng, Biên bản trận, Menu chính) với ba nhiệm vụ: (1) lập chỉ mục mọi nhóm sơn `m-*` trên cả `p-tren` lẫn `p-duoi` và chỉ hiển thị **duy nhất** một bộ sơn được chọn; (2) phát hiện và ẩn vĩnh viễn các mesh "mồ côi" mang vật liệu màu nằm ngoài nhóm `m-*` (ví dụ mesh `aiMau_xanh_rung` còn sót trong `p-duoi`), vốn là nguyên nhân gây hiện tượng nhấp nháy chồng bề mặt (z-fighting); (3) lập chỉ mục 8 nhóm module và bật/tắt đồng thời cả phần `-tren` lẫn `-duoi` của cùng một module khi người chơi mở khóa nâng cấp trong trận.

**Bảng 6.9. Ánh xạ module nâng cấp sang node 3D trong `player_full.glb`**

| Nhánh | Cấp | Tên nâng cấp trong game | Node 3D | Thể hiện hình ảnh |
|---|---|---|---|---|
| Hỏa lực (ATK) | I | Pháo Laser hạng nặng | `atk-01` | Nòng laser trên tháp pháo + hiệu ứng tụ lực |
| | II | Tên lửa dẫn đường | `atk-02` | Bệ phóng tên lửa trên nóc tháp |
| | III | Sóng xung kích hủy diệt | `atk-03` | Cụm phát xung + tia điện quanh thân |
| Thiết giáp (DEF) | I | Gia cố thân giáp | `def-01` | Giáp bổ sung trên cả thân và tháp |
| | II | Lá chắn năng lượng | `def-02` | Module lá chắn + vòm chắn khi trúng đòn |
| | III | Vòng tĩnh điện đại trường | `def-03` | Module phát điện + vòng tĩnh điện quanh xe |
| Xung kích (SPD) | I | Động cơ tăng áp | (không có mesh) | Thay bằng vệt xích xe trên mặt đất (`TankTrackMarksVfx`) |
| | II | Kích hoạt Dash | `spd-02` | Ống phụt phản lực + khói bánh xích |
| | III | Lướt bất tử | `spd-03` | Module động cơ + tia tĩnh điện quanh vỏ khi bất tử |

Lớp màu sơn không chỉ mang ý nghĩa thẩm mỹ mà còn được gắn với lối chơi thông qua **ma trận cộng hưởng Màu sơn × Bản đồ** (`MAP_COLOR_MATRIX`). Trên mỗi bản đồ, 6 màu được chia đều thành 3 trạng thái: *Ngụy trang* (quái chậm hơn 8%, vệt cảnh báo kéo dài thêm 15%), *Trung tính* (+5% sát thương, +5% tốc độ) và *Tương phản* (quái nhanh và tấn công dồn dập hơn 10% nhưng nhận +25% EXP). Chẳng hạn, sơn Vàng là ngụy trang trên Sa mạc nhưng lại tương phản ở Rừng rậm và Mặt trăng. Đây là một ví dụ cho thấy lựa chọn mỹ thuật (màu sơn hòa hợp hay tương phản với bối cảnh) được chuyển hóa trực tiếp thành chiến thuật chơi.

**Bảng 6.10. Ma trận cộng hưởng Màu sơn × Bản đồ**

| Bản đồ | Ngụy trang | Trung tính | Tương phản |
|---|---|---|---|
| Rừng rậm | Xanh rừng, Đen | Bạc, Xanh dương | Vàng, Đỏ |
| Sa mạc | Vàng, Bạc | Xanh rừng, Đỏ | Đen, Xanh dương |
| Mặt trăng | Bạc, Đen | Xanh rừng, Xanh dương | Vàng, Đỏ |

Ngoài ra, khi Player nhấp nháy bán trong suốt trong thời gian bất tử, `PlayerVisual` nhân bản vật liệu riêng cho xe trong trận để thay đổi độ trong suốt không lan sang mô hình đang trưng bày ở Garage — một chi tiết nhỏ nhưng cần thiết khi nhiều cảnh cùng dùng chung tài nguyên.

[CHÈN HÌNH 6.9: Lưới 6 ảnh chụp xe tăng trong Garage với 6 màu sơn: Xanh rừng, Xanh dương, Vàng, Đỏ, Đen, Bạc]

[CHÈN HÌNH 6.10: So sánh xe tăng cơ bản (chưa có module) và xe tăng đã mở khóa đầy đủ module của cả 3 nhánh (có thể chụp từ màn Menu chính, nơi hai phiên bản luân phiên xuất hiện)]

### 6.4.3. Tích hợp hệ thống UI/UX và VFX

#### a) Luồng giao diện hoàn chỉnh

Giao diện được xây dựng bằng HTML/CSS phủ trên canvas WebGL, kết hợp với các "phòng trưng bày" 3D riêng biệt dùng chung bộ dựng hình (`MainMenuVisual`, `GarageVisual`, `PauseVisual`, `MatchEndVisual`). Các phòng trưng bày này dựng mô hình `player_full.glb` thật với đúng màu sơn và module hiện tại, đặt trên bệ xoay có đèn rọi nhấp nháy đồng bộ với hiệu ứng ánh sáng 2D của giao diện, nhờ đó tài nguyên mỹ thuật được trình diễn xuyên suốt chứ không chỉ xuất hiện trong trận. Luồng màn hình được điều khiển bởi máy trạng thái `GameState` trong `GameEngine` (`TITLE`, `MENU`, `GARAGE`, `MAP_SELECT`, `STAGE_SELECT`, `UPGRADE`, `PLAYING`, `PAUSED`, `GAME_OVER`, `VICTORY`…).

```mermaid
flowchart LR
    A["Splash\n(TitleScreenUI)"] -- "Mờ đen 2s" --> B["Menu chính\n(HUD + MainMenuVisual)"]
    B -- "Cửa hầm" --> C["Garage\n(GarageUI + GarageVisual)"]
    C -- "Cửa hầm" --> D["Chọn Map\n(MapSelectUI)"]
    D -- "Trượt dọc" --> E["Chọn Màn\n(StageSelectUI)"]
    E -- "Trượt dọc" --> D
    E -- "Màn hình tải %\n(LoadingScreenUI)" --> F["Chọn nâng cấp khởi đầu\n(LevelUpUI)"]
    F --> G["In-game HUD\n(HUD + BossUI)"]
    G -- "CRT 1s" --> H["Tạm dừng\n(PauseUI + PauseVisual)"]
    H -- "CRT 1s" --> G
    G -- "Băng kết quả 1,7s\n(OutcomeBannerUI)" --> I["Biên bản trận\n(MatchEndUI + MatchEndVisual)"]
    I -- "Cửa hầm" --> C
    I -- "Mờ đen" --> B
```

*Hình 6.11. Luồng màn hình và kiểu chuyển cảnh tương ứng*

**Bảng 6.11. Các màn hình giao diện và chức năng chính**

| Màn hình | Thành phần mã | Nội dung và tương tác chính | Chuyển cảnh |
|---|---|---|---|
| Splash | `TitleScreenUI` | Nền `#1C1C1C`, logo và tiêu đề "LAST TANK / STANDING" hiện dần trong 2 s, dòng "NHẤN NÚT BẤT KỲ" nhấp nháy chu kỳ 2 s, tia lửa rơi từ mép trên mỗi 5 s | Mờ đen 2 s sang Menu |
| Menu chính | `HUD`, `MainMenuVisual` | Bệ trưng bày với đèn huỳnh quang 4 pha, luân phiên xe cơ bản và xe đầy đủ module sơn đen | Cửa hầm |
| Garage | `GarageUI`, `GarageVisual` | Kéo chuột xoay 360°, cuộn thu phóng (6,4–13,8 m), đặt tên xe (tối đa 12 ký tự) và số hiệu 01–99, 6 ô màu sơn | Cửa hầm |
| Chọn Map | `MapSelectUI` | Bảng tác chiến với 3 thẻ bản đồ, tiến độ "MÀN ĐÃ QUA", phím tắt 1/2/3 | Trượt dọc (320 ms ra / 380 ms vào) |
| Chọn Màn | `StageSelectUI` | 9 nút màn dạng lục giác (3 màn × 3 bản đồ), thông tin mục tiêu, kỷ lục thời gian, trạng thái khóa | Màn hình tải % |
| Màn hình tải trận | `LoadingScreenUI` | Thanh tiến độ 28 đoạn (`0% → 100%`) nội suy mượt từ `AssetLoader.preloadMapAssets()` (địa hình 45%, vật cản 40%, Boss 15%) và nạp trước BGM bản đồ | Mờ dần vào trận |
| Hội thoại hướng dẫn | `DialogueUI`, `DialogueLogic` | Lớp phủ kể chuyện & hướng dẫn lần đầu với chân dung 4 biểu cảm của Tiến sĩ Hoàng, lưu tiến trình qua `OnboardingManager` | Lớp phủ bật/tắt |
| Chọn nâng cấp | `LevelUpUI`, `SkillTreeUI` | 3 thẻ nâng cấp bay lên với đèn rọi, hiệu ứng xoay 360° khi chọn, cho phép đổi thẻ; sơ đồ lõi kỹ năng 3 tab | Mờ dần |
| In-game HUD | `HUD`, `BossUI` | Thanh máu dạng đoạn, giáp ảo, EXP 20 đoạn, đồng hồ, số tiêu diệt, ô kỹ năng; băng cảnh báo Boss 3 s, thanh máu Boss | — |
| Tạm dừng | `PauseUI`, `PauseVisual` | Phòng trưng bày xe hiện tại, tóm tắt nâng cấp đã chọn, các nút Tiếp tục / Cài đặt / Về Menu | Hiệu ứng tắt TV CRT 1 s |
| Cài đặt | `SettingsUI` | 4 tab Âm thanh, Hình ảnh, Điều khiển (đổi phím), Trợ năng; thanh trượt 24 đoạn | — |
| Băng kết quả & Biên bản trận | `OutcomeBannerUI`, `MatchEndUI`, `MatchEndVisual` | Chữ đập toàn màn hình "CHIẾN THẮNG" / "THẤT BẠI" (1,7 s) rồi mở "BIÊN BẢN TRẬN" với 4 chỉ số, dòng thời gian nâng cấp, nhãn "KỶ LỤC MỚI", xe cuối trận xoay trên bệ | Cửa hầm / Mờ đen |

**Hệ thống typography** được quy định trong mục 6 của `RULES.md` và khai báo bằng biến CSS trong `src/style.css`. Phông `--font-display` (**Big Shoulders Stencil**) — kiểu chữ khuôn tô (stencil) gợi liên tưởng đến ký hiệu sơn trên khí tài quân sự — được dùng cho tên game, tiêu đề lớn không dấu (`GARAGE`, `GAME OVER`) và các con số cần nhấn mạnh (đồng hồ, số tiêu diệt). Phông `--font-ui` (**Be Vietnam Pro**) được dùng cho toàn bộ nội dung tiếng Việt có dấu, nút bấm, HUD và mô tả nâng cấp, đảm bảo hiển thị dấu tiếng Việt chuẩn xác và dễ đọc ở cỡ chữ nhỏ. Mọi thành phần đều tham chiếu qua `var(--font-display)` hoặc `var(--font-ui)` thay vì khai báo font rời rạc. *(Ghi chú: `index.html` hiện còn nạp thêm phông Chakra Petch, được dùng ở 2 vị trí trong CSS; cần thống nhất lại với quy chuẩn hai phông trong bản hoàn thiện, hoặc bổ sung vào quy chuẩn nếu giữ lại.)* Bảng màu nút bấm cũng được chuẩn hóa: nút cơ bản dùng cánh vát xanh thép `#6baae6`, nút quan trọng (Xuất kích, Chơi lại, Thoát) dùng cánh vát cam đỏ `#e5562c`.

[CHÈN HÌNH 6.12: Ghép 4 ảnh chụp màn hình: Splash, Menu chính, Garage, Chọn Map]

[CHÈN HÌNH 6.13: Ghép 4 ảnh chụp màn hình: Chọn Màn, In-game HUD (đang đánh Boss), Tạm dừng, Biên bản trận]

[CHÈN HÌNH 6.14: Bảng mẫu typography — dòng "LAST TANK STANDING" bằng Big Shoulders Stencil và một đoạn mô tả nâng cấp tiếng Việt có dấu bằng Be Vietnam Pro]

**Chuyển cảnh cửa hầm (`DoorTransition`) và đồng bộ nạp tài nguyên bất đồng bộ** là giải pháp kết hợp chặt chẽ giữa thẩm mỹ quân sự và kỹ thuật tải dữ liệu. Về mặt thị giác, `DoorTransition` dựng hai cánh cửa thép bọc giáp bằng SVG khớp đúng tỷ lệ khung nhìn hiện tại, với đường ghép hình thang lồng khít, đinh tán và vô-lăng khóa 3 chấu; trình tự diễn ra theo bốn nhịp: đóng sập (420 ms), rung màn hình một lần khi khóa (220 ms, biên độ 9 px), giữ kín (tối thiểu 320 ms) và mở ra (520 ms), kết hợp âm thanh `closed-door.mp3` khớp chính xác thời lượng đóng. Về mặt kỹ thuật, phương thức `play(onClosed, onComplete)` được thiết kế để chờ tác vụ bất đồng bộ `Promise` trong `onClosed`: hai cánh cửa chỉ mở khi **cả hai** điều kiện hoàn tất là hết thời gian giữ tối thiểu và tác vụ chuẩn bị cảnh phía sau xong (`Promise.all`), hiện được dùng cho các luồng chuyển giữa Menu, Garage, Chọn Map và Biên bản trận. Riêng bước chuyển từ Chọn Màn vào trận — nơi dung lượng địa hình bản v2 lên tới 62–68 MB — bản hoàn thiện bổ sung màn hình triển khai `LoadingScreenUI` hiển thị thanh 28 đoạn (`0% → 100%`) nối trực tiếp vào callback tiến độ của `AssetLoader.preloadMapAssets()` và quá trình nạp trước nhạc nền bản đồ, giúp người chơi nắm rõ trạng thái tải thay vì chờ sau cánh cửa đóng kín. Ở cả hai cơ chế chuyển cảnh, mọi thao tác chuột và phím đều bị khóa hoàn toàn (cờ `isAnyTransitioning` chặn kích hoạt chồng chéo), và ngay khi hoàn tất hệ thống xóa trạng thái phím (`inputManager.clear()`) cùng mốc thời gian khung hình để tránh xe tự chạy hoặc bước mô phỏng bị nhảy vọt.

[CHÈN HÌNH 6.15: Chuỗi ảnh minh họa chuyển cảnh cửa hầm `DoorTransition` (đóng, khóa vô-lăng, mở sang Garage/Chọn Map) và màn hình tải 28 đoạn `LoadingScreenUI` khi xuất kích vào bản đồ]

#### b) Hiệu ứng VFX chiến đấu và ánh xạ sự kiện từ Logic sang Visual

Hệ thống VFX gồm 30 tệp trong `src/vfx/` cùng một số hiệu ứng gắn trực tiếp trong các lớp Visual. Phần lớn hiệu ứng được dựng thủ tục bằng hình học đơn giản, texture gradient vẽ bằng `CanvasTexture` và chế độ hòa trộn cộng (`AdditiveBlending`) để tạo cảm giác phát sáng theo phong cách stylized, thống nhất với ngôn ngữ tạo hình của mô hình. Bảng 6.12 phân nhóm các hiệu ứng chính.

**Bảng 6.12. Phân nhóm hiệu ứng VFX theo nguồn kích hoạt**

| Nhóm | Hiệu ứng tiêu biểu (tệp) | Sự kiện kích hoạt | Đặc điểm hình ảnh – kỹ thuật |
|---|---|---|---|
| Vũ khí người chơi | `MuzzleFlashVfx`, `LaserChargeVfx`, `ExperimentalLaserVisual`, `MissileChargeVfx`, `MissileLaunchVfx`, `MissileRocketBuilder`, `ShockwaveChargeVfx` | Bắn đạn chính, laser (`atk-01`), tên lửa (`atk-02`), sóng xung kích phím E (`atk-03`) | Tia lửa đầu nòng, tụ lực 1 s gắn vào node `p-tren` nên xoay theo tháp pháo |
| Nổ dùng chung | `StylizedExplosionVfx`, `Impact1Vfx`, `Impact2Vfx`, `ScorchMarksVfx`, `DestroyVfx` | Tên lửa, sóng xung kích, đòn Boss, quái chết | Nổ 4 pha 0,9 s; tối đa 48 phiên bản trong bể (pool); vết cháy sém tối đa 14 decal |
| Phòng thủ & di chuyển | `LaserShieldVfx`, `ImmortalArmorStaticVfx`, `DashJetThrusterVfx`, `WheelSmokeVfx`, `TankTrackMarksVfx`, `LevelUpPillarVfx` | `def-03`, `spd-03`, Dash, di chuyển, lên cấp | Ống phụt và khói tính theo góc thân `p-duoi`; vệt xích đổi màu bùn khi đi qua vũng lầy |
| Quái thường | `EnemySawSparksVfx`, `RangedChargeMuzzleVfx`, `ChargerDrillVortexVfx`, `ChargerDashVortexTrailVfx`, `EnemyElectricVfxSystem`, `EnemyHitFlashHelper`, `EnemyDeathFadeHelper` | Cưa ma sát (`quai-01`), tụ lực bắn (`quai-02`), lao húc (`quai-03`), trúng đòn, chết | Hào quang điện cho tối đa 80 quái chỉ trong 9 draw call; tia lửa cưa gộp 1 draw call |
| Boss | `BossAttackVfx`, hào quang trong `BossVisual`, `LightningBoltRenderer`, `StylizedElectricVfx`, `ObstacleDebrisVfx` | 4 đòn đánh, Phase 2, phá vật cản, Boss chết | Hào quang tĩnh điện theo màu biome; chuyển đỏ khi Phase 2 |
| Kỹ năng cộng hưởng | `SynergyPulseVfx`, `EvolvedSkillVfx` | Kích hoạt cộng hưởng, thức tỉnh kỹ năng | Vòng xung, mảnh vỡ lá chắn, dây hút EXP… |
| Môi trường | `MapEnvironmentVisual` | Bụi trôi (Mặt trăng), đom đóm và bùn (Rừng), bão cát (Sa mạc), mưa thiên thạch | Hạt `Points`, ribbon gió, sương `FogExp2` |

Hiệu ứng **tĩnh điện theo từng Boss** là ví dụ rõ nhất về sự kết nối giữa thiết kế màu và kỹ thuật hiển thị. Boss 01 (Sa mạc) và Boss 03 (Rừng rậm) dùng hào quang sáng màu với chế độ hòa trộn cộng, nổi bật trên nền tương ứng. Riêng Boss 02 (Mặt trăng) mang chủ đề "Nguyệt thực" nên dùng tia điện màu đen than viền xám đá; vì màu tối không thể hiển thị bằng hòa trộn cộng, hiệu ứng được chuyển sang chế độ hòa trộn thường (`NormalBlending`) với độ mờ đục cao (0,82–1,0) để vẫn sắc nét trên nền mặt trăng xám. Khi máu Boss giảm dưới 25%, **Phase 2 "Quá tải"** kích hoạt: hào quang chuyển sang đỏ thẫm (`#ef4444` / `#ff2a2a`), dòng chữ "TRẠNG THÁI QUÁ TẢI" nhấp nháy 11 Hz trong 2 s trên đầu Boss, ánh sáng toàn cảnh ngả dần sang tông đỏ ấm (cường độ pha 0,24) kèm viền tối màn hình, đồng thời Boss tung 2 đòn đánh cùng lúc. Bốn đòn đánh của Boss gồm: tên lửa vàng tự dẫn khổng lồ (đòn 1), vũng điện tĩnh trên mặt đất (đòn 2), tia laser vàng khổng lồ có dải cảnh báo đỏ (đòn 3) và ném bom rải thảm toàn bản đồ (đòn 4).

Về **ánh xạ sự kiện từ Logic sang Visual**, các lớp Logic không bao giờ tự tạo hiệu ứng mà chỉ trả về *dữ liệu sự kiện* thuần túy sau mỗi bước cập nhật: ví dụ `PlayerLogic.update()` trả về danh sách phát bắn `primaryShots`, yêu cầu bắn laser `laserShot`, xung điện `electricAuraPulse`, yêu cầu sóng xung kích; `BossLogic` phát ra các `BossBurstEvent`; `MapEnvironmentLogic` phát ra `MeteorImpactEvent`. `GameEngine` tiếp nhận, sinh đối tượng Logic tương ứng (đạn, tên lửa), sinh hiệu ứng hình ảnh và âm thanh, rồi đưa hiệu ứng vào danh sách `effects` theo một giao diện chung (`update(dt)`, `isFinished`, `dispose()`) để tự động cập nhật và giải phóng khi kết thúc. Các hiệu ứng duy trì (hào quang, vòng tĩnh điện, phụt phản lực) thì được Visual đọc trực tiếp từ cờ trạng thái của Logic mỗi khung hình (`isPhase2`, `isDashing`, `isCharging`…).

```mermaid
sequenceDiagram
    participant L as BossLogic
    participant E as GameEngine
    participant P as PhysicsSystem
    participant V as LevelVisual
    participant X as VFX và SFX
    L->>E: Trạng thái tia laser vàng (gốc, góc, độ dài, bề rộng)
    E->>P: collectSegmentIntersectingCircles(laser, mapObstacles)
    P-->>E: Danh sách vật cản bị trúng
    E->>E: Loại vật cản khỏi danh sách va chạm Logic
    E->>V: removeObstacleById(id)
    E->>X: spawnStylizedExplosion (scale giới hạn 0,65 đến 1,45)
    E->>X: ObstacleDebrisVfx theo bảng màu biome và âm thanh vỡ
```

*Hình 6.16. Trình tự xử lý sự kiện Boss phá hủy vật cản, minh họa cách ánh xạ Logic → Visual*

[CHÈN HÌNH 6.17: Ghép 3 ảnh chụp hào quang tĩnh điện của Boss 01 (xanh dương), Boss 02 (đen) và Boss 03 (xanh chanh) trong trận]

[CHÈN HÌNH 6.18: Ảnh chụp Boss ở Phase 2 với hào quang đỏ, dòng chữ "TRẠNG THÁI QUÁ TẢI" và tông ánh sáng đỏ toàn cảnh]

[CHÈN HÌNH 6.19: Ảnh chụp khoảnh khắc tia laser của Boss phá hủy một khối đá, có vụ nổ và mảnh vỡ low-poly]

[CHÈN HÌNH 6.20: Ghép ảnh các hiệu ứng vũ khí người chơi: laser `atk-01`, tên lửa `atk-02`, sóng xung kích `atk-03`, vòng tĩnh điện `def-03`, phụt phản lực Dash `spd-02`]

---

## 6.5. Hoàn thiện prototype và kiểm tra kỹ thuật

Sau khi tài nguyên được tích hợp, dự án bước vào giai đoạn hoàn thiện vòng lặp chơi, tối ưu hiệu năng và kiểm tra kỹ thuật. Mục tiêu của giai đoạn này là đưa ra một bản prototype chạy ổn định trên trình duyệt, thể hiện được đầy đủ chất lượng mỹ thuật đã thiết kế, đồng thời ghi nhận các lỗi phát sinh cùng giải pháp xử lý.

### 6.5.1. Hoàn thiện vòng lặp gameplay và prototype bản web

Vòng lặp chơi của *Last Tank Standing* thuộc thể loại **auto-shooter góc nhìn isometric**: người chơi chỉ điều khiển hướng di chuyển, xe tăng tự động ngắm và bắn mục tiêu gần nhất trong tầm 14 m (3,2 phát/giây). Mỗi trận bắt đầu bằng một lượt chọn nâng cấp khởi đầu, sau đó người chơi sống sót trước các đợt quái (tối đa 80 quái cùng lúc), nhặt kinh nghiệm để lên cấp và chọn nâng cấp. Khi đạt **500 lượt tiêu diệt**, vùng điện tĩnh đỏ bắt đầu thu hẹp trong 16 s từ bán kính 56 m về 28 m (đứng ngoài vùng mất 1 đơn vị máu mỗi giây); tiếp đó băng cảnh báo Boss hiện 3 s và Boss của biome tiến vào trung tâm. Người chơi **chiến thắng** khi hạ gục Boss (16.000 máu, có chuỗi nổ kết thúc 2,2 s) và **thất bại** khi thanh máu về 0; cả hai trường hợp đều dẫn tới Biên bản trận, đồng thời kỷ lục từng màn được lưu vào `localStorage`.

**Bảng 6.13. Tổng hợp tính năng đã hoàn thiện trên prototype**

| Nhóm tính năng | Nội dung đã hoàn thiện | Thành phần mã chính |
|---|---|---|
| Điều khiển isometric | Camera phối cảnh FOV 35°, đặt lệch (15; 20; 15) m, bám mượt (hệ số 8); phím WASD được chiếu lên mặt phẳng XZ theo góc camera; Dash (Space), kỹ năng chủ động (E), Tạm dừng (Esc); cho phép đổi phím | `InputManager`, `GameEngine`, `SettingsManager` |
| Auto-shooter | Tự ngắm mục tiêu gần nhất, bắn tỏa nhiều tia khi có Đạn kép, rung camera theo loại vũ khí | `PlayerLogic`, `PhysicsSystem.findNearestInRange` |
| Hệ thống nâng cấp | 3 nhánh module × 3 cấp (cấp III độc quyền), 8 dòng chỉ số, chọn 3 thẻ ngẫu nhiên mỗi lần lên cấp, đổi thẻ; hệ thống cộng hưởng (thức tỉnh, đột phá module, mạch cộng hưởng) | `UpgradeSystem`, `SynergySystem`, `LevelUpUI`, `SkillTreeUI` |
| Cá nhân hóa | 6 màu sơn, tên xe và số hiệu, module 3D hiện trên xe theo nâng cấp, ma trận Màu sơn × Bản đồ | `GarageUI`, `TankModelController`, `MatchModifiers` |
| 3 biome bản đồ | Rừng rậm (vũng bùn làm chậm), Sa mạc (bão cát đẩy ngang, giảm 24% tầm bắn và 20% tốc độ bắn ở đỉnh bão), Mặt trăng (mưa thiên thạch khoảng 7,33 s/đợt có vệt cảnh báo); vật cản sinh thủ tục theo bố cục riêng | `MapEnvironmentLogic`/`Visual`, `MapObstacleSystem`, `LevelVisual` |
| 3 Boss | 4 đòn đánh, Phase 2 khi dưới 25% máu (2 đòn đồng thời), phá hủy vật cản bằng đòn đánh, hào quang theo biome | `BossLogic`, `BossVisual`, `BossAttackVfx`, `BossUI` |
| Chiến dịch | 9 màn (3 × 3 bản đồ); trong prototype, màn 3 của mỗi bản đồ ("Tiêu diệt Boss") đã chơi được, màn 1 và 2 đang khóa với nội dung "Đang cập nhật" | `CampaignProgressManager`, `StageSelectUI` |
| Âm thanh | Bộ máy âm thanh thủ tục + 10 mẫu `.mp3` SFX (`SfxManager`) + 4 bản nhạc nền `.m4a` (`BgmManager`) có fade và tự giảm âm khi mở Pause/Nâng cấp, phụ đề âm thanh, 4 kênh âm lượng | `SfxManager`, `BgmManager` |
| Đóng gói web | `npm run build` (`tsc && vite build`, `base: './'`) xuất ra `dist/` gồm 75 tệp, tổng 215,41 MB; gói JS `index-*.js` 1.549,5 KB, CSS 207,8 KB (chưa nén gzip); triển khai thư mục `dist` lên Netlify | `package.json`, `vite.config.ts` |

> [!NOTE]
> Thư mục dự án hiện không có tệp cấu hình Netlify (`netlify.toml`), do đó có thể hiểu là triển khai thủ công bằng cách tải lên thư mục `dist`. Đề nghị bổ sung **đường dẫn bản triển khai**: `https://__________.netlify.app` và ngày triển khai: `__/__/____`.

[CHÈN HÌNH 6.21: Ảnh chụp trang quản trị Netlify (Deploys) cho thấy bản triển khai thành công, kèm ảnh game chạy trên trình duyệt với thanh địa chỉ `*.netlify.app`]

[CHÈN HÌNH 6.22: Ảnh chụp cửa sổ terminal khi chạy `npm run build`, thể hiện danh sách tệp đầu ra và dung lượng của Vite]

### 6.5.2. Các giải pháp tối ưu hiệu năng

Với một trò chơi 3D chạy trên trình duyệt, nơi số lượng thực thể và hiệu ứng có thể tăng đột biến trong trận đánh Boss, tối ưu hiệu năng là điều kiện bắt buộc để chất lượng mỹ thuật được thể hiện trọn vẹn. Các giải pháp đã áp dụng được trình bày dưới đây.

**Gộp vật cản viền bản đồ và địa hình lát gạch bằng `THREE.InstancedMesh`.** Viền bản đồ gồm hai lớp đá, bụi cây so le (lớp trong và lớp ngoài lệch pha 0,5 bước), bao quanh cả 4 cạnh và 4 góc ngoài vùng chơi, với hàng trăm cá thể mỗi bản đồ. Nếu dựng mỗi cá thể là một mesh riêng, số lệnh vẽ (draw call) sẽ tăng tương ứng với số mesh con của từng mô hình. Giải pháp là `AssetLoader.getNormalizedObstacleParts()` tách mỗi mô hình thành các cặp (hình học, vật liệu) đã chuẩn hóa về không gian bán kính 1 m, sau đó `LevelVisual` gom toàn bộ vị trí, góc xoay, tỷ lệ của các cá thể cùng cặp (hình học, vật liệu) vào **một `InstancedMesh` duy nhất**. Số draw call của viền bản đồ vì thế chỉ phụ thuộc vào số loại mesh con, không phụ thuộc số cá thể. Đây là lớp **thuần hình ảnh**: không sinh bất kỳ vật thể va chạm nào, việc giới hạn người chơi trong đấu trường được xử lý bằng phép kẹp tọa độ hình chữ nhật `arenaHalfSize` trong Logic; lớp ngoài còn được tắt đổ bóng (`castShadow: false`) để giảm tải cho shadow map. Tương tự, `MapEnvironmentVisual.buildInstancedGroundGrid()` cũng gom toàn bộ các ô địa hình lát gạch phủ kín đấu trường vào các `InstancedMesh`, giữ độ sắc nét của mô hình `rung-v02.glb`, `samac-v2.glb`, `map-mat-trang.glb` mà vẫn tiết kiệm lệnh vẽ.

**Gộp lệnh vẽ và tái sử dụng đối tượng cho hiệu ứng.** Nguyên tắc tương tự được áp dụng cho hiệu ứng có số lượng lớn: hào quang điện của toàn bộ đàn quái (tối đa 80 con) chỉ dùng 9 draw call; tia lửa cưa của `quai-01` gộp vào 1 draw call bằng `InstancedMesh`; vệt xích xe và một số hạt môi trường (lá rơi, khí phun mặt trăng, bụi xích) cũng dùng `InstancedMesh`. Các hiệu ứng xuất hiện liên tục dùng **bể đối tượng (object pool)** thay vì tạo mới: nổ stylized tối đa 48 phiên bản dùng chung hình học tĩnh, vết cháy sém tối đa 14 decal dùng chung một `PlaneGeometry` và một texture. Hiệu ứng trúng đòn của quái chỉ hoán đổi sang *một* vật liệu trắng dùng chung trong thời gian nhấp nháy, không cấp phát vật liệu mới khi quái còn sống. Trong vòng lặp, các vector, ma trận tạm được khai báo sẵn và tái sử dụng để hạn chế việc thu gom rác (garbage collection) gây giật khung hình.

**Quản lý và giải phóng bộ nhớ khi chuyển màn.** Mỗi khi rời trận, đổi bản đồ hoặc quay về Garage/Menu, `GameEngine.disposeMapEnvironment()` dừng mọi âm thanh lặp, xóa dữ liệu môi trường, xóa vệt xích và vết cháy, rồi gọi `LevelVisual.clearMapVisual()` để gỡ vật cản và gọi `dispose()` trên toàn bộ `InstancedMesh` của viền (giải phóng bộ đệm GPU), cùng hình học và vật liệu của khối tạm dự phòng. `MapEnvironmentVisual.disposeMapEnvironment()` giải phóng toàn bộ `InstancedMesh` của mặt đất lát gạch, hạt, decal và sương mù của biome. Các thực thể trong trận (quái, đạn, tên lửa, EXP, Boss, hiệu ứng tạm, xác quái đang mờ dần) đều được `dispose()` khi bị loại bỏ. Một điểm tinh tế là các bản sao mô hình chia sẻ hình học/vật liệu với mẫu trong bộ đệm của `AssetLoader`, nên khi dọn bản đồ hệ thống chỉ gỡ đối tượng khỏi cảnh mà **không** giải phóng tài nguyên dùng chung; nhờ vậy lần vào lại cùng bản đồ gần như tức thì, đánh đổi bằng việc giữ mẫu mô hình trong RAM.

**Tối ưu tải bất đồng bộ.** Như đã trình bày ở 6.4.2 và 6.4.3, tài nguyên được chia thành nhóm nạp khi khởi động (nhân vật, khoảng 29,6 MB) và nhóm nạp theo bản đồ (từ 33,1 MB đến 67,7 MB tùy biome), mọi yêu cầu chạy song song bằng `Promise.all`, có cơ chế chống tải trùng, được kết nối thanh tiến độ phần trăm (`LoadingScreenUI`) khi xuất kích và đồng bộ với chuyển cảnh cửa hầm (`DoorTransition`) ở các luồng menu.

**Giữ ổn định khung hình.** Bước thời gian mỗi khung hình được giới hạn tối đa 0,05 s (`maxDeltaTime`) để tránh mô phỏng nhảy vọt khi người chơi chuyển tab; mốc thời gian được đặt lại sau mỗi chuyển cảnh; tỷ lệ điểm ảnh của bộ dựng hình được giới hạn `min(devicePixelRatio, 2)` để màn hình mật độ cao không làm tăng gấp bội số điểm ảnh cần tô; vùng chiếu bóng của đèn chính có kích thước cố định (±32 m, shadow map 2048) và di chuyển bám theo người chơi thay vì phủ toàn bản đồ; các khối vật cản cao được giới hạn tỷ lệ chiều cao. Ngoài ra, cài đặt "Cường độ hiệu ứng VFX" cho phép người chơi giảm mật độ hiệu ứng trên máy yếu.

**Bảng 6.14. Tổng hợp các giải pháp tối ưu đã áp dụng**

| Vấn đề | Giải pháp | Vị trí trong mã | Tác động |
|---|---|---|---|
| Hàng trăm cá thể đá viền và ô địa hình lát gạch | `InstancedMesh` theo cặp (hình học, vật liệu), không collider cho lớp viền | `LevelVisual.buildBorderLayerInstanced`, `MapEnvironmentVisual.buildInstancedGroundGrid` | Giảm mạnh draw call, không tăng chi phí vật lý |
| Hiệu ứng số lượng lớn | Gộp draw call, object pool, vật liệu dùng chung | `EnemyElectricVfxSystem`, `EnemySawSparksVfx`, `StylizedExplosionVfx`, `ScorchMarksVfx` | Ổn định khung hình khi giao tranh đông |
| Rò rỉ bộ nhớ khi đổi bản đồ | `disposeMapEnvironment()`, `clearMapVisual()`, `dispose()` từng thực thể | `GameEngine`, `LevelVisual`, `MapEnvironmentVisual` | Bộ nhớ GPU không tăng dần qua nhiều trận |
| Thời gian tải lớn | Tải 2 giai đoạn, song song, bộ đệm mẫu, màn hình tải % và cửa hầm bất đồng bộ | `AssetLoader`, `LoadingScreenUI`, `DoorTransition` | Minh bạch tiến độ tải; vào lại map tức thì |
| Giật khung hình | Giới hạn `dt`, giới hạn pixel ratio, vùng bóng bám người chơi, tái sử dụng đối tượng tạm | `GameEngine`, `LevelVisual` | Mô phỏng ổn định, giảm tải GPU |

Bên cạnh các giải pháp đã áp dụng, quá trình rà soát cũng chỉ ra một số **hướng tối ưu tiếp theo** cho bản hoàn thiện. Thứ nhất, các tệp `.glb` hiện có dung lượng rất lớn — đặc biệt là hai mô hình địa hình bản v2 (`rung-v02.glb` 31,13 MB và `samac-v2.glb` 39,12 MB) cùng các công trình trạm nghiên cứu (khoảng 11 MB mỗi tệp) — có thể giảm mạnh bằng nén hình học (Draco hoặc Meshopt) và nén texture (KTX2) thông qua công cụ như `gltf-transform`. Thứ hai, thư mục `public/assets/models/` vẫn còn 3 phiên bản xe tăng trung gian chưa được tham chiếu (`player.glb`, `player_default.glb`, `player_fix.glb`, tổng 4,65 MB) bị Vite sao chép nguyên vào `dist`. Thứ ba, gói JavaScript 1.549,5 KB có thể tách nhỏ (code splitting). Cuối cùng, cần tắt `ENABLE_DEBUG_PANEL` trong `gameConfig.ts` trước khi phát hành chính thức.

[CHÈN HÌNH 6.23: Ảnh chụp viền bản đồ nhìn từ xa (thu camera hoặc dùng công cụ debug) thể hiện 2 lớp đá so le bao kín 4 cạnh]

[CHÈN HÌNH 6.24: Ảnh chụp tab Performance hoặc Memory của Chrome DevTools sau 3 lần đổi bản đồ liên tiếp, cho thấy bộ nhớ không tăng dần]

### 6.5.3. Kiểm tra kỹ thuật và xử lý lỗi phát sinh

#### a) Kịch bản kiểm thử

Các kịch bản kiểm thử được xây dựng dựa trên tính năng thực tế của prototype, tập trung vào những điểm giao giữa tài nguyên mỹ thuật và cơ chế kỹ thuật. Kịch bản TC-01 đã được chạy trong quá trình soạn báo cáo (ngày 09/12/2026); các kịch bản còn lại để trống cột kết quả để người thực hiện điền sau khi kiểm thử thủ công trên trình duyệt.

**Bảng 6.15. Kịch bản kiểm thử (Test Case)**

| Mã | Hạng mục | Bước thực hiện | Kết quả mong đợi | Kết quả | Ghi chú |
|---|---|---|---|---|---|
| TC-01 | Biên dịch TypeScript | Chạy `tsc --noEmit` tại thư mục gốc | 0 lỗi kiểu, 0 biến/tham số thừa (chế độ `strict`) | **Đạt** | 0 lỗi, khoảng 3,4 s (TypeScript 5.9.3) |
| TC-02 | Đóng gói bản web | Chạy `npm run build`, sau đó `npm run preview` | Tạo `dist/` thành công; bản preview chạy được, không lỗi 404 tài nguyên | ☐ | |
| TC-03 | Nạp mô hình & dự phòng | Đổi tạm tên một tệp vật cản trong bản sao thử nghiệm rồi vào trận | Game không treo; vật cản hiển thị khối đá tạm màu `#a68055` | ☐ | Chỉ thực hiện trên bản sao, khôi phục sau khi thử |
| TC-04 | Va chạm thân xe – vật cản | Lái xe áp sát và chạy dọc nhiều loại đá, trạm, tháp ở cả 3 bản đồ | Thân xe dừng sát bề mặt, không lún vào mô hình, không kẹt | ☐ | Bán kính thân xe 1,72 m |
| TC-05 | Va chạm khi Dash | Mở khóa `spd-02`, Dash thẳng vào vật cản từ nhiều góc | Xe không xuyên qua vật cản (va chạm quét nhiều bước 0,45 m) | ☐ | |
| TC-06 | Biên đấu trường | Lái xe ra 4 cạnh và 4 góc bản đồ | Xe bị chặn tại biên; không nhìn thấy khoảng đen hay hở viền | ☐ | |
| TC-07 | Tỷ lệ VFX | Quan sát nổ khi Boss phá vật cản lớn/nhỏ, nổ tên lửa, nổ chết Boss | Kích thước nổ hợp lý, không phóng đại bất thường | ☐ | Phá vật cản giới hạn 0,65–1,45; trần chung 7,0 |
| TC-08 | Gốc bắn Boss | Quan sát cả 4 đòn đánh của từng Boss | Đạn, laser, tên lửa xuất phát đúng đầu nòng của từng mô hình | ☐ | Thông số theo Bảng 6.8 |
| TC-09 | Chuyển cảnh không kẹt input | Giữ phím W và bấm liên tục Enter/Esc trong lúc cửa hầm đóng/mở; thử chuyển Map ↔ Màn liên tục | Không chuyển cảnh chồng; khi cửa mở xe không tự chạy; điều khiển phản hồi bình thường | ☐ | |
| TC-10 | Chuyển đổi giữa 3 bản đồ | Lần lượt chơi Rừng → Sa mạc → Mặt trăng → Rừng, thoát giữa chừng | Địa hình, vật cản, ánh sáng, sương, hạt môi trường đúng biome; không sót vật thể của bản đồ trước | ☐ | Kiểm tra sương sa mạc bị xóa khi sang map khác |
| TC-11 | Cá nhân hóa | Đổi 6 màu sơn ở Garage, vào trận, mở khóa module các nhánh | Chỉ một bộ sơn hiển thị, không nhấp nháy bề mặt; module hiện đúng cả phần trên và dưới | ☐ | |
| TC-12 | Xoay tách tháp pháo | Di chuyển vòng tròn khi có quái ở nhiều hướng | Thân xe theo hướng chạy, tháp pháo bám mục tiêu, đầu nòng khớp tia lửa | ☐ | |
| TC-13 | Điều kiện thắng | Dùng Debug Panel (+50 Kills) đạt 500 kills, hạ Boss | Vùng đỏ thu hẹp, Boss xuất hiện, Phase 2 dưới 25% máu; Boss chết hiện Biên bản "CHIẾN THẮNG" | ☐ | |
| TC-14 | Điều kiện thua | Để xe hết máu (trong vùng quái hoặc đứng ngoài vùng đỏ) | Hiện Biên bản "THẤT BẠI"; Chơi lại / Garage / Menu hoạt động | ☐ | |
| TC-15 | Lưu tiến trình | Hoàn thành một màn, tải lại trang | Kỷ lục, cài đặt, màu sơn, tên xe được giữ nguyên | ☐ | `localStorage` |
| TC-16 | Hiển thị đa màn hình | Thử 1920×1080, 1366×768, 2560×1440 và cửa sổ hẹp dưới 1024 px; thay đổi kích thước khi đang chơi | Giao diện co giãn hợp lý, không tràn chữ; canvas cập nhật đúng tỷ lệ | ☐ | |
| TC-17 | Trình duyệt | Chạy trên Chrome, Edge, Firefox | Hiển thị và âm thanh hoạt động ở cả 3 trình duyệt | ☐ | |

#### b) Một số lỗi kỹ thuật điển hình và hướng khắc phục

Trong quá trình làm prototype, nhiều lỗi phát sinh chính tại điểm giao giữa mô hình 3D và cơ chế kỹ thuật. Bảng 6.16 tổng hợp các lỗi tiêu biểu cùng giải pháp đã áp dụng; dấu vết của các giải pháp này hiện vẫn được ghi chú trong mã nguồn và tệp cấu hình.

**Bảng 6.16. Lỗi kỹ thuật điển hình và giải pháp khắc phục**

| Lỗi | Nguyên nhân | Giải pháp đã áp dụng |
|---|---|---|
| Thân xe lún vào đá, xuyên vật cản khi Dash | Ban đầu va chạm dùng bán kính nhỏ (hitbox 0,65 m) không phủ hết thân xe dài; khi Dash, quãng đường một khung hình lớn hơn bề dày vật cản | Tách bán kính va chạm thân xe riêng 1,72 m (theo `p-duoi`), cộng thêm đệm 0,28 m cho mép đá không đều; dùng va chạm quét chia bước tối đa 0,45 m với 4 lượt đẩy; thu nhỏ hình ảnh vật cản (0,94–0,96) để mô hình luôn nằm trong vòng va chạm; đảm bảo hành lang tối thiểu 2,8 lần bề rộng xe |
| Hở viền bản đồ, thấy khoảng đen ở rìa | Mô hình địa hình chỉ phủ vừa vùng chơi; camera isometric nhìn chéo thấy vượt ra ngoài | Mở rộng địa hình thêm 74 m mỗi phía; thêm mặt phẳng nền 440 m đặt thấp hơn (`y = −0,38`); dựng 2 lớp đá viền so le, gia cố 4 góc; tắt cắt khung nhìn (`frustumCulled = false`) cho viền; ép đá viền nằm ngoài biên chơi tối thiểu 1,45 m |
| Đạn, laser của Boss không xuất phát từ đầu nòng | 3 mô hình Boss có tỷ lệ, tạo hình nòng và gốc trục khác nhau; `boss-02.glb` đặt ngược tên `p-tren`/`p-duoi` | Đo riêng gốc xoay tháp pháo và gốc bắn cho từng Boss sau chuẩn hóa 3,0× (Bảng 6.8); tự nhận diện tháp pháo bằng tâm hộp bao theo trục Y |
| Màu sơn nhấp nháy, chồng nhau | Trong `player_full.glb` còn mesh màu xanh rừng "mồ côi" nằm ngoài nhóm `m-*` | `TankModelController` dò theo tên vật liệu `aiMau_*` và ẩn vĩnh viễn mesh trùng lặp |
| Mô hình kim loại hiển thị tối đen | Vật liệu PBR cần ánh sáng môi trường để phản chiếu | Sinh bản đồ môi trường IBL từ `RoomEnvironment` qua `PMREMGenerator`; dùng ACES Filmic và sRGB |
| Game treo hoặc lỗi phân tích khi thiếu tệp `.glb` | Máy chủ Vite trả về trang HTML mã 200 cho đường dẫn không tồn tại | Kiểm tra `Content-Type` và 4 byte đầu tệp trước khi phân tích; trả về khối tạm khi lỗi |
| Hiệu ứng bất tử làm đổi độ trong suốt của xe ở Garage | Hai cảnh dùng chung vật liệu của cùng mô hình mẫu | Nhân bản vật liệu riêng cho xe trong trận |
| Trúng một quái nhưng cả đàn cùng nhấp nháy trắng | Các bản sao mô hình quái dùng chung vật liệu | Hoán đổi từng mesh của riêng quái bị trúng sang một vật liệu nhấp nháy dùng chung, khôi phục sau đó |
| Giao diện vỡ bố cục trên màn hình khác nhau | Thiết kế ban đầu theo khung 1920×1080 | 16 điểm ngắt `@media` (720–1120 px) và khoảng 100 lần dùng `clamp()` trong CSS; cửa hầm SVG vẽ theo tỷ lệ khung nhìn với vùng tràn 48 px; khôi phục toàn bộ viewport sau khi các phòng trưng bày dùng `setScissor` |
| Xe tự chạy hoặc mô phỏng nhảy vọt sau chuyển cảnh | Phím còn ghi nhận trạng thái "đang giữ"; khoảng thời gian chờ bị tính vào bước mô phỏng | Xóa trạng thái phím khi bắt đầu và kết thúc chuyển cảnh; đặt lại mốc thời gian khung hình; giới hạn `dt` tối đa 0,05 s |

[CHÈN HÌNH 6.25: So sánh trước/sau khắc phục lún collider — ảnh xe tăng lún vào khối đá (bản cũ, nếu còn lưu) và ảnh xe dừng sát mép đá (bản hiện tại)]

[CHÈN HÌNH 6.26: So sánh trước/sau khắc phục hở viền bản đồ ở góc camera nhìn ra rìa đấu trường]

[CHÈN HÌNH 6.27: Ảnh giao diện Garage hoặc Biên bản trận ở 2 độ phân giải khác nhau (ví dụ 1920×1080 và 1366×768)]

#### c) Bảng mẫu đo hiệu năng

Bảng 6.17 và 6.18 được chừa sẵn để người thực hiện điền số đo thực tế. Lưu ý: tùy chọn "Hiển thị bộ đếm khung hình (FPS)" trong màn Cài đặt hiện mới lưu trạng thái bật/tắt, chưa có lớp hiển thị tương ứng. Vì vậy đề xuất đo FPS bằng Chrome DevTools (tab *Rendering* → *Frame Rendering Stats*, hoặc ghi hình bằng tab *Performance*), đo thời gian tải bằng tab *Network* (nên đo cả khi tắt bộ nhớ đệm bằng *Disable cache* và khi có bộ nhớ đệm), số draw call có thể đọc qua `renderer.info.render.calls`.

**Bảng 6.17. Thông tin môi trường đo**

| Thông số | Giá trị |
|---|---|
| Thiết bị / CPU | |
| GPU | |
| RAM | |
| Hệ điều hành | |
| Trình duyệt & phiên bản | |
| Độ phân giải & tỷ lệ điểm ảnh | |
| Nguồn chạy (máy cục bộ `vite preview` / Netlify) | |
| Cường độ hiệu ứng VFX trong Cài đặt | |

**Bảng 6.18. Bảng mẫu đo hiệu năng**

| Chỉ số | Rừng rậm | Sa mạc | Mặt trăng | Ghi chú / cách đo |
|---|---|---|---|---|
| FPS trung bình — đầu trận (ít quái) | | | | DevTools *Frame Rendering Stats* |
| FPS trung bình — giao tranh đông (gần 80 quái) | | | | |
| FPS thấp nhất — Boss Phase 2 (2 đòn đồng thời) | | | | |
| FPS trong hiệu ứng môi trường (bão cát / mưa thiên thạch) | | | | |
| Số draw call khi giao tranh đông | | | | `renderer.info.render.calls` |
| Thời gian tải bản đồ lần đầu (màn hình tải 0% → 100%) | | | | Tab *Network*, *Disable cache* |
| Thời gian tải bản đồ lần sau (đã có bộ đệm) | | | | |
| Dung lượng tài nguyên 3D tải theo bản đồ | ≈ 62,0 MB | ≈ 67,7 MB | ≈ 33,1 MB | Terrain + vật cản biome (chưa tính BGM 2,5–5,6 MB) |
| Bộ nhớ JS Heap sau 3 lần đổi bản đồ | | | | Tab *Memory* |
| Thời gian khởi động đến màn Splash | | | | |

**Bảng 6.19. Dung lượng gói build**

| Hạng mục | Giá trị tham khảo (đo ngày 09/12/2026) | Giá trị đo lại khi nộp |
|---|---|---|
| Tổng dung lượng thư mục `dist/` | 215,41 MB (75 tệp) | |
| Gói JavaScript `assets/index-*.js` | 1.549,5 KB (chưa nén) | |
| Gói JavaScript sau gzip/brotli (do Netlify phục vụ) | — | |
| Gói CSS `assets/index-*.css` | 207,8 KB (chưa nén) | |
| Mô hình 3D trong `dist/assets/models` | ≈ 197,1 MB (nhân vật/Boss 34,3 MB + bản đồ 162,8 MB) | |
| Hình ảnh 2D & giao diện trong `dist/assets/textures` | ≈ 2,73 MB (24 tệp) | |
| Âm thanh trong `dist/assets/audio` | ≈ 13,83 MB (10 SFX `.mp3` + 4 BGM `.m4a`) | |
| Dung lượng sau khi loại 3 tệp xe tăng thừa và nén `.glb` (nếu thực hiện) | — | |

---

### Tiểu kết

Mục 6.4 và 6.5 đã trình bày toàn bộ quá trình đưa tài nguyên mỹ thuật vào trò chơi và hoàn thiện sản phẩm ở mức prototype. Kiến trúc tách biệt Logic – Visual, cùng hai tệp cấu hình tập trung `assetsManifest.ts` và `gameConfig.ts`, cho phép thay thế và tinh chỉnh tài nguyên mà không ảnh hưởng đến luật chơi. Các cơ chế chuẩn hóa tỷ lệ, căn mặt sàn, xoay tách tháp pháo và cá nhân hóa qua node trong mô hình giúp hơn 30 tệp mô hình 3D đến từ nhiều phiên dựng khác nhau hiển thị nhất quán trong cùng một thế giới. Hệ thống giao diện và hiệu ứng được thiết kế đồng bộ về màu sắc, typography và nhịp chuyển cảnh, đồng thời gắn chặt với các sự kiện của gameplay. Cuối cùng, các giải pháp tối ưu (InstancedMesh, object pool, giải phóng bộ nhớ, tải bất đồng bộ) cùng bộ kịch bản kiểm thử đã tạo nền tảng để sản phẩm vận hành ổn định trên trình duyệt; các hướng tối ưu dung lượng tài nguyên được đề xuất cho giai đoạn hoàn thiện tiếp theo.
